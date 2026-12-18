/** Shared orthographic camera for the WebGL geometry and the HTML/canvas labels. */
export interface WorldPoint {x:number;y:number;z:number}
export interface TraceCamera {
 width:number;height:number;scale:number;stretch:number;
 center:number;originX:number;originY:number;yaw:number;pitch:number;depthRange:number;
}
export function projectTracePoint(camera:TraceCamera,world:WorldPoint){
 const x=world.x-camera.center,y=world.y*camera.stretch,z=world.z;
 const h=x*Math.cos(camera.yaw)+z*Math.sin(camera.yaw);
 const d=-x*Math.sin(camera.yaw)+z*Math.cos(camera.yaw);
 const v=y*Math.cos(camera.pitch)-d*Math.sin(camera.pitch);
 const depth=y*Math.sin(camera.pitch)+d*Math.cos(camera.pitch);
 return {x:camera.originX+h*camera.scale,y:camera.originY+v*camera.scale,depth,world};
}

type Color=[number,number,number,number];
type Face={vertices:number[];depth:number};
function rgba(value:string,opacity:number):Color{
 const match=value.match(/^#([\da-f]{6})([\da-f]{2})?$/i);
 if(match){const rgb=parseInt(match[1],16);return [(rgb>>16&255)/255,(rgb>>8&255)/255,(rgb&255)/255,opacity*(match[2]?parseInt(match[2],16)/255:1)];}
 const rgb=value.match(/^rgba?\(\s*([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[, /]+([\d.]+))?\s*\)$/);
 if(rgb)return [Number(rgb[1])/255,Number(rgb[2])/255,Number(rgb[3])/255,opacity*Number(rgb[4]??1)];
 return [.48,.52,.58,opacity];
}
const vertexShader=`
attribute vec3 a_position;
attribute vec4 a_color;
attribute float a_size;
uniform vec2 u_viewport;
uniform vec2 u_origin;
uniform vec2 u_yaw;
uniform vec2 u_pitch;
uniform float u_center;
uniform float u_scale;
uniform float u_stretch;
uniform float u_depthRange;
uniform float u_dpr;
varying vec4 v_color;
void main(){
 float x=a_position.x-u_center;
 float y=a_position.y*u_stretch;
 float z=a_position.z;
 float h=x*u_yaw.x+z*u_yaw.y;
 float d=-x*u_yaw.y+z*u_yaw.x;
 float v=y*u_pitch.x-d*u_pitch.y;
 float depth=y*u_pitch.y+d*u_pitch.x;
 vec2 screen=u_origin+vec2(h,v)*u_scale;
 gl_Position=vec4(2.0*screen.x/u_viewport.x-1.0,1.0-2.0*screen.y/u_viewport.y,depth/u_depthRange,1.0);
 gl_PointSize=a_size*u_dpr;
 v_color=a_color;
}`;
const fragmentShader=`
precision mediump float;
varying vec4 v_color;
uniform bool u_points;
void main(){
 if(u_points){
  float r=length(gl_PointCoord-vec2(.5));
  if(r>.5)discard;
  gl_FragColor=vec4(v_color.rgb,v_color.a*(1.0-smoothstep(.35,.5,r)));
 }else gl_FragColor=v_color;
}`;

/** Draws actual depth-tested XYZ geometry. Thin translucent slabs preserve the
 * recorded data links, while their side faces provide a visible layer depth. */
export class TraceSceneRenderer {
 private gl:WebGLRenderingContext;
 private program:WebGLProgram;
 private buffer:WebGLBuffer;
 private position:number;
 private color:number;
 private size:number;
 private lines:number[]=[];
 private points:number[]=[];
 private faces:Face[]=[];
 private dpr=1;
 private camera!:TraceCamera;
 private uniforms:Record<string,WebGLUniformLocation|null>={};

 constructor(private canvas:HTMLCanvasElement){
  const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:true});
  if(!gl)throw new Error('WebGL unavailable');
  this.gl=gl;
  const compile=(type:number,source:string)=>{
   const shader=gl.createShader(type);
   if(!shader)throw new Error('Unable to create WebGL shader');
   gl.shaderSource(shader,source);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw new Error(message??'WebGL shader failed');}
   return shader;
  };
  const vertex=compile(gl.VERTEX_SHADER,vertexShader),fragment=compile(gl.FRAGMENT_SHADER,fragmentShader),program=gl.createProgram();
  if(!program)throw new Error('Unable to create WebGL program');
  gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);
  gl.deleteShader(vertex);gl.deleteShader(fragment);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)??'WebGL program failed');
  this.program=program;
  const buffer=gl.createBuffer();if(!buffer)throw new Error('Unable to create WebGL buffer');this.buffer=buffer;
  this.position=gl.getAttribLocation(program,'a_position');this.color=gl.getAttribLocation(program,'a_color');this.size=gl.getAttribLocation(program,'a_size');
  for(const name of ['viewport','origin','yaw','pitch','center','scale','stretch','depthRange','dpr','points'])this.uniforms[name]=gl.getUniformLocation(program,'u_'+name);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0,0,0,0);
 }
 resize(width:number,height:number,dpr:number){
  this.dpr=dpr;this.canvas.width=Math.round(width*dpr);this.canvas.height=Math.round(height*dpr);
  this.gl.viewport(0,0,this.canvas.width,this.canvas.height);
 }
 clear(){this.gl.depthMask(true);this.gl.clear(this.gl.COLOR_BUFFER_BIT|this.gl.DEPTH_BUFFER_BIT);}
 begin(camera:TraceCamera){this.camera=camera;this.lines=[];this.points=[];this.faces=[];}
 private vertex(target:number[],point:WorldPoint,color:Color,size=1){target.push(point.x,point.y,point.z,...color,size);}
 line(a:WorldPoint,b:WorldPoint,color:string,opacity=1){const c=rgba(color,opacity);this.vertex(this.lines,a,c);this.vertex(this.lines,b,c);}
 point(point:WorldPoint,color:string,radius:number,opacity=1){this.vertex(this.points,point,rgba(color,opacity),2*radius);}
 plate(corners:WorldPoint[],fill:string,stroke:string,opacity:number){
  if(corners.length!==4)return;
  // The original Y/Z sheet has an actual X thickness, so even a near-edge
  // view shows the side of a layer and its spatial order.
  const halfThickness=4;
  const front=corners.map(p=>({...p,x:p.x-halfThickness}));
  const back=corners.map(p=>({...p,x:p.x+halfThickness}));
  const color=rgba(fill,opacity),edge=rgba(stroke,opacity);
  const face=(points:WorldPoint[],side=false)=>{
   const vertices:number[]=[],fillColor:Color=side?[color[0],color[1],color[2],Math.min(.55,color[3]*1.8)]:color;
   for(const index of [0,1,2,0,2,3])this.vertex(vertices,points[index],fillColor);
   const depth=points.reduce((sum,p)=>sum+projectTracePoint(this.camera,p).depth,0)/points.length;
   this.faces.push({vertices,depth});
  };
  const edgeLine=(a:WorldPoint,b:WorldPoint)=>{this.vertex(this.lines,a,edge);this.vertex(this.lines,b,edge);};
  face(front);face(back);
  for(let i=0;i<4;i++){
   const j=(i+1)%4;
   face([front[i],front[j],back[j],back[i]],true);
   edgeLine(front[i],front[j]);edgeLine(back[i],back[j]);edgeLine(front[i],back[i]);
  }
 }
 render(){
  const gl=this.gl,camera=this.camera,u=this.uniforms;
  this.clear();gl.useProgram(this.program);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
  gl.uniform2f(u.viewport,camera.width,camera.height);gl.uniform2f(u.origin,camera.originX,camera.originY);
  gl.uniform2f(u.yaw,Math.cos(camera.yaw),Math.sin(camera.yaw));gl.uniform2f(u.pitch,Math.cos(camera.pitch),Math.sin(camera.pitch));
  gl.uniform1f(u.center,camera.center);gl.uniform1f(u.scale,camera.scale);gl.uniform1f(u.stretch,camera.stretch);
  gl.uniform1f(u.depthRange,camera.depthRange);gl.uniform1f(u.dpr,this.dpr);
  const stride=8*Float32Array.BYTES_PER_ELEMENT;
  gl.enableVertexAttribArray(this.position);gl.vertexAttribPointer(this.position,3,gl.FLOAT,false,stride,0);
  gl.enableVertexAttribArray(this.color);gl.vertexAttribPointer(this.color,4,gl.FLOAT,false,stride,3*4);
  gl.enableVertexAttribArray(this.size);gl.vertexAttribPointer(this.size,1,gl.FLOAT,false,stride,7*4);
  const draw=(vertices:number[],mode:number)=>{
   if(!vertices.length)return;
   gl.uniform1i(u.points,mode===gl.POINTS?1:0);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.DYNAMIC_DRAW);gl.drawArrays(mode,0,vertices.length/8);
  };
  // Points and links use the depth buffer. Transparent layer faces are then
  // composited in camera-depth order, retaining visibility through the slabs.
  gl.depthMask(true);draw(this.lines,gl.LINES);draw(this.points,gl.POINTS);
  gl.depthMask(false);this.faces.sort((a,b)=>b.depth-a.depth);draw(this.faces.flatMap(face=>face.vertices),gl.TRIANGLES);gl.depthMask(true);
 }
 dispose(){this.gl.deleteBuffer(this.buffer);this.gl.deleteProgram(this.program);}
}
