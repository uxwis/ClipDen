from pathlib import Path
p=Path(__file__).resolve().parent/'film.js'
s=p.read_text(encoding='utf8')
s=s.replace("o.globalCompositeOperation='lighter';o.globalAlpha=1/12;for(const d of Array.from({length:12},(_,j)=>((j+.5)/12-.5)*.75)){draw(t+d/60);o.drawImage(canvas,0,0)}", "o.globalCompositeOperation='source-over';for(let j=0;j<12;j++){const d=((j+.5)/12-.5)*.75;o.globalAlpha=1/(j+1);draw(t+d/60);o.drawImage(canvas,0,0)}")
p.write_text(s,encoding='utf8')
