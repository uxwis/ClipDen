from pathlib import Path
p=Path(__file__).resolve().parent/'film.js'
s=p.read_text(encoding='utf8')
s=s.replace("'沙丘','雨天','山川','夜景'","'沙丘','雨天','峡谷','夜景'")
s=s.replace("E['fireworks-peak']-.23","E['fireworks-peak']-.14445")
s=s.replace('let x=cx,y=cy,s=1,rot=0,alpha=1;',"const charge=phase(t,E['search-trigger'],fireStart);let x=960+(cx-960)*(1-.04*charge),y=540+(cy-540)*(1-.04*charge),s=1-.05*charge,rot=0,alpha=1;")
s=s.replace('s=1+.7*fp','s=.95+.7*fp')
s=s.replace("x=mix(cx,[510,960,1410][si],p);y=mix(cy,605,p);s=mix(1,Math.min(390/a.width,390/a.height),p)","x=mix(960+(cx-960)*.96,[510,960,1410][si],p);y=mix(540+(cy-540)*.96,605,p);s=mix(.95,Math.min(390/a.width,390/a.height),p)")
p.write_text(s,encoding='utf8')
