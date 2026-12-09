from pathlib import Path
p=Path(__file__).resolve().parent
s=(p/'direct.py').read_text(encoding='utf8').replace("'tone':-8","'tone':3")
s=s.replace("('logo',24.195193,'whoosh')","('morph-peak',23.684354,'air'),('logo',24.195193,'tone')")
(p/'direct.py').write_text(s,encoding='utf8')
s=(p/'film.js').read_text(encoding='utf8')
s=s.replace("const face=(pts,fill,stroke='#ffffffcc')=>{path(pts.map(p=>pr(...p)));ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke()};", """const face=(pts,fill,stroke='#ffffffcc')=>{let pp=pts.map(p=>pr(...p));ctx.beginPath();pp.forEach((b,i)=>{let a=pp[(i+pp.length-1)%pp.length],c=pp[(i+1)%pp.length],r=6,la=Math.hypot(a[0]-b[0],a[1]-b[1]),lc=Math.hypot(c[0]-b[0],c[1]-b[1]),u=[b[0]+(a[0]-b[0])*r/la,b[1]+(a[1]-b[1])*r/la],v=[b[0]+(c[0]-b[0])*r/lc,b[1]+(c[1]-b[1])*r/lc];if(i===0)ctx.moveTo(...u);else ctx.lineTo(...u);ctx.quadraticCurveTo(...b,...v)});ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke()};""")
s=s.replace("logo(28,-88,73,.94);", """ctx.save();path([[-145,-165],[-80,-165],[80,30],[15,30]]);ctx.fillStyle='#ffffff25';ctx.fill();ctx.strokeStyle='#ffffffb0';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-140,-150);ctx.lineTo(-140,10);ctx.stroke();ctx.restore();logo(28,-88,73,.94);""")
(p/'film.js').write_text(s,encoding='utf8')
