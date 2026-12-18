import {actionLabel,numberLabel,phrases,type TraceAction} from './mcp-trace';
import type {GraphStage} from './mcp-trace-graph';

export interface ExecutionGroup {
 key:string;
 title:string;
 ordinal:string;
 kind:string;
 actions:TraceAction[];
 resultOrder?:boolean;
}

// The diagram represents changes to retrieval inputs, candidates, scores,
// expansion terms and source results. Operational instrumentation remains in Trace.
const flowActions = new Set([
 'search.resolve_scope', 'retrieval.repair_query', 'tokenizer.search_terms',
 'retrieval.scope_statistics', 'store.scope_statistics_load', 'retrieval.resolve_terms', 'retrieval.rank_statistics',
 'store.phrase_frequencies', 'store.scoped_rank', 'retrieval.recall',
 'store.candidate_query', 'store.fts5_bm25', 'store.hydrate_candidates',
 'retrieval.protected_candidates', 'retrieval.build_pool', 'retrieval.decision_round',
 'model.plan_batches', 'model.decision_batch', 'model.validate_scores',
 'retrieval.rank_scored', 'retrieval.select_seeds', 'expansion.calculate',
 'expansion.split_seed', 'expansion.document_frequency', 'expansion.score_seed_terms',
 'expansion.ranked_terms', 'expansion.rank_terms', 'retrieval.interleave',
 'retrieval.finalize', 'sag.resolve_sources',
 'search.group_source_ranges', 'search.read_source', 'search.merge_source_ranges',
 'search.source_excerpt', 'store.attach_figures',
]);

// Use only recorded start/end sequence numbers to place actions. The diagram
// orders starts and independent events, including overlapping spans. Its
// group boundaries describe the visible data stages, not invented parentage.
export function executionGroups(actions:TraceAction[],stages:GraphStage[]):ExecutionGroup[]{
 const groups:ExecutionGroup[]=[];
 const byKey=new Map<string,ExecutionGroup>();
 const endOf=(action:TraceAction)=>action.status==='event'?action.sequence:action.raw.find(event=>event.kind==='end')?.sequence??Infinity;
 const rankingActions=new Set(['retrieval.scope_statistics','store.scope_statistics_load','retrieval.resolve_terms','retrieval.rank_statistics','store.phrase_frequencies','store.scoped_rank','retrieval.recall','store.candidate_query','store.fts5_bm25','store.hydrate_candidates']);
 const rankingScopes=stages.flatMap((stage,index)=>{
  const name=stage.action.name;
  if(name!=='store.fts5_bm25'&&name!=='retrieval.recall')return [];
  const previous=stages[index-1]?.action;
  const start=previous&&previous.name!=='mcp.tool'?endOf(previous):previous?.sequence??0;
  const recall=name==='retrieval.recall'?stage.action:actions.find(action=>action.name==='retrieval.recall'&&action.sequence<=stage.action.sequence&&endOf(action)>=endOf(stage.action));
  const query=actions.find(action=>action.name==='store.candidate_query'&&action.sequence<=stage.action.sequence&&endOf(action)>=endOf(stage.action));
  return [{stage,index,start,end:endOf(recall??query??stage.action)}];
 });
 const expansionActions=new Set(['expansion.calculate','expansion.split_seed','expansion.document_frequency','store.phrase_frequencies','expansion.score_seed_terms','expansion.ranked_terms','expansion.rank_terms']);
 const expansionScopes=stages.flatMap((stage,index)=>{
  if(stage.action.name!=='expansion.rank_terms')return [];
  const calculation=actions.find(action=>action.name==='expansion.calculate'&&action.sequence<=stage.action.sequence&&endOf(action)>=endOf(stage.action));
  return calculation?[{stage,index,start:calculation.sequence,end:endOf(calculation)}]:[];
 });
 let stageIndex=-1;
 const stageIds=new Set(stages.map(stage=>stage.action.id));
 for(const action of actions){
  while(stageIndex+1<stages.length&&stages[stageIndex+1].action.sequence<=action.sequence)stageIndex++;
  if(action.name==='mcp.tool'||(action.name==='retrieval.repair_query'&&action.output?.changed===false))continue;
  if(!stageIds.has(action.id)&&!flowActions.has(action.name))continue;
  if(action.name==='store.attach_figures'&&!(Number(action.output?.count)>0))continue;
  const stage=stages[stageIndex],next=stages[stageIndex+1];
  const currentEnd=stage?.action.raw.find(e=>e.kind==='end')?.sequence??Infinity;
  let key:string,title:string,ordinal:string,kind:string;
  const rankingOwner=rankingActions.has(action.name)?rankingScopes.find(scope=>action.sequence>scope.start&&action.sequence<=scope.end):undefined;
  const expansionOwner=expansionActions.has(action.name)?expansionScopes.find(scope=>action.sequence>=scope.start&&action.sequence<=scope.end):undefined;
  const owner=expansionOwner??rankingOwner;
  if(owner){
   key=owner.stage.action.id;title=owner.stage.title;ordinal=String(owner.index+1).padStart(2,'0');kind=owner.stage.kind;
  }else if(!stage){
   key='entry';title=next?'请求接入':'请求执行';ordinal=next?'请求 → 01':'请求';kind='other';
  }else if(action.id===stage.action.id||action.sequence<currentEnd){
   key=stage.action.id;title=stage.title;ordinal=String(stageIndex+1).padStart(2,'0');kind=stage.kind;
  }else{
   key='after-'+stage.action.id;title=next?stage.label+' → '+next.label:'请求收尾';
   ordinal=String(stageIndex+1).padStart(2,'0')+' → '+(next?String(stageIndex+2).padStart(2,'0'):'结束');kind='transition';
  }
  let group=byKey.get(key);
  if(!group){group={key,title,ordinal,kind,actions:[],resultOrder:owner!==undefined};byKey.set(key,group);groups.push(group)}
  group.actions.push(action);
 }
 // In a ranking group, child statistics finish before their parent uses the
 // results. Lay out the captured outputs in completion order, preserving all
 // actual actions and their recorded durations.
 for(const group of groups)if(group.resultOrder)group.actions.sort((a,b)=>endOf(a)-endOf(b)||a.sequence-b.sequence);
 return groups;
}

