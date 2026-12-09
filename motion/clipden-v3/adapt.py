from pathlib import Path
p=Path(__file__).resolve().parent
s=(p/'render.py').read_text();s=s.replace('1800','1485').replace("times=[1.2,3.6,6.1,9.5,11.8,14.2,16.9,19.3,20.2,22.2,24.6,27.5]","times=[.25,1.8,3.3,4,6.7,7.35,9.3,10.9,12.8,14.3,16.3,17.8,19.4,22.3]")
s=s.replace("sheet.crop((0,0,1920,897))","sheet.crop((0,0,1920,1196))")
s=s.replace("counts.append({'frame':f,'tile_count':r['state']['tile_count']})","counts.append({'frame':f,**r['state']})")
(p/'render.py').write_text(s,encoding='utf8')
s=(p/'direct.py').read_text().replace("('fly-peak',7.894785,'air')","('fly-peak',8.161814,'air')");(p/'direct.py').write_text(s,encoding='utf8')
s=(p/'film.js').read_text(encoding='utf8').replace("return 1-Math.exp(-8*x)*Math.cos(10*x)","return x>=1?1:1-Math.exp(-8*x)*Math.cos(10*x)").replace("t<a?0:spring((t-a)/d)","t<a?0:Math.max(.04,spring((t-a)/d))");(p/'film.js').write_text(s,encoding='utf8')
