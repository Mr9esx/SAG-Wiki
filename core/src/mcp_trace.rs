//! Opt-in, request-scoped MCP diagnostics. Each event is written as it happens.
//! The directory is intentionally local and trace files can contain document text.
use serde_json::{json, Value};
use std::{
    fs::{self, File, OpenOptions},
    future::Future,
    io::Write,
    path::Path,
    sync::{Arc, Mutex},
    time::Instant,
};

#[derive(Clone, Default)]
pub(crate) struct Trace(Option<Arc<Inner>>, Option<u64>);

struct Inner {
    id: String,
    start: Instant,
    state: Mutex<State>,
}

struct State {
    file: File,
    next_id: u64,
    sequence: u64,
    failed: bool,
}

tokio::task_local! { static ACTIVE: Trace; }

impl Trace {
    pub(crate) fn open(id: &str, transport: &str) -> Self {
        let Some(dir) = std::env::var_os("SAG_MCP_TRACE_DIR") else {
            return Self::default();
        };
        match Self::create(Path::new(&dir), id, transport) {
            Ok(trace) => trace,
            Err(error) => {
                eprintln!("MCP trace initialization failed: {error}");
                Self::default()
            }
        }
    }

    fn create(dir: &Path, id: &str, transport: &str) -> std::io::Result<Self> {
        fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
        }
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options.open(dir.join(format!("{id}.jsonl")))?;
        let trace = Self(Some(Arc::new(Inner {
            id: id.to_owned(),
            start: Instant::now(),
            state: Mutex::new(State {
                file,
                next_id: 0,
                sequence: 0,
                failed: false,
            }),
        })), None);
        trace.event("request.open", || json!({
            "transport": transport,
            "started_at": chrono::Utc::now().to_rfc3339(),
        }));
        Ok(trace)
    }

    pub(crate) fn enabled(&self) -> bool { self.0.is_some() }

    fn write(&self, build: impl FnOnce(&Inner, &mut State) -> Value) {
        let Some(inner) = &self.0 else { return };
        let Ok(mut state) = inner.state.lock() else { return };
        if state.failed { return; }
        let mut value = build(inner, &mut state);
        state.sequence += 1;
        value["request_id"] = json!(inner.id);
        value["sequence"] = json!(state.sequence);
        value["offset_us"] = json!(inner.start.elapsed().as_micros() as u64);
        let result = serde_json::to_writer(&mut state.file, &value)
            .map_err(std::io::Error::other)
            .and_then(|_| state.file.write_all(b"\n"))
            .and_then(|_| state.file.flush());
        if let Err(error) = result {
            state.failed = true;
            eprintln!("MCP trace write failed: {error}");
        }
    }

    pub(crate) fn event(&self, name: &str, data: impl FnOnce() -> Value) {
        self.write(|_, _| json!({"kind":"event","name":name,"parent_span_id":self.1,"data":data()}));
    }

    pub(crate) fn span(&self, name: &'static str, input: impl FnOnce() -> Value) -> Span {
        if !self.enabled() { return Span { trace: self.clone(), id: None, name, start: Instant::now() }; }
        let mut id = None;
        self.write(|_, state| {
            state.next_id += 1;
            id = Some(state.next_id);
            json!({"kind":"start","name":name,"span_id":id,"parent_span_id":self.1,"data":input()})
        });
        Span { trace: self.clone(), id, name, start: Instant::now() }
    }
}

pub(crate) struct Span {
    trace: Trace,
    id: Option<u64>,
    name: &'static str,
    start: Instant,
}

impl Span {
    pub(crate) fn context(&self) -> Trace {
        Trace(self.trace.0.clone(), self.id.or(self.trace.1))
    }
    fn close(&mut self, status: &str, data: impl FnOnce() -> Value) {
        if let Some(id) = self.id.take() {
            let finished = Instant::now();
            let duration = finished.duration_since(self.start).as_micros() as u64;
            self.trace.write(|inner, _| json!({"kind":"end","name":self.name,"span_id":id,
                "start_us":self.start.duration_since(inner.start).as_micros() as u64,
                "end_us":finished.duration_since(inner.start).as_micros() as u64,
                "duration_us":duration,"status":status,"data":data()}));
        }
    }

    pub(crate) fn ok(mut self, data: impl FnOnce() -> Value) { self.close("ok", data); }
    pub(crate) fn error(mut self, data: impl FnOnce() -> Value) { self.close("error", data); }
}

impl Drop for Span {
    fn drop(&mut self) {
        self.close("aborted", || Value::Null);
    }
}

pub(crate) fn current() -> Trace { ACTIVE.try_with(Clone::clone).unwrap_or_default() }
pub(crate) fn span(name: &'static str, data: impl FnOnce() -> Value) -> Span {
    current().span(name, data)
}
pub(crate) fn event(name: &str, data: impl FnOnce() -> Value) { current().event(name, data); }
pub(crate) fn enabled() -> bool { current().enabled() }
pub(crate) async fn scope<F: Future>(trace: Trace, future: F) -> F::Output {
    ACTIVE.scope(trace, future).await
}
pub(crate) fn sync_scope<T>(trace: Trace, f: impl FnOnce() -> T) -> T {
    ACTIVE.sync_scope(trace, f)
}
pub(crate) fn blocking<T>(f: impl FnOnce() -> T) -> impl FnOnce() -> T {
    let trace = current();
    move || sync_scope(trace, f)
}

