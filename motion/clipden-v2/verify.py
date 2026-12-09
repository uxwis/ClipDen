"""Validate the actual decoded AAC against the user soundtrack and rendered events."""
import json,sys,hashlib,subprocess
from pathlib import Path
import numpy as np
from scipy import signal
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'tools'))
from audio_common import pcm,canonical_digest,probe
from check_audio import check

def main():
    movie=ROOT/'output/ClipDen-v2-1080p60-review.mp4'
    cues=json.loads((ROOT/'timeline/cue-sheet.json').read_text(encoding='utf8'))
    visual=json.loads((ROOT/'qa/visual-events.json').read_text(encoding='utf8'))
    report=check(movie,ROOT/'timeline/cue-sheet.json',ROOT/'qa/visual-events.json',ROOT/'qa/encoded-audio-qa.json')
    source=pcm(ROOT/'assets/user-audio.mp3').mean(axis=1)
    encoded=pcm(movie).mean(axis=1);sr=48000
    frames=json.loads((ROOT/'qa/frame-counts.json').read_text())
    out=[];actual={e['event_id']:e for e in visual['executed_events']}
    for a in cues['embedded_audio_anchors']:
        t=a['source_time'];lo=round((t-.12)*sr);hi=round((t+.18)*sr);template=source[lo:hi];template=template-template.mean()
        start=max(0,lo-round(.08*sr));end=min(len(encoded),hi+round(.08*sr));segment=encoded[start:end];segment=segment-segment.mean()
        cc=signal.correlate(segment,template,mode='valid',method='fft');energy=signal.convolve(segment*segment,np.ones(len(template)),mode='valid',method='fft')
        corr=cc/np.sqrt(np.maximum(energy*np.sum(template*template),1e-20));j=int(np.argmax(corr));confidence=float(corr[j]);shift=(start+j-lo)/sr
        feature=t+shift;event=actual.get(a['event_id']);frame=event['actual_frame'] if event else -999
        if a['event_id']=='mosaic-start':frame=next(f['frame'] for f in frames if f['tile_count']>0)
        error=(feature-frame/60)*1000
        out.append({'event_id':a['event_id'],'source_feature_seconds':t,'detected_feature_seconds':feature,'audio_offset_ms':shift*1000,'rendered_event_frame':frame,'rendered_event_seconds':frame/60,'residual_ms':error,'correlation':confidence,'pass':confidence>.9 and abs(error)<=1000/60+1000/sr})
    frames=json.loads((ROOT/'qa/frame-counts.json').read_text())
    counts={f['frame']:f['tile_count'] for f in frames}
    motion=visual['motion_events'];byid={e['id']:e for e in motion['events']}
    sourcehash=hashlib.sha256((ROOT/'film.js').read_bytes()).hexdigest()
    report['embedded_soundtrack_event_checks']=out
    report['synchronization_pass']=all(x['pass'] for x in out)
    report['max_absolute_event_error_ms']=max(abs(x['residual_ms']) for x in out)
    report['maximum_audio_offset_ms']=max(abs(x['audio_offset_ms']) for x in out)
    report['source_and_renderer_integrity']={'cue_motion_hash_match':canonical_digest(motion)==cues['motion_events_sha256'],'rendered_js_hash_match':sourcehash==visual['renderer']['source_sha256'],'user_audio_sha256':hashlib.sha256((ROOT/'assets/user-audio.mp3').read_bytes()).hexdigest()}
    report['visual_numeric_checks']={'rendered_frames':len(frames),'wall_full_count':counts[byid['mosaic-full']['anchor_frame']],'results_count':counts[byid['results-settle']['anchor_frame']],'ending_count':counts[1799],'expected_wall_count':48,'expected_results_count':3}
    p=subprocess.run(['ffmpeg','-v','error','-i',str(movie),'-f','null','-'],capture_output=True,text=True)
    report['full_decode_pass']=p.returncode==0 and not p.stderr.strip();report['decode_errors']=p.stderr
    report['listening_review']='not_performed';report['delivery_status']='review_version'
    report['limitations']=['Source is a user-supplied mixed track, not isolated narration or SFX stems.','Transient matching measures timing, not musical semantics or aesthetic quality.','Full human listening review is not performed in this environment.']
    (ROOT/'qa/final-qa.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps({k:report[k] for k in ['signal_pass','synchronization_pass','max_absolute_event_error_ms','maximum_audio_offset_ms','full_decode_pass','visual_numeric_checks','listening_review']},ensure_ascii=False,indent=2))
    assert report['signal_pass'] and report['synchronization_pass'] and report['full_decode_pass']
    assert all(report['source_and_renderer_integrity'][k] for k in ['cue_motion_hash_match','rendered_js_hash_match'])
    assert counts[byid['mosaic-full']['anchor_frame']]==48 and counts[byid['results-settle']['anchor_frame']]==3
if __name__=='__main__':main()
