/* Equal arc midpoint subdivision, reconstructed from the five planned strut groups. */
(() => {
 const canvas=document.getElementById('dome'), ctx=canvas.getContext('2d');
 if(!ctx) return;
 const TAU=Math.PI*2, sin=Math.sin,cos=Math.cos;
 let pts=[], triangles=[], sides=[], byPoint=new Map(), byEdge=new Set();
 const vtx=[[0,1,0]];
 for(let i=0;i<10;i++){
   let a=(i%5+(i>=5?.5:0))*TAU/5;
   vtx.push([2*cos(a)/Math.sqrt(5),(i>=5?-1:1)/Math.sqrt(5),2*sin(a)/Math.sqrt(5)]);
 }
 function addPoint(p){
   if(p[1]<-0.00001)return -1;
   let len=Math.hypot(...p);p=p.map(n=>n/len);
   const key=p.map(x=>Math.round(x*1e5)).join(',');
   if(!byPoint.has(key)){byPoint.set(key,pts.length);pts.push(p)}
   return byPoint.get(key);
 }
 function face(a,b,c){
   if(a<0||b<0||c<0)return;
   const i=triangles.length;
   triangles.push({v:[a,b,c],seed:(sin(i*521.61)+1)*.5});
   for(let [j,k] of [[a,b],[a,c],[c,b]]){
     let key=Math.min(j,k)+'/'+Math.max(j,k);
     if(!byEdge.has(key)){byEdge.add(key);sides.push([j,k])}
   }
 }
 function split(A,B,C){
   function midpoint(a,b){
     const sum=a.map((x,i)=>x+b[i]);return sum.map(x=>x/Math.hypot(...sum))
   }
   function quarter(a,b,c,k){
     if(!k)return face(addPoint(a),addPoint(b),addPoint(c));
     const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
     quarter(a,ab,ca,k-1);quarter(ab,b,bc,k-1);
     quarter(ca,bc,c,k-1);quarter(ab,bc,ca,k-1)
   }
   quarter(vtx[A],vtx[B],vtx[C],2);
 }
 for(let i=0;i<5;i++){
   let l=1+i,r=(i+1)%5+1;
   split(0,l,r);split(l,r,l+5);split(r,l+5,r+5);
 }
 window.frameDesign={points:pts,edges:sides};
 let yaw=.38,tilt=.288,drag=false,from,moved=false,target=yaw,frame=0;
 const M='#98efdf';
 function render(){
   const w=canvas.clientWidth,h=canvas.clientHeight; if(!w||!h)return;
   const dp=Math.min(2.5,window.devicePixelRatio||1);
   if(canvas.width!==Math.round(w*dp)||canvas.height!==Math.round(h*dp)){canvas.width=Math.round(w*dp);canvas.height=Math.round(h*dp)}
   ctx.setTransform(dp,0,0,dp,0,0); ctx.clearRect(0,0,w,h);
   const r=Math.min(w*.411,h*.593),cx=w/2,cy=h*.686;
   const project=([x,y,z])=>{
     const X=x*cos(yaw)-z*sin(yaw),Z=z*cos(yaw)+x*sin(yaw);
     return [cx+X*r,cy+r*(Z*sin(tilt)-y*cos(tilt)),Z*cos(tilt)+y*sin(tilt),X,y];
   };
   const P=pts.map(project);
   function stroke(a,b,color,width=1){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke()}
   function ring(rad,color,thick=.6,rz=sin(tilt)){
     ctx.strokeStyle=color;ctx.lineWidth=thick;ctx.beginPath();ctx.ellipse(cx,cy,rad,rad*rz,0,0,TAU);ctx.stroke();
   }
   ctx.save();ctx.setLineDash([3,5]);
   stroke([cx,cy-r-35],[cx,cy+r*sin(tilt)+15],'#97eed967',.8);
   stroke([cx-r*1.2,cy],[cx+r*1.2,cy],'#97eed950',.7);
   for(let t=0;t<3;t++){let a=TAU*(.09+t/6);stroke([cx-r*1.46*cos(a),cy-r*1.46*sin(a)*sin(tilt)],[cx+r*1.46*cos(a),cy+r*1.46*sin(a)*sin(tilt)],'#8ad4d846',.7)}
   ring(r*1.111,'#99e5db80');ring(r*.61,'#69d5ba70');ctx.restore();
   for(let n=0;n<120;n++){
     let a=TAU*n/120,len=n%5===0?.036:.015;
     stroke([cx+r*1.062*cos(a),cy+r*1.062*sin(a)*sin(tilt)],[cx+r*(1.062+len)*cos(a),cy+r*(1.062+len)*sin(a)*sin(tilt)],n%5===0?'#b8fff19c':'#a5eed764',.7)
   }
   ring(r*1.043,'#b8e8ef6a',.8);ring(r*.99,'#d6fff7a0',.75);
   ctx.save();ctx.setLineDash([2,5]);
   ctx.beginPath();ctx.arc(cx,cy,1.052*r,Math.PI,2*Math.PI);ctx.strokeStyle='#b2ede75f';ctx.stroke();ctx.restore();
   let order=triangles.map(({v,seed})=>{let p=v.map(i=>P[i]);return {p,seed,z:p.reduce((a,b)=>a+b[2],0)/3}});
   order.sort((a,b)=>a.z-b.z);
   for(let {p,seed,z} of order){
    const [a,b,c]=p;
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(c[0],c[1]);ctx.closePath();
    const light=Math.max(0,-a[3]*.56+a[4]*.75+z*.1);
    ctx.fillStyle=z<0?'rgba(32,116,124,.08)':'rgba('+(26+Math.round(light*22))+','+(110+Math.round(light*115))+','+(131+Math.round(light*89))+','+(.065+seed*.205+light*.035)+')';
    ctx.fill();
   }
   ctx.lineJoin='round';
   for(let [a,b] of sides){
     const p=P[a],q=P[b],z=(p[2]+q[2])*.5;
     const alpha=z<0?.16:Math.min(1,.66+.23*p[4]-.1*p[3]);
     stroke(p,q,'rgba(158,240,224,'+alpha+')',z>0?(w<450?.82:1.06):.62);
   }
   for(let [x,y,z] of P){
     if(z<-.03)continue;
     ctx.fillStyle='#e7fffa';ctx.beginPath();ctx.arc(x,y,(w<450?1.38:1.94),0,TAU);ctx.fill();
   }
   const ly=cy+r*sin(tilt)+Math.min(32,w*.054);ctx.save();
   for(let n of [-1,1]){
     const x=cx+n*r;
     ctx.setLineDash([2,4]);stroke([x,cy+3],[x,ly+7],'#92ccc485',.7);ctx.setLineDash([]);
     stroke([x,ly],[cx+n*36,ly],'#90c6bfb0',.8);
     stroke([x-3.5,ly+3.5],[x+3.5,ly-3.5],'#b1e3db',1.2);
   }
   ctx.fillStyle='#b0d6d0';ctx.textAlign='center';ctx.font='12px Mono, monospace';ctx.fillText('42 FT',cx,ly+4);
   ctx.restore();
 }
 function step(){
  frame=0;let d=target-yaw;yaw+=d*.16;
  if(Math.abs(d)<.001){yaw=target}else{frame=requestAnimationFrame(step)}
  render();
 }
 function rotate(by){target+=by;if(window.matchMedia('(prefers-reduced-motion:reduce)').matches)yaw=target;if(!frame)frame=requestAnimationFrame(step)}
 canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag=true;moved=false;from=e.clientX;canvas.setPointerCapture(e.pointerId);target=yaw;canvas.classList.add('grabbing')});
 canvas.addEventListener('pointermove',e=>{if(!drag)return;let d=e.clientX-from;if(Math.abs(d)>1)moved=true;from=e.clientX;yaw+=d/170;target=yaw;render()});
 function up(e){if(drag&&!moved&&e.type==='pointerup')rotate(.33);drag=false;canvas.classList.remove('grabbing')}
 canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);canvas.addEventListener('lostpointercapture',up);
 canvas.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Enter',' '].includes(e.key)){e.preventDefault();rotate(e.key==='ArrowLeft'?-.18:.18)}});
 document.querySelector('#rotate').addEventListener('click',()=>rotate(.31));
 new ResizeObserver(render).observe(canvas);document.fonts.ready.then(render);render();
})();
