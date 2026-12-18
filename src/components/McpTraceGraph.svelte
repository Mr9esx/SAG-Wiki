<script lang="ts">
 import {onMount,tick,type Snippet} from 'svelte';
 import {Button,Tooltip} from 'bits-ui';
 import Select from './ui/Select.svelte';
 import TraceTerm from './TraceTerm.svelte';
 import McpTraceGlossary from './McpTraceGlossary.svelte';
 import McpTraceBm25 from './McpTraceBm25.svelte';
 import {stageGlossary,type GlossaryTerm} from '../lib/mcp-trace-glossary';
 import {executionData,executionFacts,executionSummary,executionPurpose,flowActionLabel,type ExecutionGroup} from '../lib/mcp-trace-execution';
 import {icon} from '../lib/icons';
 import {traceTime,statusLabel,actionColor,type TraceAction} from '../lib/mcp-trace';
 import {stageRelations,type TraceGraph,type GraphStage,type TraceNode} from '../lib/mcp-trace-graph';
 import {TraceSceneRenderer,projectTracePoint,type TraceCamera,type WorldPoint} from '../lib/mcp-trace-scene';
 export let graph:TraceGraph={stages:[],links:[]};
 export let groups:ExecutionGroup[]=[];
 export let expandedKey='';
 export let onExpand:(key:string)=>void;
 export let selected='';
 export let theme='light';
 export let onSelect:(id:string)=>void;
 export let drawerContent:Snippet|undefined=undefined;
 export let drawerOpen=false;
 let drawerShift=0,drawerAnimation=0,drawerFocusSerial=0;
 let lastDrawerOpen=false,lastDrawerSelected='';
 let selectedBounds:{left:number;right:number}|undefined;
 $:if(drawerOpen!==lastDrawerOpen||(drawerOpen&&selected!==lastDrawerSelected)){
  lastDrawerOpen=drawerOpen;lastDrawerSelected=selected;
  void syncDrawerFocus(drawerOpen,selected);
 }
 let canvas:HTMLCanvasElement,worldCanvas:HTMLCanvasElement,graphArea:HTMLElement,hoverCard:HTMLElement;
 let renderer:TraceSceneRenderer|undefined;
 const homeYaw=-.52,homePitch=.16;
 let width=1,height=1,zoom=1,yaw=homeYaw,pitch=homePitch,pan=0;
 let targetYaw=yaw,targetPitch=pitch,orbitFrame=0;
 let overviewOffsetX=0,overviewOffsetY=0,detailOffsetX=0,detailOffsetY=0;
 let glossary:GlossaryTerm|undefined;
 let glossaryLabels:{id:string;term:GlossaryTerm;label:string;x:number;y:number;color:string}[]=[];
 function explain(term:GlossaryTerm){glossary=term;hide()}
 let sceneKey='',lastKey='',open=0,isolated=false,animation=0,transitionSerial=0;
 let detailZoom=1,focusPan=0,overviewMax=0;
 let hoverAction:TraceAction|undefined;
 let detailHits:{action:TraceAction;points:Point[];center:Point;top:number;bottom:number}[]=[];
 let detailLabels:{action:TraceAction;x:number;y:number}[]=[];
 let wheelGesture:{at:number;direction:number;key:string;amount:number;latched:boolean;x:number;y:number}|undefined;
 const contacts=new Map<number,Point>();
 let pinch:{distance:number;key:string;amount:number;latched:boolean}|undefined;
 $:focusGroup=groups.find(g=>g.key===expandedKey);
 $:focusIndex=groups.findIndex(g=>g.key===expandedKey);
 $:visibleSteps=clamp(Math.floor(width/155),2,6);
 $:panMax=Math.max(0,((focusGroup?.actions.length??0)-visibleSteps)*145);
 $:firstVisible=Math.min(Math.max(1,Math.round(focusPan/145)+1),Math.max(1,(focusGroup?.actions.length??0)-visibleSteps+1));
 $:if(expandedKey!==lastKey){lastKey=expandedKey;travel(expandedKey)}
 type Point={x:number;y:number;depth?:number;world?:WorldPoint};
 type LabelRect={x:number;y:number;width:number;height:number};
 type NodeHit={node:TraceNode;point:Point;labelRect?:LabelRect};
 type StageHit={stage:GraphStage;points:Point[];nodes:NodeHit[];center:Point;top:number;bottom:number};
 type Hover={stageId:string;x:number;y:number};
 let hits:StageHit[]=[];
 type GapControl={group:ExecutionGroup;x:number;y:number;label?:string;note?:string};
 let gapButtons:GapControl[]=[];
 $:groupItems=[{value:'overview',label:'检索总览'},...groups.map(g=>({value:g.key,label:g.ordinal+' · '+g.title,description:g.actions.length+' 个流程步骤'}))];
 $:actionCount=groups.reduce((n,g)=>n+g.actions.length,0);
 let pointer:{x:number;y:number;yaw:number;pitch:number;offsetX:number;offsetY:number;drag:boolean;panning:boolean}|null=null;
 let hover:Hover|null=null,cardLeft=0,cardTop=0,hideTimer:ReturnType<typeof setTimeout>|undefined;
 const light:Record<string,string>={retrieve:'#527ba6',model:'#886bb4',expand:'#a88750',output:'#428277',other:'#858c96'};
 const dark:Record<string,string>={retrieve:'#91b2d3',model:'#b8a1d8',expand:'#d4b583',output:'#84bbae',other:'#a0a7b0'};
 $:hoverStage=hover?graph.stages.find(s=>s.action.id===hover!.stageId):undefined;
 $:hoverIndex=hoverStage?graph.stages.indexOf(hoverStage)+1:0;
 $:hoverRelations=hoverStage?stageRelations(graph,hoverStage):[];
 $:expansionOrigins=hoverStage?.action.name==='expansion.rank_terms'?groupExpansionOrigins(hoverStage.nodes):[];
 function groupExpansionOrigins(nodes:TraceNode[]){
  const origins=new Map<string,{source:NonNullable<TraceNode['expansionSource']>;terms:string[]}>();
  for(const node of nodes){
   const source=node.expansionSource;if(!source)continue;
   const key=source.candidateId+'|'+(source.sentence??'');
   let entry=origins.get(key);
   if(!entry){entry={source,terms:[]};origins.set(key,entry)}
   if(node.term!==undefined)entry.terms.push(node.term);
  }
  return [...origins.values()];
 }
 $:hoverColor=hoverStage?(theme==='dark'?dark:light)[hoverStage.kind]:undefined;
 $:if(graph&&groups&&expandedKey!==undefined&&selected!==undefined&&theme&&isolated!==undefined&&canvas)requestAnimationFrame(draw);
 const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
 const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
 // Area follows the count of recorded data items. A small baseline keeps an
 // empty stage selectable; above eight items, logarithmic compression keeps
 // a large result set from making the rest of the chain unreadably small.
 function layerSizes(counts:number[]){
  const weights=counts.map(count=>count<=8?count:8+8*Math.log2(count/8));
  const largest=Math.max(4,...weights);
  return weights.map(weight=>Math.sqrt(.10+.90*weight/largest));
 }
 function recordedData(action:TraceAction){return executionData(action).filter(datum=>!datum.summaryOnly)}
 function animate(to:number,serial:number,done?:()=>void){
  cancelAnimationFrame(animation);
  const from=open,started=performance.now(),duration=matchMedia('(prefers-reduced-motion: reduce)').matches?1:430*Math.max(.35,Math.abs(to-from));
  function frame(now:number){
   if(serial!==transitionSerial)return;
   const t=clamp((now-started)/duration,0,1),ease=t*t*(3-2*t);
   open=mix(from,to,ease);draw();
   if(t<1)animation=requestAnimationFrame(frame);else done?.();
  }
  animation=requestAnimationFrame(frame);
 }
 function travel(key:string){
  const serial=++transitionSerial;hide();
  if(!key){animate(0,serial,()=>{sceneKey='';detailZoom=1;focusPan=0;detailOffsetX=0;detailOffsetY=0;draw()});return}
  const begin=()=>{sceneKey=key;detailZoom=1;focusPan=0;detailOffsetX=0;detailOffsetY=0;animate(1,serial,()=>{if(drawerOpen)void syncDrawerFocus(true,selected)})};
  if(sceneKey&&sceneKey!==key&&open>.05)animate(0,serial,begin);else begin();
 }
 // Keep the user's pan, rotation and zoom intact. The drawer adds a temporary
 // screen-space camera translation which moves planes, connections and labels
 // together, and can be reversed exactly on close.
 function animateDrawerShift(target:number){
  cancelAnimationFrame(drawerAnimation);
  const from=drawerShift,start=performance.now();
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?1:300;
  if(Math.abs(target-from)<.5){drawerShift=target;draw();return}
  function frame(now:number){
   const progress=clamp((now-start)/duration,0,1);
   const eased=progress*progress*(3-2*progress);
   drawerShift=mix(from,target,eased);draw();
   if(progress<1)drawerAnimation=requestAnimationFrame(frame);
  }
  drawerAnimation=requestAnimationFrame(frame);
 }
 async function syncDrawerFocus(show:boolean,selection:string){
  const generation=++drawerFocusSerial;
  if(!show){animateDrawerShift(0);return}
  await tick();
  if(generation!==drawerFocusSerial||!drawerOpen||selected!==selection||!graphArea)return;
  const drawer=graphArea.querySelector<HTMLElement>('.trace-drawer');
  if(!drawer)return;
  draw();
  if(!selectedBounds)return;
  // offsetLeft is the drawer's final layout position, independent of its
  // entrance transform. Leave a little breathing room on each side.
  const available=drawer.offsetLeft;
  if(available<120){animateDrawerShift(0);return}
  const targetCenter=available/2;
  const currentCenter=(selectedBounds.left+selectedBounds.right)/2;
  animateDrawerShift(drawerShift+targetCenter-currentCenter);
 }
 function resize(){
  if(!canvas)return;
  const rect=canvas.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  width=rect.width;height=rect.height;
  const dpr=Math.min(2,devicePixelRatio);
  canvas.width=width*dpr;canvas.height=height*dpr;
  canvas.getContext('2d')?.setTransform(dpr,0,0,dpr,0,0);
  renderer?.resize(width,height,dpr);
  draw();
  if(drawerOpen)void syncDrawerFocus(true,selected);
 }
 function draw(){
  const ctx=canvas?.getContext('2d');if(!ctx)return;
  ctx.clearRect(0,0,width,height);hits=[];detailHits=[];detailLabels=[];glossaryLabels=[];gapButtons=[];selectedBounds=undefined;
  const stages=graph.stages;const focused=groups.find(g=>g.key===sceneKey);if(!stages.length&&!focused){renderer?.clear();return;}
  const colors=theme==='dark'?dark:light,css=getComputedStyle(canvas);
  const ink=css.getPropertyValue('--color-ink').trim()||'#202020',paper=css.getPropertyValue('--color-paper').trim()||'#fff';
  const rule=css.getPropertyValue('--color-rule').trim()||'#e6e6e6',muted=css.getPropertyValue('--color-muted').trim()||'#777';
  const stageSizes=layerSizes(stages.map(stage=>stage.nodes.length));
  const largestStage=Math.max(.32,...stageSizes);
  const stageDepths=stageSizes.map(size=>67*size);
  const stagePositions:number[]=[];
  for(let index=0;index<stages.length;index++){
   // Adjacent sheets have clearance for their actual depth. The X order is
   // always the execution order, with compact gaps around smaller sheets.
   stagePositions.push(index?stagePositions[index-1]+75+.37*(stageDepths[index-1]+stageDepths[index]):0);
  }
  const span=stagePositions.at(-1)??0,step=stages.length>1?span/(stages.length-1):124;
  const stageCenters=stagePositions.map(x=>x-span/2);
  // Establish the baseline scale and scroll extent at the home orientation.
  // Orbiting changes only the camera orientation, preserving magnification
  // and screen-space pan even when the chain becomes foreshortened.
  const stretch=2.45;
  function referenceBounds(x:number,y:number,z:number){
   return {
    x:Math.abs(Math.cos(homeYaw))*x+Math.abs(Math.sin(homeYaw))*z,
    y:Math.abs(Math.sin(homePitch))*(Math.abs(Math.sin(homeYaw))*x+Math.abs(Math.cos(homeYaw))*z)+Math.abs(Math.cos(homePitch))*y*stretch
   };
  }
  const overviewBounds=referenceBounds(span/2+4,77*largestStage,67*largestStage);
  const horizontalFit=Math.max(1,width-120)/Math.max(1,2*overviewBounds.x);
  const verticalFit=Math.max(1,height-155)/Math.max(1,2*overviewBounds.y);
  const fitScale=Math.min(horizontalFit,verticalFit);
  // Persistent titles need horizontal room. Keep a readable default scale
  // for a long source chain and expose the existing horizontal pan control.
  const longTitles=stages.some(stage=>stage.nodes.some(node=>Array.from(node.title).length>12));
  const homeScale=(longTitles?Math.max(fitScale,Math.min(1.22,verticalFit)):fitScale)*zoom;
  overviewMax=Math.max(0,Math.round(2*overviewBounds.x*homeScale+120-width));
  pan=clamp(pan,0,overviewMax);
  const homeShift=overviewMax?overviewMax/2-pan:0;
  // One world coordinate system: open the selected layer around its original
  // position, move its neighbors aside, and zoom the camera towards the gap.
  const stageIndex=focused?stages.findIndex(s=>s.action.id===focused.key):-1;
  const previousIndex=focused?stages.findIndex(s=>'after-'+s.action.id===focused.key):-1;
  const anchorIndex=stageIndex>=0?stageIndex:previousIndex>=0?previousIndex+.5:focused?.key==='entry'?-.5:0;
  const anchor=stageIndex>=0?stageCenters[stageIndex]:previousIndex>=0?(stageCenters[previousIndex]+(stageCenters[previousIndex+1]??stageCenters[previousIndex]+step))/2:focused?.key==='entry'?(stageCenters[0]??0)-step/2:0;
  const operations=focused?.actions??[];
  const operationData=operations.map(recordedData);
  const operationSizes=layerSizes(operationData.map(data=>data.length));
  const largestOperation=Math.max(.32,...operationSizes);
  const detailStep=145,shown=Math.min(visibleSteps,Math.max(1,operations.length));
  const first=anchor-(shown-1)*detailStep/2,last=first+Math.max(0,operations.length-1)*detailStep;
  const entry=first-92,exit=last+92;
  const detailBounds=referenceBounds((shown-1)*detailStep/2+(isolated?75:115),Math.max(42,70*largestOperation),Math.max(30,46*largestOperation));
  const detailScale=Math.min(Math.max(1,width-75)/(2*detailBounds.x),Math.max(1,height-155)/(2*detailBounds.y))*detailZoom;
  const scale=mix(homeScale,detailScale,open);
  const center=mix(0,anchor+focusPan,open);
  const camera:TraceCamera={width,height,scale,stretch,center,
   originX:width/2+mix(homeShift+overviewOffsetX,detailOffsetX,open)+drawerShift,
   originY:height*.45+mix(overviewOffsetY,detailOffsetY,open),yaw,pitch,depthRange:Math.max(10000,span+operations.length*300)};
  renderer?.begin(camera);
  function project(x:number,y:number,z:number):Point{return projectTracePoint(camera,{x,y,z})}
  function line(a:Point,b:Point,color:string,w=1){
   if(renderer&&a.world&&b.world){renderer.line(a.world,b.world,color,ctx!.globalAlpha);return}
   ctx!.strokeStyle=color;ctx!.lineWidth=w;ctx!.beginPath();ctx!.moveTo(a.x,a.y);ctx!.lineTo(b.x,b.y);ctx!.stroke();
  }
  function poly(points:Point[],fill:string,stroke:string,w=1){
   if(renderer&&points.every(p=>p.world)){renderer.plate(points.map(p=>p.world!),fill,stroke,ctx!.globalAlpha);return}
   ctx!.beginPath();points.forEach((p,i)=>i?ctx!.lineTo(p.x,p.y):ctx!.moveTo(p.x,p.y));ctx!.closePath();ctx!.fillStyle=fill;ctx!.fill();ctx!.strokeStyle=stroke;ctx!.lineWidth=w;ctx!.stroke();
  }
  function dot(point:Point,color:string,radius:number){
   if(renderer&&point.world){renderer.point(point.world,color,radius,ctx!.globalAlpha);return}
   ctx!.fillStyle=color;ctx!.beginPath();ctx!.arc(point.x,point.y,radius,0,Math.PI*2);ctx!.fill();
  }
  const layers=stages.map((s,i)=>{
   const original=stageCenters[i],isFocus=i===stageIndex;
   const target=isFocus?exit:i<anchorIndex?entry-32-(Math.ceil(anchorIndex)-i-1)*54:exit+32+(i-Math.floor(anchorIndex)-1)*54;
   const x=focused?mix(original,target,open):original,col=colors[s.kind]??colors.retrieve;
   const factor=stageSizes[i]*(focused?mix(1,isFocus?.72:.45,open):1);
   const hh=77*factor,hw=67*factor;
   const pts=[project(x,-hh,-hw),project(x,-hh,hw),project(x,hh,hw),project(x,hh,-hw)],mid=project(x,0,0);
   const cols=Math.min(4,s.nodes.length>18?4:s.nodes.length>10?3:s.nodes.length>5?2:1),rows=Math.ceil(s.nodes.length/cols)||1;
   const nodes=s.nodes.map((node,j)=>({node,point:project(x,hh*(2*(Math.floor(j/cols)+.5)/rows-1),hw*(2*(j%cols+.5)/cols-1))}));
   const incoming=focused&&isFocus?project(mix(original,entry,open),0,0):mid;
   return {...s,stage:s,x,col,pts,mid,nodes,hh,hw,rows,cols,incoming,isFocus};
  });
  function recordSelection(points:Point[],nodes:{point:Point;text:string}[]){
   ctx!.font='11px '+css.fontFamily;
   const labelEdges=nodes.map(node=>node.point.x+7+Math.min(124,ctx!.measureText(node.text).width));
   selectedBounds={left:Math.min(...points.map(point=>point.x)),right:Math.max(...points.map(point=>point.x),...labelEdges)};
  }
  const selectedStage=layers.find(layer=>layer.action.id===selected||layer.nodes.some(node=>node.node.actionId===selected));
  const inspected=hover?.stageId??selectedStage?.action.id??layers[0]?.action.id;
  const crowded=layers.length>2&&Math.abs(Math.cos(yaw))*step*scale<43;
  if(selectedStage)recordSelection(selectedStage.pts,selectedStage.nodes.map(({node,point})=>({point,text:node.term??node.title})));
  // Gap controls expose the start records between the visible data stages.
  // Their placement is navigation only; the coloured links are data flow.
  const gaps:GapControl[]=[];
  const entryGroup=groups.find(g=>g.key==='entry');
  if(entryGroup&&layers.length){
   const firstLayer=layers[0],point=project(firstLayer.x-step*.3,firstLayer.hh*.8,0);
   if(point.x>=15&&point.x<=width-15)gaps.push({group:entryGroup,x:point.x,y:clamp(point.y,16,height-30)});
  }
  for(let index=0;index<layers.length;index++){
   const layer=layers[index],next=layers[index+1];
   const expansionBridge=layer.action.name==='retrieval.select_seeds'&&next?.action.name==='expansion.rank_terms';
   const after=groups.find(g=>g.key===(expansionBridge?next.action.id:'after-'+layer.action.id));
   if(!after)continue;
   const x=next?(layer.mid.x+next.mid.x)/2:project(layer.x+step*.3,layer.hh*.8,0).x;
   const point=project(layer.x,layer.hh*.8,0),nextPoint=next?project(next.x,next.hh*.8,0):point;
   const y=(point.y+nextPoint.y)/2;
   if(x>=15&&x<=width-15&&y>=12&&y<=height-22)gaps.push({group:after,x,y,...(expansionBridge?{label:'原文分词与评分',note:next.summary}:{} )});
  }
  gapButtons=open<.15&&!crowded?gaps:[];
  // The pale rail indicates execution order only. Coloured edges represent
  // actual common candidate IDs, query matches and captured carry/merge links.
  if(open<.9)for(let j=1;j<layers.length;j++)line(layers[j-1].mid,layers[j].incoming,rule);
  for(const link of graph.links){
   const a=layers.find(l=>l.action.id===link.fromStage),b=layers.find(l=>l.action.id===link.toStage);
   const u=a?.nodes.find(x=>x.node.key===link.fromKey),v=b?.nodes.find(x=>x.node.key===link.toKey);
   if(!a||!b||!u||!v)continue;
   if(focused&&isolated&&open>.5&&!a.isFocus&&!b.isFocus)continue;
   const active=link.fromStage===selected||link.toStage===selected||hover?.stageId===link.fromStage||hover?.stageId===link.toStage;
   const target=b.isFocus&&focused&&v.point.world&&b.incoming.world&&b.mid.world?project(v.point.world.x+b.incoming.world.x-b.mid.world.x,v.point.world.y,v.point.world.z):v.point;
   ctx.globalAlpha=mix(1,.24,open);
   if(link.carried&&u.point.world&&target.world){
    const from=u.point.world,to=target.world,depthArc=Math.max(from.y,to.y)+49;
    const sample=(t:number)=>project(mix(from.x,to.x,t),mix(from.y,to.y,t)+4*t*(1-t)*(depthArc-Math.max(from.y,to.y)),mix(from.z,to.z,t));
    // A dashed cable in world space keeps its geometry when the view rotates.
    for(let i=0;i<24;i+=2)line(sample(i/24),sample((i+1)/24),b.col+(active?'b0':'32'),active?1.3:.8);
   }else line(u.point,target,b.col+(active?'c0':'42'),active?1.5:1.1);
   ctx.globalAlpha=1;
  }
  // An edge-on orbit can project many sheets onto almost the same place.
  // Keep the inspected heading readable, then place the remaining headings
  // only where their projected text has room.
  const visibleHeadings=new Set<string>();
  const headingRects:LabelRect[]=[];
  const headingOrder=layers.map((layer,index)=>({layer,index})).sort((a,b)=>Number(b.layer.action.id===inspected)-Number(a.layer.action.id===inspected));
  for(const {layer,index} of headingOrder){
   if(crowded&&layer.action.id!==inspected&&index!==0&&index!==layers.length-1)continue;
   ctx.font='11px '+css.fontFamily;
   const labelWidth=ctx.measureText(layer.label).width+8;
   const rect={x:layer.mid.x-labelWidth/2,y:Math.min(...layer.pts.map(p=>p.y))-32-(index%2?12:0),width:labelWidth,height:27};
   if(headingRects.some(old=>rect.x<old.x+old.width&&rect.x+rect.width>old.x&&rect.y<old.y+old.height&&rect.y+rect.height>old.y))continue;
   headingRects.push(rect);visibleHeadings.add(layer.action.id);
  }
  for(const [index,l] of layers.entries()){
   if(open>.9&&(l.mid.x<-45||l.mid.x>width+45||isolated&&!l.isFocus))continue;
   ctx.globalAlpha=mix(1,l.isFocus?.7:.43,open);
   const active=l.action.id===expandedKey||l.action.id===selected||l.nodes.some(n=>n.node.actionId===selected),over=hover?.stageId===l.action.id,highlight=active||over;
   const hasOutput=l.action.status==='ok';
   const upper=Math.min(...l.pts.map(p=>p.y)),lower=Math.max(...l.pts.map(p=>p.y));
   const stagger=index%2?12:0,summaryY=Math.min(height-66,lower+14+(index%2?10:0));
   poly(l.pts,l.col+(highlight?'18':'0b'),l.col+(highlight?'d8':'78'),highlight?1.7:1.1);
   // Cell dividers follow the populated rows and columns of this sheet.
   const gridRows=Math.min(8,l.rows);
   for(let row=1;row<gridRows;row++){const y=l.hh*(2*row/gridRows-1);line(project(l.x,y,-l.hw),project(l.x,y,l.hw),l.col+'18',.6)}
   for(let col=1;col<l.cols;col++){const z=l.hw*(2*col/l.cols-1);line(project(l.x,-l.hh,z),project(l.x,l.hh,z),l.col+'18',.6)}
   hits.push({stage:l.stage,points:l.pts,nodes:l.nodes,center:l.mid,top:upper-28-stagger,bottom:summaryY+14});
   for(const {point} of l.nodes){
    dot(point,l.col+(highlight?'ff':'c0'),highlight?4.2:3.2);
   }
   ctx.textAlign='center';ctx.fillStyle=highlight?ink:l.col;
   ctx.font='10px '+css.fontFamily;if(open>=.75||visibleHeadings.has(l.action.id))ctx.fillText(String(index+1).padStart(2,'0'),l.mid.x,upper-22-stagger);
   ctx.font=(highlight?'600 ':'')+'11px '+css.fontFamily;
   if(open<.75){if(visibleHeadings.has(l.action.id)){
    const term=stageGlossary(l.label);
    if(term&&open<.4&&l.mid.x>=10&&l.mid.x<=width-10)glossaryLabels.push({id:l.action.id,term,label:l.label,x:l.mid.x,y:upper-20-stagger,color:highlight?ink:l.col});
    else ctx.fillText(l.label,l.mid.x,upper-8-stagger);
   }}else if(l.isFocus){ctx.fillText('阶段结果',l.mid.x,Math.min(height-85,lower+15));}else if(Math.abs(index-anchorIndex)<1.6){ctx.fillText(l.label,l.mid.x,Math.min(height-85,lower+15));}
   ctx.font='10px '+css.fontFamily;ctx.fillStyle=hasOutput?l.col:muted;
   if(open<.3&&visibleHeadings.has(l.action.id)&&(width>500||highlight))ctx.fillText(l.summary,l.mid.x,summaryY);
   if(highlight&&open<.3&&l.action.name!=='mcp.tool'){ctx.fillStyle=ink;ctx.fillText(traceTime(l.action.duration),l.mid.x,summaryY+13)}
   ctx.globalAlpha=1;
  }
  // Every visible data point retains its actual title, including when another
  // stage is selected. Position labels around projected points to reduce overlap.
  const drawnLabels:LabelRect[]=open<.35?[
   ...headingRects,
   ...gapButtons.map(gap=>({x:gap.x-(gap.label?45:12),y:gap.y-11,width:gap.label?90:24,height:22}))
  ]:[];
  const intersects=(a:LabelRect,b:LabelRect)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
  function drawPointLabel(point:Point,text:string,available:number):LabelRect|undefined{
   if(!text||point.x<0||point.x>width||point.y<9||point.y>height-10)return;
   ctx!.font='11px '+css.fontFamily;
   const maxWidth=clamp(available,110,148),lineHeight=14;
   // Wrap the entire recorded title at measured character boundaries. In
   // particular the document name, page and extension remain visible.
   const lines:string[]=[];
   for(const paragraph of text.replace(/(?=-PDF第\s*\d+\s*页(?:\.[a-z]+)?)/gi,'\n').split('\n')){
    let current='';
    const parts=paragraph.replace(/\s+/g,' ').trim().match(/[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?|[A-Za-z]+|./giu)??[];
    for(const part of parts){
     if(current&&ctx!.measureText(current+part).width>maxWidth){lines.push(current);current='';}
     current+=part;
    }
    if(current)lines.push(current);
   }
   if(!lines.length)return;
   const labelWidth=Math.max(...lines.map(label=>ctx!.measureText(label).width))+2;
   const labelHeight=lines.length*lineHeight;
   const top=clamp(point.y-labelHeight/2,2,Math.max(2,height-labelHeight-2));
   const right={x:clamp(point.x+7,2,Math.max(2,width-labelWidth-2)),y:top,width:labelWidth,height:labelHeight};
   const left={...right,x:clamp(point.x-labelWidth-7,2,Math.max(2,width-labelWidth-2))};
   const positions=[right,left];
   for(let distance=1;distance<=Math.ceil(height/lineHeight);distance++){
    for(const offset of [-distance*lineHeight,distance*lineHeight]){
     const y=clamp(top+offset,2,Math.max(2,height-labelHeight-2));
     positions.push({...right,y},{...left,y});
    }
   }
   // Prefer the closest available position rather than writing over an
   // earlier title. If a label has to move, connect it to its actual point.
   const free=(rect:LabelRect)=>!drawnLabels.some(old=>intersects(rect,old));
   let rect=positions.find(free);
   if(!rect){
    for(const offset of [-labelWidth,labelWidth,-labelWidth*2,labelWidth*2]){
     rect=positions.map(pos=>({...pos,x:clamp(pos.x+offset,2,Math.max(2,width-labelWidth-2))})).find(free);
     if(rect)break;
    }
   }
   rect??=right;
   drawnLabels.push(rect);
   const end={x:clamp(point.x,rect.x,rect.x+rect.width),y:clamp(point.y,rect.y,rect.y+rect.height)};
   if(Math.abs(point.y-end.y)>12||Math.abs(point.x-end.x)>15){
    ctx!.strokeStyle=muted;ctx!.lineWidth=.65;ctx!.globalAlpha*=.55;ctx!.beginPath();ctx!.moveTo(point.x,point.y);ctx!.lineTo(end.x,end.y);ctx!.stroke();ctx!.globalAlpha/=.55;
   }
   ctx!.textBaseline='middle';ctx!.textAlign='left';
   ctx!.lineWidth=3;ctx!.strokeStyle=paper;ctx!.fillStyle=ink;
   for(const [index,label] of lines.entries()){
    const y=rect.y+(index+.5)*lineHeight;
    ctx!.strokeText(label,rect.x,y);ctx!.fillText(label,rect.x,y);
   }
   ctx!.textBaseline='alphabetic';
   return rect;
  }
  if(open<.35){
   ctx.globalAlpha=1-open/.35;
   for(const [index,layer] of layers.entries()){
    const adjacent=layers[index+1]??layers[index-1];
    const available=adjacent?Math.abs(adjacent.mid.x-layer.mid.x)-15:width*.25;
    const hit=hits.find(h=>h.stage.action.id===layer.action.id);
    for(const [nodeIndex,nodeHit] of layer.nodes.entries()){
     const node=nodeHit.node,rank=node.facts.find(fact=>fact.label==='召回名次')?.value,score=node.facts.find(fact=>fact.label==='BM25')?.value;
     const expansionWord=layer.action.name==='expansion.rank_terms';
     const expansionQuery=layer.action.name==='retrieval.recall'&&node.term!==undefined;
     const title=expansionWord||expansionQuery?node.title:(node.term??node.title);
     const text=title+(layer.action.name==='store.fts5_bm25'&&score?`\n${rank?'第'+rank+'名 · ':''}${score}`:expansionWord&&node.metric?`\n评分 ${node.metric}`:expansionQuery&&node.metric?`\n${node.metric}新候选`:'');
     const rect=drawPointLabel(nodeHit.point,text,available);
     if(hit&&rect)hit.nodes[nodeIndex].labelRect=rect;
    }
   }
   ctx.globalAlpha=1;
  }
  if(focused&&open>.005){
   const labels:{action:TraceAction;x:number;y:number}[]=[];
   const groupColor=colors[focused.kind]??colors.other;
   // The entry and exit are the actual stage's recorded boundaries. The
   // neutral rail orders start records, or captured completion records for BM25.
   const left=project(mix(anchor,entry,open),0,0),right=project(mix(anchor,exit,open),0,0);
   ctx.globalAlpha=open;
   const railY=height-68;
   line({x:left.x,y:railY},{x:right.x,y:railY},groupColor+'80',1.2);
   const boundary=(x:number,label:string)=>{
    const previous=stageIndex>=0?stageIndex-1:previousIndex;
    const factor=stageSizes[previous]??.42,hh=55*factor,hw=46*factor;
    const world=mix(anchor,x,open),p=project(world,0,0),pts=[project(world,-hh,-hw),project(world,-hh,hw),project(world,hh,hw),project(world,hh,-hw)];
    poly(pts,groupColor+'10',groupColor+'90');ctx.textAlign='center';ctx.font='10px '+css.fontFamily;ctx.fillStyle=groupColor;ctx.fillText(label,p.x,Math.min(...pts.map(q=>q.y))-9);
   };
   if(stageIndex>=0)boundary(entry,'阶段入口');
   if(stageIndex<0){boundary(entry,'过渡开始');boundary(exit,'过渡结束')}
   const labelsVisible=open>.48;
   const candidateNames=new Map(graph.stages.flatMap(stage=>stage.nodes).filter(node=>node.id!=null).map(node=>['c:'+node.id,node.title]));
   const isExpansion=operations.some(action=>action.name==='expansion.rank_terms');
   const selectedTermKeys=new Set((operations.find(action=>action.name==='expansion.rank_terms')?.output?.selected??[]).map((item:{term:string})=>'t:'+item.term));
   const operationsScene=operations.map((action,index)=>{
    const x=mix(anchor,first+index*detailStep,open),mid=project(x,0,0);
    const size=operationSizes[index];
    const color=colors[actionColor(action)]??colors.other,hw=mix(24,45,open)*size,hh=mix(34,70,open)*size;
    const pts=[project(x,-hh,-hw),project(x,-hh,hw),project(x,hh,hw),project(x,hh,-hw)];
    const data=operationData[index];
    const visible=(isExpansion?[...data].sort((a,b)=>(b.keys?.filter(key=>selectedTermKeys.has(key)).length??0)-(a.keys?.filter(key=>selectedTermKeys.has(key)).length??0)):data).slice(0,8);
    const cols=visible.length>4?2:1,rows=Math.ceil(visible.length/cols)||1;
    const nodes=visible.map((datum,j)=>({datum,point:project(x,hh*(2*(Math.floor(j/cols)+.5)/rows-1),hw*(2*(j%cols+.5)/cols-1))}));
    return {action,index,x,mid,color,hw,hh,pts,nodes,rows,cols,dataCount:data.length};
   });
   const selectedOperation=operationsScene.find(operation=>operation.action.id===selected);
   const inspectedOperation=hoverAction?.id??selectedOperation?.action.id??operationsScene[0]?.action.id;
   const crowdedDetail=operationsScene.length>2&&Math.abs(Math.cos(yaw))*detailStep*scale<50;
   if(selectedOperation&&open>.45){
    recordSelection(selectedOperation.pts,selectedOperation.nodes.map(({datum,point})=>({point,text:(datum.keys?.length===1?candidateNames.get(datum.keys[0]):undefined)??datum.label})));
   }
   // Inside expansion, connect the recorded producer and consumer of each
   // word, including both seed branches, instead of linking unrelated steps
   // merely because they happened next to one another.
   const pairs:[typeof operationsScene[number],typeof operationsScene[number]][]=[];
   for(let index=1;index<operationsScene.length;index++){
    const current=operationsScene[index];
    if(!isExpansion){pairs.push([operationsScene[index-1],current]);continue}
    for(const previous of operationsScene.slice(0,index)){
     const from=previous.action.name,to=current.action.name;
     const split=from==='expansion.split_seed',frequency=from==='expansion.document_frequency';
     const matches=split&&to==='expansion.document_frequency'||from==='store.phrase_frequencies'&&to==='expansion.document_frequency'||
      frequency&&to==='expansion.score_seed_terms'||split&&to==='expansion.score_seed_terms'&&previous.action.input?.candidate_id===current.action.input?.candidate_id||
      from==='expansion.score_seed_terms'&&to==='expansion.ranked_terms'||from==='expansion.ranked_terms'&&to==='expansion.rank_terms'||from==='expansion.rank_terms'&&to==='expansion.calculate';
     if(matches)pairs.push([previous,current]);
    }
   }
   for(const [previous,current] of pairs){
    if(Math.max(current.mid.x,previous.mid.x)<0||Math.min(current.mid.x,previous.mid.x)>width)continue;
    for(const from of previous.nodes)for(const to of current.nodes){
     const shared=from.datum.keys?.filter(key=>to.datum.keys?.includes(key))??[];
     if(!shared.length)continue;
     if(previous.action.name==='expansion.score_seed_terms'&&current.action.name==='expansion.ranked_terms'&&(!from.datum.contributed||from.datum.score!==to.datum.score))continue;
     const active=selected===previous.action.id||selected===current.action.id||hoverAction?.id===current.action.id||hoverAction?.id===previous.action.id;
     const chosen=isExpansion&&selectedTermKeys.size>0&&shared.some(key=>selectedTermKeys.has(key));
     const color=isExpansion&&selectedTermKeys.size?current.color+(chosen?'a0':'17'):current.color+(active?'c0':'40');
     line(from.point,to.point,color,active||chosen?1.6:1.05);
    }
   }
   for(const {action,index,x,mid,color,hw,hh,pts,nodes,rows,cols,dataCount} of operationsScene){
    if(mid.x<-100||mid.x>width+100)continue;
    const active=selected===action.id||hoverAction?.id===action.id;
    const top=Math.min(...pts.map(q=>q.y)),bottom=Math.max(...pts.map(q=>q.y));
    poly(pts,color+(active?'23':'0e'),color+(active?'dd':'80'),active?2:1.2);
    for(let row=1;row<rows;row++){const y=hh*(2*row/rows-1);line(project(x,y,-hw),project(x,y,hw),color+'22',.6)}
    for(let col=1;col<cols;col++){const z=hw*(2*col/cols-1);line(project(x,-hh,z),project(x,hh,z),color+'22',.6)}
    for(const {point} of nodes){
     dot(point,action.status==='error'||action.status==='aborted'?'#b64e4e':color,active?4.5:3.2);
    }
    if(labelsVisible){
     const time=action.status==='event'?'事件':action.status==='running'?'运行中':traceTime(action.duration);
     ctx.textAlign='center';
     if(mid.x>=-25&&mid.x<=width+25&&(!crowdedDetail||action.id===inspectedOperation))labels.push({action,x:mid.x,y:Math.max(5,top-30)});
     ctx.font='10px '+css.fontFamily;ctx.fillStyle=muted;if(!crowdedDetail||action.id===inspectedOperation)ctx.fillText((dataCount>nodes.length?nodes.length+'/'+dataCount:dataCount)+' 项 · '+time,mid.x,Math.min(railY-17,bottom+15));
     ctx.fillStyle=color;ctx.beginPath();ctx.arc(mid.x,railY,3,0,Math.PI*2);ctx.fill();line({x:mid.x,y:bottom},{x:mid.x,y:railY},color+'66',.8);
     ctx.font='10px '+css.fontFamily;ctx.fillText(String(index+1),mid.x,railY+13);
     detailHits.push({action,points:pts,center:mid,top:top-31,bottom:railY+15});
    }
   }
   if(labelsVisible){
    for(const [index,operation] of operationsScene.entries()){
     const adjacent=operationsScene[index+1]??operationsScene[index-1];
     const available=adjacent?Math.abs(adjacent.mid.x-operation.mid.x)-16:width*.25;
     for(const {datum,point} of operation.nodes){
      const candidateKey=datum.keys?.filter(key=>key.startsWith('c:'));
      const candidate=candidateKey?.length===1&&/^#\d+$/.test(datum.label)?candidateNames.get(candidateKey[0]):undefined;
      const title=candidate??datum.label;
      const showValue=isExpansion||['store.fts5_bm25','store.candidate_query','store.scoped_rank','store.phrase_frequencies','store.scope_statistics_load','retrieval.scope_statistics'].includes(operation.action.name);
      const value=operation.action.name==='store.fts5_bm25'?datum.value.replace(/第 (\d+) 名 · BM25 /,'第$1名 · '):operation.action.name==='expansion.split_seed'&&Array.from(datum.value).length>42?Array.from(datum.value).slice(0,42).join('')+'…':datum.value;
      const text=title+(showValue&&value?'\n'+value:'');
      drawPointLabel(point,text,available);
     }
    }
   }
   detailLabels=labels;ctx.globalAlpha=1;
  }
  renderer?.render();
  // A fixed orientation indicator follows the camera but stays in its corner.
  // X is execution order, -Y is up, and Z is the thickness direction.
  const compass={x:width-49,y:49};
  const origin=project(center,0,0);
  const axes=[{point:project(center+1,0,0),label:'X',color:'#527ba6'},{point:project(center,-1/stretch,0),label:'Y',color:'#428277'},{point:project(center,0,1),label:'Z',color:'#a88750'}];
  ctx.globalAlpha=1;ctx.font='10px '+css.fontFamily;ctx.textAlign='center';
  for(const axis of axes){
   const dx=(axis.point.x-origin.x)/scale,dy=(axis.point.y-origin.y)/scale,len=Math.hypot(dx,dy);
   if(len<.08)continue;
   const end={x:compass.x+dx*24,y:compass.y+dy*24};
   line(compass,end,axis.color,1.5);dot(end,axis.color,2.5);
   ctx.fillStyle=axis.color;ctx.fillText(axis.label,end.x+dx/len*8,end.y+dy/len*8+3);
  }
  dot(compass,muted,2.5);
  ctx.font='10px '+css.fontFamily;ctx.fillStyle=muted;ctx.textAlign='right';ctx.fillText('X 流程 · Y 上 · Z 深度',width-10,92);

 }
 function location(e:PointerEvent){const r=canvas.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}}
 function inside(p:Point,poly:Point[]){let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)hit=!hit}return hit}
 function hitAt(p:Point):{stage:GraphStage;node?:TraceNode}|undefined{
  // Prefer the closest real data node to a plane or stage heading.
  let nearest:{stage:GraphStage;node:TraceNode;distance:number}|undefined;
  for(const hit of hits)for(const n of hit.nodes){
   const distance=Math.hypot(p.x-n.point.x,p.y-n.point.y);
   const rect=n.labelRect;
   const onLabel=rect&&p.x>=rect.x&&p.x<=rect.x+rect.width&&p.y>=rect.y&&p.y<=rect.y+rect.height;
   if((distance<9||onLabel)&&(!nearest||distance<nearest.distance))nearest={stage:hit.stage,node:n.node,distance};
  }
  if(nearest)return nearest;
  const layer=hits.filter(h=>inside(p,h.points)||(Math.abs(p.x-h.center.x)<23&&p.y>=h.top&&p.y<=h.top+24)).sort((a,b)=>(a.center.depth??0)-(b.center.depth??0))[0];
  return layer?{stage:layer.stage}:undefined;
 }
 function detailAt(p:Point){return detailHits.filter(h=>inside(p,h.points)||(Math.abs(p.x-h.center.x)<35&&p.y>=h.top&&p.y<=h.bottom)).sort((a,b)=>(a.center.depth??0)-(b.center.depth??0))[0]?.action}
 function cancelHide(){if(hideTimer!==undefined){clearTimeout(hideTimer);hideTimer=undefined}}
 function hide(){cancelHide();if(hover||hoverAction){hover=null;hoverAction=undefined;draw()}}
 function scheduleHide(){cancelHide();hideTimer=setTimeout(hide,160)}
 async function showHover(hit:{stage:GraphStage;node?:TraceNode},e:PointerEvent){
  cancelHide();
  if(hover?.stageId===hit.stage.action.id)return;
  hoverAction=undefined;hover={stageId:hit.stage.action.id,x:e.clientX,y:e.clientY};
  const anchor=hover;
  cardLeft=Math.max(12,Math.min(window.innerWidth-390,e.clientX+16));cardTop=Math.max(12,Math.min(window.innerHeight-250,e.clientY+12));
  draw();await tick();
  if(hover!==anchor||!hoverCard)return;
  const card=hoverCard.getBoundingClientRect(),gap=14;
  let left=anchor.x+gap;
  if(left+card.width>window.innerWidth-12)left=anchor.x-card.width-gap;
  cardLeft=Math.max(12,Math.min(window.innerWidth-card.width-12,left));
  cardTop=Math.max(12,Math.min(window.innerHeight-card.height-12,anchor.y+10));
 }
 async function showAction(action:TraceAction,e:PointerEvent){
  cancelHide();if(hoverAction?.id===action.id)return;
  const alreadyOpen=!!hoverAction;
  hover=null;hoverAction=action;draw();
  // One anchored card per unfolded group. Hovering another record within
  // the group updates its selected step without opening a second card.
  if(alreadyOpen)return;
  cardLeft=clamp(e.clientX+14,12,window.innerWidth-410);cardTop=clamp(e.clientY+10,12,window.innerHeight-250);await tick();
  if(hoverAction!==action||!hoverCard)return;const rect=hoverCard.getBoundingClientRect();
  cardLeft=clamp(e.clientX+14+rect.width>window.innerWidth-12?e.clientX-rect.width-14:e.clientX+14,12,window.innerWidth-rect.width-12);cardTop=clamp(e.clientY+10,12,window.innerHeight-rect.height-12);
 }
 function panFocus(value:number){const count=groups.find(g=>g.key===sceneKey)?.actions.length??0;focusPan=clamp(value,-170,Math.max(0,(count-visibleSteps)*145)+170)}
 function down(e:PointerEvent){
  hide();wheelGesture=undefined;const point=location(e);contacts.set(e.pointerId,point);canvas.setPointerCapture(e.pointerId);
  if(contacts.size===2){const [a,b]=[...contacts.values()];const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),key:hitAt(center)?.stage.action.id??'',amount:0,latched:false};if(pointer)pointer.drag=true;return}
  pointer={...point,yaw:targetYaw,pitch:targetPitch,offsetX:sceneKey?detailOffsetX:overviewOffsetX,offsetY:sceneKey?detailOffsetY:overviewOffsetY,drag:false,panning:e.shiftKey||e.button!==0};
 }
 function move(e:PointerEvent){
  const p=location(e);
  if(contacts.has(e.pointerId))contacts.set(e.pointerId,p);
  if(pinch&&contacts.size===2){
   const [a,b]=[...contacts.values()],distance=Math.hypot(a.x-b.x,a.y-b.y),factor=distance/Math.max(1,pinch.distance);
   pinch.distance=distance;pinch.amount+=Math.log(factor);
   if(!pinch.latched){if(!expandedKey&&pinch.amount>.08&&pinch.key){pinch.latched=true;onExpand(pinch.key)}else scale(factor)}
   return;
  }
  if(pointer){
   const dx=p.x-pointer.x,dy=p.y-pointer.y;
   if(Math.hypot(dx,dy)>4||pointer.drag){
    pointer.drag=true;
    if(pointer.panning){
     if(sceneKey){detailOffsetX=pointer.offsetX+dx;detailOffsetY=pointer.offsetY+dy}
     else{overviewOffsetX=pointer.offsetX+dx;overviewOffsetY=pointer.offsetY+dy}
     draw();
    }else{
     targetYaw=pointer.yaw+dx*.007;targetPitch=clamp(pointer.pitch+dy*.006,-1.44,1.44);
     if(!orbitFrame)orbitFrame=requestAnimationFrame(orbit);
    }
   }
   return;
  }
  const detail=detailAt(p);if(detail){void showAction(detail,e);return}
  const hit=hitAt(p);
  if(hit)void showHover(hit,e);else scheduleHide();
 }
 function up(e:PointerEvent){
  contacts.delete(e.pointerId);if(pinch){if(!contacts.size){pinch=undefined;pointer=null}return}
  if(pointer&&!pointer.drag&&!pointer.panning){
   const point=location(e),detail=detailAt(point);
   if(detail){hide();onSelect(detail.id);pointer=null;return}
   const hit=hitAt(point);
   if(hit)onExpand(hit.stage.action.id);
  }
  pointer=null;
 }
 function scale(f:number){hide();if(sceneKey)detailZoom=clamp(detailZoom*f,.65,2.5);else zoom=clamp(zoom*f,.45,2.5);draw()}
 function orbit(){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const settled=reduced||Math.abs(targetYaw-yaw)+Math.abs(targetPitch-pitch)<.001;
  yaw=settled?targetYaw:mix(yaw,targetYaw,.28);pitch=settled?targetPitch:mix(pitch,targetPitch,.28);
  draw();orbitFrame=settled?0:requestAnimationFrame(orbit);
 }
 function reset(){hide();cancelAnimationFrame(orbitFrame);orbitFrame=0;zoom=1;detailZoom=1;pan=0;focusPan=0;overviewOffsetX=overviewOffsetY=detailOffsetX=detailOffsetY=0;targetYaw=yaw=homeYaw;targetPitch=pitch=homePitch;draw()}
 function keydown(e:KeyboardEvent){
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
   const delta=(e.key==='ArrowRight'?1:-1)*145;
   if(focusGroup)panFocus(focusPan+delta);else pan=clamp(pan+delta,0,overviewMax);
   draw();e.preventDefault();
  }
 }
 function wheel(e:WheelEvent){
  if(e.target instanceof Element&&(e.target.closest('.trace-drawer')||e.target instanceof HTMLInputElement))return;
  e.preventDefault();
  const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?height:1);
  if(sceneKey){
   if(open<.95)return;
   // A long unfolded stage is browsed with the wheel. The overview can be
   // restored explicitly; scrolling must not collapse the selected stage.
   if(e.ctrlKey||e.metaKey){scale(Math.exp(clamp(-delta*.00225,-.42,.42)));return}
   const movement=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:delta;
   if(movement){panFocus(focusPan+movement*1.7);hide();draw()}
   return;
  }
  if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){
   pan=clamp(pan+(e.deltaX||delta),0,overviewMax);hide();draw();return;
  }
  if(!delta)return;
  const p=location(e as unknown as PointerEvent),direction=Math.sign(delta),at=performance.now();
  if(!wheelGesture||wheelGesture.direction!==direction||at-wheelGesture.at>195||Math.hypot(p.x-wheelGesture.x,p.y-wheelGesture.y)>27){wheelGesture={at,direction,key:hitAt(p)?.stage.action.id??'',amount:0,latched:false,x:p.x,y:p.y}}
  const gesture=wheelGesture;gesture.at=at;if(gesture.latched)return;
  const factor=Math.exp(clamp(-delta*.00225,-.42,.42));gesture.amount+=Math.log(factor);
  if(direction<0&&gesture.key&&gesture.amount>.08){gesture.latched=true;onExpand(gesture.key);return}
  scale(factor);
 }
 function moveRange(event:Event){
  const value=Number((event.currentTarget as HTMLInputElement).value);
  if(focusGroup)panFocus(value);else pan=clamp(value,0,overviewMax);
  hide();draw();
 }
 onMount(()=>{
  const initialize=()=>{try{renderer=new TraceSceneRenderer(worldCanvas)}catch{renderer=undefined}};
  const lost=(event:Event)=>{event.preventDefault();renderer=undefined;draw()};
  const restored=()=>{initialize();resize()};
  initialize();worldCanvas.addEventListener('webglcontextlost',lost);worldCanvas.addEventListener('webglcontextrestored',restored);
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
  graphArea.addEventListener('wheel',wheel,{passive:false});
  const suppressMenu=(event:Event)=>event.preventDefault();canvas.addEventListener('contextmenu',suppressMenu);
  return()=>{observer.disconnect();worldCanvas?.removeEventListener('webglcontextlost',lost);worldCanvas?.removeEventListener('webglcontextrestored',restored);renderer?.dispose();graphArea?.removeEventListener('wheel',wheel);canvas?.removeEventListener('contextmenu',suppressMenu);cancelAnimationFrame(orbitFrame);cancelAnimationFrame(animation);cancelAnimationFrame(drawerAnimation);drawerFocusSerial++;cancelHide()};
 });
