function initIntroFragments(){
 // Rounded asymmetric polygons; none of the image masks is a rectangle.
 const shapes=[
  [[-130,-68],[28,-102],[132,-12],[82,104],[-98,83]],
  [[-126,27],[-3,-108],[133,-17],[72,100],[-104,86]],
  [[-122,-91],[116,-39],[89,101],[-66,85],[-136,6]],
  [[-132,-38],[-24,-105],[131,-64],[105,95],[-82,105]],
  [[-118,-83],[96,-109],[132,57],[22,101],[-132,43]]
 ];
 const rounded=pts=>{let d='';pts.forEach((b,i)=>{let a=pts[(i+pts.length-1)%pts.length],c=pts[(i+1)%pts.length],r=20,la=Math.hypot(a[0]-b[0],a[1]-b[1]),lc=Math.hypot(c[0]-b[0],c[1]-b[1]);let u=[b[0]+(a[0]-b[0])*r/la,b[1]+(a[1]-b[1])*r/la],v=[b[0]+(c[0]-b[0])*r/lc,b[1]+(c[1]-b[1])*r/lc];d+=(i?' L ':'M ')+u.join(' ')+' Q '+b.join(' ')+' '+v.join(' ')});return d+' Z'};
 const sample=d=>{let el=document.createElementNS('http://www.w3.org/2000/svg','path');el.setAttribute('d',d);let len=el.getTotalLength();return Array.from({length:96},(_,i)=>{let p=el.getPointAtLength(len*i/96);return [p.x,p.y]})};
 G.introFragments=Array.from({length:15},(_,i)=>{
  let source=i%3,target=sample(rounded(shapes[i%shapes.length]));
  return {i,source,sourcePoints:G.logos[source].points,target:align(G.logos[source].points,target),photo:i%8+1,angle:Math.PI*2*i/15-.15,rotation:Math.sin(i*3.7)*.20,size:.86+(i%4)*.055};
 });
}
function intro(t){
 const photoReveal=phase(t,.24,.48),shrink=lerp(1,.70,phase(t,0,.18));
 for(const f of G.introFragments){
  const start=.10+(Math.floor(f.i/3)%5)*.01,p=phase(t,start,start+.40);
  const drift=phase(t,.52,1.1),theta=f.angle+Math.sin(t*.72+f.i*.3)*.012*drift;
  const lock=t>=E['hero-lock']?Math.exp(-(t-E['hero-lock'])*16):0;
  const tx=960+Math.cos(theta)*(825+lock*10),ty=540+Math.sin(theta)*(455+lock*6);
  const rotation=f.rotation+Math.sin(t*.8+f.i)*.025*drift,cs=Math.cos(rotation),sn=Math.sin(rotation),sz=f.size;
  const pts=f.sourcePoints.map((v,j)=>{
   const ox=960+(v[0]-118)*900/236*shrink,oy=540+(v[1]-118)*900/236*shrink;
   const target=f.target[j],xx=target[0]*sz,yy=target[1]*sz;
   return [lerp(ox,tx+xx*cs-yy*sn,p),lerp(oy,ty+xx*sn+yy*cs,p)];
  });
  ctx.save();path(pts);ctx.fillStyle=G.logos[f.source].color;ctx.fill();
  // The image is revealed inside the exact same moving Logo-derived path.
  if(photoReveal>0){
   ctx.save();path(pts);ctx.clip();ctx.globalAlpha=photoReveal;
   const xs=pts.map(v=>v[0]),ys=pts.map(v=>v[1]);let x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y;
   cover(photos[f.photo],x,y,w,h);ctx.restore();
  }
  ctx.restore();
 }
 // A physically empty center provides contrast; no dark panel or rectangular mask.
 const a=E['hero-word'];
 if(t>=a){
  typeIn('视频灵感',960,425,164,t,a);
  typeIn('一搜就到。',960,640,182,t,a+.17,ICE);
  txt('ClipDen · 你的本地视频检索库',960,830,32,'#bdd0dc',500,'center',phase(t,1.05,1.3));
 }
}
