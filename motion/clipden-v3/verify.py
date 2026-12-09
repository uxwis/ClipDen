from pathlib import Path
import json,sys,subprocess,hashlib
import numpy as np
from scipy import signal
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'tools'))
from audio_common import pcm,write_json
from check_audio import check
def main():
    movie=ROOT/'output/ClipDen-v3-BlinkBlink-1080p60.mp4'
    report=check(movie,ROOT/'timeline/cue-sheet.json',ROOT/'qa/visual-events.json',ROOT/'qa/encoded-audio-qa.json')
    frames=json.loads((ROOT/'qa/frame-counts.json').read_text(encoding='utf8'));vis=json.loads((ROOT/'qa/visual-events.json').read_text(encoding='utf8'));cues=json.loads((ROOT/'timeline/cue-sheet.json').read_text(encoding='utf8'))
    source=pcm(ROOT/'assets/bgm.wav').mean(1);encoded=pcm(movie).mean(1);start=cues['music_regions'][0]['source_in'];out=[]
    musicstem=pcm(ROOT/'audio/bgm-internal.wav').mean(1);fxstem=pcm(ROOT/'audio/sfx-internal.wav').mean(1)
    n=min(len(musicstem),len(encoded));design=np.column_stack([musicstem[:n:16],fxstem[:n:16]])
    gains=np.linalg.lstsq(design,encoded[:n:16],rcond=None)[0]
    residual=encoded.copy();residual[:n]-=gains[1]*fxstem[:n]
    report['music_measurement_method']='Match the original music against decoded AAC after subtracting the known SFX stem at gain estimated by a two-component least-squares fit. SFX are independently matched against the unaltered AAC above.'
    report['estimated_master_component_gains']={'bgm':float(gains[0]),'sfx':float(gains[1])}
    for e in vis['motion_events']['events']:
        t=e['source_music_time']-start;lo=max(round(start*48000),round((e['source_music_time']-.10)*48000));hi=round((e['source_music_time']+.15)*48000)
        template=source[lo:hi];template=template-template.mean();expected=lo/48000-start;pre=max(0,round((expected-.08)*48000));end=min(len(encoded),round((expected+len(template)/48000+.08)*48000));x=residual[pre:end];x=x-x.mean()
        cc=signal.correlate(x,template,mode='valid',method='fft');eng=signal.convolve(x*x,np.ones(len(template)),mode='valid',method='fft');corr=cc/np.sqrt(np.maximum(eng*np.sum(template*template),1e-20));j=int(np.argmax(corr));shift=(pre+j)/48000-expected;error=(t+shift-e['anchor_frame']/60)*1000
        out.append({'event_id':e['id'],'correlation':float(corr[j]),'source_alignment_error_ms':shift*1000,'music_to_visual_error_ms':error,'pass':float(corr[j])>.95 and abs(error)<=1000/60+1000/48000})
    scan=[f for f in frames if f.get('scan_visible')];report['visual_checks']={'frames':len(frames),'scan_frames':len(scan),'scan_before_picture_settled':sum(not f.get('picture_settled') for f in scan),'title_overlaps_wall':sum(f['stage']=='claim' and f['tile_count']>0 for f in frames),'maximum_tiles':max(f['tile_count'] for f in frames),'ending_tiles':frames[-1]['tile_count'],'source_sha_matches':hashlib.sha256((ROOT/'film.js').read_bytes()).hexdigest()==vis['renderer']['source_sha256']}
    report['music_checks']=out;report['music_sync_pass']=all(e['pass'] for e in out);report['max_music_visual_error_ms']=max(abs(e['music_to_visual_error_ms']) for e in out)
    dec=subprocess.run(['ffmpeg','-v','error','-i',str(movie),'-f','null','-'],capture_output=True,text=True);report['full_decode_pass']=dec.returncode==0 and not dec.stderr.strip()
    report['listening_review']='not_performed';report['delivery_status']='review_version_pending_listening';write_json(ROOT/'qa/final-qa.json',report)
    print(json.dumps({k:report[k] for k in ['signal_pass','synchronization_pass','music_sync_pass','max_music_visual_error_ms','full_decode_pass','visual_checks']},ensure_ascii=False,indent=2),flush=True)
    print('SFX:',[(e['event_id'],e['status'],round(e['residual_error_ms'],3),round(e['normalized_correlation'],3)) for e in report['events']],flush=True)
    assert report['signal_pass'] and report['synchronization_pass'] and report['music_sync_pass'] and report['full_decode_pass']
    assert not report['visual_checks']['scan_before_picture_settled'] and not report['visual_checks']['title_overlaps_wall'] and report['visual_checks']['maximum_tiles']==96
if __name__=='__main__':main()
