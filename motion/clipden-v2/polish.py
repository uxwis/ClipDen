from pathlib import Path
p=Path(__file__).resolve().parent/'film.js'
s=p.read_text(encoding='utf8')
s=s.replace("ctx.globalAlpha*=1-morph;const col=", "ctx.globalAlpha*=1-phase(t,SC.brand.start,SC.brand.start+.6);const col=")
s=s.replace("o.globalAlpha=.25;for(const d of [-.375,-.125,.125,.375])", "o.globalAlpha=1/12;for(const d of Array.from({length:12},(_,j)=>((j+.5)/12-.5)*.75))")
p.write_text(s,encoding='utf8')
