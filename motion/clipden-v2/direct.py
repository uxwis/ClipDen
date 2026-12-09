from pathlib import Path
import json,hashlib,sys,subprocess
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'tools'))
from audio_common import canonical_digest,pcm
def write(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf-8')
def main():
    a=json.loads((ROOT/'source-audio-analysis.json').read_text(encoding='utf-8'))
    specs=[('drop-first',3.9,.18),('drop-batch',6.1,.18),('ai-tags',10.2,.25),('mosaic-start',13.1,.2),('mosaic-full',17.1,.25),('search-trigger',19.6,.18),('fireworks-peak',20.0,.15),('results-settle',21.7,.2),('logo-resolve',26.1,.2)]
    ev=[];anchors=[]
    for id,t,win in specs:
        options=[x for x in a['onset_candidates'] if abs(x['time']-t)<=win]
        c=max(options,key=lambda x:x['strength']) if options else min(a['onset_candidates'],key=lambda x:abs(x['time']-t))
        f=round(c['time']*60)
        ev.append({'id':id,'kind':'visual_feature','anchor_frame':f,'window_frames':[f,f],'locked':True,'audio_basis':'existing mixed-source transient; musical semantics unreviewed'})
        anchors.append({'event_id':id,'source_time':c['time'],'visual_frame':f,'strength':c['strength'],'semantic_status':'unreviewed existing mixed-source transient, not isolated SFX'})
    motion={'schema_version':1,'fps':'60','total_frames':1800,'supports_retime':False,'events':ev}
    write(ROOT/'timeline/motion-events.json',motion)
    duration=len(pcm(ROOT/'assets/user-audio.mp3'))/48000
    lic={'verified':True,'sync_allowed':True,'edit_allowed':True,'source_url':'user-provided:配音.mp3','license_url':'user-instruction:use-uploaded-mp3-for-ClipDen-film','checked_at':'2026-11-12','allowed_contexts':['user_requested_promo'],'raw_redistribution_allowed':False,'basis':'Explicit user instruction to use this file for this product video; no claim of public stock licensing'}
    write(ROOT/'audio-registry.json',{'schema_version':1,'assets':[{'id':'user-audio','kind':'music','role':'usable','path':'assets/user-audio.mp3','sha256':hashlib.sha256((ROOT/'assets/user-audio.mp3').read_bytes()).hexdigest(),'license':lic,'title':'用户提供的 配音.mp3'}]})
    cues={'schema_version':1,'sample_rate':48000,'fps':'60','total_frames':1800,'duration_seconds':30,'registry':str(ROOT/'audio-registry.json'),'motion_events_sha256':canonical_digest(motion),'publish_context':'user_requested_promo','music_selection':{'asset_id':'user-audio','mode':'explicit user supplied audio'},'music_regions':[{'id':'user-full-track','asset_id':'user-audio','bus':'bgm','source_in':0,'source_out':duration,'output_start':0,'gain_db':-7,'fade_in':.005,'fade_out':.025,'section_role':'entire original user soundtrack, no repetition, no time stretch'}],'effects':[],'embedded_audio_anchors':anchors,'mix':{'target_i':-16,'target_tp':-1.5,'duck_music_db':0},'listening_review':'not_performed','warnings':['The supplied file is retained as one mixed soundtrack; it is not relabeled as isolated voice/music/SFX stems.']}
    write(ROOT/'timeline/cue-sheet.json',cues)
    a['output_structure']={'source_in':0,'source_out':duration,'output_start':0,'phrase_review':'not_performed','embedded_signal_anchors':anchors,'voice_detection':'Local ASR with VAD returned no reliable speech segments; not a listening review.'}
    write(ROOT/'timeline/music-analysis.json',a)
    shots=[('purpose',0,2.4,'为视频而生的，本地检索库。'),('collect',2.4,7.4,'按住 Shift，随手一拖。'),('analyze',7.4,13,'AI 看画面，自动打标。'),('mosaic',13,18.5,'让每一帧，都有可找的线索。'),('search',18.5,23.5,'搜「山川」，就留下山川。'),('brand',23.5,30,'ClipDen · 你的本地视频检索库 · https://wiws.me')]
    write(ROOT/'shot-map.json',{'fps':60,'total_frames':1800,'shots':[{'id':s,'start_frame':round(a*60),'end_frame_exclusive':round(b*60),'copy':c} for s,a,b,c in shots],'continuous_objects':['native desktop fly() sprite and box','same 48 desktop-tessellated tiles through fill and fireworks','three selected result polygons interpolate vertex-for-vertex into original logo paths'],'palette':{'background':'#202022','panel':'#2b2b2e','text':'#ecebed','accent':'#9adcf7'}})
    print([(x['id'],x['anchor_frame']/60) for x in ev])
if __name__=='__main__':main()
