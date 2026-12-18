// MCP diagnostics are open-ended JSON payloads emitted by actual server spans.
export type TracePayload = Record<string, any>;
export interface TraceRequest {
 id:string;
 started_at?:string;
 transport?:string;
 tool?:string;
 arguments?:TracePayload;
 status:string;
 duration_us?:number;
 bytes:number;
}
export interface TraceEvent {
 kind:'start'|'end'|'event';
 name:string;
 request_id:string;
 sequence:number;
 offset_us:number;
 start_us?:number;
 end_us?:number;
 duration_us?:number;
 span_id?:number;
 parent_span_id?:number;
 status?:string;
 data?:TracePayload;
}
export interface TraceAction {
 id:string;
 name:string;
 span?:number;
 parent?:number;
 sequence:number;
 start:number;
 end?:number;
 duration?:number;
 status:string;
 input?:TracePayload;
 output?:TracePayload;
 raw:TraceEvent[];
}
const labels:Record<string,string>={
 'request.open':'请求建立','mcp.http':'HTTP MCP 请求','mcp.authenticate':'MCP 鉴权','mcp.server_info':'返回服务信息','mcp.list_tools':'发现 MCP 工具','mcp.tool':'工具调用','mcp.tool_status':'工具调用结束状态','search.deadline':'检索截止时间','search.queue':'等待检索许可','search.execute':'检索执行与回传','search.resolve_scope':'权限范围解析','search.read_settings':'读取模型及检索配置','search.deep':'深入检索','search.fast_tokenize':'快速检索查询构造',
 'sag.search_prepare':'检索参数与索引范围','sag.decision_cache':'决策结果缓存检查','sag.cached_retrieval':'实际缓存命中','retrieval.run':'SAG2 检索','retrieval.index_version':'读取索引版本','retrieval.title_index':'加载标题索引','retrieval.repair_query':'查询词纠错','retrieval.tokenize_query':'分词 / MATCH 表达式','tokenizer.jieba':'Jieba 实际分词','tokenizer.cache_hit':'分词缓存命中','tokenizer.search_terms':'查询词过滤与去重','retrieval.scope_statistics':'检索范围统计','store.scope_statistics_load':'读取范围块长和词元数','store.phrase_frequencies':'查询词项文档频次','store.scoped_rank':'构造 BM25 统计权重','retrieval.hop':'检索轮次','retrieval.resolve_terms':'解析扩展词','retrieval.rank_statistics':'准备评分统计','retrieval.recall':'召回候选',
 'store.candidate_query':'执行候选查询','store.index_reader':'获取 SQLite 读事务','store.candidate_cache':'候选缓存检查','store.fts5_bm25':'FTS5 实际 BM25','store.hydrate_candidates':'加载候选原文','store.attach_figures':'关联候选图像','retrieval.protected_candidates':'保护首轮候选','retrieval.build_pool':'合并候选池与证据','retrieval.decision_round':'决策模型本轮判断','model.plan_batches':'构造决策批次','model.decision_batch':'实际模型批次','model.http_attempt':'模型 HTTP 请求','model.read_response_body':'读取模型响应','model.validate_scores':'校验响应与提取评分','model.encode_request':'转换模型请求协议','model.normalize_response':'转换模型响应协议','model.retry_backoff':'模型请求退避等待','model.protocol_fallback':'决策协议切换','model.split_batch':'拆分决策批次','retrieval.rank_scored':'按决策分数重排','retrieval.select_seeds':'选择扩展种子','expansion.calculate':'计算动态词项','expansion.split_seed':'切分种子原文','expansion.document_frequency':'读取正文词频','expansion.score_seed_terms':'计算词项激活分数','expansion.ranked_terms':'词项排序（截断前）','expansion.rank_terms':'选择扩展词','retrieval.interleave':'逐词召回交织去重','retrieval.interleave_candidate':'处理交织候选','retrieval.finalize':'最终排序与截断','sag.resolve_sources':'解析候选引用范围','search.revalidate_access':'回传前重新鉴权','search.group_source_ranges':'原文范围分组','search.read_source':'读取源文档','search.verify_source':'校验文件哈希与权限','search.merge_source_ranges':'合并原文字节范围','search.source_excerpt':'生成实际返回片段','read.authorize':'授权源文档','read.load_lines':'读取原文行','read.verify_access':'回传范围复核','folders.enumerate':'枚举可访问文件夹','match.scan':'本地原文匹配'
};
export const categories=[{value:'all',label:'全部动作'},{value:'retrieve',label:'检索'},{value:'model',label:'模型'},{value:'output',label:'原文回传'},{value:'other',label:'接入'}];
export function actionLabel(action:TraceAction){
 const hop=action.input?.hop??action.output?.hop;
 const label=labels[action.name]??action.name;
 return hop===undefined?label:'H'+hop+' · '+label;
}
export function category(name:string){
 if(name.startsWith('model.')||name==='retrieval.decision_round')return 'model';
 if(/^(search\.(read_source|source|group|verify|merge)|read\.)/.test(name)||name==='sag.resolve_sources'||name==='retrieval.finalize')return 'output';
 if(/^(retrieval|store|tokenizer|expansion|sag)\./.test(name)||name.startsWith('search.deep')||name.startsWith('search.fast'))return 'retrieve';
 return 'other';
}
export function actionColor(a:TraceAction){
 if(a.name.startsWith('expansion')||a.name.includes('interleave')||a.name.includes('seeds'))return 'expand';
 return category(a.name);
}
export function traceTime(us?:number){
 if(us===undefined||us===null)return '—';
 if(us>=1e6)return (us/1e6).toFixed(3)+' s';
 return us>=1000?(us/1000).toFixed(3)+' ms':us+' μs';
}
export function numberLabel(value:unknown){
 if(typeof value!=='number')return '—';
 return value!==0&&Math.abs(value)<.0001?value.toExponential(4):value.toFixed(6);
}
export function requestModeLabel(r:TraceRequest){
 const mode=r.arguments?.mode;
 switch(r.tool){
  case 'search':
   if(mode==='fast')return '快速检索';
   if(mode===undefined||mode===null||mode==='deep')return '深入检索';
   return '未知检索模式';
  case 'match':
   if(mode==='regex')return '正则匹配';
   if(mode===undefined||mode===null||mode==='fixed')return '原文匹配';
   return '未知匹配模式';
  case 'read':return '读取原文';
  case 'folders':return '文件夹列表';
  default:return r.tool?'MCP 工具调用':'MCP 服务发现';
 }
}
export function requestLabel(r:TraceRequest){
 return String(r.arguments?.query??r.arguments?.pattern??(r.arguments?.path?String(r.arguments.path).split('/').pop():undefined)??(r.tool==='folders'?'列出文件夹':r.tool?'调用 '+r.tool:'HTTP MCP / 服务发现'));
}
export const statusLabel=(status:string)=>({ok:'成功',error:'失败',aborted:'中止',running:'运行中',event:'事件'}[status]??status);
export function pairEvents(events:TraceEvent[]):TraceAction[]{
 const found=new Map<number,TraceAction>();
 const actions:TraceAction[]=[];
 for(const e of events){
  if(e.kind==='start'&&e.span_id!==undefined){
   const action:TraceAction={id:'s'+e.span_id,span:e.span_id,parent:e.parent_span_id,name:e.name,start:e.offset_us,input:e.data,status:'running',sequence:e.sequence,raw:[e]};
   found.set(e.span_id,action);actions.push(action);
  }else if(e.kind==='end'&&e.span_id!==undefined){
   const action=found.get(e.span_id);if(!action)continue;
   action.start=e.start_us??action.start;action.end=e.end_us??e.offset_us;action.duration=e.duration_us;action.status=e.status??'ok';action.output=e.data;action.raw.push(e);
  }else if(e.kind==='event'){
   actions.push({id:'e'+e.sequence,name:e.name,parent:e.parent_span_id,start:e.offset_us,output:e.data,status:'event',raw:[e],sequence:e.sequence});
  }
 }
 return actions;
}
export function totalTime(actions:TraceAction[]){
 const root=actions.find(a=>a.name==='mcp.http')??actions.find(a=>a.name==='mcp.tool');
 return root?.duration??Math.max(1,...actions.map(a=>a.end??a.start));
}
export function ids(values:any[]=[]){return values.map(x=>'#'+(typeof x==='object'?x.id:x)).join(' · ')}
export function phrases(expression:string){return [...expression.matchAll(/"((?:""|[^"])*)"/g)].map(m=>m[1].replaceAll('""','"'))}