</script>
<div class="trace-graph" class:expanded={!!expandedKey}>
 <div class="graph-toolbar">
  <span class="graph-title">{#if focusGroup}<span>{focusGroup.ordinal} · {focusGroup.title}</span><small>{focusGroup.actions.length} 个流程步骤</small>{:else}<span>检索链路</span><small>{actionCount} 个流程步骤</small>{/if}</span>
  <span class="view-mode">{renderer?'3D · 正交':'兼容视图'}</span>
 {#if focusGroup}<div class="focus-controls"><Button.Root class="icon-button" title="上一组" aria-label="上一组" disabled={focusIndex<=0} onclick={()=>onExpand(groups[focusIndex-1].key)}>{@html icon('back')}</Button.Root><Button.Root class="icon-button" title="下一组" aria-label="下一组" disabled={focusIndex>=groups.length-1} onclick={()=>onExpand(groups[focusIndex+1].key)}>{@html icon('forward')}</Button.Root><Button.Root class={'outline small '+(isolated?'active':'')} aria-pressed={isolated} onclick={()=>isolated=!isolated}>仅本阶段</Button.Root></div>{:else}<Select class="graph-stage-select" label="展开检索阶段" value="overview" items={groupItems} onValueChange={v=>onExpand(v==='overview'?'':v)}/>{/if}
 </div>
 {#if focusGroup}
  {@const focusedStage=graph.stages.find(stage=>stage.action.id===focusGroup!.key)}
  {#if focusedStage}<div class="focus-explanation"><span>{focusedStage.purpose}</span><strong>{focusedStage.summary}</strong></div>{/if}
 {/if}
 <div class="graph-canvas" bind:this={graphArea} data-renderer={renderer?'webgl':'canvas'}>
 <canvas class="graph-world" bind:this={worldCanvas} aria-hidden="true"></canvas>
 <canvas class="graph-overlay" bind:this={canvas} aria-label="真实 MCP 检索链路，点击或滚轮放大阶段，Escape 返回总览" tabindex="0" on:keydown={keydown} on:pointerdown={down} on:pointermove={move} on:pointerup={up} on:pointercancel={()=>{pointer=null;contacts.clear();pinch=undefined;hide()}} on:pointerleave={scheduleHide}></canvas>
 {#if focusGroup}<div class="graph-nav"><Button.Root class="outline graph-return" title="返回检索总览（Esc）" aria-label="返回总览" onclick={()=>onExpand('')}>{@html icon('back')}返回总览<kbd class="return-shortcut">Esc</kbd></Button.Root></div>{/if}
 {#each glossaryLabels as entry (entry.id)}<div class="stage-term" style:left={entry.x+'px'} style:top={entry.y+'px'} style:color={entry.color}><TraceTerm term={entry.term} label={entry.label} onExplain={explain}/></div>{/each}
 {#each detailLabels as label (label.action.id)}
  {@const title=flowActionLabel(label.action).replace(/^H\d+ · /,'')}
  {@const term=label.action.name==='store.scoped_rank'?'IDF':label.action.name==='store.phrase_frequencies'?'DF':title.includes('BM25')?'BM25':undefined}
  <div class="graph-step-wrap" style:left={label.x+'px'} style:top={label.y+'px'}>
   {#if term}<TraceTerm {term} onExplain={explain}/>{/if}
   <Button.Root type="button" class={'graph-step-label '+(selected===label.action.id?'active':'')} data-step-id={label.action.id} data-step-name={label.action.name} aria-label={flowActionLabel(label.action)+'，'+statusLabel(label.action.status)} onpointerenter={e=>void showAction(label.action,e)} onpointerleave={scheduleHide} onclick={()=>{hide();onSelect(label.action.id)}}>
    <strong class="step-title">{term?title.replace('（'+term+'）','').replace(term,'').trim():title}</strong>
   </Button.Root>
  </div>
 {/each}
 <Tooltip.Provider delayDuration={140}>
  {#each gapButtons as gap (gap.group.key)}
   <Tooltip.Root disableCloseOnTriggerClick>
    <Tooltip.Trigger class={'graph-gap '+(gap.label?'named ':'')+(expandedKey===gap.group.key?'active':'')} type="button" style={'left:'+gap.x+'px;top:'+gap.y+'px'} aria-label={'展开 '+gap.group.title+'，'+gap.group.actions.length+' 个动作'} onclick={()=>onExpand(gap.group.key)}>{gap.label??'+'+gap.group.actions.length}</Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content class="graph-gap-tip" side="top" sideOffset={7} collisionPadding={12}>
     <div class="label-card-meta"><span>{gap.group.ordinal}</span><span>{gap.group.actions.length} 个动作与事件</span></div><h3>{gap.group.title}</h3><p>{gap.note??'在这些阶段记录之间实际发生的操作，点击展开完整步骤。'}</p>
     {#each gap.group.actions.slice(0,6) as action (action.id)}<div class="gap-preview"><span>{flowActionLabel(action)}</span><small>{action.status==='event'?'事件':traceTime(action.duration)}</small></div>{/each}
     {#if gap.group.actions.length>6}<p>另有 {gap.group.actions.length-6} 个已记录动作</p>{/if}
    </Tooltip.Content></Tooltip.Portal>
   </Tooltip.Root>
  {/each}
 </Tooltip.Provider>
 {#if !graph.stages.length&&!focusGroup}<div class="graph-empty">此请求未记录检索流程，请在 Trace 中查看执行动作。</div>{/if}
 {#if focusGroup&&panMax>0}
  <div class="graph-pan-control"><span>{firstVisible}–{Math.min(firstVisible+visibleSteps-1,focusGroup.actions.length)} / {focusGroup.actions.length}</span><input type="range" aria-label="浏览阶段步骤" min="0" max={panMax} step="1" value={clamp(focusPan,0,panMax)} on:input={moveRange}/></div>
 {:else if !focusGroup&&overviewMax>0}
  <div class="graph-pan-control"><span>浏览完整链路</span><input type="range" aria-label="浏览完整链路" min="0" max={overviewMax} step="1" value={pan} on:input={moveRange}/></div>
 {/if}
 <div class="trace-graph-help">{expandedKey?'滚动浏览子步骤 · 拖动旋转 · Shift 拖动平移 · Esc 返回总览':'点击展开 · 拖动旋转 · Shift 拖动平移'}</div>
 <div class="trace-graph-controls">
  <Button.Root class="outline icon-button" title="缩小" aria-label="缩小" onclick={()=>scale(.83)}>{@html icon('minimize')}</Button.Root>
  <Button.Root class="outline icon-button" title="放大" aria-label="放大" onclick={()=>scale(1.2)}>{@html icon('plus')}</Button.Root>
  <Button.Root class="outline camera-reset" title="重置视角" aria-label="重置视角" onclick={reset}>{@html icon('refresh')}<span class="reset-view-label">视角复位</span></Button.Root>
 </div>
 {@render drawerContent?.()}
 </div>
</div>
{#if hoverAction&&focusGroup}
 <div class="graph-label-card" role="tooltip" bind:this={hoverCard} style:left={cardLeft+'px'} style:top={cardTop+'px'} style:--label-color={(theme==='dark'?dark:light)[focusGroup.kind]??'#858c96'} on:pointerenter={cancelHide} on:pointerleave={scheduleHide}>
  <div class="label-card-meta"><span>阶段 {focusGroup.ordinal}</span><span>{focusGroup.actions.length} 个已记录动作</span></div>
  <h3>{focusGroup.title}</h3>
  <p class="label-card-purpose">{graph.stages.find(s=>s.action.id===focusGroup!.key)?.purpose??'查看本次从上一个阶段到下一个阶段的数据处理过程。'}</p>
  <div class="label-card-section label-card-nodes">
   <div class="label-card-section-title">阶段内步骤 <span>{focusGroup.resultOrder?'按结果记录顺序':'按开始记录顺序'}</span></div>
   <div class="label-step-scroll">
    {#each focusGroup.actions as action (action.id)}
     <div class="label-step-row" class:focused={action.id===hoverAction.id}><span>{flowActionLabel(action)}</span><small>{action.status==='event'?'事件':traceTime(action.duration)}</small></div>
    {/each}
   </div>
  </div>
  <div class="label-card-section"><div class="label-card-section-title"><strong>{flowActionLabel(hoverAction)}</strong><span>{statusLabel(hoverAction.status)} · {traceTime(hoverAction.duration)}</span></div>
   {#if executionPurpose(hoverAction)}<p class="label-card-purpose">{executionPurpose(hoverAction)}</p>{/if}
   {#if executionSummary(hoverAction)}<p class="actual-summary"><span>本次结果</span> {executionSummary(hoverAction)}</p>{/if}
   <dl>{#each executionFacts(hoverAction) as row}<dt>{row.label}</dt><dd>{row.value}</dd>{/each}</dl>
   {#if hoverAction.name==='store.fts5_bm25'}
    <div class="label-card-section"><McpTraceBm25 action={hoverAction} statistics={focusGroup.actions.find(action=>action.name==='store.scoped_rank')} compact onExplain={explain}/></div>
   {:else}
    <div class="label-card-section-title data-title">实际数据 <span>{recordedData(hoverAction).length} 项</span></div>
    {#each recordedData(hoverAction) as datum}<div class="label-card-record label-card-node-title"><strong>{datum.label}</strong><span>{datum.value}</span></div>{/each}
   {/if}
  </div>
  <div class="label-card-footer">{@html icon('route')}<span>实际服务端追踪</span><Button.Root class="outline" onclick={()=>{onSelect(hoverAction!.id);hide()}}>执行详情</Button.Root></div>
 </div>
{:else if hoverStage}
 <div class="graph-label-card" role="tooltip" bind:this={hoverCard} style:left={cardLeft+'px'} style:top={cardTop+'px'} style:--label-color={hoverColor??'#858c96'} on:pointerenter={cancelHide} on:pointerleave={scheduleHide}>
  <div class="label-card-meta"><span>阶段 {String(hoverIndex).padStart(2,'0')} / {String(graph.stages.length).padStart(2,'0')}</span><span>{hoverStage.action.name==='mcp.tool'?'输入问题':traceTime(hoverStage.action.duration)+' · '+statusLabel(hoverStage.action.status)}</span></div>
  <h3>{hoverStage.title}</h3>
  <p class="label-card-purpose">{hoverStage.purpose}</p>
  {#if expansionOrigins.length}<div class="label-card-section expansion-origin-summary">
   <div class="label-card-section-title">这些扩展词从哪里来</div>
   {#each expansionOrigins as origin}<div class="expansion-origin"><strong>{origin.source.title}</strong>
    {#if origin.source.sentence}<blockquote>{origin.source.sentence}</blockquote>{/if}
    <p>实际入选 {origin.terms.map(term=>'「'+term+'」').join('、')}</p>
    {#if origin.source.queryTerms.length}<p>同句命中的问题词 {origin.source.queryTerms.map(term=>'「'+term+'」').join('、')}</p>{/if}
   </div>{/each}
  </div>{/if}
  <div class="label-card-section">
   <div class="label-card-section-title">本次结果 <span>{hoverStage.nodes.length} 个数据项</span></div>
   <p class="actual-summary">{hoverStage.summary}</p>
   {#if hoverStage.facts.length}<dl>{#each hoverStage.facts as row}<dt>{row.label}</dt><dd>{row.value}</dd>{/each}</dl>{/if}
  </div>
  {#if hoverStage.action.name==='store.fts5_bm25'}
   <div class="label-card-section"><McpTraceBm25 action={hoverStage.action} statistics={groups.find(group=>group.key===hoverStage?.action.id)?.actions.find(action=>action.name==='store.scoped_rank')} compact onExplain={explain}/></div>
  {/if}
  {#if hoverRelations.length}
   <div class="label-card-section">
    <div class="label-card-section-title">阶段上下游关系</div>
    {#each hoverRelations as relation}
     <div class="stage-relation"><strong>{relation.title}</strong><p>{relation.summary}</p>{#if relation.examples.length}<small>{relation.examples.join('、')}</small>{/if}</div>
    {/each}
   </div>
  {/if}
  {#if hoverStage.nodes.length}
   <div class="label-card-section label-card-nodes">
    <div class="label-card-section-title">本阶段数据 <span>{hoverStage.nodes.length} 项</span></div>
    {#each hoverStage.nodes as n (n.key)}
     <div class="label-card-record">
      <div class="label-card-node-title"><strong>{n.title}{#if n.id!=null}<small>#{n.id}</small>{/if}</strong>{#if n.metric}<span>{n.metric}</span>{/if}</div>
      {#if n.next}<p class="label-card-next">{@html icon('forward')}<span>{n.next}</span></p>{/if}
      {#if hoverStage.action.name==='expansion.rank_terms'}
       <div class="expansion-origin"><dl>{#each n.facts as row}<dt>{row.label}</dt><dd>{row.value}</dd>{/each}</dl></div>
      {:else if n.facts.some(row=>row.label!=='候选 ID')||n.content}<details class="node-details"><summary>数据详情</summary>
       <dl>{#each n.facts.filter(row=>row.label!=='候选 ID') as row}<dt>{row.label}</dt><dd>{row.value}</dd>{/each}</dl>
       {#if n.content}<p class="label-excerpt">{n.content}</p>{/if}
      </details>{/if}
     </div>
    {/each}
   </div>
  {/if}
  <div class="label-card-footer">{@html icon('route')}<span>实际服务端追踪 · {hoverStage.summary}</span>{#if hoverStage.action.name!=='mcp.tool'}<Button.Root class="outline" onclick={()=>{onSelect(hoverStage!.action.id);hide()}}>详情</Button.Root>{/if}{#if groups.some(group=>group.key===hoverStage!.action.id)}<Button.Root class="outline" onclick={()=>{onExpand(hoverStage!.action.id);hide()}}>{expandedKey===hoverStage.action.id?'收起':'展开'}</Button.Root>{/if}</div>
 </div>
{/if}
{#if glossary}<McpTraceGlossary term={glossary} onClose={()=>glossary=undefined}/>{/if}
<style>
 .trace-graph{display:flex;flex-direction:column;flex:1;min-height:0;background:var(--color-panel);overflow:hidden}
 .focus-controls{display:flex;align-items:center;gap:4px;flex:none}.focus-controls :global(button){min-height:26px;height:26px;padding:3px 7px;font-size:11px}.focus-controls :global(button.active){background:var(--color-selected)}
 .graph-nav :global(.graph-return){display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:5px 10px;font-size:13px;font-weight:600;white-space:nowrap;flex:none;background:var(--color-paper);box-shadow:0 1px 3px var(--color-shadow)}
 .return-shortcut{font:10px var(--font-mono);color:var(--color-secondary);padding:1px 4px;border:1px solid var(--color-rule);border-radius:3px}
 .graph-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;padding:6px 10px;border-bottom:1px solid var(--color-rule);background:var(--color-paper)}
 .graph-title{font-size:13px;font-weight:600;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;min-width:0}.graph-title small{font-size:11px;font-weight:400;color:var(--color-secondary)}
 .graph-toolbar :global(.graph-stage-select){font-size:11px;max-width:min(52%,270px);min-height:26px;height:26px}
 .focus-explanation{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex:none;padding:10px 13px;border-bottom:1px solid var(--color-rule);background:var(--color-paper);color:var(--color-secondary);font-size:12px;line-height:1.55}.focus-explanation strong{color:var(--color-ink);font-size:12px;white-space:nowrap;font-weight:600}
 .graph-canvas{position:relative;flex:1;min-height:0;overflow:hidden;background-image:radial-gradient(var(--color-rule) .75px,transparent .75px);background-size:18px 18px}
 .graph-nav{position:absolute;top:10px;left:10px;z-index:3;display:flex;align-items:center;gap:8px;flex-wrap:wrap;max-width:calc(100% - 110px)}
 .view-mode{font-size:11px;white-space:nowrap;color:var(--color-secondary);margin-left:auto;flex:none}
 .stage-term{position:absolute;transform:translateX(-50%);font-size:11px;line-height:16px;white-space:nowrap;z-index:2;background:var(--color-paper);border-radius:2px}
 .graph-world{position:absolute;inset:0;pointer-events:none}
 .graph-overlay{position:relative;cursor:grab;touch-action:none}
 .graph-step-wrap{position:absolute;transform:translateX(-50%);width:112px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:2px;color:var(--color-ink);font-size:11px;z-index:2}
 :global(button.graph-step-label){max-width:100%;width:auto;min-width:0;min-height:0;padding:2px 3px;display:flex;flex-direction:column;gap:2px;align-items:center;justify-content:center;background:transparent;border:1px solid transparent;color:var(--color-ink);text-align:center;white-space:normal;line-height:1.25;font-size:11px;z-index:2}
 :global(button.graph-step-label:hover),:global(button.graph-step-label.active){background:var(--color-paper);border-color:var(--color-rule);border-radius:var(--radius-sm)}
 .step-title{font-weight:600;font-size:11px;line-height:1.3}
 :global(button.graph-gap){position:absolute;transform:translate(-50%,-50%);border:1px solid var(--color-rule);padding:1px 4px;min-width:23px;height:20px;border-radius:4px;background:var(--color-paper);font:10px var(--font-mono);color:var(--color-secondary);justify-content:center;z-index:1}
 :global(button.graph-gap.named){font:11px var(--font-body);color:var(--color-ink);min-width:86px;height:23px;padding:2px 6px}
 :global(button.graph-gap:hover),:global(button.graph-gap.active){border-color:var(--color-secondary);color:var(--color-ink);background:var(--color-selected)}
 :global(.graph-gap-tip){max-width:330px;padding:12px;border:1px solid var(--color-rule);border-radius:var(--radius-md);background:var(--color-paper);color:var(--color-ink);box-shadow:0 5px 18px var(--color-shadow);font:12px/1.5 var(--font-body);z-index:76}
 :global(.graph-gap-tip) h3{margin:4px 0;font-size:15px}:global(.graph-gap-tip) p{margin:4px 0 7px;color:var(--color-secondary)}
 .gap-preview{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-top:1px solid var(--color-rule)}.gap-preview small{color:var(--color-secondary);white-space:nowrap}
 canvas{width:100%;height:100%;display:block}
 .graph-overlay:active{cursor:grabbing}
 .graph-empty{position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center;color:var(--color-secondary);font-size:13px;pointer-events:none}
 .graph-pan-control{position:absolute;left:14px;right:202px;bottom:35px;display:flex;align-items:center;gap:10px;max-width:420px;padding:4px 9px;background:var(--color-paper);border:1px solid var(--color-rule);border-radius:var(--radius-sm);font:11px var(--font-mono);color:var(--color-secondary)}
 .graph-pan-control span{white-space:nowrap}.graph-pan-control input{flex:1;min-width:40px;accent-color:var(--color-secondary);cursor:ew-resize}
 .trace-graph-help{position:absolute;bottom:10px;left:12px;font-size:var(--text-small);color:var(--color-secondary);pointer-events:none}
 .trace-graph-controls :global(.camera-reset){display:inline-flex;align-items:center;gap:3px;height:30px;min-height:30px;padding:3px 7px;white-space:nowrap}
 .reset-view-label{font-size:11px;white-space:nowrap;margin-left:3px}
 .trace-graph-controls{position:absolute;right:8px;bottom:7px;display:flex;gap:4px}.trace-graph-controls :global(.icon-button){height:30px;min-height:30px;width:30px;background:var(--color-paper);border:1px solid var(--color-rule);border-radius:var(--radius-sm)}
 .graph-label-card{position:fixed;z-index:75;width:min(400px,calc(100vw - 24px));max-height:min(485px,calc(100dvh - 24px));overflow:auto;overscroll-behavior:contain;padding:14px 15px;background:var(--color-paper);border:1px solid var(--label-color);border-radius:12px;box-shadow:0 8px 24px var(--color-shadow);font-size:12px;line-height:1.55;color:var(--color-ink);scrollbar-width:thin}
 .label-card-meta{display:flex;align-items:center;justify-content:space-between;gap:10px;font:11px/1.5 var(--font-mono);font-variant-numeric:tabular-nums;color:var(--color-secondary)}
 .label-card-meta>span:first-child{color:var(--label-color);font-weight:600}
 .graph-label-card h3{font-size:16px;font-weight:600;margin:6px 0 4px;line-height:1.5}
 .actual-summary{margin:0 0 7px;color:var(--color-ink);font-size:12px;font-weight:600}.actual-summary>span{color:var(--color-secondary);font-weight:400;margin-right:4px}
 .stage-relation{padding:5px 0;border-bottom:1px solid var(--color-rule);overflow-wrap:anywhere}.stage-relation:last-child{border-bottom:0;padding-bottom:0}.stage-relation strong{font-size:11px;color:var(--label-color);font-weight:600}.stage-relation p{margin:2px 0;font-size:12px}.stage-relation small{font-size:11px;color:var(--color-secondary)}
 .label-card-purpose{margin:0 0 9px;color:var(--color-secondary)}
 .label-card-section{border-top:1px solid var(--color-rule);padding-top:9px;margin-top:9px}
 .label-card-section dl{display:grid;grid-template-columns:minmax(76px,1fr) minmax(0,2fr);gap:5px 10px;margin:0;font-size:12px}
 .label-card-section dt{color:var(--color-secondary)}
 .label-card-section dd{margin:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;word-break:break-word;text-align:right}
 .label-card-section-title{display:flex;justify-content:space-between;align-items:center;color:var(--color-secondary);font-size:11px;margin-bottom:5px}
 .label-card-node-title{display:flex;justify-content:space-between;gap:9px;align-items:baseline;min-width:0;overflow-wrap:anywhere}
 .label-card-node-title strong{font-size:12px;line-height:1.5;font-weight:550;min-width:0}
 .label-card-node-title small{margin-left:5px;color:var(--color-muted);font:10px var(--font-mono)}
 .label-card-node-title>span{font:600 11px/1.5 var(--font-mono);white-space:nowrap;color:var(--label-color)}
 .label-card-record{padding:8px 0;border-bottom:1px solid var(--color-rule)}
 .label-card-record:last-child{border-bottom:0;padding-bottom:0}
 .node-details{margin-top:5px;font-size:11px;color:var(--color-secondary)}.node-details summary{cursor:pointer;line-height:1.5}.node-details[open] summary{margin-bottom:7px}
 .label-step-scroll{max-height:145px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
 .label-step-row{display:flex;justify-content:space-between;gap:8px;align-items:baseline;padding:5px 6px;font-size:12px;border-bottom:1px solid var(--color-rule)}.label-step-row.focused{background:var(--color-selected);color:var(--color-ink);border-radius:var(--radius-sm)}.label-step-row small{font:11px var(--font-mono);color:var(--color-secondary);white-space:nowrap}.data-title{margin-top:9px}.label-card-section-title>strong{color:var(--color-ink);font-size:12px;font-weight:600}
 .label-card-next{display:flex;gap:5px;align-items:start;font-size:11px;line-height:1.5;margin:5px 0 0;color:var(--label-color);overflow-wrap:anywhere}
 .label-card-next :global(.icon),.label-card-footer :global(.icon){width:13px;height:13px;flex:none;margin-top:2px}
 .expansion-origin-summary .expansion-origin{margin-top:5px}.expansion-origin{margin-top:8px;font-size:11px;color:var(--color-secondary)}.expansion-origin>strong{display:block;color:var(--color-ink);font-size:12px;font-weight:500;overflow-wrap:anywhere;margin:3px 0}.expansion-origin blockquote{margin:6px 0;padding:6px 8px;border-left:2px solid var(--label-color);background:var(--color-panel);color:var(--color-ink);overflow-wrap:anywhere}.expansion-origin p{margin:4px 0 7px}.expansion-origin dl{font-size:11px;margin-top:8px}
 .label-excerpt{background:var(--color-panel);border-radius:var(--radius-sm);padding:7px 9px;margin:9px 0;color:var(--color-secondary);overflow-wrap:anywhere}
 .label-card-footer :global(button){margin-left:0;height:25px;min-height:25px;padding:3px 8px;font-size:11px}
 .label-card-footer>span{flex:1;min-width:0}
 .label-card-footer{display:flex;align-items:center;gap:7px;font-size:11px;color:var(--color-secondary);padding-top:9px;margin-top:9px;border-top:1px solid var(--color-rule)}
</style>
