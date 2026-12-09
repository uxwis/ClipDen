from pathlib import Path
import json,zipfile,hashlib,subprocess
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parent
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
    qa=json.loads((ROOT/'qa/scope-verification.json').read_text(encoding='utf8'))
    assert qa['all_1327_tail_frames_pixel_identical'] and qa['audio_pcm_identical'] and qa['video_frame_timestamps_identical']
    original=ROOT.parent/'clipden-v3/output/ClipDen-v3-BlinkBlink-1080p60.mp4'
    assert sha(original)==sha(ROOT/'baseline'/original.name)
    s=(ROOT/'preview.html').read_text(encoding='utf8').replace('audio/mix.wav','baseline/ClipDen-v3-BlinkBlink-1080p60.mp4')
    (ROOT/'preview.html').write_text(s,encoding='utf8')
    (ROOT/'requirements.txt').write_text('pillow\nplaywright\n',encoding='utf8')
    times=[0,.10,.20,.30,.40,.50,.60,.80,1.2,1.6,2.6,158/60]
    sheet=Image.new('RGB',(1920,897),'#151517');draw=ImageDraw.Draw(sheet);font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',18)
    for i,t in enumerate(times):
        f=ROOT/'qa/frames'/f'encoded-{i:02}.jpg';subprocess.run(['ffmpeg','-y','-v','error','-ss',str(t),'-i',str(ROOT/'output/ClipDen-v3-intro-refined-1080p60.mp4'),'-frames:v','1','-q:v','2',str(f)],check=True)
        x=i%4*480;y=i//4*299;sheet.paste(Image.open(f).resize((480,270)),(x,y));draw.text((x+12,y+275),f'{t:.3f} s',font=font,fill='white')
    sheet.save(ROOT/'qa/encoded-intro-and-join.jpg',quality=95)
    names=['README.md','requirements.txt','intro-replacement.js','film.js','film.html','preview.html','apply_intro.py','render_intro.py','rebuild.py','verify_scope.py','shot-map.json','timeline/motion-events.json','baseline/film.js','baseline/ClipDen-v3-BlinkBlink-1080p60.mp4','qa/scope.json','qa/scope-verification.json','qa/encoded-intro-and-join.jpg']
    files=[ROOT/n for n in names];files.extend((ROOT/'assets').glob('clip-*.jpg'));files.extend(ROOT/'assets'/n for n in ['geometry.json','clipden.svg','credits.json'])
    zpath=ROOT/'output/ClipDen-intro-editable-project.zip'
    with zipfile.ZipFile(zpath,'w',zipfile.ZIP_DEFLATED) as z:
        for f in files:z.write(f,'ClipDen-intro/'+f.relative_to(ROOT).as_posix())
    with zipfile.ZipFile(zpath) as z:assert z.testzip() is None
    (ROOT/'output/delivery-manifest.json').write_text(json.dumps({'movie_sha256':sha(ROOT/'output/ClipDen-v3-intro-refined-1080p60.mp4'),'source_sha256':sha(zpath),'baseline_video_sha256':sha(original),'source_files':len(files)},indent=2),encoding='utf8')
    print('Packaged self-contained intro project with baseline encoded movie',flush=True)
if __name__=='__main__':main()
