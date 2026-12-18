<script lang="ts">
 import type {GlossaryTerm} from '../lib/mcp-trace-glossary';
 import {terms} from '../lib/mcp-trace-glossary';
 export let term:GlossaryTerm;
 export let label:string|undefined=undefined;
 export let onExplain:(term:GlossaryTerm)=>void;
</script>
<button type="button" class="trace-term" title={'了解 '+terms[term].title} aria-label={'解释 '+(term==='EXPANSION'?'扩展词':term)} on:click|stopPropagation={()=>onExplain(term)}>{label??term}</button>
<style>
 .trace-term{display:inline;min-height:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:inherit;text-decoration:underline dotted;text-underline-offset:3px;cursor:help;white-space:inherit}
 .trace-term:hover,.trace-term:focus-visible{color:var(--color-ink);text-decoration:underline;outline-offset:3px}
</style>
