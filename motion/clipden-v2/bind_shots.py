from pathlib import Path
p=Path(__file__).resolve().parent/'film.js'
s=p.read_text(encoding='utf8')
s=s.replace('E={},loaded=false','E={},SC={},loaded=false')
s=s.replace("M.events.forEach(e=>E[e.id]=e.anchor_frame/60);", "M.events.forEach(e=>E[e.id]=e.anchor_frame/60);SH.shots.forEach(s=>SC[s.id]={start:s.start_frame/60,end:s.end_frame_exclusive/60,copy:s.copy});")
for before,after in [
 ('if(t<2.8)', 'if(t<SC.purpose.end+.4)'),
 ('if(t>=2.4&&t<7.55)', 'if(t>=SC.collect.start&&t<SC.collect.end+.15)'),
 ('if(t>=7.4&&t<13.4)', 'if(t>=SC.analyze.start&&t<SC.analyze.end+.4)'),
 ('if(t>=13&&t<18.5)', 'if(t>=SC.mosaic.start&&t<SC.mosaic.end)'),
 ('if(t>=13)', 'if(t>=SC.mosaic.start)'),
 ('if(t>=18.15&&t<23.5)', 'if(t>=SC.search.start-.35&&t<SC.search.end)'),
 ("phase(t,23.5,E['logo-resolve'])", "phase(t,SC.brand.start,E['logo-resolve'])"),
 ]:s=s.replace(before,after)
p.write_text(s,encoding='utf8')