/// Unpack the diagnostics produced by the same native FTS scoring invocation.
pub(crate) fn bm25_detail(blob: &[u8]) -> Value {
    let values: Vec<_> = blob.chunks_exact(8).map(|v| f64::from_ne_bytes(v.try_into().unwrap())).collect();
    if values.len() < 5 { return Value::Null; }
    let phrases = values[3] as usize;
    let occurrences = values[4] as usize;
    let Some(fields) = values.get(5..5+6*phrases) else { return Value::Null };
    let Some(instances) = values.get(5+6*phrases..5+6*phrases+3*occurrences) else { return Value::Null };
    json!({
        "bm25":values[0],"document_words":values[1],"average_words":values[2],
        "phrases":fields.chunks_exact(6).enumerate().map(|(index,p)| json!({
            "phrase_index":index,"idf":p[0],"weighted_tf":p[1],"contribution":p[2],
            "counts":{"title":p[3],"heading":p[4],"body":p[5]},
        })).collect::<Vec<_>>(),
        "instances":instances.chunks_exact(3).map(|p|json!({"phrase_index":p[0] as usize,"column":p[1] as usize,"offset":p[2] as usize})).collect::<Vec<_>>()
    })
}

pub(crate) fn configured() -> bool {
    std::env::var_os("SAG_MCP_TRACE_DIR").is_some()
}

fn directory() -> std::io::Result<std::path::PathBuf> {
    std::env::var_os("SAG_MCP_TRACE_DIR").map(Into::into)
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound,"MCP tracing is disabled"))
}

pub(crate) fn list() -> std::io::Result<Vec<Value>> {
    use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
    let mut files = Vec::new();
    let dir = directory()?;
    if !dir.exists() { return Ok(files); }
    let mut entries = fs::read_dir(dir)?.filter_map(Result::ok).filter_map(|entry| {
        let path=entry.path();
        let id=path.file_stem()?.to_str()?.to_owned();
        if path.extension()?.to_str()? != "jsonl" || uuid::Uuid::parse_str(&id).is_err() || !entry.file_type().ok()?.is_file() { return None; }
        let meta=entry.metadata().ok()?;
        Some((meta.modified().ok()?,path,id,meta.len()))
    }).collect::<Vec<_>>();
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.0));
    for (modified,path,id,len) in entries.into_iter().take(100) {
        let file=File::open(&path)?;
        let first=BufReader::new(file).lines().take(16).filter_map(Result::ok)
            .filter_map(|line|serde_json::from_str::<Value>(&line).ok()).collect::<Vec<_>>();
        let opened=first.iter().find(|e|e["name"]=="request.open");
        let tool=first.iter().find(|e|e["name"]=="mcp.tool"&&e["kind"]=="start");
        let mut file=File::open(&path)?;
        file.seek(SeekFrom::Start(len.saturating_sub(16_384)))?;
        let mut tail=Vec::new();
        file.read_to_end(&mut tail)?;
        let terminal=String::from_utf8_lossy(&tail).lines().rev().filter_map(|line|serde_json::from_str::<Value>(line).ok())
            .find(|e|e["kind"]=="end"&&(e["name"]=="mcp.http"||e["name"]=="mcp.tool"));
        let tool_terminal=String::from_utf8_lossy(&tail).lines().rev().filter_map(|line|serde_json::from_str::<Value>(line).ok())
            .find(|e|e["kind"]=="end"&&e["name"]=="mcp.tool");
        let concise=String::from_utf8_lossy(&tail).lines().rev().filter_map(|line|serde_json::from_str::<Value>(line).ok())
            .find(|e|e["name"]=="mcp.tool_status");
        let status=concise.as_ref().and_then(|e|e["data"]["status"].as_str())
            .or_else(||tool_terminal.as_ref().or(terminal.as_ref()).and_then(|e|e["status"].as_str())).unwrap_or("running");
        files.push(json!({"id":id,"started_at":opened.map(|e|&e["data"]["started_at"]),"transport":opened.map(|e|&e["data"]["transport"]),
            "tool":tool.map(|e|&e["data"]["tool"]),"arguments":tool.map(|e|&e["data"]["arguments"]),
            "status":status,"duration_us":terminal.as_ref().map(|e|&e["duration_us"]),
            "modified_at":chrono::DateTime::<chrono::Utc>::from(modified).to_rfc3339(),"bytes":len}));
    }
    Ok(files)
}

/// Send the recorded JSON lines verbatim, including the original numeric encoding.
pub(crate) fn read(id: &str) -> std::io::Result<Vec<u8>> {
    use std::io::{BufRead, BufReader};
    uuid::Uuid::parse_str(id)
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidInput,"invalid request id"))?;
    let path=directory()?.join(format!("{id}.jsonl"));
    if !fs::symlink_metadata(&path)?.file_type().is_file() {
        return Err(std::io::Error::new(std::io::ErrorKind::NotFound,"trace not found"));
    }
    let mut reader=BufReader::new(File::open(path)?);
    let mut output=b"{\"items\":[".to_vec();
    let mut line=Vec::new();
    let mut first=true;
    while reader.read_until(b'\n',&mut line)? > 0 {
        // The writer commits one line at a time; an incomplete final event may
        // be observed during a live request and will appear in the next poll.
        if !line.ends_with(b"\n") { break; }
        line.pop();
        if !line.is_empty() {
            if !first { output.push(b','); }
            output.extend_from_slice(&line);
            first=false;
        }
        line.clear();
    }
    output.extend_from_slice(b"]}");
    Ok(output)
}