const count=(value:unknown)=>Array.isArray(value)?value.length:value&&typeof value==='object'?Object.keys(value).length:undefined;
const counted=(value:unknown,label:string)=>{const n=count(value);return n===undefined?undefined:n+' '+label};
const join=(...parts:(string|undefined|false)[])=>parts.filter(Boolean).join(' · ');
const id=(value:unknown)=>typeof value==='number'?'#'+value:undefined;

export function executionSummary(action:TraceAction):string{
 const i=action.input??{},o=action.output??{};
 switch(action.name){
  case 'request.open':return String(o.transport??'').toUpperCase();
  case 'mcp.http':return join(i.method,i.path);
  case 'mcp.authenticate':return o.authorized===undefined?'':o.authorized?'鉴权通过':'鉴权失败';
  case 'mcp.tool':return String(i.tool??'');
  case 'search.resolve_scope':return counted(o.scope,'份资料')??'';
  case 'search.read_settings':return i.decision_model??o.decision_model??'';
  case 'sag.decision_cache':return o.hit===undefined?'':o.hit?'缓存命中':'未命中缓存';
  case 'retrieval.repair_query':return o.changed===undefined?'':o.changed?String(o.repaired_query):'查询未改变';
  case 'retrieval.tokenize_query':case 'search.fast_tokenize':case 'tokenizer.search_terms':return join(counted(o.terms,'词项'),o.expression);
  case 'tokenizer.jieba':return join(String(i.text??''),counted(o.segments,'分词'));
  case 'tokenizer.cache_hit':return join(String(o.text??''),counted(o.tokens,'缓存词元'));
  case 'store.scope_statistics_load':case 'retrieval.scope_statistics':return o.chunks===undefined?'':join(o.chunks+' 段',o.tokens!==undefined&&o.tokens+' 词元');
  case 'store.phrase_frequencies':return join(i.cached_count!==undefined&&i.cached_count+' 缓存词',counted(i.missing,'待查询词'));
  case 'retrieval.resolve_terms':return counted(o.terms,'扩展词')??'';
  case 'store.scoped_rank':return join(i.chunks!==undefined&&i.chunks+' 段',counted(i.phrases,'词项'));
  case 'store.candidate_query':return join(i.required||i.expression,counted(o.ids,'候选'));
  case 'store.candidate_cache':return o.hit===undefined?'':o.hit?'缓存命中':'未命中缓存';
  case 'store.fts5_bm25':return join(i.required||i.ranking_expression,counted(o.results,'候选'));
  case 'store.hydrate_candidates':return counted(o.candidates,'段原文')??counted(i.ids,'候选')??'';
  case 'store.attach_figures':return typeof o.count==='number'?o.count+' 张图':typeof i.count==='number'?i.count+' 条候选':'';
  case 'retrieval.recall':return join(counted(o.candidates,'候选'),i.expression);
  case 'retrieval.protected_candidates':return counted(o.ids,'保护候选')??'';
  case 'retrieval.build_pool':return join(counted(o.pool_ids,'入池'),counted(o.evidence_ids,'证据'));
  case 'retrieval.decision_round':return join(counted(i.pool_ids,'候选'),counted(o.scores,'评分'),counted(i.evidence_ids,'证据'));
  case 'model.plan_batches':return join(i.model,counted(o.batches,'批次'),counted(i.candidate_ids,'候选'));
  case 'model.decision_batch':return join(counted(i.candidate_ids,'候选'),counted(o.scores,'评分'),i.request?.model);
  case 'model.http_attempt':return join(i.attempt!==undefined&&'第 '+i.attempt+' 次',o.http_status!==undefined&&'HTTP '+o.http_status,i.endpoint);
  case 'model.read_response_body':return join(i.http_status!==undefined&&'HTTP '+i.http_status,counted(o.response?.answers,'答案'));
  case 'model.validate_scores':return join(counted(i.candidate_ids,'待校验候选'),counted(o.scores,'有效评分'));
  case 'model.encode_request':return join(i.protocol,counted(o.questions,'问题'));
  case 'model.normalize_response':return join(i.protocol,counted(o.answers,'答案'));
  case 'model.retry_backoff':return i.delay_secs===undefined?'':i.delay_secs+' 秒';
  case 'model.protocol_fallback':return join(o.from&&o.to&&o.from+' → '+o.to);
  case 'model.split_batch':return join(counted(o.left,'左批候选'),counted(o.right,'右批候选'));
  case 'retrieval.rank_scored':return join(counted(o.ranked,'排名'),o.ranked?.[0]&&'首位 '+id(o.ranked[0].id)+' '+numberLabel(o.ranked[0].score));
  case 'retrieval.select_seeds':return counted(o.seeds,'种子')??'';
  case 'expansion.calculate':return join(counted(i.seed_ids,'种子'),counted(o.selected,'扩展词'));
  case 'expansion.split_seed':return join(id(i.candidate_id),counted(o.sentences,'句'));
  case 'expansion.document_frequency':return counted(i.vocabulary,'词项')??'';
  case 'expansion.score_seed_terms':return join(id(i.candidate_id),counted(o.terms,'计算词项'));
  case 'expansion.ranked_terms':return counted(o.terms,'排序词项')??'';
  case 'expansion.rank_terms':return join(counted(o.selected,'入选词'),o.selected?.map((r:{term:string})=>r.term).join('、'));
  case 'retrieval.interleave':return counted(o.ids,'去重后候选')??'';
  case 'retrieval.interleave_candidate':return join(id(o.id),o.accepted===undefined?'':o.accepted?'已纳入':'未纳入');
  case 'retrieval.finalize':return counted(o.results,'保留候选')??'';
  case 'sag.resolve_sources':return counted(o.sources,'源范围')??'';
  case 'search.group_source_ranges':return counted(o.groups,'原文分组')??'';
  case 'search.read_source':case 'search.verify_source':case 'search.merge_source_ranges':case 'search.source_excerpt':return i.path?.split('/').at(-1)??'';
  case 'mcp.tool_status':return String(o.status??'');
  default:return typeof o.error==='string'?o.error:join(i.path,i.query);
 }
}

