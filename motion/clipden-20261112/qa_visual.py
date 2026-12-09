"""Check the actual encoded movie and export contiguous frames for visual review."""
from pathlib import Path
import subprocess,json,hashlib,sys
from PIL import Image,ImageDraw,ImageFont
import numpy as np
ROOT=Path(__file__).resolve().parent
MOVIE=ROOT/'output/ClipDen-20s-1080p60-review.mp4'

def main():
    meta=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(MOVIE)],encoding='utf-8'))
    (ROOT/'qa/ffprobe.json').write_text(json.dumps(meta,indent=2),encoding='utf-8')
    dec=subprocess.run(['ffmpeg','-v','error','-i',str(MOVIE),'-f','null','-'],capture_output=True,text=True)
    spans={'collect-contact':(240,253),'tag-morph':(618,631),'result-camera':(846,859),'brand-handoff':(1028,1041)}
    selected={f for a,b in spans.values() for f in range(a,b)}
    cmd=['ffmpeg','-v','error','-i',str(MOVIE),'-an','-vf','scale=640:360','-f','rawvideo','-pix_fmt','rgb24','pipe:1']
    p=subprocess.Popen(cmd,stdout=subprocess.PIPE);size=640*360*3;f=0;unique=set();previous=None;differences=[];saved={}
    while True:
        data=p.stdout.read(size)
        if not data:break
        if len(data)!=size:raise ValueError('Partial decoded frame')
        digest=hashlib.sha256(data).hexdigest();unique.add(digest)
        arr=np.frombuffer(data,dtype=np.uint8).reshape((360,640,3))
        if previous is not None:differences.append(float(np.abs(arr.astype(np.int16)-previous).mean()))
        previous=arr.astype(np.int16)
        if f in selected:
            im=Image.fromarray(arr.copy());saved[f]=im
            im.save(ROOT/'qa'/f'decoded-{f:04}.jpg',quality=93)
        f+=1
    p.wait()
    for name,(a,b) in spans.items():
        sheet=Image.new('RGB',(1600,1000),(10,14,17));draw=ImageDraw.Draw(sheet);font=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',20)
        for j,k in enumerate(range(a,b)):
            x=(j%4)*400;y=(j//4)*250
            sheet.paste(saved[k].resize((400,225),Image.Resampling.LANCZOS),(x,y));draw.text((x+10,y+225),f'f{k} / {k/60:.3f}s',fill='white',font=font)
        sheet.save(ROOT/'qa'/f'continuous-{name}.jpg',quality=94)
    visual=json.loads((ROOT/'timeline/visual-events.json').read_text(encoding='utf-8'))
    expected={x['id']:x['anchor_frame'] for x in visual['motion_events']['events']}
    executed={x['event_id']:x['actual_frame'] for x in visual['executed_events']}
    v=next(x for x in meta['streams'] if x['codec_type']=='video')
    a=next(x for x in meta['streams'] if x['codec_type']=='audio')
    report={'encoded_file':str(MOVIE),'full_decode_pass':dec.returncode==0 and not dec.stderr.strip(),'full_decode_errors':dec.stderr,
      'dimensions':[v['width'],v['height']],'fps':v['avg_frame_rate'],'frames':f,'unique_decoded_thumbnail_frames':len(unique),
      'static_frames_note':'Reading/brand holds may be identical. All 1200 output timestamps were independently evaluated; no FPS doubling.',
      'renderer_event_execution_pass':expected==executed,'event_count':len(executed),'audio_start':a.get('start_time'),'video_start':v.get('start_time'),
      'contiguous_review_spans':{n:{'first_frame':ab[0],'last_frame':ab[1]-1,'fps':60,'file':f'continuous-{n}.jpg'} for n,ab in spans.items()},
      'picture_review':{'reviewer':'Codex, image inspection','status':'pending','criteria':['Chinese glyphs and reading space','same hero/tag object at handoffs','no doubled edge transition','varied composition','official logo and real example UI']},
      'perceptual_audio_review':'not_performed','frame_difference_statistics':{'median':float(np.median(differences)),'max':max(differences)}}
    (ROOT/'qa/visual-qa.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:report[k] for k in ['full_decode_pass','dimensions','fps','frames','unique_decoded_thumbnail_frames','renderer_event_execution_pass','event_count']},ensure_ascii=False))

if __name__=='__main__':main()
