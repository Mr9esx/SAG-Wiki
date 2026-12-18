<script lang="ts">
 import {Button} from 'bits-ui';
 import {icon} from '../lib/icons';
 import Modal from './ui/Modal.svelte';
 import TraceTerm from './TraceTerm.svelte';
 import McpTraceGlossary from './McpTraceGlossary.svelte';
 import McpTraceBm25 from './McpTraceBm25.svelte';
 import type {GlossaryTerm} from '../lib/mcp-trace-glossary';
 import {actionLabel,numberLabel,traceTime,ids,statusLabel,type TraceAction,type TracePayload} from '../lib/mcp-trace';
 export let action:TraceAction|undefined;
 export let requestId='';
 export let showHeading=true;
 export let statistics:TraceAction|undefined=undefined;
 let glossary:GlossaryTerm|undefined;
 const explain=(term:GlossaryTerm)=>glossary=term;
 let rawOpen=false;
 $:input=action?.input??{};
 $:output=action?.output??{};
 $:timing=action?[['请求 ID',requestId],['Span ID',action.span??'事件 '+action.sequence],['父 Span',action.parent??'—'],['开始偏移',traceTime(action.start)],['结束偏移',traceTime(action.end)],['实际耗时',traceTime(action.duration)],['状态',statusLabel(action.status)]]:[];
 const show=(value:unknown)=>JSON.stringify(value,null,2)??'—';
 const candidateName=(row:TracePayload)=>'#'+row.id+' · '+row.title;
