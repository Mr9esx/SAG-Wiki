import {actionColor,actionLabel,numberLabel,phrases,requestModeLabel,statusLabel,type TraceAction,type TracePayload} from './mcp-trace';

export interface TraceFact {label:string;value:string}
export interface TraceNode {
 key:string;
 title:string;
 label:string;
 metric?:string;
 id?:number;
 term?:string;
 facts:TraceFact[];
 content?:string;
 next?:string;
 relatedKeys?:string[];
 actionId?:string;
 expansionSource?:{title:string;candidateId:number;sentence?:string;queryTerms:string[]};
}
export interface GraphStage {
 action:TraceAction;
 label:string;
 title:string;
 purpose:string;
 summary:string;
 facts:TraceFact[];
 nodes:TraceNode[];
 kind:string;
}
export interface GraphLink {fromStage:string;fromKey:string;toStage:string;toKey:string;carried?:boolean}
export interface TraceGraph {stages:GraphStage[];links:GraphLink[]}
const list=(value:unknown):TracePayload[]=>Array.isArray(value)?value:[];
const idList=(value:unknown):number[]=>Array.isArray(value)?value.filter(x=>typeof x==='number'):[];
const has=(values:unknown,id:number)=>idList(values).includes(id);
const idText=(values:unknown)=>idList(values).map(id=>'#'+id).join(' · ')||'无';
const fact=(label:string,value:unknown):TraceFact=>({label,value:String(value??'—')});
const basename=(path:unknown)=>typeof path==='string'?path.split('/').pop()??path:'';
const shorten=(text:string,max=15)=>text.length>max?text.slice(0,max-1)+'…':text;
const scoreLabel=(score:unknown)=>typeof score==='number'?Math.abs(score)<.001&&score!==0?score.toExponential(2):score.toFixed(3):undefined;
const termText=(expression:unknown)=>typeof expression==='string'?phrases(expression)[0]??expression:'';
const endSequence=(action:TraceAction)=>action.raw.at(-1)?.kind==='end'?action.raw.at(-1)!.sequence:Infinity;
const within=(action:TraceAction,parent:TraceAction)=>action.sequence>parent.sequence&&action.sequence<endSequence(parent);
const known=(action:TraceAction|undefined)=>action?.status==='ok';
const completeFallback=(action:TraceAction)=>action.status==='running'?'仍在执行':action.status==='aborted'?'本动作已中止':action.status==='error'?'本动作执行失败':'';
function pageLabel(title:string,heading:string){
 const match=(heading+' '+title).match(/(?:PDF\s*)?第\s*(\d+)\s*页/);
 return match?'第'+match[1]+'页':shorten(title.replace(/\.(md|txt|pdf)$/i,''),10);
}
function lineLabel(row:TracePayload){return row.start_line!=null?row.start_line+'–'+(row.end_line??row.start_line)+' 行':undefined}
function excerpt(value:unknown){return typeof value==='string'&&value?shorten(value.replace(/\s+/g,' '),230):undefined}

