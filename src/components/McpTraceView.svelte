<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {Button,Tooltip} from 'bits-ui';
 import {icon} from '../lib/icons';
 import {fetchMcpTrace} from '../lib/web-connection';
 import {requestLabel,requestModeLabel,traceTime,statusLabel,actionLabel,category,actionColor,pairEvents,totalTime,categories,type TraceRequest,type TraceEvent,type TraceAction} from '../lib/mcp-trace';
 import Input from './ui/Input.svelte';
 import Select from './ui/Select.svelte';
 import McpTraceGraph from './McpTraceGraph.svelte';
 import {graphStages} from '../lib/mcp-trace-graph';
 import {executionGroups} from '../lib/mcp-trace-execution';
 import McpTraceDetails from './McpTraceDetails.svelte';
 export let theme='light';
 let requests:TraceRequest[]=[],actions:TraceAction[]=[];
 const initialParams=new URLSearchParams(location.search);
 let requestId=initialParams.get('request')??'';
 type TraceTab='graph'|'trace';
 let activeTab:TraceTab=initialParams.get('tab')==='trace'?'trace':'graph';
 const requestTabs=new Map<string,TraceTab>();
 if(requestId)requestTabs.set(requestId,activeTab);
 let drawerOpen=false,drawer:HTMLElement;
 let expandedKey='';
 let selected='',filter='all',query='',error='',loading=true,refreshing=false,autoRefresh=true,signature=0;
 let disposed=false,version=0,table:HTMLElement;
 let compactPane:'requests'|'content'='content';
 const abort=new AbortController();
 $:graph=graphStages(actions);
 $:groups=executionGroups(actions,graph.stages);
 $:visibleRequests=requests.filter(r=>[requestLabel(r),requestModeLabel(r),r.tool,r.id,r.arguments?.mode].some(v=>String(v??'').toLowerCase().includes(query.toLowerCase())));
 $:current=requests.find(r=>r.id===requestId);
 $:visibleActions=actions.filter(a=>filter==='all'||category(a.name)===filter);
 $:active=actions.find(a=>a.id===selected);
 $:drawerActions=activeTab==='graph'?groups.flatMap(group=>group.actions):visibleActions;
 $:drawerIndex=drawerActions.findIndex(a=>a.id===selected);
 $:elapsed=totalTime(actions);
 $:end=Math.max(elapsed,...actions.map(a=>a.end??a.start),1);
 $:completed=actions.filter(a=>a.duration!==undefined).length;
 $:batches=actions.filter(a=>a.name==='model.decision_batch').length;
 let timeFormat=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
 function labelTime(value?:string){return value?timeFormat.format(new Date(value)):'—'}
 async function loadRequest(id:string,change=false){
  if(change||id!==requestId){
   activeTab=requestTabs.get(id)??(requestId?'graph':activeTab);
   requestTabs.set(id,activeTab);
   requestId=id;selected='';expandedKey='';signature=0;actions=[];filter='all';compactPane='content';drawerOpen=false;
   if(table)table.scrollTop=0;
   updateLocation();
  }
  const generation=++version;
  try{
   const result=await fetchMcpTrace<TraceEvent>(id,abort.signal);
   if(disposed||generation!==version||requestId!==id)return;
   const next=result.at(-1)?.sequence??0;
   if(signature===next)return;
   signature=next;actions=pairEvents(result);
   if(!selected||!actions.some(a=>a.id===selected))selected=(actions.find(a=>a.name==='store.fts5_bm25')??actions.find(a=>a.name==='mcp.tool')??actions[0])?.id??'';
  }catch(err){if(!disposed)error=String(err);}
 }
 async function refresh(){
  if(refreshing||disposed)return;
  refreshing=true;error='';
  try{
   requests=await fetchMcpTrace<TraceRequest>(undefined,abort.signal);
   if(disposed)return;
   const chosen=requests.find(r=>r.id===requestId)??requests.find(r=>r.tool==='search'&&r.arguments?.mode==='deep'&&r.status==='ok'&&(r.duration_us??0)>1000000)??requests[0];
   if(chosen)await loadRequest(chosen.id,chosen.id!==requestId);
  }catch(err){if(!disposed)error=String(err);}
  finally{if(!disposed){loading=false;refreshing=false}}
 }
 async function selectAction(id:string,scroll=false){
  selected=id;
  const a=actions.find(item=>item.id===id);
  if(!scroll||!a)return;
  if(filter!=='all'&&category(a.name)!==filter)filter='all';
  await tick();
  if(disposed||selected!==id||!table)return;
  const row=table.querySelector<HTMLElement>('[data-action="'+id+'"]');
  if(!row)return;
  // Scroll the timeline viewport only. The workspace, graph and side panels
  // retain their positions even when the selected action is far down the list.
  const bounds=table.getBoundingClientRect(),target=row.getBoundingClientRect();
  const top=table.scrollTop+target.top-bounds.top-Math.max(0,(table.clientHeight-target.height)/2);
  table.scrollTo({top:Math.max(0,top),behavior:'smooth'});
 }
 function updateLocation(){
  const params=new URLSearchParams();
  if(requestId)params.set('request',requestId);
  if(activeTab==='trace')params.set('tab','trace');
  window.history.replaceState(null,'','/mcp-trace'+(params.size?'?'+params.toString():''));
 }
 async function changeTab(tab:TraceTab){
  if(activeTab===tab)return;
  activeTab=tab;if(requestId)requestTabs.set(requestId,tab);drawerOpen=false;compactPane='content';updateLocation();
  if(tab==='trace'&&selected)await selectAction(selected,true);
 }
 async function openDetails(id:string){
  if(activeTab==='graph'&&drawerOpen){
   const group=groups.find(item=>item.actions.some(action=>action.id===id));
   const isStage=graph.stages.some(stage=>stage.action.id===id);
   // The drawer can navigate between stages. Follow the actual selected
   // step so its visual node is present when the camera focuses it.
   if(group&&(expandedKey&&group.key!==expandedKey||!expandedKey&&!isStage))expandedKey=group.key;
  }
  await selectAction(id,activeTab==='trace');
  drawerOpen=true;
  await tick();
  drawer?.querySelector<HTMLElement>('[aria-label="关闭执行详情"]')?.focus({preventScroll:true});
 }
 function closeDetails(){drawerOpen=false}
 function drawerKeydown(event:KeyboardEvent){
  if(event.key!=='Escape'||event.defaultPrevented||document.querySelector('.trace-term-dialog'))return;
  if(drawerOpen){event.preventDefault();closeDetails()}
  else if(activeTab==='graph'&&expandedKey){event.preventDefault();expandGroup('')}
 }
 function expandGroup(key:string){
  if(key&&!groups.some(group=>group.key===key))return;
  expandedKey=key===expandedKey?'':key;
  drawerOpen=false;
  const group=groups.find(g=>g.key===expandedKey);
  if(group&&group.actions[0])void selectAction(group.actions[0].id,true);
 }
 function bar(a:TraceAction){
  const start=Math.max(0,Math.min(99,a.start/end*100));
  const length=a.status==='event'?0:Math.max(.2,Math.min(100-start,(a.duration??Math.max(0,end-a.start))/end*100));
  return 'left:'+start+'%;width:'+length+'%';
 }
 onMount(()=>{void refresh();const id=setInterval(()=>{if(autoRefresh)void refresh()},1800);return()=>{disposed=true;version++;clearInterval(id);abort.abort()}});
