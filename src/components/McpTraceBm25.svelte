<script lang="ts">
 import TraceTerm from './TraceTerm.svelte';
 import type {GlossaryTerm} from '../lib/mcp-trace-glossary';
 import {numberLabel,phrases,type TraceAction,type TracePayload} from '../lib/mcp-trace';
 export let action:TraceAction;
 export let statistics:TraceAction|undefined=undefined;
 export let compact=false;
 export let onExplain:(term:GlossaryTerm)=>void;
 $:input=action.input??{};
 $:output=action.output??{};
 $:queryTerms=phrases(input.ranking_expression??'');
 $:scopeTerms=statistics?.output?.terms??[];
 const column=(i:number)=>['标题','层级','正文'][i]??String(i);
 function termName(index:number){return queryTerms[index]??String(index)}
</script>
<div class="bm25-detail" class:compact>
 <h4>实际 <TraceTerm term="FTS5" {onExplain}/> <TraceTerm term="MATCH" {onExplain}/> 查询</h4>
 <code class="query-expression">{input.expression??'—'}</code>
 <dl><dt>范围文档数</dt><dd>{input.document_ids?.length??'全部'}</dd><dt>匹配段落数</dt><dd>{output.matched_count??'—'}</dd><dt>取回段落数</dt><dd>{output.results?.length??0}</dd><dt>候选上限</dt><dd>{input.limit??'—'}</dd><dt>平均词元数</dt><dd>{numberLabel(input.rank_statistics?.[0]??statistics?.output?.average_words)}</dd></dl>
 {#if queryTerms.length&&(input.rank_statistics?.length||scopeTerms.length)}
  <h4>实际词项统计</h4>
  <div class="table-wrap"><table><thead><tr><th>查询词</th>{#if scopeTerms.length}<th><TraceTerm term="DF" {onExplain}/></th>{/if}<th><TraceTerm term="IDF" {onExplain}/></th></tr></thead><tbody>
   {#each queryTerms as word,index}{@const stat=scopeTerms.find((item:TracePayload)=>item.phrase===word)}<tr><td>{word}</td>{#if scopeTerms.length}<td>{stat?.df??'—'}</td>{/if}<td>{numberLabel(input.rank_statistics?.[index+1]??stat?.idf)}</td></tr>{/each}
  </tbody></table></div>
 {/if}
 <h4><TraceTerm term="BM25" {onExplain}/> 排名与逐词贡献</h4>
 <p class="score-hint">原生评分越小，匹配越靠前。</p>
 {#each output.results??[] as row}
  <div class="candidate">
   <div class="candidate-heading"><span>第 {row.rank??'—'} 名 · #{row.id}</span><strong>{numberLabel(row.detail?.bm25??row.bm25)}</strong></div>
   <p class="candidate-title">{row.title??'—'}</p>
   {#if row.detail}
    <dl><dt>段落词元数</dt><dd>{row.detail.document_words??'—'}</dd><dt>平均词元数</dt><dd>{numberLabel(row.detail.average_words)}</dd></dl>
    <div class="table-wrap"><table><thead><tr><th>词</th><th><TraceTerm term="IDF" {onExplain}/></th>{#if !compact}<th>标题 <TraceTerm term="TF" {onExplain}/></th><th>层级 <TraceTerm term="TF" {onExplain}/></th><th>正文 <TraceTerm term="TF" {onExplain}/></th>{/if}<th>加权 <TraceTerm term="TF" {onExplain}/></th><th>贡献</th></tr></thead><tbody>
     {#each row.detail.phrases??[] as phrase}<tr class:unmatched={phrase.weighted_tf===0}><td>{termName(phrase.phrase_index)}</td><td>{numberLabel(phrase.idf)}</td>{#if !compact}<td>{phrase.counts?.title??'—'}</td><td>{phrase.counts?.heading??'—'}</td><td>{phrase.counts?.body??'—'}</td>{/if}<td>{phrase.weighted_tf}</td><td>{numberLabel(phrase.contribution)}</td></tr>{/each}
    </tbody></table></div>
    {#if !compact&&row.detail.instances?.length}<details><summary>实际命中位置（{row.detail.instances.length} 处）</summary><div class="table-wrap"><table><thead><tr><th>词</th><th>字段</th><th>词元偏移</th></tr></thead><tbody>{#each row.detail.instances as instance}<tr><td>{termName(instance.phrase_index)}</td><td>{column(instance.column)}</td><td>{instance.offset}</td></tr>{/each}</tbody></table></div></details>{/if}
   {:else}<p class="score-hint">该记录未包含逐词评分明细。</p>{/if}
  </div>
 {:else}<p class="score-hint">没有返回候选段落。</p>{/each}
</div>
<style>
 .bm25-detail{font-size:12px;line-height:1.5}.bm25-detail h4{font-size:12px;margin:12px 0 7px;font-weight:600}.bm25-detail h4:first-child{margin-top:0}.query-expression{display:block;white-space:pre-wrap;overflow-wrap:anywhere;padding:7px 8px;border:1px solid var(--color-rule);border-radius:var(--radius-sm);background:var(--color-panel);font:11px/1.5 var(--font-mono);margin-bottom:9px}
 dl{display:grid;grid-template-columns:minmax(80px,1fr) minmax(0,1fr);gap:5px 8px;margin:7px 0;color:var(--color-secondary)}dd{margin:0;text-align:right;color:var(--color-ink);font-variant-numeric:tabular-nums}.table-wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:11px;white-space:nowrap;font-variant-numeric:tabular-nums}th,td{padding:6px 5px;text-align:left;border-bottom:1px solid var(--color-rule)}th{font-weight:500;color:var(--color-secondary);background:var(--color-panel)}.unmatched{color:var(--color-secondary)}
 .score-hint{color:var(--color-secondary);font-size:11px;margin:3px 0 8px}.candidate{border:1px solid var(--color-rule);border-radius:var(--radius-sm);padding:9px;margin:6px 0;background:var(--color-paper)}.candidate-heading{display:flex;justify-content:space-between;gap:8px;align-items:baseline;color:var(--color-secondary);font-size:11px}.candidate-heading strong{font:600 12px var(--font-mono);color:var(--color-ink)}.candidate-title{margin:5px 0 8px;overflow-wrap:anywhere;font-weight:550}.candidate details{margin-top:8px;color:var(--color-secondary)}.candidate summary{cursor:pointer}
 .compact .candidate{padding:7px}.compact th,.compact td{padding:4px 3px}
</style>
