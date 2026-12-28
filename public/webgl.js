// GPU point/edge scene in actual 3D coordinates. No generated nodes or telemetry.
export class GLScene{
 constructor(canvas){this.canvas=canvas;const gl=canvas.getContext('webgl',{antialias:true,alpha:false});if(!gl)throw Error('WebGL unavailable');this.gl=gl
 const shader=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('WebGL shader unavailable');return s}
 const vs=shader(gl.VERTEX_SHADER,`attribute vec3 p;attribute vec4 color;attribute float size;uniform vec2 viewport;uniform vec2 rotation;uniform vec2 pan;uniform float zoom;uniform float dpr;varying vec4 tint;void main(){float cy=cos(rotation.x),sy=sin(rotation.x),cx=cos(rotation.y),sx=sin(rotation.y);float x=p.x*cy+p.z*sy;float z=-p.x*sy+p.z*cy;float y=p.y*cx-z*sx;float depth=p.y*sx+z*cx;float s=min(viewport.x,viewport.y)*.33*zoom/(1.0+max(-.7,depth*.20));vec2 q=(vec2(x,-y)*s+vec2(pan.x,-pan.y))*2.0/viewport;gl_Position=vec4(q,depth*.2,1.0);gl_PointSize=size*dpr;tint=color;}`)
 const fs=shader(gl.FRAGMENT_SHADER,`precision mediump float;varying vec4 tint;uniform bool points;void main(){if(points&&distance(gl_PointCoord,vec2(.5))>.5)discard;gl_FragColor=tint;}`)
 const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('WebGL link unavailable');this.program=program;this.buffer=gl.createBuffer()
 this.attr=Object.fromEntries(['p','color','size'].map(k=>[k,gl.getAttribLocation(program,k)]));this.uni=Object.fromEntries(['viewport','rotation','pan','zoom','dpr','points'].map(k=>[k,gl.getUniformLocation(program,k)]))
 }
 draw(graph,camera,selected,highlight,w,h,dpr){const gl=this.gl;if(gl.isContextLost())return false;const c=this.canvas;c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);gl.viewport(0,0,c.width,c.height);gl.useProgram(this.program);const light=document.documentElement.dataset.theme==='light';gl.clearColor(...(light?[.93,.95,.97,1]:[.035,.06,.09,1]));gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL)
 const u=this.uni;gl.uniform2f(u.viewport,w,h);gl.uniform2f(u.rotation,camera.yaw,camera.pitch);gl.uniform2f(u.pan,camera.panX,camera.panY);gl.uniform1f(u.zoom,camera.zoom);gl.uniform1f(u.dpr,dpr)
 const nodes=new Map(graph.nodes.map(n=>[n.id,n])),data=[],put=(n,color,size,arr)=>arr.push(n.x,n.y,n.z,...color,size)
 for(const [a,b] of graph.edges){if(!nodes.has(a)||!nodes.has(b))continue;for(const n of [nodes.get(a),nodes.get(b)])put(n,light?[.4,.5,.6,1]:[.19,.31,.4,1],1,data)}
 const draw=(arr,mode,points)=>{gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(arr),gl.DYNAMIC_DRAW);for(const [key,count,offset] of [['p',3,0],['color',4,12],['size',1,28]]){gl.enableVertexAttribArray(this.attr[key]);gl.vertexAttribPointer(this.attr[key],count,gl.FLOAT,false,32,offset)}gl.uniform1i(u.points,points?1:0);gl.drawArrays(mode,0,arr.length/8)}
 draw(data,gl.LINES,false)
 const points=[];for(const n of graph.nodes){const color=n.status==='failed'||n.status==='revoked'?[.95,.31,.38,1]:n.status==='published'||n.status==='completed'?[.2,.8,.58,1]:n.type==='job'?[.65,.49,.94,1]:[.08,.73,.92,1];const active=n.id===selected||n.id===highlight;put(n,active?[1,.86,.4,1]:color,(n.type==='workspace'?22:n.type==='model'?18:12)+(active?8:0),points)}
 draw(points,gl.POINTS,true);return true
 }
}
