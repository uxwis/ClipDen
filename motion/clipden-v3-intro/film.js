'use strict';
const canvas=document.querySelector('#film'),ctx=canvas.getContext('2d',{alpha:false}),W=1920,H=1080;
const BG='#202022',WHITE='#edf4f8',ICE='#9adcf7',INK='#1f2b38',PALE='#eaf3f8';
const clamp=x=>Math.max(0,Math.min(1,x)),lerp=(a,b,p)=>a+(b-a)*p;
const q=x=>{x=clamp(x);return x*x*x*(x*(x*6-15)+10)},smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
const phase=(t,a,b)=>q((t-a)/(b-a)),out=x=>1-(1-clamp(x))**4;
const spring=x=>{x=clamp(x);return x>=1?1:1-Math.exp(-8*x)*Math.cos(10*x)},pop=(t,a,d=.38)=>t<a?0:Math.max(.04,spring((t-a)/d));
let G,M,SH,E={},SC={},photos=[],trace=[];
const selected=[27,53,80],photoIds=[1,7,8];
const words='森林 晨光 城市 海岸 沙丘 雨天 峡谷 夜景 人像 建筑 云海 旅行 航拍 光影 公路 海浪 街头 日常 远景 运动 露营 落日 湖泊 草原 汽车 咖啡 室内 日出 步行 花园 天空 水面 极简 星空 沙滩 植物 广角 倒影 雪山 暖色 慢镜头 故事 背影 自然 宁静 探索 人物 光线 风景 纪录 生活 徒步 秋天 海岛 逆光 夕阳 浪花 候鸟 高原 公园 地铁 窗边'.split(' ');
const colors=['#557489','#82b5ce','#9adcf7','#3e566c','#c1e5f5','#7898ab','#334758','#b2d7e8'];
function rr(x,y,w,h,r=20){ctx.beginPath();ctx.roundRect(x,y,w,h,r)}
function panel(x,y,w,h,r=20,fill='#2a3037',stroke=null){rr(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1.6;ctx.stroke()}}
function txt(s,x,y,size=50,col=WHITE,weight=600,align='center',alpha=1){ctx.save();ctx.globalAlpha*=clamp(alpha);ctx.fillStyle=col;ctx.font=`${weight} ${size}px "Microsoft YaHei","Segoe UI",sans-serif`;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(s,x,y);ctx.restore()}
function cover(img,x,y,w,h){let s=Math.max(w/img.width,h/img.height);ctx.drawImage(img,x+(w-img.width*s)/2,y+(h-img.height*s)/2,img.width*s,img.height*s)}
function pic(id,x,y,w,h,r=24){ctx.save();rr(x,y,w,h,r);ctx.clip();cover(photos[id],x,y,w,h);ctx.restore()}
function path(p){ctx.beginPath();p.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath()}
function gradient(x,y,x2,y2,stops){let g=ctx.createLinearGradient(x,y,x2,y2);stops.forEach(([a,c])=>g.addColorStop(a,c));return g}
function logo(x,y,size,alpha=1){ctx.save();ctx.globalAlpha*=alpha;ctx.translate(x-size/2,y-size/2);ctx.scale(size/236,size/236);G.logos.forEach(g=>{ctx.fillStyle=g.color;ctx.fill(new Path2D(g.d))});ctx.restore()}
function label(s,x,y,w=188,col=ICE){panel(x-w/2,y-35,w,70,22,col);txt(s,x,y,31,INK,600)}
function cursor(x,y,press=0){ctx.save();ctx.translate(x,y);path([[0,0],[8,44],[20,30],[34,43],[42,34],[28,22],[45,16]]);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.stroke();if(press>0){ctx.beginPath();ctx.arc(0,0,15+press*40,0,Math.PI*2);ctx.strokeStyle=`rgba(32,175,255,${1-press})`;ctx.stroke()}ctx.restore()}
function pulse(t,a,d=.28){return t<a||t>a+d?0:Math.sin((t-a)/d*Math.PI)*Math.exp(-(t-a)*5)}
function typeIn(s,x,y,size,t,a,col=WHITE){let p=pop(t,a,.32);if(!p)return;ctx.save();ctx.translate(x,y+35*(1-Math.min(p,1)));ctx.scale(.86+.14*p,.86+.14*p);txt(s,0,0,size,col,650);ctx.restore()}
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