</script>
{#if action}
 {#if showHeading}<div class="trace-detail-title">
  <div>
   <h3>{actionLabel(action)}</h3>
   <span class="trace-technical">{action.name}</span>
  </div>
  <span class="trace-status" class:failed={action.status==='error'||action.status==='aborted'} class:success={action.status==='ok'}>{statusLabel(action.status)}</span>
 </div>{/if}
 <section class="detail-section">
  <h4>真实执行</h4>
  <dl>{#each timing as [key,value]}<dt>{key}</dt><dd>{value}</dd>{/each}</dl>
  <Button.Root class="outline" onclick={()=>rawOpen=true}>{@html icon('codeBlock')}查看原始追踪事件</Button.Root>
 </section>
 {#if action.name==='store.fts5_bm25'}
  <section class="detail-section"><McpTraceBm25 {action} {statistics} onExplain={explain}/></section>
 {:else if action.name==='store.scoped_rank'}
  <section class="detail-section"><h4>实际统计量</h4><dl><dt>范围段落数</dt><dd>{input.chunks}</dd><dt>词元总数</dt><dd>{input.tokens}</dd><dt>平均词元数</dt><dd>{numberLabel(output.average_words)}</dd></dl>
   <div class="table-wrap"><table><thead><tr><th>词</th><th><TraceTerm term="DF" onExplain={explain}/></th><th><TraceTerm term="IDF" onExplain={explain}/></th></tr></thead><tbody>{#each output.terms??[] as t}<tr><td>{t.phrase}</td><td>{t.df}</td><td>{numberLabel(t.idf)}</td></tr>{/each}</tbody></table></div>
  </section>
 {:else if action.name==='retrieval.tokenize_query'||action.name==='tokenizer.search_terms'}
  <section class="detail-section"><h4>查询表达式</h4><pre>{output.expression??show(output.terms)}</pre></section>
 {:else if action.name==='tokenizer.jieba'}
  <section class="detail-section"><h4>实际分词</h4><dl><dt>原始文本</dt><dd>{input.text}</dd><dt>归一化</dt><dd>{input.normalized}</dd></dl><div class="table-wrap"><table><thead><tr><th>词</th><th>处理</th></tr></thead><tbody>{#each output.segments??[] as x}<tr><td>{x.word}</td><td>{x.reason}</td></tr>{/each}</tbody></table></div></section>
 {:else if action.name==='expansion.split_seed'}
  <section class="detail-section"><h4>种子原文分句与分词</h4><dl><dt>候选 ID</dt><dd>#{input.candidate_id}</dd><dt>种子模型分数</dt><dd>{numberLabel(input.score)}</dd></dl>{#each output.sentences??[] as sentence,index}<div class="trace-record"><strong>原文句子 {index+1}</strong><p class="expansion-sentence">{sentence[0]}</p><div class="word-list">{#each sentence[1]??[] as word}<span>{word}</span>{/each}</div></div>{/each}</section>
 {:else if action.name==='expansion.document_frequency'}
  <section class="detail-section"><h4>实际候选词频次</h4><dl><dt>检索范围段落数</dt><dd>{output.total_chunks??'—'}</dd><dt>统计词项</dt><dd>{Object.keys(output.counts??{}).length}</dd></dl><div class="table-wrap"><table><thead><tr><th>词项</th><th><TraceTerm term="DF" onExplain={explain}/></th></tr></thead><tbody>{#each Object.entries(output.counts??{}) as [term,df]}<tr><td>{term}</td><td>{df}</td></tr>{/each}</tbody></table></div></section>
 {:else if action.name==='expansion.score_seed_terms'}
  <section class="detail-section"><h4>种子与分数</h4><dl><dt>候选</dt><dd>#{input.candidate_id}</dd><dt>模型分数</dt><dd>{numberLabel(input.candidate_score)}</dd><dt>权重</dt><dd>{numberLabel(output.weight)}</dd></dl>
   <h4>实际逐词激活</h4><div class="table-wrap"><table><thead><tr><th>词</th><th><TraceTerm term="TF" onExplain={explain}/></th><th><TraceTerm term="DF" onExplain={explain}/></th><th><TraceTerm term="IDF" onExplain={explain}/></th><th>连接值</th><th>分数</th></tr></thead><tbody>{#each output.terms??[] as x}<tr><td>{x.term}</td><td>{x.tf}</td><td>{x.df}</td><td>{numberLabel(x.idf)}</td><td>{numberLabel(x.context)}</td><td>{x.excluded??numberLabel(x.score)}</td></tr>{/each}</tbody></table></div>
   <h4>实际句子与问题词</h4>{#each output.sentences??[] as x}<div class="trace-record"><p class="expansion-sentence">{x.sentence||'空句'}</p><dl><dt>同句命中的问题词</dt><dd>{x.query_terms?.join('、')||'无'}</dd><dt>上下文权重</dt><dd>{numberLabel(x.context)}</dd></dl></div>{/each}
  </section>
 {:else if action.name==='expansion.rank_terms'||action.name==='expansion.ranked_terms'}
  <section class="detail-section"><h4><TraceTerm term="EXPANSION" label="扩展词" onExplain={explain}/>实际排名</h4><div class="table-wrap"><table><thead><tr><th>名次</th><th>词项</th><th>类型</th><th>分数</th></tr></thead><tbody>{#each output.selected??output.terms??[] as x,index}<tr><td>{index+1}</td><td>「{x.term}」</td><td>{x.kind==='word'?'词项':x.kind==='name_phrase'?'名称短语':x.kind}</td><td>{numberLabel(x.score)}</td></tr>{/each}</tbody></table></div></section>
 {:else if action.name==='retrieval.build_pool'}
  <section class="detail-section"><h4>候选与证据池</h4><dl><dt>保护</dt><dd>{ids(input.protected)}</dd><dt>种子</dt><dd>{ids(input.frontier)}</dd><dt>新候选</dt><dd>{ids(input.new_candidates)}</dd><dt>模型候选池</dt><dd>{ids(output.pool_ids)}</dd><dt>模型上下文</dt><dd>{ids(output.evidence_ids)}</dd></dl></section>
 {:else if ['retrieval.decision_round','model.decision_batch','model.validate_scores','retrieval.rank_scored'].includes(action.name)}
  <section class="detail-section"><h4>实际候选评分</h4><div class="table-wrap"><table><thead><tr><th>候选</th><th>分数</th></tr></thead><tbody>{#each output.scores??output.ranked??[] as x}<tr><td>#{x.id}</td><td>{numberLabel(x.score)}</td></tr>{/each}</tbody></table></div></section>
 {:else if ['retrieval.recall','retrieval.finalize','store.hydrate_candidates'].includes(action.name)}
  <section class="detail-section"><h4>候选原文</h4>{#each output.candidates??output.results??[] as c}<details class="trace-record"><summary>{candidateName(c)}</summary><dl><dt><TraceTerm term="BM25" onExplain={explain}/></dt><dd>{numberLabel(c.bm25)}</dd><dt>决策分数</dt><dd>{numberLabel(c.score)}</dd><dt>行号</dt><dd>{c.start_line}–{c.end_line}</dd></dl><pre>{c.content}</pre></details>{/each}</section>
 {/if}
 <section class="detail-section"><details class="raw-disclosure"><summary>原始输入</summary><pre>{show(input)}</pre></details><details class="raw-disclosure"><summary>原始输出</summary><pre>{show(output)}</pre></details></section>
 {#if glossary}<McpTraceGlossary term={glossary} onClose={()=>glossary=undefined}/>{/if}
 {#if rawOpen}<Modal label="原始追踪事件" class="trace-raw-dialog" onClose={()=>rawOpen=false}><div class="dialog-head"><h2>原始追踪事件</h2><span class="trace-technical">{action.name}</span><Button.Root class="icon-button" aria-label="关闭" onclick={()=>rawOpen=false}>{@html icon('close')}</Button.Root></div><pre class="raw-json">{show(action.raw)}</pre></Modal>{/if}
{:else}<div class="detail-empty">选择一个动作查看执行详情</div>{/if}
<style>
 .trace-detail-title{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:15px 14px;border-bottom:1px solid var(--color-rule)}
 .trace-detail-title h3{font-size:15px;margin:0 0 5px;font-weight:600;overflow-wrap:anywhere}
 .trace-technical{font-size:11px;font-family:var(--font-mono);color:var(--color-secondary);overflow-wrap:anywhere}
 .trace-status{font-size:var(--text-small);color:var(--color-secondary);white-space:nowrap}.trace-status.success{color:var(--color-success)}.trace-status.failed{color:var(--color-danger)}
 .detail-section{margin:0 14px;padding:14px 0;border-bottom:1px solid var(--color-rule)}
 .detail-section h4{margin:0 0 10px;font-size:13px;font-weight:600}.detail-section h4:not(:first-child){margin-top:14px}
 dl{display:grid;grid-template-columns:minmax(80px,1fr) minmax(0,1.2fr);gap:7px 10px;font-size:12px;margin:0 0 12px}
 dt{color:var(--color-secondary)}dd{margin:0;text-align:right;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;max-height:300px;overflow:auto;margin:8px 0 12px;padding:9px 10px;border:1px solid var(--color-rule);background:var(--color-panel);border-radius:var(--radius-sm);font:11px/1.65 var(--font-mono)}
 .trace-record{border:1px solid var(--color-rule);border-radius:var(--radius-sm);margin:6px 0;padding:9px 10px;background:var(--color-paper)}
 .expansion-sentence{margin:6px 0 8px;font-size:12px;line-height:1.6;overflow-wrap:anywhere}.word-list{display:flex;flex-wrap:wrap;gap:4px}.word-list span{font-size:11px;padding:2px 5px;border:1px solid var(--color-rule);border-radius:4px;background:var(--color-panel)}
 .trace-record summary{cursor:pointer;font-size:12px;line-height:1.5;overflow-wrap:anywhere;color:var(--color-ink)}
 .trace-record[open] summary{margin-bottom:10px}
 .table-wrap{overflow-x:auto}
 table{width:100%;text-align:left;border-collapse:collapse;font-size:11px;font-variant-numeric:tabular-nums}
 th,td{padding:7px 5px;border-bottom:1px solid var(--color-rule);white-space:nowrap}
 th{font-weight:500;color:var(--color-secondary);background:var(--color-panel)}
 .detail-empty{color:var(--color-secondary);font-size:13px}
 .detail-empty{padding:25px;text-align:center}
 .raw-disclosure{margin:9px 0;font-size:12px}.raw-disclosure summary{cursor:pointer}
 :global(.dialog-panel.trace-raw-dialog){width:min(880px,calc(100vw - 40px));max-height:83vh;display:flex;flex-direction:column}
 .raw-json{max-height:70vh;overflow:auto;margin:0 18px 18px;flex:1}
</style>
