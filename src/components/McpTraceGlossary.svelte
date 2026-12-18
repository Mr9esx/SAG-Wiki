<script lang="ts">
 import {Button} from 'bits-ui';
 import Modal from './ui/Modal.svelte';
 import {icon} from '../lib/icons';
 import {terms,type GlossaryTerm} from '../lib/mcp-trace-glossary';
 export let term:GlossaryTerm;
 export let onClose:()=>void;
 $:entry=terms[term];
</script>
<Modal label={entry.title} class="trace-term-dialog" overlayClass="trace-term-overlay" {onClose}>
 <div class="dialog-head"><h2>{entry.title}</h2><Button.Root class="icon-button" aria-label="关闭术语解释" onclick={onClose}>{@html icon('close')}</Button.Root></div>
 <div class="term-content"><p>{entry.intro}</p><h3>在 SAG Wiki 中</h3><p>{entry.example}</p>
  {#if 'source' in entry}<a href={entry.source} target="_blank" rel="noreferrer">查看 SQLite 官方说明</a>{/if}
 </div>
 <div class="term-footer"><Button.Root class="outline" onclick={onClose}>知道了</Button.Root></div>
</Modal>
<style>
 :global(.trace-term-overlay){z-index:100}
 :global(.dialog-panel.trace-term-dialog){width:min(460px,calc(100vw - 32px));max-height:85dvh}
 .term-content{padding:4px 22px 16px;font-size:14px;line-height:1.75;overflow:auto}.term-content p{margin:10px 0}.term-content h3{font-size:13px;font-weight:600;margin:16px 0 4px}.term-content a{color:var(--color-accent);font-size:12px;text-decoration:underline}
 .term-footer{display:flex;justify-content:flex-end;padding:12px 20px;border-top:1px solid var(--color-rule)}
</style>