export interface ExecutionDatum {label:string;value:string;score?:number;keys?:string[];summaryOnly?:boolean;contributed?:boolean}
const formatValue=(v:unknown):string=>{
 if(v===undefined||v===null)return '—';
 if(Array.isArray(v))return v.every(x=>typeof x==='number'||typeof x==='string')?v.map(String).join('、'):v.length+' 项';
 if(typeof v==='object')return Object.keys(v).length+' 个字段';
 return String(v);
};
export function executionData(action:TraceAction):ExecutionDatum[]{
 const i=action.input??{},o=action.output??{};
 if((action.name==='store.phrase_frequencies'||action.name==='expansion.document_frequency')&&o.counts&&typeof o.counts==='object'){
  const requested=Array.isArray(i.missing)?i.missing.filter((term:unknown)=>typeof term==='string'):Array.isArray(i.vocabulary)?i.vocabulary.filter((term:unknown)=>typeof term==='string'):[];
  const terms=[...new Set<string>([...requested,...Object.keys(o.counts)])];
  return terms.filter(term=>Object.hasOwn(o.counts,term)).map(term=>({label:term,value:String(o.counts[term])+' 段',keys:['t:'+term]}));
 }
 if(action.name==='expansion.split_seed'&&Array.isArray(o.sentences)){
  return o.sentences.filter(sentence=>Array.isArray(sentence)&&typeof sentence[0]==='string'&&Array.isArray(sentence[1])).map((sentence,index)=>({label:'原文句子 '+(index+1),value:sentence[0],keys:[...new Set<string>(sentence[1].filter((word:unknown)=>typeof word==='string').map((word:string)=>'t:'+word))]}));
 }
 if(action.name==='expansion.score_seed_terms'&&Array.isArray(o.terms))return o.terms.map(term=>({label:'「'+term.term+'」',value:typeof term.score==='number'?numberLabel(term.score):term.excluded==='query_word'?'原问题已有词':term.excluded==='not_indexed'?'索引中未命中':String(term.excluded??''),score:term.score,keys:['t:'+term.term],contributed:term.replaces_previous===true}));
 if(['expansion.ranked_terms','expansion.rank_terms','expansion.calculate'].includes(action.name)){
  const terms=o.selected??o.terms;
  if(Array.isArray(terms))return terms.map((term,index)=>({label:'「'+term.term+'」',value:'第'+(index+1)+'名 · '+numberLabel(term.score),score:term.score,keys:['t:'+term.term]}));
 }
 if(action.name==='store.scope_statistics_load'||action.name==='retrieval.scope_statistics'){
  const fields:[string,unknown][]=[['范围段落',o.chunks],['词元总数',o.tokens],['平均词元数',o.avgdl]];
  return fields.filter(([,value])=>typeof value==='number').map(([label,value])=>({label,value:String(value)}));
 }
 if(action.name==='store.scoped_rank'&&Array.isArray(o.terms))return o.terms.map(term=>({label:String(term.phrase),value:'DF '+term.df+' · IDF '+numberLabel(term.idf),keys:['t:'+term.phrase]}));
 if(action.name==='retrieval.rank_statistics'){
  const terms=[...(Array.isArray(i.query_terms)?i.query_terms:[]),...(Array.isArray(i.expansion_terms)?i.expansion_terms.map(term=>term.term):[])];
  return terms.map(term=>({label:String(term),value:'',keys:['t:'+term]}));
 }
 if(action.name==='store.fts5_bm25'&&Array.isArray(o.results)){
  const terms=phrases(i.ranking_expression??'');
  return o.results.map(row=>({label:String(row.title??'#'+row.id),value:'第 '+row.rank+' 名 · BM25 '+numberLabel(row.detail?.bm25),keys:['c:'+row.id,...(row.detail?.phrases??[]).filter((phrase:any)=>phrase.weighted_tf>0&&terms[phrase.phrase_index]!==undefined).map((phrase:any)=>'t:'+terms[phrase.phrase_index])]}));
 }
 if(action.name==='store.candidate_query'&&Array.isArray(o.ids))return o.ids.map((id:number,index:number)=>({label:'#'+id,value:typeof o.scores?.[index]==='number'?'BM25 '+numberLabel(o.scores[index]):'',keys:['c:'+id]}));
 if(action.name==='search.resolve_scope'&&Array.isArray(o.scope))return o.scope.filter((path:unknown)=>typeof path==='string').map((path:string)=>({label:path.split('/').at(-1)??path,value:path}));
 const scores=o.scores??o.ranked;
 if(Array.isArray(scores)&&scores.length)return scores.map(r=>({label:'#'+r.id,value:numberLabel(r.score),score:r.score,keys:['c:'+r.id]}));
 const answers=o.response?.answers??o.answers;
 if(answers&&typeof answers==='object'&&!Array.isArray(answers))return Object.entries(answers).map(([key,v]:[string,any])=>({label:key.replace('candidate_','#'),value:typeof v?.noul==='number'?numberLabel(v.noul):formatValue(v),score:v?.noul,keys:key.startsWith('candidate_')?['c:'+key.slice(10)]:undefined}));
 if(Array.isArray(o.batches))return o.batches.map((b:unknown,n:number)=>({label:'批次 '+(n+1),value:formatValue(b),keys:Array.isArray(b)?b.filter(x=>typeof x==='number').map(x=>'c:'+x):undefined}));
 if(action.name==='model.http_attempt'||action.name==='model.encode_request'){
  const questions=i.payload?.questions??o.questions;
  const names=Array.isArray(questions)?questions.map(q=>q.name).filter((x:unknown)=>typeof x==='string'):questions&&typeof questions==='object'?Object.keys(questions):[];
  if(names.length)return names.map((name:string)=>({label:name.replace('candidate_','#'),value:o.http_status!==undefined?'HTTP '+o.http_status:'',keys:name.startsWith('candidate_')?['c:'+name.slice(10)]:undefined}));
  return [{label:'HTTP',value:o.http_status!==undefined?String(o.http_status):statusLabelForAction(action),summaryOnly:true}];
 }
 const ids=o.pool_ids??o.ids??i.candidate_ids??i.pool_ids;
 if(Array.isArray(ids)&&ids.length)return ids.map(v=>({label:typeof v==='number'?'#'+v:formatValue(v),value:'',keys:typeof v==='number'?['c:'+v]:undefined}));
 const rows=o.results??o.candidates??o.seeds??o.selected??o.terms;
 if(Array.isArray(rows)&&rows.length)return rows.map((r:any)=>({label:typeof r==='string'?r:r?.id!=null?'#'+r.id:r?.term??formatValue(r),value:typeof r?.score==='number'?numberLabel(r.score):typeof r?.detail?.bm25==='number'?numberLabel(r.detail.bm25):'',score:r?.score,keys:r?.id!=null?['c:'+r.id]:r?.term?['t:'+r.term]:typeof r==='string'?['t:'+r]:undefined}));
 return [{label:statusLabelForAction(action),value:executionSummary(action),summaryOnly:true}];
}
const statusLabelForAction=(a:TraceAction)=>({ok:'成功',error:'失败',aborted:'中止',running:'运行中',event:'事件'}[a.status]??a.status);
export function executionFacts(action:TraceAction):{label:string;value:string}[]{
 const i=action.input??{},o=action.output??{};
 const facts:{label:string;value:string}[]=[];
 const field=(label:string,value:unknown)=>{if(value!==undefined&&value!==null)facts.push({label,value:formatValue(value)})};
 switch(action.name){
  case 'model.plan_batches':field('模型',i.model);field('实际查询',i.query);field('候选 ID',i.candidate_ids);field('已有证据',i.evidence_ids);field('批次数',count(o.batches));break;
  case 'model.decision_batch':field('模型',i.request?.model);field('实际候选',i.candidate_ids);field('实际问题数',count(i.request?.questions));field('已返回评分',count(o.scores));break;
  case 'model.http_attempt':field('服务端地址',i.endpoint);field('模型',i.payload?.model);field('实际问题数',count(i.payload?.questions));field('请求次数',i.attempt);field('HTTP 状态',o.http_status);field('超时（秒）',i.timeout_secs);field('响应阶段',o.phase);break;
  case 'model.read_response_body':field('HTTP 状态',i.http_status);field('响应模型',o.response?.model);field('实际答案数',count(o.response?.answers));break;
  case 'model.validate_scores':field('待校验候选',i.candidate_ids);field('有效评分数',count(o.scores));break;
  default:
   for(const [key,value] of Object.entries(i))if(!['sql','reader','index_version','cache','schema_version'].includes(key)&&(typeof value!=='object'||Array.isArray(value)))field(key,value);
   for(const [key,value] of Object.entries(o))if((typeof value!=='object'||Array.isArray(value))&&key!=='error')field(key,value);
 }
 field('错误',o.error);
 return facts;
}