function box(x,y,t){
 const open=phase(t,E.grab-.20,E.grab+.10)*(1-phase(t,E.drop2+.08,E.drop2+.32));let lid=open*1.9;
 let bump=pulse(t,E.drop,.30)+pulse(t,E.drop2,.30);ctx.save();ctx.translate(x,y);ctx.scale(1+bump*.045,1-bump*.055);
 ctx.save();ctx.scale(1,.23);let glow=ctx.createRadialGradient(0,320,5,0,320,280);glow.addColorStop(0,'#63bde980');glow.addColorStop(1,'#63bde900');ctx.fillStyle=glow;ctx.fillRect(-330,0,660,680);ctx.restore();
 const pr=(xx,yy,zz)=>[xx+zz*.32,-yy+zz*.38];
 const face=(pts,fill,stroke='#ffffffcc')=>{let pp=pts.map(p=>pr(...p));ctx.beginPath();pp.forEach((b,i)=>{let a=pp[(i+pp.length-1)%pp.length],c=pp[(i+1)%pp.length],r=6,la=Math.hypot(a[0]-b[0],a[1]-b[1]),lc=Math.hypot(c[0]-b[0],c[1]-b[1]),u=[b[0]+(a[0]-b[0])*r/la,b[1]+(a[1]-b[1])*r/la],v=[b[0]+(c[0]-b[0])*r/lc,b[1]+(c[1]-b[1])*r/lc];if(i===0)ctx.moveTo(...u);else ctx.lineTo(...u);ctx.quadraticCurveTo(...b,...v)});ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke()};
 face([[-180,0,-90],[180,0,-90],[180,205,-90],[-180,205,-90]],gradient(0,-230,0,0,[[0,'#e3f8ff'],[1,'#71a6c4']]));
 face([[-180,205,-90],[180,205,-90],[180,205,90],[-180,205,90]],'#16364c','#7fb6d4');
 face([[-180,0,-90],[-180,0,90],[-180,205,90],[-180,205,-90]],gradient(-220,-200,-130,40,[[0,'#f0fcffdd'],[.5,'#81bdd7cc'],[1,'#d3edfa']]));
 face([[180,0,-90],[180,0,90],[180,205,90],[180,205,-90]],gradient(120,-200,230,0,[[0,'#8cb4cce8'],[1,'#467493']]));
 // Lid is a hinged plane in the same projected 3D coordinates.
 const ly=205+180*Math.sin(lid),lz=-90+180*Math.cos(lid);
 face([[-180,205,-90],[180,205,-90],[180,ly,lz],[-180,ly,lz]],gradient(0,-365,0,-150,[[0,'#f5fcff'],[.42,'#badfebdd'],[1,'#6c9bbadd']]));
 face([[-180,0,90],[180,0,90],[180,205,90],[-180,205,90]],gradient(-190,-180,190,35,[[0,'#f4fcffeb'],[.35,'#d2eaf5da'],[.68,'#9ec8e1dc'],[1,'#749cb9']]));
 ctx.save();path([pr(-174,200,90),pr(174,200,90),pr(174,174,90),pr(-174,174,90)]);ctx.fillStyle='#ffffff78';ctx.fill();ctx.restore();
 ctx.save();path([[-145,-165],[-80,-165],[80,30],[15,30]]);ctx.fillStyle='#ffffff25';ctx.fill();ctx.strokeStyle='#ffffffb0';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-140,-150);ctx.lineTo(-140,10);ctx.stroke();ctx.restore();logo(28,-88,73,.94);txt('ClipDen',28,-24,20,'#35576e',600);panel(-110,18,270,8,4,'#3c647e38');
 if(t>E.drop){let count=t>E.drop2?3:1;let p=pop(t,t>E.drop2?E.drop2:E.drop,.25);ctx.save();ctx.translate(205,-225);ctx.scale(p,p);panel(-46,-29,92,58,29,INK);txt('+'+count,0,0,28,WHITE,650);ctx.restore()}
 ctx.restore();
}
function collect(t){
 ctx.fillStyle=PALE;ctx.fillRect(0,0,W,H);let enter=out((t-E.collect)/.28);ctx.save();ctx.translate(0,70*(1-enter));
 typeIn('按住 Shift，随手一拖。',960,155,91,t,E.collect,INK);txt('原文件留在原处，灵感即刻收好。',960,260,31,'#617488',400);
 const shift=phase(t,E.grab-.1,E.grab+.1);panel(206,895,150,69,17,shift?INK:'#fff','#a6bdca');txt('Shift',281,929,31,shift?WHITE:INK,650);txt('拖入 ClipDen',389,929,30,'#60758a',500,'left');
 const x=175,y=370;ctx.save();ctx.translate(x,y);ctx.rotate(-.022*(1-phase(t,E.drop,E.drop+.3)));panel(0,0,700,413,28,'#ffffff','#c2d4df');txt('旅途素材',35,43,27,INK,600,'left');
 [8,7,1].forEach((id,j)=>{let yy=87+j*98;panel(20,yy,660,84,14,j===0&&t>E.grab?'#d3ebfa':'#f0f5f8');pic(id,30,yy+8,110,68,8);txt(['山顶日出.mov','穿云日光.mp4','雾中松林.mp4'][j],162,yy+42,26,INK,500,'left');txt(['00:21','00:36','00:28'][j],646,yy+42,20,'#7d8d99',400,'right')});ctx.restore();
 box(1410,750,t);
 [E.drop,E.drop2].forEach((end,j)=>{let start=end-.5;if(t>=start&&t<end){let p=q((t-start)/.5);let xx=lerp(540,1410,p),yy=lerp(540+j*40,595,p)-240*4*p*(1-p);let sc=1.06-.51*p*p;ctx.save();ctx.translate(xx,yy);ctx.rotate((-14+38*p)*(1-p)*Math.PI/180);ctx.scale(sc,sc);ctx.globalAlpha=Math.min(1,(1-p)/.1);pic(j?7:8,-95,-62,190,124,17);ctx.strokeStyle='#fff';ctx.lineWidth=3;rr(-95,-62,190,124,17);ctx.stroke();ctx.restore()}});
 if(t<E.drop-.5)cursor(570,505, t>E.grab&&t<E.grab+.25?(t-E.grab)/.25:0);
 if(t>E.drop2+.1)txt('已收好，AI 接着处理。',1410,890,30,'#3b677f',550,'center',phase(t,E.drop2+.1,E.drop2+.3));
 ctx.restore();
}
function ai(t){
 const enter=out((t-E.ai)/.26),exit=phase(t,SC.ai.end-.18,SC.ai.end),x=lerp(2100,130,enter),y=340,w=1110,h=625;
 typeIn('AI 看懂画面。',960,132,102,t,E.ai);txt('自动生成中文标签与摘要',960,241,34,'#a9bdcc',400);
 ctx.save();ctx.translate(x+w/2,y+h/2);ctx.rotate(.05*(1-enter));ctx.scale(.93+.07*enter,.93+.07*enter);
 rr(-w/2,-h/2,w,h,28);ctx.clip();cover(photos[8],-w/2,-h/2,w,h);
 const scanVisible=t>=E['scan-start']&&t<E.tag1;
 if(scanVisible){let p=(t-E['scan-start'])/(E.tag1-E['scan-start']);let sy=-h/2+p*h;ctx.fillStyle=gradient(0,sy-80,0,sy,[[0,'#9adcf700'],[1,'#9adcf770']]);ctx.fillRect(-w/2,sy-80,w,80);ctx.fillStyle='#d9f6ff';ctx.fillRect(-w/2,sy,w,3);}
 if(t>E['scan-pass']){let p=pop(t,E['scan-pass'],.28);let bx=30,by=40;ctx.globalAlpha=phase(t,E['scan-pass'],E['scan-pass']+.15);ctx.strokeStyle=ICE;ctx.lineWidth=2;rr(bx-80*p,by-135*p,160*p,270*p,8);ctx.stroke();txt('人物',bx,by-160,23,WHITE,500)}
 ctx.restore();
 const entries=[['山川',E.tag1],['日出',E.tag2],['徒步',E.tag3]];
 entries.forEach(([s,a],j)=>{let p=pop(t,a,.30);if(p){ctx.save();ctx.translate(1530,436+j*128);ctx.scale(p,p);label(s,0,0,350,colors[j+1]);ctx.restore()}});
 if(t>E['ai-done']){txt('日出照亮山脊，',1350,864,30,'#c4d0d9',400,'left',phase(t,E['ai-done'],E['ai-done']+.18));txt('徒步者向山顶前行。',1350,911,30,'#c4d0d9',400,'left',phase(t,E['ai-done'],E['ai-done']+.18))}
 txt('配置视觉模型后自动分析 · 演示画面',960,1026,22,'#8b9aa6',400);
 return {picture_settled:enter===1,scan_visible:scanVisible,scan_clipped:true};
}
function claim(t){ctx.fillStyle=PALE;ctx.fillRect(0,0,W,H);let leave=phase(t,SC.claim.end-.15,SC.claim.end);ctx.save();ctx.translate(-leave*2000,0);typeIn('每一帧，',960,410,166,t,E.claim,INK);typeIn('都有可找的线索。',960,635,132,t,E.claim2,'#247ca9');ctx.restore()}
function area(p){return p.reduce((s,a,i)=>{let b=p[(i+1)%p.length];return s+a[0]*b[1]-b[0]*a[1]},0)}
function align(a,b){if(area(a)*area(b)<0)b=b.slice().reverse();let norm=p=>{let x=p.reduce((s,v)=>s+v[0],0)/p.length,y=p.reduce((s,v)=>s+v[1],0)/p.length,z=Math.max(...p.map(v=>Math.hypot(v[0]-x,v[1]-y)));return p.map(v=>[(v[0]-x)/z,(v[1]-y)/z])};let aa=norm(a),bb=norm(b),best=Infinity,shift=0;for(let j=0;j<96;j++){let d=aa.reduce((s,p,i)=>s+(p[0]-bb[(i+j)%96][0])**2+(p[1]-bb[(i+j)%96][1])**2,0);if(d<best){best=d;shift=j}}return a.map((_,i)=>b[(i+shift)%96])}
function tile(i,t){
 const g=G.tiles[i],si=selected.indexOf(i),cx=g.left+g.width/2,cy=g.top+g.height/2;
 const stages=[E['wall-start'],E['wall-start']+.28,E['wall-pulse'],E['wall-pulse2'],E['wall-pulse3'],E['wall-full']-.30];
 const group=g.group,arrival=stages[group]+(i%4)*.018;let p=pop(t,arrival,.24);if(!p)return null;
 let zoom=lerp(1.4,1,phase(t,E['wall-start'],E['wall-full'])),x=960+(cx-960)*zoom,y=540+(cy-540)*zoom,s=p*zoom,rot=(1-Math.min(p,1))*(i%2?-.25:.25),alpha=1;
 const peak=E['fire-peak'],start=peak-.23,charge=phase(t,E['search-click'],start);x=lerp(x,960+(cx-960)*.94,charge);y=lerp(y,540+(cy-540)*.94,charge);s*=1-.04*charge;
 if(t>=start&&si<0){const u=clamp((t-start)/.46),theta=Math.atan2(cy-540,cx-960)+(i%5-2)*.09,travel=2100*smooth(u);x+=Math.cos(theta)*travel;y+=Math.sin(theta)*travel;rot+=u*(i%2?-1:1)*(1+i%3*.5);s*=1+.6*u;alpha=1-phase(t,peak+.10,peak+.38)}
 if(t>=start&&si>=0){let v=out((t-start)/(E.results-start));x=lerp(960+(cx-960)*.94,[510,960,1410][si],v);y=lerp(540+(cy-540)*.94,600,v);s=lerp(.96,Math.min(385/g.width,385/g.height),v)}
 if(alpha<=0)return null;
 const morph=phase(t,E.morph,E.logo);let pts=g.points.map(v=>[(v[0]-g.width/2)*s+x,(v[1]-g.height/2)*s+y]);
 if(si>=0&&morph){pts=pts.map((v,j)=>[lerp(v[0],960+(g.target[j][0]-118)*1.45,morph),lerp(v[1],330+(g.target[j][1]-118)*1.45,morph)]);rot=0}
 ctx.save();ctx.globalAlpha=alpha;ctx.translate(x,y);ctx.rotate(rot);ctx.translate(-x,-y);path(pts);ctx.fillStyle=si>=0&&morph?G.logos[si].color:colors[i%8];ctx.fill();
 if((si>=0&&t>=start)||i%9===2){ctx.save();path(pts);ctx.clip();ctx.globalAlpha*=(si>=0?1-morph:.50);cover(photos[si>=0?photoIds[si]:i%8+1],x-g.width*s/2,y-g.height*s/2,g.width*s,g.height*s);ctx.restore()}
 if(t<E.morph+.15){ctx.globalAlpha*=1-phase(t,E.morph,E.morph+.15);let lx=x+(g.label.x-g.width/2)*s,ly=y+(g.label.y-g.height/2)*s;txt(si>=0?'山川':words[i%words.length],lx,ly,Math.min(42,g.label.width*s*.34),si>=0&&t>=start?'#fff':i%8===0||i%8===3||i%8===6?WHITE:INK,600)}
 ctx.restore();return {id:i,x,y,scale:s,alpha,morph};
}
function wall(t){let tiles=[];for(let i=0;i<96;i++){let p=tile(i,t);if(p)tiles.push(p)}
 const peak=E['fire-peak'];if(t>=peak-.1&&t<peak+.45){let u=(t-peak+.1)/.55;ctx.save();ctx.globalAlpha=(1-u)*.7;ctx.strokeStyle=ICE;ctx.lineWidth=3*(1-u);for(let i=0;i<32;i++){let a=i*Math.PI/16,r=150+u*1500;ctx.beginPath();ctx.moveTo(960+Math.cos(a)*r,540+Math.sin(a)*r);ctx.lineTo(960+Math.cos(a)*(r+80+u*120),540+Math.sin(a)*(r+80+u*120));ctx.stroke()}ctx.restore()}
 return tiles;
}
function search(t){
 let a=out((t-E.search)/.22)*(1-phase(t,E.morph-.16,E.morph));ctx.save();ctx.globalAlpha=a;ctx.translate(0,-65*(1-out((t-E.search)/.22)));ctx.shadowBlur=30;ctx.shadowColor='#0009';panel(460,85,1000,118,59,'#20242b','#badff599');ctx.shadowBlur=0;
 ctx.strokeStyle=ICE;ctx.lineWidth=3;ctx.beginPath();ctx.arc(515,141,15,0,Math.PI*2);ctx.moveTo(526,152);ctx.lineTo(539,165);ctx.stroke();
 let word=t<E['search-click']-.4?'搜你想要的画面':t<E['search-click']-.2?'山':'山川';txt(word,578,146,40,word.length>2?'#a2b4c4':WHITE,500,'left');panel(1314,111,104,66,18,t>=E['search-click']?ICE:'#415264');txt('↵',1366,143,42,t>=E['search-click']?INK:WHITE);
 if(t<E['search-click']+.3)cursor(1376,162,t>E['search-click']?(t-E['search-click'])/.3:0);
 if(t>=E['result-copy']){typeIn('找画面，不必记文件名。',960,314,76,t,E['result-copy']);txt('山川 · 3 个匹配视频',960,881,32,'#a6c3d6',500)}ctx.restore();
}
function brand(t){
 if(t>=E.name)typeIn('ClipDen',960,615,148,t,E.name);
 if(t>=E.subtitle)typeIn('你的本地视频检索库',960,788,49,t,E.subtitle);
 if(t>=E.url)typeIn('https://wiws.me',960,920,38,t,E.url,ICE);
}
function draw(t,record=false){ctx.globalAlpha=1;ctx.fillStyle=BG;ctx.fillRect(0,0,W,H);let stage=SH.shots.find(s=>t>=s.start&&t<s.end)?.id??'brand',state={stage,time:t,tile_count:0,scan_visible:false,events:[]};
 if(stage==='intro')intro(t);if(stage==='collect')collect(t);if(stage==='ai')Object.assign(state,ai(t));if(stage==='claim')claim(t);
 if(t>=E['wall-start']){let tiles=wall(t);state.tile_count=tiles.length;state.tiles=tiles;if(t>=E.search&&t<E.morph)search(t);if(t>=E.morph)brand(t)}
 if(record){for(let e of M.events)if(Math.round(t*60)===e.anchor_frame)state.events.push({event_id:e.id,actual_frame:Math.round(t*60),stage,scan_visible:state.scan_visible,tile_count:state.tile_count});if(state.events.length)trace.push(...state.events)}return state;
}
window.ready=(async()=>{[G,M,SH]=await Promise.all(['assets/geometry.json','timeline/motion-events.json','shot-map.json'].map(s=>fetch(s).then(r=>r.json())));M.events.forEach(e=>E[e.id]=e.anchor_frame/60);SH.shots.forEach(s=>SC[s.id]=s);photos=await Promise.all([null,...Array.from({length:8},(_,i)=>`assets/clip-${String(i+1).padStart(2,'0')}.jpg`)].map(src=>src?new Promise((resolve,reject)=>{let im=new Image;im.onload=()=>resolve(im);im.onerror=reject;im.src=src}):Promise.resolve(null)));let ranked=G.tiles.map((g,i)=>({i,r:Math.hypot((g.left+g.width/2-960)/1.5,g.top+g.height/2-540)+Math.sin(i*13)*90})).sort((a,b)=>a.r-b.r);ranked.forEach((v,j)=>G.tiles[v.i].group=Math.min(5,Math.floor(j/16)));selected.forEach((i,j)=>G.tiles[i].target=align(G.tiles[i].points,G.logos[j].points));initIntroFragments();draw(0);return true})();
window.renderFrame=(frame,blur=true)=>{let t=frame/60,state=draw(t,true),stage=SH.shots.find(s=>t>=s.start&&t<s.end);let fast=blur&&((t<.6)||(t>=E.ai&&t<E.ai+.26)||(t>=SC.claim.end-.15&&t<SC.claim.end)||(t>=E.drop-.5&&t<E.drop+.1)||(t>=E.drop2-.5&&t<E.drop2+.1)||(t>=E['fire-peak']-.26&&t<E['fire-peak']+.4)||(t>=E.morph&&t<E.logo));if(fast){let off=new OffscreenCanvas(W,H),o=off.getContext('2d');for(let j=0;j<12;j++){let tt=Math.max(stage.start,Math.min(stage.end-.00001,t+((j+.5)/12-.5)*.55/60));o.globalAlpha=1/(j+1);draw(tt);o.drawImage(canvas,0,0)}ctx.drawImage(off,0,0)}return {jpeg:canvas.toDataURL('image/jpeg',.95).split(',')[1],state:{time:t,stage:state.stage,events:state.events,tile_count:state.tile_count,scan_visible:state.scan_visible,picture_settled:state.picture_settled}}};
window.getEvidence=()=>({motion_events:M,renderer:{name:'ClipDen v3 deterministic motion with 3D projected box and 96 desktop mosaic polygons',fps:60,total_frames:1485},executed_events:trace});
