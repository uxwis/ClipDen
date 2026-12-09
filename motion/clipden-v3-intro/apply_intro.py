from pathlib import Path
import hashlib,json
ROOT=Path(__file__).resolve().parent
BASE=ROOT/'baseline'
source=(BASE/'film.js').read_text(encoding='utf8')
start=source.index('function intro(t){');end=source.index('function box(',start)
new=source[:start]+(ROOT/'intro-replacement.js').read_text(encoding='utf8')+'\n'+source[end:]
needle="selected.forEach((i,j)=>G.tiles[i].target=align(G.tiles[i].points,G.logos[j].points));draw(0);"
assert needle in new
new=new.replace(needle,needle.replace('draw(0);','initIntroFragments();draw(0);'))
(ROOT/'film.js').write_text(new,encoding='utf8')
(ROOT/'qa/scope.json').write_text(json.dumps({'baseline_js_sha256':hashlib.sha256(source.encode()).hexdigest(),'replacement_js_sha256':hashlib.sha256(new.encode()).hexdigest(),'modified_scene':'intro','user_confirmed_end_frame_exclusive':158,'user_confirmed_end_seconds':158/60,'text_and_text_timing':'unchanged','audio':'stream-copy original entire AAC','tail':'stream-copy original video from existing keyframe 158'},indent=2),encoding='utf8')
print('Only intro function and its private path initialization replaced')