</script>
{#snippet detailDrawer()}
    {#if drawerOpen&&active}
     <div class="trace-drawer" role="dialog" aria-label="执行详情" bind:this={drawer}>
      <header class="drawer-header">
       <div class="drawer-heading">
        <div class="drawer-title"><h2>执行详情</h2><span class="drawer-status" class:success={active.status==='ok'} class:failed={active.status==='error'||active.status==='aborted'}>{statusLabel(active.status)}</span></div>
        <p>{actionLabel(active)}</p>
        <small>{active.name}</small>
       </div>
       <div class="drawer-actions">
        <div class="drawer-step" role="group" aria-label="切换执行动作">
         <Button.Root class="outline icon-button" aria-label="上一条动作" title="上一条动作" disabled={drawerIndex<=0} onclick={()=>void openDetails(drawerActions[drawerIndex-1].id)}>{@html icon('up')}</Button.Root>
         <Button.Root class="outline icon-button" aria-label="下一条动作" title="下一条动作" disabled={drawerIndex<0||drawerIndex>=drawerActions.length-1} onclick={()=>void openDetails(drawerActions[drawerIndex+1].id)}>{@html icon('down')}</Button.Root>
        </div>
        <Button.Root class="outline icon-button" aria-label="关闭执行详情" title="关闭执行详情" onclick={closeDetails}>{@html icon('close')}</Button.Root>
       </div>
      </header>
      <div class="drawer-body" aria-label="执行详情内容">{#key active.id}<McpTraceDetails action={active} {requestId} showHeading={false} statistics={groups.find(group=>group.actions.some(action=>action.id===active?.id))?.actions.find(action=>action.name==='store.scoped_rank')}/>{/key}</div>
     </div>
    {/if}
{/snippet}
<svelte:window on:keydown={drawerKeydown}/>
<section class="trace-workspace" aria-label="MCP 请求追踪">
 <header class="trace-toolbar folder-browser">
  <div class="page-heading">
   <div class="library-folder-heading">
    <div class="library-folder-title">
     <h1>MCP 请求追踪</h1>
     <div class="library-folder-actions trace-toolbar-controls">
      <div class="compact-switch" aria-label="追踪视图">
       {#each [{id:'requests',label:'请求'},{id:'content',label:'链路'}] as pane (pane.id)}
        <Button.Root class={'outline small '+(compactPane===pane.id?'trace-pane-active':'')} aria-pressed={compactPane===pane.id} onclick={()=>compactPane=pane.id as typeof compactPane}>{pane.label}</Button.Root>
       {/each}
      </div>
      <Button.Root class="outline" onclick={()=>autoRefresh=!autoRefresh} title={autoRefresh?'暂停自动刷新':'恢复自动刷新'}>{@html icon(autoRefresh?'pause':'play')}{autoRefresh?'自动刷新':'已暂停'}</Button.Root>
      <Button.Root class="icon-button" title="刷新" aria-label="刷新" disabled={refreshing} onclick={refresh}>{@html icon('refresh')}</Button.Root>
     </div>
    </div>
    <div class="library-folder-meta"><p class="folder-count">{requests.length} 条请求 · 服务端实时记录</p></div>
   </div>
  </div>
 </header>
 {#if error}<div class="trace-notice" role="alert">{error}<Button.Root class="outline" onclick={refresh}>重试</Button.Root></div>{/if}
 <div class="trace-panes">
  <aside class="trace-requests" class:compact-active={compactPane==='requests'} aria-label="请求列表">
   <div class="pane-heading"><span>请求记录</span><span class="muted">{visibleRequests.length}</span></div>
   <div class="search-box"><Input bind:value={query} placeholder="搜索请求" aria-label="搜索请求"/></div>
   <div class="request-scroll">
    <Tooltip.Provider delayDuration={200}>
     {#each visibleRequests as r (r.id)}
      <Tooltip.Root disableCloseOnTriggerClick>
       <Tooltip.Trigger type="button" class={'trace-request '+(r.id===requestId?'selected':'')} data-request-id={r.id} aria-current={r.id===requestId?'true':undefined} onclick={()=>void loadRequest(r.id,true)}>
        <span class="request-title">{requestLabel(r)}</span>
        <span class="request-meta"><span>{requestModeLabel(r)}</span><span>{traceTime(r.duration_us)}</span></span>
        <span class="request-meta"><span>{labelTime(r.started_at)}</span><span class:success={r.status==='ok'} class:failed={r.status==='error'||r.status==='aborted'}>{statusLabel(r.status)}</span></span>
       </Tooltip.Trigger>
       <Tooltip.Portal><Tooltip.Content class="trace-request-tip" side="right" sideOffset={8} collisionPadding={12}>{requestLabel(r)}</Tooltip.Content></Tooltip.Portal>
      </Tooltip.Root>
     {:else}<p class="empty-text">{loading?'正在读取请求…':'没有匹配的请求'}</p>{/each}
    </Tooltip.Provider>
   </div>
  </aside>
  <div class="trace-center" class:compact-active={compactPane==='content'}>
   {#if current}
    <div class="request-head"><div class="request-head-main"><div class="request-head-title"><h2 title={requestLabel(current)}>{requestLabel(current)}</h2><span class="request-mode">{requestModeLabel(current)}</span><span class="request-status" class:success={current.status==='ok'} class:failed={current.status==='error'}>{statusLabel(current.status)}</span></div><p class="request-id" title={requestId}>{requestId}</p></div>
     <div class="trace-tabs" role="tablist" aria-label="当前请求的展示方式">
      <Button.Root type="button" role="tab" class={'trace-tab '+(activeTab==='graph'?'active':'')} aria-selected={activeTab==='graph'} aria-controls="trace-graph-panel" onclick={()=>void changeTab('graph')}>图交互</Button.Root>
      <Button.Root type="button" role="tab" class={'trace-tab '+(activeTab==='trace'?'active':'')} aria-selected={activeTab==='trace'} aria-controls="trace-list-panel" onclick={()=>void changeTab('trace')}>Trace</Button.Root>
     </div>
    </div>
    <div class="metrics">
     <div><strong>{traceTime(elapsed)}</strong><span>总耗时</span></div>
     <div><strong>{completed}</strong><span>已完成动作</span></div>
     <div><strong>{batches}</strong><span>模型批次</span></div>
    </div>
    <div class="trace-panel" class:graph-workspace={activeTab==='graph'} role="tabpanel" id={activeTab==='graph'?'trace-graph-panel':'trace-list-panel'} aria-label={activeTab==='graph'?'图交互':'Trace'}>
    {#if activeTab==='graph'}
     {#key requestId}<McpTraceGraph {graph} {groups} {expandedKey} {selected} {theme} onExpand={expandGroup} onSelect={id=>void openDetails(id)} {drawerOpen} drawerContent={detailDrawer}/>{/key}
    {:else}
    <div class="timeline-heading"><h3>动作与耗时</h3><Select class="trace-filter" label="筛选动作" value={filter} items={categories} onValueChange={v=>filter=v}/></div>
    <div class="timeline">
     <div class="timeline-row timeline-axis"><span>动作</span><div class="ticks"><span>0</span><span>{traceTime(end/2)}</span><span>{traceTime(end)}</span></div><span>耗时</span></div>
     <div class="timeline-scroll" bind:this={table} aria-label="动作与耗时列表">
     {#each visibleActions as a (a.id)}
      <Button.Root class={'timeline-row timeline-action '+(a.id===selected?'selected':'')} data-action={a.id} aria-current={a.id===selected?'true':undefined} onclick={()=>void openDetails(a.id)}>
       <span class="action-label"><span>{actionLabel(a)}</span><small>{a.name} · {a.span?'#'+a.span:'事件 '+a.sequence}</small></span>
       <span class="timeline-track"><span class={'timeline-bar '+actionColor(a)+' '+a.status} style={bar(a)}></span></span>
       <span class="duration">{a.status==='event'?'事件':a.status==='running'?'运行中':traceTime(a.duration)}</span>
      </Button.Root>
     {:else}<p class="empty-text">尚无此类动作</p>{/each}
     </div>
    </div>
    <p class="timeline-note">并行及嵌套动作的耗时可能重叠。计时由服务端单调时钟记录。</p>
    {/if}
    {#if activeTab==='trace'}{@render detailDrawer()}{/if}
    </div>
   {:else}<div class="trace-empty">{@html icon('route')}<h2>等待 MCP 请求</h2><p>客户端调用 MCP 后，实际追踪记录会在这里出现。</p></div>{/if}
  </div>
 </div>
</section>
<style>
 :global(.content:has(>.trace-workspace)){display:flex;overflow:hidden}
 .trace-workspace{display:flex;flex-direction:column;flex:1;width:100%;height:100%;min-height:0;min-width:0;overflow:hidden;container-type:inline-size;background:var(--color-paper)}
 .trace-toolbar.folder-browser{flex:none;padding:26px 26px 0;border-bottom:1px solid var(--color-rule)}
 .trace-toolbar.folder-browser .page-heading{margin:0;padding:0 0 8px}
 .trace-toolbar-controls{display:flex;gap:8px;align-items:center}
 .compact-switch{display:none;align-items:center;gap:4px}
 .compact-switch :global(button.trace-pane-active){background:var(--color-selected)}
 .trace-panes{display:grid;grid-template-columns:296px minmax(0,1fr);grid-template-rows:minmax(0,1fr);min-height:0;flex:1;overflow:hidden}
 .trace-requests{min-height:0;min-width:0;display:flex;flex-direction:column;background:var(--color-paper)}
 .trace-requests{border-right:1px solid var(--color-rule)}
 .pane-heading{flex:none;padding:14px 14px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px;font-weight:600}
 .muted{color:var(--color-secondary);font-size:var(--text-small);font-weight:400}
 .search-box{padding:0 12px 8px}.search-box :global(input){min-width:0;width:100%;height:30px;font-size:12px}
 .request-scroll{min-height:0;flex:1;overflow:auto;overscroll-behavior:contain}
 .request-scroll{padding:2px 8px 12px}
 :global(button.trace-request){width:100%;padding:10px;border:1px solid transparent;border-radius:var(--radius-sm);display:flex;flex-direction:column;gap:5px;text-align:left;align-items:stretch;justify-content:flex-start;line-height:1.4;background:var(--color-paper);color:var(--color-ink)}
 :global(button.trace-request:hover){background:var(--color-hover)}
 :global(button.trace-request.selected){background:var(--color-selected);border-color:var(--color-rule)}
 .request-title{display:block;font-weight:500;font-size:13px;min-width:0;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 :global(.trace-request-tip){max-width:min(460px,calc(100vw - 24px));padding:9px 12px;border:1px solid var(--color-rule);border-radius:var(--radius-sm);background:var(--color-paper);color:var(--color-ink);box-shadow:0 5px 18px var(--color-shadow);font:13px/1.6 var(--font-body);white-space:normal;overflow-wrap:anywhere;z-index:70}
 .request-meta{display:flex;justify-content:space-between;gap:7px;font-size:11px;color:var(--color-secondary);font-variant-numeric:tabular-nums}
 .trace-center{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;padding:16px 18px 12px}
 .request-head{flex:none;display:flex;justify-content:space-between;align-items:start;gap:16px;margin-bottom:13px}
 .request-head-main{min-width:0;flex:1}
 .request-head-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
 .request-head h2{margin:0;font-size:18px;line-height:1.45;font-weight:600;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-width:0}
 .request-id{font:10px/1.5 var(--font-mono);color:var(--color-muted);margin:4px 0 0;overflow-wrap:anywhere}
 .request-mode,.request-status{font-size:11px;color:var(--color-secondary);padding:2px 6px;border:1px solid var(--color-rule);border-radius:var(--radius-sm);white-space:nowrap}
 .metrics{flex:none;display:flex;gap:22px;margin:0 0 14px;flex-wrap:wrap}
 .metrics div{display:flex;align-items:baseline;gap:6px}.metrics strong{font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}.metrics span{color:var(--color-secondary);font-size:12px}
 .trace-panel{position:relative;display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;overflow:hidden}
 .graph-workspace{border:1px solid var(--color-rule);border-radius:var(--radius-md);background:var(--color-panel)}
 .trace-tabs{display:flex;align-items:center;gap:2px;padding:3px;border:1px solid var(--color-rule);border-radius:var(--radius-md);background:var(--color-panel);flex:none}
 .trace-tabs :global(.trace-tab){height:30px;min-height:30px;padding:0 15px;border:1px solid transparent;background:transparent;border-radius:var(--radius-sm);font-size:13px;color:var(--color-secondary);white-space:nowrap}
 .trace-tabs :global(.trace-tab.active){color:var(--color-ink);background:var(--color-paper);border-color:var(--color-rule);box-shadow:0 1px 2px var(--color-shadow);font-weight:600}
 .trace-drawer{position:absolute;inset:12px 12px 12px auto;z-index:30;display:flex;flex-direction:column;width:min(490px,calc(100% - 24px));min-height:0;overflow:hidden;border:1px solid var(--color-rule);border-radius:12px;background:var(--color-paper);color:var(--color-ink);box-shadow:0 8px 24px var(--color-shadow);animation:drawer-enter 280ms cubic-bezier(.22,.61,.36,1)}
 @keyframes drawer-enter{from{transform:translateX(24px);opacity:0}to{transform:translateX(0);opacity:1}}
 .drawer-header{display:flex;flex:none;justify-content:space-between;align-items:flex-start;gap:10px;padding:14px 18px;border-bottom:1px solid var(--color-rule)}
 .drawer-heading{min-width:0}.drawer-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.drawer-title h2{font-size:17px;font-weight:600;margin:0}.drawer-heading p{font-size:13px;line-height:1.4;margin:5px 0 2px;overflow-wrap:anywhere}.drawer-heading small{font:11px var(--font-mono);color:var(--color-secondary);overflow-wrap:anywhere}
 .drawer-status{padding:2px 7px;border-radius:var(--radius-sm);background:var(--color-panel);font-size:11px;color:var(--color-secondary);white-space:nowrap}
 .drawer-actions,.drawer-step{display:flex;align-items:center;gap:5px;flex:none}.drawer-step{gap:0}.drawer-step :global(button:first-child){border-top-right-radius:0;border-bottom-right-radius:0}.drawer-step :global(button:last-child){border-top-left-radius:0;border-bottom-left-radius:0;border-left:0}.drawer-actions :global(button){height:28px;min-height:28px;width:28px;padding:4px}
 .drawer-body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:6px 7px 12px}
 @media(prefers-reduced-motion:reduce){.trace-drawer{animation:none}}
 .timeline-heading{flex:none;display:flex;justify-content:space-between;align-items:center;gap:10px;margin:0 0 9px}
 .timeline-heading h3{font-size:14px;margin:0;font-weight:600}
 .timeline{display:flex;flex-direction:column;min-height:0;flex:1;--trace-columns:minmax(108px,43%) minmax(42px,1fr) 68px;--trace-gap:8px;border:1px solid var(--color-rule);border-radius:var(--radius-md);overflow:hidden}
 .timeline-axis,.timeline :global(button.timeline-action){display:grid!important;grid-template-columns:var(--trace-columns);align-items:center;gap:var(--trace-gap);width:100%;padding:8px!important;text-align:left;font-size:12px}
 .timeline-axis{flex:none;color:var(--color-secondary);background:var(--color-panel);border-bottom:1px solid var(--color-rule);font-size:11px}
 .timeline-scroll{min-height:0;flex:1;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}
 .timeline-axis>span:last-child{text-align:right}
 .ticks{display:flex;justify-content:space-between;font-size:10px;white-space:nowrap;gap:3px;font-variant-numeric:tabular-nums}
 :global(button.timeline-action){border:none;border-radius:0;background:var(--color-paper);border-bottom:1px solid var(--color-rule);color:var(--color-ink);min-height:42px;white-space:normal;justify-content:stretch}
 :global(button.timeline-action:last-child){border-bottom:0}
 :global(button.timeline-action:hover){background:var(--color-hover)}
 :global(button.timeline-action.selected){background:var(--color-selected)}
 .action-label{overflow-wrap:anywhere;min-width:0;display:block}.action-label>span{line-height:1.4;font-size:12px}.action-label small{display:block;font:10px/1.4 var(--font-mono);color:var(--color-muted);margin-top:3px}
 .timeline-track{height:16px;display:block;position:relative;border-left:1px solid var(--color-rule);background:repeating-linear-gradient(to right,var(--color-rule) 0 1px,transparent 1px 25%)}
 .timeline-bar{position:absolute;top:5px;height:6px;min-width:2px;border-radius:3px;background:#7394b5}
 .timeline-bar.model{background:#a28cbf}.timeline-bar.expand{background:#b39a73}.timeline-bar.output{background:#6a9b91}.timeline-bar.other{background:#929da8}.timeline-bar.error,.timeline-bar.aborted{background:var(--color-danger)}
 .timeline-bar.event{width:4px!important;height:4px;top:6px;border-radius:50%}
 .duration{text-align:right;white-space:nowrap;color:var(--color-secondary);font:11px var(--font-mono)}
 .timeline-note{flex:none;margin:7px 0 0}
 .timeline-note,.empty-text{color:var(--color-secondary);font-size:12px;line-height:1.6}
 .empty-text{text-align:center;padding:12px}
 .success{color:var(--color-success)!important}.failed{color:var(--color-danger)!important}
 .trace-empty{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:var(--color-secondary)}
 .trace-empty h2{font-size:17px;color:var(--color-ink);margin:16px 0 8px}
 .trace-notice{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 18px;color:var(--color-danger);font-size:13px;border-bottom:1px solid var(--color-rule)}
 @container(max-width:1100px){.trace-panes{grid-template-columns:270px minmax(0,1fr)}.trace-center{padding:14px 12px 10px}.timeline{--trace-columns:minmax(90px,42%) minmax(34px,1fr) 62px;--trace-gap:5px}}
 @container(max-width:760px){
  .compact-switch{display:flex}
  .trace-panes{display:grid;grid-template-columns:minmax(0,1fr)}
  .trace-panes>.trace-requests,.trace-panes>.trace-center{display:none}
  .trace-panes>.compact-active{display:flex;border:0}
 }
 @container(max-width:520px){
  .trace-toolbar.folder-browser{padding:12px 12px 0}
  .trace-toolbar .library-folder-title{flex-wrap:wrap}
  .trace-toolbar-controls{margin-left:0;gap:4px;flex-wrap:wrap}.trace-tabs{margin-left:0}.trace-drawer{inset:6px 6px 6px auto;width:calc(100% - 12px)}
  .trace-center{padding:10px}
  .metrics{gap:10px;margin-bottom:8px}.metrics div{gap:4px}
  .request-head{margin-bottom:8px}
  .timeline-heading{margin:9px 0 6px}
  .timeline-note{font-size:11px}
 }
 @media(max-height:740px){.trace-center{padding-block:10px}.request-head{margin-bottom:8px}.metrics{margin-bottom:8px}.timeline-heading{margin-top:9px}}
</style>
