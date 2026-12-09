'use strict';
const canvas=document.querySelector('#film'),ctx=canvas.getContext('2d',{alpha:false});
const W=1920,H=1080,BG='#202022',WHITE='#ecebed',MUTED='#a6a8af',ICE='#9adcf7';
const clamp=x=>Math.max(0,Math.min(1,x)),mix=(a,b,p)=>a+(b-a)*p,q=x=>{x=clamp(x);return x*x*x*(x*(x*6-15)+10)},phase=(t,a,b)=>q((t-a)/(b-a));
const easeOut=x=>1-(1-clamp(x))**3;
let G,M,SH,photos=[],drops=[],E={},SC={},loaded=false,trace=[];
const loadImage=url=>new Promise((res,rej)=>{const i=new Image;i.onload=()=>res(i);i.onerror=rej;i.src=url});
const labels=['森林','晨光','城市','海岸','沙丘','雨天','峡谷','夜景','人像','建筑','云海','旅行','山川','航拍','光影','公路','海浪','街头','日常','远景','运动','露营','落日','湖泊','草原','汽车','咖啡','室内','山川','日出','步行','花园','天空','水面','极简','星空','沙滩','植物','广角','倒影','山川','暖色','慢镜头','故事','背影','自然','宁静','探索'];
const selected=[12,28,40],finalPhoto=[1,7,8];
const fills=['#3e4249','#667b8b','#acd5e7','#454a52','#98b7c9','#697c8f','#2d333e','#b8dbe9'];
function rr(x,y,w,h,r=20){ctx.beginPath();ctx.roundRect(x,y,w,h,r)}
function text(s,x,y,size=44,color=WHITE,weight=500,align='center',alpha=1){ctx.save();ctx.globalAlpha*=alpha;ctx.fillStyle=color;ctx.font=`${weight} ${size}px "Microsoft YaHei","Segoe UI",sans-serif`;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(s,x,y);ctx.restore()}
function panel(x,y,w,h,r=28,fill='#2b2b2e',stroke='#ffffff20'){rr(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1.5;ctx.stroke()}}
function cover(img,x,y,w,h){const s=Math.max(w/img.width,h/img.height);ctx.drawImage(img,x+(w-img.width*s)/2,y+(h-img.height*s)/2,img.width*s,img.height*s)}
function photo(i,x,y,w,h,r=20){ctx.save();rr(x,y,w,h,r);ctx.clip();cover(photos[i],x,y,w,h);ctx.restore()}
function cursor(x,y,press=0){ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(9,49);ctx.lineTo(21,34);ctx.lineTo(38,49);ctx.lineTo(45,40);ctx.lineTo(28,26);ctx.lineTo(49,20);ctx.closePath();ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#202022';ctx.lineWidth=2;ctx.stroke();if(press>0){ctx.beginPath();ctx.arc(0,0,16+press*45,0,Math.PI*2);ctx.strokeStyle=`rgba(154,220,247,${1-press})`;ctx.stroke()}ctx.restore()}
function sparkle(x,y,s=20){ctx.save();ctx.translate(x,y);ctx.fillStyle=ICE;ctx.beginPath();ctx.moveTo(0,-s);ctx.quadraticCurveTo(s*.15,-s*.15,s,0);ctx.quadraticCurveTo(s*.15,s*.15,0,s);ctx.quadraticCurveTo(-s*.15,s*.15,-s,0);ctx.quadraticCurveTo(-s*.15,-s*.15,0,-s);ctx.fill();ctx.restore()}
function headline(title,sub,t,a,b){const p=phase(t,a,a+.45)*(1-phase(t,b-.35,b));text(title,960,150+24*(1-p),78,WHITE,600,'center',p);if(sub)text(sub,960,248,30,MUTED,400,'center',p)}
function ptsPath(points){ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath()}
function area(points){return points.reduce((s,p,i)=>{let n=points[(i+1)%points.length];return s+p[0]*n[1]-n[0]*p[1]},0)}
function alignPoints(a,b){if(area(a)*area(b)<0)b=b.slice().reverse();const norm=p=>{let cx=p.reduce((s,x)=>s+x[0],0)/p.length,cy=p.reduce((s,x)=>s+x[1],0)/p.length;let scale=Math.max(...p.map(x=>Math.hypot(x[0]-cx,x[1]-cy)));return p.map(x=>[(x[0]-cx)/scale,(x[1]-cy)/scale])};let na=norm(a),nb=norm(b),best=Infinity,shift=0;for(let j=0;j<b.length;j++){let d=na.reduce((s,p,i)=>s+(p[0]-nb[(i+j)%b.length][0])**2+(p[1]-nb[(i+j)%b.length][1])**2,0);if(d<best){best=d;shift=j}}return a.map((_,i)=>b[(i+shift)%b.length])}
function tile(i,t,mode='wall'){
 const a=G.tiles[i],cx=a.left+a.width/2,cy=a.top+a.height/2;
 const order=(i%8)*.07+Math.floor(i/8)*.20+(i%3)*.04;
 const arrival=E['mosaic-start']+order/1.57*(E['mosaic-full']-E['mosaic-start']-.72);
 const fill=phase(t,arrival,arrival+.72);if(fill<=0)return;
 const fireStart=E['fireworks-peak']-.14445;
 const fp=clamp((t-fireStart)/1.35),si=selected.indexOf(i);
 const charge=phase(t,E['search-trigger'],fireStart);let x=960+(cx-960)*(1-.04*charge),y=540+(cy-540)*(1-.04*charge),s=1-.05*charge,rot=0,alpha=1;
 if(t<18.5){s=mix(.12,1,fill);y+=180*(1-fill);rot=(1-fill)*((i%2?1:-1)*.2)}
 if(fp>0 && si<0){const theta=Math.atan2(cy-540,cx-960)+(i%3-1)*.2;const travel=1800*(1-Math.exp(-3.7*fp))*q(clamp(fp/.17));x+=Math.cos(theta)*travel;y+=Math.sin(theta)*travel+300*fp*fp;rot=(i%2?1:-1)*fp*(1.4+i%4*.45);s=.95+.7*fp;alpha=1-phase(fp,.38,.94);
   // Sparse fragment echoes follow the same direction like a short firework trail.
   if(fp<.5 && fp>.03){ctx.save();for(let k=3;k>=1;k--){ctx.globalAlpha=.07*alpha;ctx.translate(-Math.cos(theta)*k*18,-Math.sin(theta)*k*18);ctx.fillStyle=fills[i%fills.length];ctx.beginPath();ctx.arc(x,y,4+(4-k)*2,0,Math.PI*2);ctx.fill()}ctx.restore()}
 }
 if(si>=0 && t>=fireStart){const p=phase(t,fireStart,E['results-settle']);x=mix(960+(cx-960)*.96,[510,960,1410][si],p);y=mix(540+(cy-540)*.96,605,p);s=mix(.95,Math.min(390/a.width,390/a.height),p)}
 if(alpha<=0)return;
 let points=a.points.map(p=>[(p[0]-a.width/2)*s+x,(p[1]-a.height/2)*s+y]);
 let morph=phase(t,SC.brand.start,E['logo-resolve']);
 if(si>=0 && morph>0){const target=a.logoTarget;points=points.map((p,j)=>[mix(p[0],960+(target[j][0]-118)*1.18,morph),mix(p[1],320+(target[j][1]-118)*1.18,morph)]);rot=0}
 ctx.save();ctx.globalAlpha=alpha;
 if(rot){ctx.translate(x,y);ctx.rotate(rot);ctx.translate(-x,-y);}
 ptsPath(points);ctx.fillStyle=si>=0 && morph>0?G.logos[si].color:fills[i%fills.length];ctx.fill();
 if(si>=0 && t>fireStart){ctx.save();ptsPath(points);ctx.clip();ctx.globalAlpha*=1-morph;cover(photos[finalPhoto[si]],x-a.width*s/2,y-a.height*s/2,a.width*s,a.height*s);ctx.fillStyle='#0003';ctx.fillRect(x-a.width*s/2,y-a.height*s/2,a.width*s,a.height*s);ctx.restore()}
 else if([2,15,27,37,44].includes(i)){ctx.save();ptsPath(points);ctx.clip();ctx.globalAlpha*=.4;cover(photos[(i%8)+1],x-a.width*s/2,y-a.height*s/2,a.width*s,a.height*s);ctx.restore()}
 if(morph<1){let lx=x+(a.label.x-a.width/2)*s,ly=y+(a.label.y-a.height/2)*s;ctx.globalAlpha*=1-phase(t,SC.brand.start,SC.brand.start+.6);const col=si>=0&&t>fireStart?'#fff':i%8===2||i%8===4||i%8===7?'#28343f':WHITE;text(labels[i],lx,ly,Math.min(si>=0&&fp>0?50:38,a.label.width*s/Math.max(2,labels[i].length)*.78),col,500);if(si>=0&&fp>.8)text(['薄雾中的松林','穿云日光','山顶日出'][si],x,y+65,23,'#ffffffc0')}
 ctx.restore();
 return {i,x,y,scale:s,rotation:rot,opacity:alpha,morph,points};
}
function draw(t,record=false){
 ctx.fillStyle=BG;ctx.fillRect(0,0,W,H);let state={time:t,objects:{},events:[]};
 const mark=(id,obj)=>{if(record&&Math.round(t*60)===M.events.find(x=>x.id===id).anchor_frame)state.events.push({event_id:id,actual_frame:Math.round(t*60),evaluated_state:obj})};
 if(t<SC.purpose.end+.4){const a=phase(t,0,.35)*(1-phase(t,2.1,2.8));text('ClipDen',960,290,38,ICE,600,'center',a);text('为视频而生的',960,467,110,WHITE,600,'center',a);text('本地检索库。',960,624,130,WHITE,600,'center',a);text('随手收集  ·  自动打标  ·  轻松找到',960,817,31,MUTED,400,'center',a)}
 if(t>=SC.collect.start&&t<SC.collect.end+.15){
  headline('按住 Shift，随手一拖。','不切窗口，也能收进 ClipDen。',t,2.4,7.5);
  const enter=phase(t,2.4,2.9);ctx.save();ctx.globalAlpha=enter;
  panel(145,340,690,420,28,'#29292d');text('旅途素材',185,385,27,WHITE,500,'left');ctx.strokeStyle='#ffffff12';ctx.beginPath();ctx.moveTo(145,430);ctx.lineTo(835,430);ctx.stroke();
  ['山顶日出.mov','穿云日光.mp4','雾中松林.mp4'].forEach((name,j)=>{const yy=451+j*92;panel(165,yy,650,78,12,j===0?'#435365':'#303034',j===0?'#93d4f9':null);photo([8,7,1][j],179,yy+8,94,62,7);text(name,298,yy+38,26,WHITE,400,'left');text(['00:21','00:36','00:28'][j],778,yy+38,21,MUTED,400,'right')});
  panel(680,864,155,65,14,'#333338','#ffffff50');text('Shift',757,897,30,WHITE,600);text('＋ 拖动视频',971,897,31,MUTED);
  const firstStart=E['drop-first']-1.1,secondStart=E['drop-batch']-1.1;
  let local=t<secondStart?t-firstStart:t-secondStart;
  const n=Math.max(0,Math.min(108,Math.round(local*60)));
  if(local>=0){ctx.drawImage(drops[n],320,280,1260,660);state.objects.native_drop={sprite_frame:n,source:'native/drop.js fly()',time:local};}
  if(local<.6&&local>=0){cursor(548,490);text('3 个视频',558,567,23,ICE,600)}
  if(t>=E['drop-first']&&t<secondStart){text('已加入 · 开始自动分析',1380,820,28,ICE)}
  if(t>=E['drop-batch'])text('原文件留在原处',1380,820,28,ICE);
  mark('drop-first',{sprite_frame:66,native_phase:'500ms flight ends; catch starts'});mark('drop-batch',{sprite_frame:66,native_phase:'batch accepted; receipt +3'});
  ctx.restore();
 }
 if(t>=SC.analyze.start&&t<SC.analyze.end+.4){
  const a=phase(t,7.4,7.9)*(1-phase(t,12.8,13.4));ctx.save();ctx.globalAlpha=a;
  headline('AI 看画面，自动打标。','收进来之后，分析就自动开始。',t,7.4,13.4);
  const xp=phase(t,7.4,8.2);photo(8,mix(610,170,xp),365,890,530,26);
  // Actual desktop analysis vocabulary and stamp motion, enlarged for reading.
  const scan=clamp((t-8.2)/(E['ai-tags']-8.2));if(scan<1){let yy=380+490*scan;ctx.fillStyle='#9adcf740';ctx.fillRect(183,yy-28,864,28);ctx.fillStyle=ICE;ctx.fillRect(183,yy,864,2)}
  let boxA=phase(t,8.9,9.4);ctx.strokeStyle=`rgba(154,220,247,${boxA*.8})`;ctx.lineWidth=2;ctx.strokeRect(601,559,122,244);text('人物',610,536,22,ICE,500,'left',boxA);
  text('山顶日出.mov',1150,392,34,WHITE,600,'left');text(t<E['ai-tags']?'正在识别画面…':'中文标签与摘要已生成',1150,457,27,ICE,500,'left');
  ['山川','日出','徒步','旅行'].forEach((s,j)=>{let p=phase(t,E['ai-tags']-.89+j*.13,E['ai-tags']-.39+j*.13);ctx.save();ctx.globalAlpha*=p;let xx=1150+(j%2)*240,yy=532+Math.floor(j/2)*102;panel(xx,yy+20*(1-p),213,78,18,['#afd4e5','#b8dbe9','#526575','#738b9c'][j],null);text(s,xx+106,yy+39,34,j<2?'#28343f':WHITE);ctx.restore()});
  let aa=phase(t,E['ai-tags'],E['ai-tags']+.6);text('橙色日出照亮山脊，',1150,793,28,MUTED,400,'left',aa);text('徒步者走在开阔的山顶。',1150,839,28,MUTED,400,'left',aa);
  text('配置视觉模型后自动打标 · 画面与结果为演示',960,1000,22,'#929299',400);mark('ai-tags',{scan:1,tag_status:'generated'});ctx.restore();
 }
 if(t>=SC.mosaic.start&&t<SC.mosaic.end){headline('让每一帧，都有可找的线索。','标签拼片，把零散收藏连成一张地图。',t,13,16.2);}
 if(t>=SC.mosaic.start){const tiles=[];for(let i=0;i<G.tiles.length;i++){let s=tile(i,t);if(s)tiles.push(s)}state.objects.tiles=tiles;mark('mosaic-start',{visible_tiles:tiles.length});mark('mosaic-full',{visible_tiles:tiles.length,coverage:'48 weighted cells across entire frame'});mark('fireworks-peak',{active_tiles:tiles.length,animation:'outward radial flight + rotation + acceleration; nonmatches leave'});mark('results-settle',{selected_ids:selected,remaining:3});mark('logo-resolve',{selected_ids:selected,morph:1,original_logo_paths:true});}
 if(t>=SC.search.start-.35&&t<SC.search.end){
  const a=phase(t,18.15,18.65)*(1-phase(t,23.1,23.5));
  ctx.save();ctx.globalAlpha=a;ctx.shadowBlur=40;ctx.shadowColor='#0009';panel(500,105,920,108,54,'#202022','#ffffff65');ctx.shadowBlur=0;
  ctx.strokeStyle=ICE;ctx.lineWidth=3;ctx.beginPath();ctx.arc(551,155,13,0,Math.PI*2);ctx.moveTo(561,165);ctx.lineTo(571,175);ctx.stroke();
  const query=t<E['search-trigger']-.35?'搜索视频、标签或画面描述':t<E['search-trigger']-.17?'山':'山川';text(query,596,159,query.length>4?29:39,query.length>4?MUTED:WHITE,500,'left');
  panel(1287,130,95,58,13,t>=E['search-trigger']?'#9adcf7':'#3c3c42',null);text('↵',1334,157,36,t>=E['search-trigger']?'#202022':WHITE);
  if(Math.abs(t-E['search-trigger'])<.4)cursor(1340,170,t>=E['search-trigger']?Math.max(.001,(t-E['search-trigger'])/.4):0);
  if(t>=E['results-settle']){text('只留下，你要的画面。',960,302,65,WHITE,600);text('搜关键词，不必记住文件名。',960,909,32,MUTED)}
  mark('search-trigger',{query:'山川',button_pressed:true});ctx.restore();
 }
 if(t>=25.3){const a=phase(t,25.3,E['logo-resolve']+.25);text('ClipDen',960,564,140,WHITE,650,'center',a);text('你的本地视频检索库',960,737,51,WHITE,400,'center',phase(t,25.7,26.6));text('https://wiws.me',960,889,40,ICE,500,'center',phase(t,26.1,26.9));}
 if(record&&state.events.length)trace.push({time:t,events:state.events});return state;
}
window.ready=(async()=>{[G,M,SH]=await Promise.all(['assets/geometry.json','timeline/motion-events.json','shot-map.json'].map(u=>fetch(u).then(r=>r.json())));M.events.forEach(e=>E[e.id]=e.anchor_frame/60);SH.shots.forEach(s=>SC[s.id]={start:s.start_frame/60,end:s.end_frame_exclusive/60,copy:s.copy});for(let i=1;i<=8;i++)photos[i]=await loadImage(`assets/clip-${String(i).padStart(2,'0')}.jpg`);drops=await Promise.all(Array.from({length:109},(_,i)=>loadImage(`assets/drop/${String(i).padStart(3,'0')}.png`)));selected.forEach((id,j)=>{let t=G.tiles[id];t.logoTarget=alignPoints(t.points,G.logos[j].points)});loaded=true;draw(0);return true})();
window.renderFrame=(frame,blur=true)=>{let t=frame/60;const fast=blur&&((t>19.65&&t<21.2)||(t>23.65&&t<25.9));const state=draw(t,true);if(fast){const off=new OffscreenCanvas(W,H),o=off.getContext('2d');o.globalCompositeOperation='source-over';for(let j=0;j<12;j++){const d=((j+.5)/12-.5)*.75;o.globalAlpha=1/(j+1);draw(t+d/60);o.drawImage(canvas,0,0)}ctx.drawImage(off,0,0)}return {jpeg:canvas.toDataURL('image/jpeg',.95).split(',')[1],state:{time:t,events:state.events,tile_count:state.objects.tiles?.length??0}}};
window.getEvidence=()=>({motion_events:M,renderer:{name:'deterministic Canvas2D, native desktop sprite playback, actual weighted mosaic paths',fps:60,total_frames:1800},executed_events:trace.flatMap(x=>x.events)});