export function graphStages(actions:TraceAction[]):TraceGraph {
 // Index only document identities and values already captured by this request.
 const candidates=new Map<number,TracePayload>();
 const links:GraphLink[]=[];
 const stages:GraphStage[]=[];
 function remember(row:TracePayload){
  if(typeof row.id!=='number')return;
  const saved=candidates.get(row.id)??{};
  const fields:TracePayload={...saved,...Object.fromEntries(Object.entries(row).filter(([,v])=>v!==undefined&&v!==null&&v!==''))};
  candidates.set(row.id,fields);
 }
 for(const a of actions){
  const o=a.output??{};
  if(a.name==='retrieval.recall')list(o.candidates).forEach(remember);
  else if(a.name==='store.hydrate_candidates')list(o.candidates).forEach(remember);
  else if(a.name==='store.fts5_bm25'||a.name==='retrieval.finalize'||a.name==='sag.cached_retrieval')list(o.results).forEach(remember);
  else if(a.name==='sag.resolve_sources')list(o.sources).forEach(remember);
 }
 const tool=actions.find(a=>a.name==='mcp.tool');
 const final=actions.find(a=>a.name==='retrieval.finalize');
 const returned=actions.find(a=>a.name==='search.execute')?.output?.result??tool?.output?.result?.structuredContent;
 const sourceGroups=actions.find(a=>a.name==='search.group_source_ranges');
 const after=(a:TraceAction,name:string,hop?:number)=>actions.find(x=>x.sequence>a.sequence&&x.name===name&&(hop===undefined||x.input?.hop===hop||x.output?.hop===hop));
 const hopAction=(name:string,hop:number)=>actions.find(x=>x.name===name&&(x.input?.hop===hop||x.output?.hop===hop));
 const nameFor=(id:number)=>{const c=candidates.get(id);return c?String(c.title||basename(c.path)||'#'+id):'#'+id};
 const shortFor=(id:number)=>{const c=candidates.get(id);return c?pageLabel(String(c.title||basename(c.path)||'#'+id),String(c.heading??'')):'#'+id};
 const formatIds=(ids:number[])=>ids.length?ids.map(id=>shortFor(id)+' #'+id).join('、'):'无';
 function node(row:TracePayload,metricLabel?:string,metric?:unknown):TraceNode {
  const id=Number(row.id),meta=candidates.get(id)??row;
  const title=nameFor(id),label=shortFor(id);
  const facts=[fact('候选 ID','#'+id)];
  if(meta.heading)facts.push(fact('章节',meta.heading));
  const lines=lineLabel(meta);if(lines)facts.push(fact('原文范围',lines));
  if(typeof metric==='number'&&metricLabel)facts.push(fact(metricLabel,numberLabel(metric)));
  return {key:'c:'+id,id,title,label,metric:scoreLabel(metric),facts,content:excerpt(meta.content)};
 }
 function finalState(id:number){
  if(!known(final))return undefined;
  const index=list(final?.output?.results).findIndex(r=>r.id===id);
  return index>=0?'最终保留 · 第 '+(index+1)+' 名':has(final?.input?.retained_ids,id)?'经最终截断未进入返回列表':undefined;
 }
 function modelNext(a:TraceAction,id:number,hop:number){
  const seeds=hopAction('retrieval.select_seeds',hop);
  const pool=hopAction('retrieval.build_pool',hop+1);
  if(pool&&pool.sequence>a.sequence&&Array.isArray(pool.output?.pool_ids)){
   const parts:string[]=[];
   if(list(seeds?.output?.seeds).some(r=>r.id===id))parts.push('选为扩展种子');
   if(has(pool.input?.protected,id))parts.push('H'+(hop+1)+' 保护候选');
   if(has(pool.output?.pool_ids,id))parts.push('进入 H'+(hop+1)+' 模型候选池');
   else parts.push('未进入 H'+(hop+1)+' 候选池');
   return parts.join(' · ');
  }
  const retained=finalState(id);
  const selectedInLastRound=list(seeds?.output?.seeds).some(r=>r.id===id);
  return retained?(selectedInLastRound?'已选为后续种子 · 本次已结束扩展 · ':'')+retained:(a.status==='aborted'?'本轮中止，未取得评分':undefined);
 }
 // Each required-term query is identified by the corresponding recorded
 // candidate-query and BM25 spans, using the enclosing recall's boundaries.
 function requiredQueries(recall:TraceAction){
  const interleave=actions.find(x=>x.name==='retrieval.interleave'&&within(x,recall));
  const queryActions=actions.filter(x=>x.name==='store.candidate_query'&&x.input?.required&&within(x,recall));
  const bmActions=actions.filter(x=>x.name==='store.fts5_bm25'&&x.input?.required&&within(x,recall));
  const declared=Array.isArray(interleave?.input?.required)?interleave!.input!.required:[];
  const requirements=[...new Set([...declared,...queryActions.map(x=>x.input?.required),...bmActions.map(x=>x.input?.required)])];
  return requirements.map(required=>{
   const bm=bmActions.find(x=>x.input?.required===required),query=queryActions.find(x=>x.input?.required===required);
   const index=declared.indexOf(required);
   const raw=index>=0&&Array.isArray(interleave?.input?.lists?.[index])?interleave!.input!.lists[index]:undefined;
   const bmRows=Array.isArray(bm?.output?.results)?bm!.output!.results:undefined;
   const ids=raw?raw.map((r:TracePayload)=>r.id):bmRows?bmRows.map((r:TracePayload)=>r.id):Array.isArray(query?.output?.ids)?query!.output!.ids:undefined;
   return {required,term:termText(required),action:bm??query,ids,matched:bm?.output?.matched_count,excluded:bm?.input?.excluded??query?.input?.excluded};
  });
 }
 const expansionRecalls=actions.filter(a=>a.name==='retrieval.recall'&&Number(a.input?.hop)>0);
 function expansionQueriesAfter(a:TraceAction){
  const recall=expansionRecalls.find(x=>x.sequence>a.sequence);
  return recall?requiredQueries(recall):[];
 }
 const add=(action:TraceAction,label:string,title:string,purpose:string,summary:string,facts:TraceFact[],nodes:TraceNode[]):GraphStage=>{
  const stage={action,label,title,purpose,summary:completeFallback(action)||summary,facts,nodes,kind:actionColor(action)};
  stages.push(stage);return stage;
 };
 for(const a of actions){
  const i=a.input??{},o=a.output??{};
  const hop=Number(i.hop??o.hop??0);
  switch(a.name){
   case 'mcp.tool':{
    const args=i.arguments??{},mode=requestModeLabel({id:'',status:a.status,bytes:0,tool:i.tool,arguments:args});
    const title=String(args.query??args.pattern??(basename(args.path)||mode));
    const next=after(a,'search.resolve_scope')??after(a,'read.load_lines')??after(a,'match.scan')??after(a,'folders.enumerate');
    const result=o.result?.structuredContent;
    const tokenizer=after(a,'retrieval.tokenize_query')??after(a,'search.fast_tokenize');
    const queryTerms=Array.isArray(tokenizer?.output?.terms)?tokenizer?.output?.terms:typeof tokenizer?.output?.expression==='string'?phrases(tokenizer.output.expression):[];
    const inputTitle=i.tool==='search'?'检索问题':i.tool==='read'?'读取范围':i.tool==='match'?'匹配条件':i.tool==='folders'?'目录范围':'检索输入';
    add(a,inputTitle,inputTitle,i.tool==='search'?'从用户提出的问题和指定资料范围开始。问题会被拆成可检索的词，资料范围决定在哪些文档里找答案。':'接收调用者指定的操作及资料范围，执行对应的文档读取或匹配流程。',mode,
     [fact('检索方式',mode),...(args.limit!=null?[fact('数量上限',args.limit)]:[]),...(Array.isArray(args.paths)?[fact('指定目录',args.paths.length+' 个')]:[]),...(Array.isArray(next?.output?.scope)?[fact('实际检索资料',next!.output!.scope.length+' 份')]:[]),...(result?.code?[fact('错误',result.code+' · '+(result.message??''))]:[])],
     [{key:'q',title,label:shorten(title,12),facts:[fact('输入内容',title)],relatedKeys:queryTerms.map((term:string)=>'t:'+term),next:next?'执行 '+actionLabel(next):undefined}]);
    break;
   }
   case 'retrieval.tokenize_query':case 'search.fast_tokenize':{
    const terms=Array.isArray(o.terms)?o.terms:typeof o.expression==='string'?phrases(o.expression):[];
    const bm=actions.find(x=>x.name==='store.fts5_bm25'&&!x.input?.required&&x.sequence>a.sequence);
    const scoped=after(a,'store.scoped_rank');
    const bmRows=Array.isArray(bm?.output?.results)?bm!.output!.results:undefined;
    const bmTerms=phrases(bm?.input?.ranking_expression??'');
    const nodes=terms.map((term:string)=>{
     const hitIds=bmRows?.filter((r:TracePayload)=>list(r.detail?.phrases).some(p=>p.weighted_tf>0&&bmTerms[p.phrase_index]===term)).map((r:TracePayload)=>r.id);
     const stats=list(scoped?.output?.terms).find(x=>x.phrase===term);
     return {key:'t:'+term,term,title:term,label:shorten(term,11),metric:hitIds?hitIds.length+' 段':undefined,facts:[...(stats?[fact('范围 DF',stats.df),fact('BM25 IDF',numberLabel(stats.idf))]:[]),...(hitIds?[fact('实际召回候选',formatIds(hitIds))]:[])],next:hitIds?'BM25 返回段落中命中 '+hitIds.length+' 条':bm?'进入实际 MATCH 查询':undefined};
    });
    add(a,'查询分词','查询词与匹配表达式','把完整问题拆成关键词，这样索引能快速找出包含其中任意关键词的段落，即使段落没有原样重复问题。',terms.length+' 个查询词',[fact('MATCH',o.expression??'—'),fact('保留词元',terms.length)],nodes);
    break;
   }
   case 'store.fts5_bm25':{
    if(i.required)break;
    const rows=list(o.results),terms=phrases(i.ranking_expression??'');
    const decision=after(a,'retrieval.decision_round',0),protection=after(a,'retrieval.protected_candidates',0);
    const nextGroup=sourceGroups&&sourceGroups.sequence>a.sequence?sourceGroups:undefined;
    const nodes=rows.map(r=>{
     const n=node(r,'BM25',r.detail?.bm25);
     const matches=list(r.detail?.phrases).filter(p=>p.weighted_tf>0).map(p=>terms[p.phrase_index]).filter(Boolean);
     n.facts.push(fact('召回名次',r.rank),fact('匹配词',matches.join('、')||'无'),fact('段落词元数',r.detail?.document_words));
     n.relatedKeys=matches.map(t=>'t:'+t);
     const upcoming=has(decision?.input?.pool_ids,r.id);
     const protectedId=has(protection?.output?.ids,r.id);
     n.next=[protectedId?'首轮保护':null,upcoming?'进入 H0 决策模型':has(nextGroup?.input?.candidate_ids,r.id)?'进入原文回读':null].filter(Boolean).join(' · ')||undefined;
     return n;
    });
    add(a,'BM25 召回','初始全文检索','先用 BM25 从资料中筛出可能相关的段落。它综合词的出现次数、稀有程度和段落长度，把更匹配的问题段落排到前面，为模型判断缩小范围。',rows.length+' 条召回',
     [fact('匹配段落',o.matched_count??'—'),fact('实际取回',rows.length),fact('排序方向','原生 BM25 从小到大'),fact('候选上限',i.limit),fact('范围文档',Array.isArray(i.document_ids)?i.document_ids.length:'全范围')],nodes);
    break;
   }
   case 'retrieval.recall':{
    if(hop===0){
     if(actions.some(x=>x.name==='store.fts5_bm25'&&!x.input?.required&&within(x,a)))break;
     const rows=list(o.candidates);
     const decision=after(a,'retrieval.decision_round',0);
     add(a,'初始召回','初始候选召回','先取得可能相关的原文段落，作为模型判断的输入。这些候选可能来自本次索引查询，也可能来自实际命中的缓存。',rows.length+' 条候选',[fact('返回候选',rows.length),fact('候选上限',i.limit)],rows.map(r=>({...node(r,'BM25',r.bm25),next:has(decision?.input?.pool_ids,r.id)?'进入 H0 决策模型':undefined})));
     break;
    }
    const queries=requiredQueries(a),interleave=actions.find(x=>x.name==='retrieval.interleave'&&within(x,a));
    const nodes=queries.map(q=>{
     const included=q.ids?.filter(id=>has(interleave?.output?.ids,id));
     return {key:'t:'+q.term,term:q.term,title:'必含词「'+q.term+'」',label:shorten(q.term,11),metric:q.ids===undefined?undefined:q.ids.length+' 条',actionId:q.action?.id,
      facts:[fact('实际查询',q.required),...(q.matched!=null?[fact('匹配段落',q.matched)]:[]),...(Array.isArray(q.excluded)?[fact('排除已见',q.excluded.length+' 条')]:[]),...(q.ids?[fact('返回候选',formatIds(q.ids))]:[])],
      relatedKeys:q.ids?.map(id=>'c:'+id),next:included?included.length?'进入去重结果：'+formatIds(included):q.ids?.length?'候选未进入去重结果':'未召回新候选':q.action?.status==='aborted'?'查询中止':undefined};
    });
    add(a,'扩展召回','H'+hop+' 逐词扩展检索','用上一轮发现的新词再查资料，每次要求包含指定扩展词，并排除已经看过的段落，以补充原问题关键词找不到的证据。',queries.length+' 个查询',[fact('实际词项查询',queries.length),fact('本轮新候选',Array.isArray(o.candidates)?o.candidates.length:'—'),fact('排除已见',idList(i.excluded).length+' 条')],nodes);
    break;
   }
   case 'retrieval.decision_round':{
    const scores=list(o.scores);
    const ranked=list(hopAction('retrieval.rank_scored',hop)?.output?.ranked);
    const scoringIds=idList(i.pool_ids);
    const nodes=scoringIds.map(id=>{
     const r=scores.find(s=>s.id===id),rank=ranked.findIndex(s=>s.id===id);
     const n=node({id},'必要证据概率',r?.score);
     if(rank>=0)n.facts.push(fact('模型重排名',rank+1));
     if(has(i.evidence_ids,id))n.facts.push(fact('已有证据上下文','是'));
     if(!r)n.facts.push(fact('评分状态',statusLabel(a.status)));
     n.next=modelNext(a,id,hop);
     return n;
    });
    if(!nodes.length)nodes.push(...scores.map(r=>node(r,'决策 Noul',r.score)));
    add(a,'H'+hop+' 模型','H'+hop+' 决策模型判断','决策模型对照原问题、候选原文和已有证据，判断这个段落本身是否提供回答所必需的事实。分数越高，模型越认为它值得保留。',''+scores.length+'/'+scoringIds.length+' 评分',
     [fact('输入候选',scoringIds.length),fact('上下文证据',idList(i.evidence_ids).length),fact('已返回评分',scores.length)],nodes);
    break;
   }
   case 'retrieval.select_seeds':{
    // A last-round seed selection is reported in the model/finalization
    // details when there is no subsequent actual expansion.
    const nextHop=hopAction('retrieval.hop',hop+1);
    if(!nextHop||nextHop.sequence<a.sequence)break;
    const rows=list(o.seeds);
    const activation=after(a,'expansion.rank_terms');
    const activationTerms=list(activation?.output?.selected);
    const seedScores=actions.filter(x=>x.name==='expansion.score_seed_terms'&&x.sequence>a.sequence&&(!activation||x.sequence<activation.sequence));
    const nodes=rows.map(r=>{
     const score=seedScores.find(x=>x.input?.candidate_id===r.id);
     const terms=list(score?.output?.terms);
     const contributed=activationTerms.filter(t=>terms.some(v=>v.term===t.term&&v.score===t.score&&v.replaces_previous===true));
     const n=node(r,'种子模型分数',r.score);
     if(score?.output?.weight!=null)n.facts.push(fact('实际种子权重',numberLabel(score.output.weight)));
     if(score)n.facts.push(fact('计算词项',terms.length));
     if(contributed.length)n.facts.push(fact('产生入选词',contributed.map(t=>t.term).join('、')));
     n.relatedKeys=contributed.map(t=>'t:'+t.term);
     n.next=score?(contributed.length?'提取出入选的扩展词：'+contributed.map(term=>'「'+term.term+'」').join('、'):'参与提词，本段未贡献最终入选词'):undefined;
     return n;
    });
    add(a,'种子原文','H'+hop+' 扩展种子选择','选择模型打分靠前的原文段落；后续会对这些文字分句、分词，提取下一轮检索的新关键词。',rows.length+' 个种子',
     [fact('种子上限',i.seed_k),fact('实际种子数',rows.length),fact('已扩展集合',idList(o.expanded).length+' 个')],nodes);
    break;
   }
   case 'expansion.rank_terms':{
    const rows=list(o.selected);
    const rankedTerm=actions.find(x=>x.name==='expansion.ranked_terms'&&within(x,a));
    const ranked=list(rankedTerm?.output?.terms);
    const queries=expansionQueriesAfter(a);
    const previousSelection=[...actions].reverse().find(x=>x.name==='retrieval.select_seeds'&&x.sequence<a.sequence);
    const seeds=actions.filter(x=>x.name==='expansion.score_seed_terms'&&x.sequence<a.sequence&&(!previousSelection||x.sequence>previousSelection.sequence));
    const nodes=rows.map((r,index)=>{
     const sources=seeds.flatMap(seed=>list(seed.output?.terms).filter(t=>t.term===r.term&&t.score===r.score&&t.replaces_previous===true).map(t=>({seed,t})));
     const q=queries.find(x=>x.term===r.term);
     const facts=[fact('入选名次',index+1),fact('扩展词评分',numberLabel(r.score))];
     let expansionSource:TraceNode['expansionSource'];
     for(const {seed,t} of sources){
      const candidateId=seed.input?.candidate_id;
      if(typeof candidateId!=='number')continue;
      const sentences=list(seed.output?.sentences).filter(sentence=>Array.isArray(sentence.words)&&sentence.words.includes(r.term));
      // Choose a captured sentence whose context is the same as the actual
      // term context. This is a recorded example, never a recalculated score.
      const sentence=sentences.find(sentence=>sentence.context===t.context)??sentences[0];
      expansionSource={title:nameFor(candidateId),candidateId,sentence:sentence?.sentence,queryTerms:Array.isArray(sentence?.query_terms)?sentence.query_terms:[]};
      facts.push(fact('原文出现次数（TF）',t.tf),fact('含该词段落数（DF）',t.df),fact('稀有度权重（IDF）',numberLabel(t.idf)),fact('同句问题词权重',numberLabel(t.context)),fact('种子权重',numberLabel(t.weight)));
     }
     return {key:'t:'+r.term,term:r.term,title:'扩展词「'+r.term+'」',label:'「'+r.term+'」',metric:scoreLabel(r.score),facts,expansionSource,next:q?q.ids===undefined?'已发起必含词检索':q.ids.length?'实际召回 '+formatIds(q.ids):'本词未召回新候选':undefined};
    });
    const hasRanked=Array.isArray(rankedTerm?.output?.terms),last=rows.at(-1),next=ranked[rows.length];
    const facts=[fact('扩展词上限',i.limit),...(hasRanked?[fact('评分后的候选词',ranked.length)]:[]),fact('实际入选',rows.length)];
    if(last&&next&&last.score===next.score)facts.push(fact('同分截断','「'+last.term+'」与「'+next.term+'」同分，按实际排名取前 '+rows.length+' 项'));
    add(a,'扩展词筛选','从种子原文选择新检索词','把种子原文拆成词，文字和数字都可能成为检索词。排除原问题已有的词及未入索引的词，再根据出现次数、稀有程度、与问题词同句的上下文和种子权重评分，选出下一轮要检索的词。',hasRanked?ranked.length+' 个候选词 → '+rows.length+' 个扩展词':rows.length+' 个扩展词',facts,nodes);
    break;
   }
   case 'retrieval.interleave':{
    const raw=Array.isArray(i.lists)?i.lists:[];
    const chosen=idList(o.ids);
    const pool=after(a,'retrieval.build_pool');
    const all=Array.from(new Set(raw.flatMap((rows:TracePayload[])=>rows.map(r=>r.id)))) as number[];
    const nodes=all.map(id=>{
     const origin=raw.flatMap((rows:TracePayload[],index:number)=>rows.filter(r=>r.id===id).map(r=>({term:termText(i.required?.[index]),bm25:r.bm25})));
     const n=node({id},'扩展 BM25',origin[0]?.bm25);
     n.facts.push(fact('实际来源词',origin.map(r=>r.term).join('、')||'—'));
     n.next=known(a)?chosen.includes(id)?has(pool?.output?.pool_ids,id)?'已去重 · 进入证据池':'已加入去重结果':'未进入去重结果':undefined;
     return n;
    });
    add(a,'交织去重','逐词召回交织去重','多个扩展词可能找回同一段原文。将各词检索结果交错合并，通过候选 ID 去重并保留限定数量，避免重复证据占用候选名额。',chosen.length+' 条新增',
     [fact('逐词列表',raw.length),fact('合并前记录',raw.reduce((n:number,l:TracePayload[])=>n+l.length,0)),fact('去重后候选',chosen.length),fact('候选上限',i.limit)],nodes);
    break;
   }
   case 'retrieval.build_pool':{
    if(hop===0)break;
    const rows=idList(o.pool_ids);
    const decision=after(a,'retrieval.decision_round',hop);
    const nodes=rows.map(id=>{
     const n=node({id});
     const sources=[has(i.protected,id)?'首轮保护':null,has(i.frontier,id)?'扩展种子':null,has(i.new_candidates,id)?'本轮新增':null,has(o.carried,id)?'沿用种子':null].filter(Boolean);
     n.metric=has(o.evidence_ids,id)?'证据上下文':'待判断';
     n.facts.push(fact('候选来源',sources.join(' · ')||'—'),fact('作为上下文证据',has(o.evidence_ids,id)?'是':'否'));
     n.next=has(decision?.input?.pool_ids,id)?'进入 H'+hop+' 模型候选池':undefined;
     return n;
    });
    add(a,'证据池','H'+hop+' 候选池与证据上下文','把首轮保留的原文、已经找到的相关证据和本轮的新段落组合起来。下一轮模型会带着已有证据重新判断候选，让新旧事实可以相互补充。',rows.length+' 条入池',
     [fact('保护候选',idList(i.protected).length),fact('新增候选',idList(i.new_candidates).length),fact('证据上下文',idList(o.evidence_ids).length)],nodes);
    break;
   }
   case 'retrieval.finalize':case 'sag.cached_retrieval':{
    const rows=list(o.results),retained=idList(i.retained_ids),isCache=a.name==='sag.cached_retrieval';
    const candidateIds=retained.length?retained:rows.map(r=>r.id);
    const nodes=candidateIds.map(id=>{
     const result=rows.find(r=>r.id===id),rank=rows.findIndex(r=>r.id===id);
     const lastRank=[...actions].reverse().find(x=>x.name==='retrieval.rank_scored'&&x.sequence<a.sequence);
     const previous=list(lastRank?.output?.ranked).find(r=>r.id===id);
     const n=node({id},'最终评分',result?.score??previous?.score);
     if(rank>=0){n.facts.push(fact('输出名次',rank+1));n.next=has(sourceGroups?.input?.candidate_ids,id)?'第 '+(rank+1)+' 名 · 进入原文回读':'第 '+(rank+1)+' 名 · 已保留';}
     else if(known(a))n.next='未进入最终保留结果';
     return n;
    });
    add(a,isCache?'缓存命中':'最终排序',isCache?'读取实际检索缓存':'最终候选排序与截断',isCache?'本请求实际命中检索缓存，直接取回已记录候选。':'根据最后一轮模型评分和用户请求的数量限制选出最终候选。保留的段落接下来会对应到实际文件和原文范围。',rows.length+' 条保留',
     [fact('实际保留',rows.length),...(i.top_k!=null?[fact('请求 top_k',i.top_k)]:[])],nodes);
    break;
   }
   case 'search.group_source_ranges':{
    const groups=list(o.groups),excerpts=actions.filter(x=>x.name==='search.source_excerpt'&&x.sequence>a.sequence&&x.status==='ok');
    const nodes=groups.map((r,k)=>{
     const sourceIds=idList(i.candidate_ids).filter(id=>{const c=candidates.get(id);return c?.path===r.path&&(c?.heading??'')===(r.heading??'')});
     const results=list(returned?.results).filter(x=>x.path===r.path&&(x.heading??'')===(r.heading??''));
     const read=excerpts.filter(x=>x.output?.result?.path===r.path&&(x.output?.result?.heading??'')===(r.heading??''));
     return {key:'s:'+k,title:basename(r.path),label:pageLabel(basename(r.path),String(r.heading??'')),metric:list(r.ranges).length+' 范围',
      facts:[fact('来源候选',formatIds(sourceIds)),fact('分组范围',JSON.stringify(r.ranges??[])),fact('已读取原文',read.length+' 段')],
      content:excerpt(results[0]?.content??read[0]?.output?.result?.content),next:Array.isArray(returned?.results)?results.length?'实际 MCP 返回 '+results.length+' 段原文':'未进入实际返回结果':undefined,
      relatedKeys:sourceIds.map(id=>'c:'+id)};
    });
    add(a,'回读原文','按文件及范围回读原文','将保留的候选对应回它们所在的文件，合并重复或重叠的原文范围，读出真正要交给调用方的原文片段。',groups.length+' 个来源',[fact('候选',idList(i.candidate_ids).length),fact('原文分组',groups.length),...(Array.isArray(returned?.results)?[fact('实际返回片段',returned.results.length)]:[])],nodes);
    break;
   }
   case 'read.load_lines':{
    const page=o.page;
    const nodes=page?[{key:'read:'+page.path,title:basename(page.path),label:pageLabel(basename(page.path),''),facts:[fact('实际行号',page.start_line+'–'+page.end_line),fact('文件总行数',page.total_lines)],content:excerpt(page.content),next:known(tool)?'通过 MCP 返回原文':undefined}]:[];
    add(a,'读取原文','按指定范围读取文件','读取请求中的文件路径及行号范围，并执行回传前权限校验。',page?'1 个文件':'等待读取',[fact('起始行',i.start_line),fact('请求行数',i.limit),...(page?[fact('实际结束行',page.end_line)]:[])],nodes);break;
   }
   case 'folders.enumerate':{
    const folders=list(o.result?.folders);
    add(a,'文件夹','枚举授权目录','读取当前 MCP 凭据实际允许访问的目录列表。',folders.length+' 个目录',[fact('返回目录',folders.length),fact('后续页面',o.result?.has_more?'有':'无')],folders.map(r=>({key:'folder:'+r.path,title:String(r.name),label:shorten(String(r.name)),facts:[fact('目录',r.path)],next:known(tool)?'通过 MCP 返回目录':undefined})));break;
   }
   case 'match.scan':{
    const matches=list(tool?.output?.result?.structuredContent?.results);
    add(a,'原文匹配','在授权范围内匹配原文','根据实际匹配请求对文档内容执行固定词或正则匹配。',(o.count??0)+' 条匹配',[fact('实际命中',o.count??'—')],matches.map((r,index)=>({key:'match:'+index,title:basename(r.path)||'匹配结果 '+(index+1),label:shorten(basename(r.path)||'命中 '+(index+1),12),facts:[fact('位置',r.line??r.start_line??'—')],content:excerpt(r.content??r.text),next:known(tool)?'MCP 返回匹配结果':undefined})));break;
   }
  }
 }
 // Draw only observable relationships. Candidate IDs and required terms are
 // matched against recorded outputs and inputs; no score or hit is simulated.
 for(let index=1;index<stages.length;index++){
  const left=stages[index-1],right=stages[index];
  for(const from of left.nodes)for(const to of right.nodes){
   if(from.key===to.key||from.relatedKeys?.includes(to.key)||to.relatedKeys?.includes(from.key)){
    links.push({fromStage:left.action.id,fromKey:from.key,toStage:right.action.id,toKey:to.key});
   }
  }
 }
 // Explicitly show protected candidates carried around the expansion steps.
 for(const pool of stages.filter(s=>s.action.name==='retrieval.build_pool')){
  const hop=Number(pool.action.input?.hop);
  const previous=stages.find(s=>s.action.name==='retrieval.decision_round'&&s.action.input?.hop===hop-1);
  if(!previous)continue;
  for(const n of previous.nodes){
   if(n.id!=null&&pool.nodes.some(x=>x.id===n.id)&&(has(pool.action.input?.protected,n.id)||has(pool.action.output?.carried,n.id))){
    links.push({fromStage:previous.action.id,fromKey:n.key,toStage:pool.action.id,toKey:n.key,carried:true});
   }
  }
 }
 return {stages,links};
}

