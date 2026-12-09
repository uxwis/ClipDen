const $ = id => document.getElementById(id);
const clamp = (x, lo=0, hi=1) => Math.max(lo, Math.min(hi,x));
const step = (t,a,b) => clamp((t-a)/(b-a));
const smooth = p => p*p*(3-2*p);
const mix = (a,b,p) => a+(b-a)*p;
const interval = (t,a,b,edge=.18) => smooth(step(t,a,a+edge))*(1-smooth(step(t,b-edge,b)));
const set = (id,opacity) => { const el=$(id); el.style.visibility=opacity>0.0001?"visible":"hidden";el.style.opacity=opacity; };
const position = (id,x,y,w,h) => {
  const el=$(id);
  Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
};
const groups=["archive","scan","search","edit","brand"];
const duration=18.75, fps=60;
window.DURATION=duration;
const scale=()=>{$("stage").style.transform="scale("+Math.min(innerWidth/1920,innerHeight/1080)+")";};
scale();addEventListener("resize",scale);
const args=new URLSearchParams(location.search);
let previous="",tracks;
const plate = $("plate");
const plateBlur = $("plate-blur");
window.READY=Promise.all([document.fonts.ready,...[...document.querySelectorAll("img:not(#plate)")].map(im=>im.decode())]);
function focusInterface(t, group) {
  const amount = group === "search" || group === "edit" ? interval(t, 7.5, 15, .24) : 0;
  plate.style.filter = amount > 0 ? 'url("#plate-focus")' : "";
  if (amount > 0) plateBlur.setAttribute("stdDeviation", (13 * amount).toFixed(2));
}
function subtitles(t,frame){
  let caption="",opacity=0;
  for(const [start,end,copy] of [
    [.80,3.69,"记得那次日出，却忘了文件名。"],
    [3.77,5.76,"把素材放进 ClipDen。"],
    [5.78,7.50,"AI 从画面里提取标签和摘要。"],
    [7.52,11.24,"搜「日出」，找回那段镜头。"],
    [11.28,14.99,"从素材抽屉，直接拖进剪辑时间线。"]
  ])if(t>=start&&t<end){caption=copy;opacity=interval(t,start,end,.18);}
  $("caption").textContent=caption;set("caption",opacity);
  const white=frame<225;
  $("caption").style.color=white?"#171a1d":"#fcfcfb";
  $("caption").style.textShadow=white?"0 1px 9px #ffffffcf, 0 0 22px #fffc":"0 1px 5px #000, 0 3px 17px #000";
}
function search(t){
  const a=interval(t,7.5,11.25,.30);
  set("library",a);
  if(!a)return;
  $("library").style.transform="translateY("+(1-a)*30+"px) scale("+(.975+.025*a)+")";
  const local=t-7.5, resolved=smooth(step(local,1.24,1.78));
  $("query").textContent=local>=1.20?"日出": local>=.94?"日":"搜索视频、标签或摘要";
  $("query").style.color=local>=.94?"#fafafa":"#aeb6bc";
  set("caret",local<1.53?1:0);
  position("hit",0,0,mix(322,594,resolved),mix(272,361,resolved));
  position("alt1",345+62*resolved,0,322,272);position("alt2",691+62*resolved,0,322,272);
  set("alt1",1-smooth(step(local,1.21,1.39)));set("alt2",1-smooth(step(local,1.25,1.44)));
  set("metadata",smooth(step(local,1.54,1.87)));
}
function edit(t){
  const local=t-11.25;
  const overall=interval(t,11.25,15,.20);
  const panel=smooth(step(local,.1,.47));
  const pasted=smooth(step(local,2.49,2.87));
  set("drawer",panel*(1-pasted)*overall);
  set("track",panel*overall);
  const moving=smooth(step(local,1.41,2.53));const arc=Math.sin(Math.PI*moving);
  const x=mix(1110,757,moving),y=mix(281,707,moving)-98*arc;
  position("drag",x,y,mix(480,661,moving),mix(120,60,moving));
  $("drag").style.transform="rotate("+(-5.5*arc)+"deg)";
  set("drag",smooth(step(local,.25,.54))*overall);set("cursor",interval(local,.91,2.82,.20)*overall);
  $("cursor").style.transform="translate("+(x+205)+"px,"+(y+mix(73,28,moving))+"px)";
  $("needle").style.left=(476+smooth(step(local,2.56,3.55))*90)+"px";
}
window.render=async(t)=>{
  const frame=clamp(Math.round((window.__TC??t)*fps),0,1124);
  const local=frame%225,group=groups[Math.floor(frame/225)];
  const file=(args.get("plateFolder")||"../assets/frames")+"/"+group+"/"+String(local).padStart(4,"0")+".jpg";
  if(file!==previous){plate.src=file;await plate.decode();previous=file;}
  focusInterface(t, group);
  const ui=interval(t,7.48,15.02,.24);
  $("shade").style.opacity=.05+ui*.58;
  const analysis=interval(t,346/60,7.5,.16);
  set("analysis",analysis);
  if(analysis){
    if(!tracks) tracks=await fetch("../assets/tracking.json").then(r=>r.json());
    const target=tracks[clamp(frame-346,0,tracks.length-1)];
    position("tracker",...target.box);
    $("gate").style.clipPath="polygon("+target.border.map(([x,y])=>x+"px "+y+"px").join(",")+")";
    const sweep=smooth(step(t,5.80,6.62));
    const xs=target.border.map(p=>p[0]);
    $("scanline").style.left=mix(Math.min(...xs)-95,Math.max(...xs)+95,sweep)+"px";
    set("tracker",smooth(step(t,5.89,6.18)));
    [...$("tags").children].forEach((el,i)=>{const p=smooth(step(t,6.13+i*.13,6.45+i*.13));el.style.opacity=p;el.style.transform="translateY("+(1-p)*14+"px)";});
  }
  subtitles(t,frame);search(t);edit(t);
  set("end",smooth(step(t,16.08,16.78)));
  const lock=$("end").firstElementChild;
  lock.style.transform="translateY("+(1-smooth(step(t,16.24,16.98)))*16+"px)";
};

