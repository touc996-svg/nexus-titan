import {GLScene} from './webgl.js'
// Perspective projection of actual nodes, not an animation of fabricated activity.
export function project(point,camera,width,height){
 const cy=Math.cos(camera.yaw),sy=Math.sin(camera.yaw),cx=Math.cos(camera.pitch),sx=Math.sin(camera.pitch)
 const x=point.x*cy+point.z*sy,z=-point.x*sy+point.z*cy,y=point.y*cx-z*sx,depth=point.y*sx+z*cx
 const scale= Math.min(width,height)*.33*camera.zoom/(1+Math.max(-.7,depth*.20))
 return {x:width/2+camera.panX+x*scale,y:height/2+camera.panY+y*scale,depth,scale}
}
export function layout(models,jobs){
 const nodes=[],edges=[]
 const modelList=models.slice(0,18),actualJobs=jobs.filter(j=>modelList.some(m=>m.id===j.model_id)).slice(0,20)
 nodes.push({id:'root',label:'TITAN workspace',type:'workspace',status:'current',x:0,y:-.85,z:0})
 for(const [i,m] of modelList.entries()){const angle=2*Math.PI*i/Math.max(1,modelList.length);nodes.push({id:m.id,label:m.name,type:'model',status:m.status,x:.88*Math.cos(angle),y:.03,z:.88*Math.sin(angle)});edges.push(['root',m.id])}
 for(const [i,j] of actualJobs.entries()){const parent=nodes.find(n=>n.id===j.model_id),angle=i*2.399;nodes.push({id:j.id,label:j.kind+' '+j.id.slice(0,6),type:'job',status:j.status,x:parent.x+.28*Math.cos(angle),y:.70+.09*(i%3),z:parent.z+.28*Math.sin(angle)});edges.push([j.model_id,j.id])}
 return {nodes,edges,omitted:Math.max(0,models.length-modelList.length)+Math.max(0,jobs.length-actualJobs.length)}
}
export class SpatialGraph{
 constructor(canvas,onSelect){this.canvas=canvas;this.onSelect=onSelect;this.camera={yaw:.42,pitch:.13,zoom:1,panX:0,panY:0};this.graph={nodes:[],edges:[]};this.hit=[];this.selected=null;this.highlight=null;this.drag=null;try{this.gl=new GLScene(canvas)}catch{this.gl=null}
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();document.getElementById('mode2d')?.click()})
  canvas.addEventListener('webglcontextrestored',()=>{try{this.gl=new GLScene(canvas);this.draw()}catch{document.getElementById('mode2d')?.click()}})
  canvas.addEventListener('pointerdown',e=>{this.drag={x:e.clientX,y:e.clientY,moved:false,pan:e.shiftKey||e.button===1};canvas.setPointerCapture(e.pointerId)})
  canvas.addEventListener('pointermove',e=>{if(!this.drag)return;const dx=e.clientX-this.drag.x,dy=e.clientY-this.drag.y;this.drag.x=e.clientX;this.drag.y=e.clientY;if(Math.abs(dx)+Math.abs(dy)>1)this.drag.moved=true;if(this.drag.pan){this.camera.panX+=dx;this.camera.panY+=dy}else{this.camera.yaw+=dx*.009;this.camera.pitch=Math.max(-1.2,Math.min(1.2,this.camera.pitch+dy*.009))}this.draw()})
  canvas.addEventListener('pointerup',e=>{if(this.drag&&!this.drag.moved){const box=canvas.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;const hit=[...this.hit].reverse().find(h=>Math.hypot(h.x-x,h.y-y)<h.radius+8);if(hit){this.selected=hit.node.id;this.onSelect(hit.node);this.draw()}}this.drag=null})
  canvas.addEventListener('pointercancel',()=>this.drag=null)
  canvas.addEventListener('wheel',e=>{e.preventDefault();this.camera.zoom=Math.max(.35,Math.min(3,this.camera.zoom*Math.exp(-e.deltaY*.001)));this.draw()},{passive:false})
  canvas.addEventListener('keydown',e=>{const key=e.key;if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','=','Escape'].includes(key))return;e.preventDefault();if(key==='ArrowLeft')this.camera.yaw-=.15;if(key==='ArrowRight')this.camera.yaw+=.15;if(key==='ArrowUp')this.camera.pitch=Math.max(-1.2,this.camera.pitch-.12);if(key==='ArrowDown')this.camera.pitch=Math.min(1.2,this.camera.pitch+.12);if(['+','='].includes(key))this.camera.zoom=Math.min(3,this.camera.zoom+.1);if(key==='-')this.camera.zoom=Math.max(.35,this.camera.zoom-.1);if(key==='Escape')return this.reset();this.draw()})
  new ResizeObserver(()=>this.draw()).observe(canvas)
 }
 setGraph(graph){this.graph=graph;this.draw()}
 reset(){this.camera={yaw:.42,pitch:.13,zoom:1,panX:0,panY:0};this.selected=null;this.draw()}
 draw(){const c=this.canvas;if(c.hidden)return;const w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;const dpr=Math.min(2,devicePixelRatio||1);if(this.gl){if(!this.gl.draw(this.graph,this.camera,this.selected,this.highlight,w,h,dpr)){document.getElementById('mode2d')?.click();return}this.hit=this.graph.nodes.map(n=>({node:n,...project(n,this.camera,w,h),radius:n.type==='workspace'?11:n.type==='model'?9:6})).sort((a,b)=>b.depth-a.depth);return}const ctx=c.getContext('2d');if(!ctx){document.getElementById('mode2d')?.click();return}c.width=w*dpr;c.height=h*dpr;ctx.scale(dpr,dpr)
  const css=getComputedStyle(document.documentElement),color=n=>css.getPropertyValue(n).trim()
  ctx.fillStyle=color('--canvas');ctx.fillRect(0,0,w,h)
  // Explicit scene graph and projected coordinates; no decorative nodes.
  const p=new Map(this.graph.nodes.map(n=>[n.id,{...project(n,this.camera,w,h),node:n}]))
  ctx.lineWidth=1.2;for(const [a,b] of this.graph.edges){if(!p.has(a)||!p.has(b))continue;const x=p.get(a),y=p.get(b);ctx.strokeStyle=color('--edge');ctx.beginPath();ctx.moveTo(x.x,x.y);ctx.lineTo(y.x,y.y);ctx.stroke()}
  this.hit=[];for(const v of [...p.values()].sort((a,b)=>b.depth-a.depth)){const {node:n,x,y}=v;const radius=n.type==='workspace'?11:n.type==='model'?9:6;const active=n.id===this.selected||n.id===this.highlight
   ctx.fillStyle=n.status==='failed'||n.status==='revoked'?color('--danger'):n.status==='published'||n.status==='completed'?color('--positive'):n.type==='job'?color('--violet'):color('--accent')
   ctx.beginPath();ctx.arc(x,y,radius,0,2*Math.PI);ctx.fill();if(active){ctx.strokeStyle=color('--accent');ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,radius+6,0,2*Math.PI);ctx.stroke()}
   if(n.type!=='job'||active||this.graph.nodes.length<10){ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillStyle=color('--fg');ctx.fillText(n.label.slice(0,28),x,y-radius-8)}
   this.hit.push({node:n,x,y,radius})
  }
  ctx.font='11px system-ui';ctx.textAlign='left';ctx.fillStyle=color('--muted');ctx.fillText('Drag: rotate  ·  Shift + drag: pan  ·  Scroll: zoom',12,h-12)
 }
}
export function architectureStages(a,vocabSize=0){
 if(!a)return []
 if(a.kind==='mlp'){let n=a.inputs;return [{label:'Input',shape:[n],params:0},...a.hidden.map((m,i)=>{const params=(n+1)*m;n=m;return {label:'Dense '+(i+1)+' · '+a.activation,shape:[m],params}}),{label:'Softmax output',shape:[a.classes],params:(n+1)*a.classes}]}
 if(a.kind==='cnn'){const h=a.height-a.kernel+1,w=a.width-a.kernel+1,flat=h*w*a.filters;return [{label:'Image input',shape:[a.height,a.width,1],params:0},{label:'Valid convolution · ReLU',shape:[h,w,a.filters],params:a.filters*(a.kernel*a.kernel+1)},{label:'Flatten',shape:[flat],params:0},{label:'Softmax output',shape:[a.classes],params:(flat+1)*a.classes}]}
 if(a.kind==='transformer'){const d=a.width,v=vocabSize||0;return [{label:'Token + position embed',shape:[a.context,d],params:(v+a.context)*d},{label:'Causal attention · '+a.heads+' heads',shape:[a.context,d],params:4*d*d},{label:'Residual FFN',shape:[a.context,d],params:d*a.ff+a.ff+a.ff*d+d},{label:'Next-token softmax',shape:[a.context,v||'?'],params:v?(d+1)*v:0}]}
 return [{label:'Input',shape:[a.inputs],params:0},...(a.hidden?[{label:'Dense · '+a.activation,shape:[a.hidden],params:(a.inputs+1)*a.hidden}]:[]),{label:'Sigmoid output',shape:[1],params:(a.hidden||a.inputs)+1}]
}
export function drawArchitecture(canvas,stages){
 const ctx=canvas.getContext('2d');if(!ctx)return;const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;const dpr=Math.min(2,devicePixelRatio||1);canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr)
 const css=getComputedStyle(document.documentElement),color=n=>css.getPropertyValue(n).trim(),n=stages.length
 ctx.fillStyle=color('--canvas');ctx.fillRect(0,0,w,h);if(!n)return
 const x=i=>((i+.5)/n)*w
 ctx.strokeStyle=color('--edge');ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x(0),h/2);ctx.lineTo(x(n-1),h/2);ctx.stroke()
 stages.forEach((s,i)=>{ctx.fillStyle=color('--surface2');ctx.strokeStyle=color('--accent');ctx.lineWidth=1;const r=Math.min(25,w/n*.29);ctx.fillRect(x(i)-r,h/2-r,r*2,r*2);ctx.strokeRect(x(i)-r,h/2-r,r*2,r*2);ctx.textAlign='center';ctx.fillStyle=color('--fg');ctx.font='11px system-ui';ctx.fillText(s.label,x(i),h/2-r-10,Math.max(35,w/n-6));ctx.fillStyle=color('--muted');ctx.fillText(s.shape.join(' × '),x(i),h/2+r+16,Math.max(35,w/n-6))})
}
export function architectureError(a){
 const integer=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi
 if(!a)return 'No architecture selected'
 if(a.kind==='mlp'){if(!integer(a.inputs,1,32)||!Array.isArray(a.hidden)||a.hidden.length<1||a.hidden.length>3||!a.hidden.every(n=>integer(n,2,32))||!integer(a.classes,2,6)||!['relu','tanh'].includes(a.activation))return 'MLP dimensions or activation are outside supported bounds.'}
 else if(a.kind==='cnn'){if(!integer(a.height,4,12)||!integer(a.width,4,12)||!integer(a.kernel,2,4)||a.kernel>Math.min(a.height,a.width)||!integer(a.filters,2,8)||!integer(a.classes,2,6))return 'Convolution kernel, dimensions or filter count are incompatible.'}
 else if(a.kind==='transformer'){if(!integer(a.context,4,24)||!integer(a.width,8,32)||!integer(a.heads,1,4)||a.width%a.heads!==0||!integer(a.ff,8,64))return 'Transformer width must divide evenly by the selected head count; check layer bounds.'}
 else if(a.kind===undefined){if(!integer(a.inputs,1,8)||!integer(a.hidden,0,12)||!['tanh','relu'].includes(a.activation))return 'V1 dense tensor dimensions are outside supported bounds.'}
 else return 'Unsupported architecture'
 return null
}