export interface StageRelation {
 title:string;
 summary:string;
 examples:string[];
 direction:'incoming'|'outgoing';
}

// Explanations are tied to the recorded links. An absent link provides no
// evidence that a candidate passed to another stage.
export function stageRelations(graph:TraceGraph,stage:GraphStage):StageRelation[]{
 const relations:StageRelation[]=[];
 const stagesById=new Map(graph.stages.map(s=>[s.action.id,s]));
 const grouped=new Map<string,GraphLink[]>();
 for(const link of graph.links){
  if(link.fromStage!==stage.action.id&&link.toStage!==stage.action.id)continue;
  const key=link.fromStage+'|'+link.toStage+'|'+Boolean(link.carried);
  const group=grouped.get(key)??[];group.push(link);grouped.set(key,group);
 }
 const descriptions:Record<string,string>={
  'mcp.tool>retrieval.tokenize_query':'原问题产生检索关键词',
  'mcp.tool>search.fast_tokenize':'原问题产生检索关键词',
  'retrieval.tokenize_query>store.fts5_bm25':'这些关键词在候选原文中实际命中',
  'search.fast_tokenize>store.fts5_bm25':'这些关键词在候选原文中实际命中',
  'store.fts5_bm25>retrieval.decision_round':'初筛候选进入模型证据判断',
  'retrieval.recall>retrieval.decision_round':'实际召回的段落进入模型判断',
  'retrieval.decision_round>retrieval.select_seeds':'模型打分后实际选出的扩展种子',
  'retrieval.select_seeds>expansion.rank_terms':'对种子原文分句与分词，根据真实词频和上下文评分，选出下一轮检索词',
  'expansion.rank_terms>retrieval.recall':'每个入选词分别成为下一轮必须命中的检索条件',
  'retrieval.recall>retrieval.interleave':'逐词查回的段落进入合并去重',
  'retrieval.interleave>retrieval.build_pool':'合并后的新候选进入下一轮候选池',
  'retrieval.build_pool>retrieval.decision_round':'候选池里的这些原文交给模型判断',
  'retrieval.decision_round>retrieval.finalize':'模型判断结果进入最终排序筛选',
  'retrieval.finalize>search.group_source_ranges':'最终保留的段落对应到原文来源',
  'store.fts5_bm25>search.group_source_ranges':'快速检索的候选对应到原文来源',
  'sag.cached_retrieval>search.group_source_ranges':'缓存中的候选对应到原文来源',
 };
 for(const links of grouped.values()){
  const first=links[0],from=stagesById.get(first.fromStage),to=stagesById.get(first.toStage);
  if(!from||!to)continue;
  const direction=first.toStage===stage.action.id?'incoming':'outgoing';
  const fromCount=new Set(links.map(l=>l.fromKey)).size,toCount=new Set(links.map(l=>l.toKey)).size;
  const description=first.carried?'之前的保护候选或种子在后续轮次继续保留':descriptions[from.action.name+'>'+to.action.name]??'两个阶段记录了相同的候选或词项';
  const examples=[...new Set(links.map(link=>{
   const left=from.nodes.find(n=>n.key===link.fromKey),right=to.nodes.find(n=>n.key===link.toKey);
   if(!left||!right)return '';
   return left.label===right.label?left.label:left.label+' → '+right.label;
  }).filter(Boolean))].slice(0,3);
  relations.push({direction,title:direction==='incoming'?'来自 · '+from.label:'流向 · '+to.label,summary:description+'（'+fromCount+' 项 → '+toCount+' 项）',examples});
 }
 return relations.sort((a,b)=>a.direction===b.direction?0:a.direction==='incoming'?-1:1);
}