// The actual captured values follow this plain-language explanation in the
// stage card. These descriptions explain the operation, not model reasoning.
const stepPurposes:Record<string,string>={
 'search.resolve_scope':'确定本次检索可以在哪些资料中寻找答案。',
 'retrieval.repair_query':'检查问题里是否有需要修正的词，避免因词语错误找不到相关资料。',
 'tokenizer.search_terms':'保留能用于全文检索的关键词，去掉重复或不适合检索的词。',
 'retrieval.scope_statistics':'统计检索范围内的段落长度和词项，用于后续计算匹配程度。',
 'retrieval.resolve_terms':'确定本轮用于查找资料的原问题词和扩展词。',
 'retrieval.rank_statistics':'准备计算段落关键词匹配程度所需的统计量。',
 'store.phrase_frequencies':'统计关键词出现在多少段原文中。较少见的词通常更能区分相关段落。',
 'store.scoped_rank':'结合词的常见程度和段落长度，得到本次 BM25 排序所需的权重。',
 'retrieval.recall':'从索引中取回符合本轮检索条件的候选段落。',
 'store.candidate_query':'根据本轮关键词筛选可能包含相关内容的段落。',
 'store.fts5_bm25':'用关键词匹配程度排序，取回本次得分靠前的候选。',
 'store.hydrate_candidates':'把索引返回的候选 ID 对应到真实段落和标题，供模型阅读。',
 'retrieval.protected_candidates':'保留首轮召回的候选，使后续扩展新增的段落不会把它们直接挤掉。',
 'retrieval.build_pool':'把本轮新增原文和历史保留候选合在一起，组成下一次模型判断的输入。',
 'retrieval.decision_round':'判断每个候选能否提供回答问题所必需的事实。',
 'model.plan_batches':'将要判断的候选分组，准备把原问题、候选原文及已有证据交给模型。',
 'model.decision_batch':'模型阅读实际候选，返回每个候选提供必要事实的概率。',
 'model.validate_scores':'确认模型返回的评分与候选一一对应，取得可用于后续排序的有效分数。',
 'retrieval.rank_scored':'按模型证据概率从高到低排序。分数靠前的原文优先参与后续筛选。',
 'retrieval.select_seeds':'选择高分且还没有用于扩展的候选，在其中寻找新检索词。',
 'expansion.calculate':'分析种子段落中的新词，为下一轮检索寻找线索。',
 'expansion.split_seed':'拆开种子段落的句子和词语，以便从原文提取扩展线索。',
 'expansion.document_frequency':'计算候选扩展词在资料中的常见程度，帮助衡量词语的区分能力。',
 'expansion.score_seed_terms':'综合新词的频率、上下文和种子评分，计算其扩展优先级。',
 'expansion.ranked_terms':'将真实计算出的扩展词按优先级排序。',
 'expansion.rank_terms':'按实际配置限制选择优先级靠前的新词。',
 'retrieval.interleave':'合并不同扩展词的召回结果，去掉重复候选。',
 'retrieval.finalize':'按最终排序和数量限制保留准备返回的证据。',
 'sag.resolve_sources':'找到每个保留候选在原始文件里的范围。',
 'search.group_source_ranges':'将属于同一文件的候选范围归到一起。',
 'search.read_source':'从实际源文件中读取候选对应的原文。',
 'search.merge_source_ranges':'合并重叠的段落范围，避免返回重复内容。',
 'search.source_excerpt':'生成实际交给调用方的原文片段。',
 'store.attach_figures':'关联候选原文中实际存在的图片。',
};
export function executionPurpose(action:TraceAction):string|undefined{return stepPurposes[action.name]}

const flowLabels:Record<string,string>={
 'search.resolve_scope':'确定检索范围',
 'model.plan_batches':'准备模型输入',
 'model.decision_batch':'模型评估证据',
 'model.validate_scores':'确认有效评分',
 'retrieval.rank_scored':'按证据评分排序',
 'retrieval.scope_statistics':'确定统计范围',
 'store.scope_statistics_load':'读取段落与词元统计',
 'retrieval.rank_statistics':'准备 BM25 统计',
 'store.fts5_bm25':'BM25 排序',
 'store.candidate_query':'候选匹配查询',
 'store.scoped_rank':'计算词项权重（IDF）',
 'store.phrase_frequencies':'统计文档频次（DF）',
 'expansion.split_seed':'原文分句与分词',
 'expansion.document_frequency':'统计候选词文档频次',
 'expansion.score_seed_terms':'计算扩展词评分',
 'expansion.ranked_terms':'候选词排序',
 'expansion.rank_terms':'选取扩展词',
 'expansion.calculate':'返回入选扩展词',
 'store.hydrate_candidates':'读取候选原文',
};
export function flowActionLabel(action:TraceAction):string{return flowLabels[action.name]??actionLabel(action)}
