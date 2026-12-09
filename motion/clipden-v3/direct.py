from pathlib import Path
import json,sys,hashlib,shutil
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'tools'))
from audio_common import write_json,pcm
from plan_audio import plan
START=4.202812
def main():
    for d in ['timeline','audio','qa','output','assets/sfx']:(ROOT/d).mkdir(parents=True,exist_ok=True)
    registry=json.loads((ROOT.parent/'clipden-20261112/audio/registry.json').read_text()) if (ROOT.parent/'clipden-20261112/audio/registry.json').exists() else json.loads((ROOT/'audio-registry.json').read_text())
    assets=[]
    for a in registry['assets']:
        if a['id'] not in ['click','tone','whoosh','air']:continue
        old=ROOT.parent/'clipden-20261112/audio'/a['path'];dest=ROOT/'assets/sfx'/f"{a['id']}.wav"
        if old.exists() and not dest.exists():shutil.copy2(old,dest)
        a['path']='assets/sfx/'+dest.name;a['license']['checked_at']='2026-11-13';a['license']['verification_note']='Mixkit primary SFX license checked 2026-11-13; online audiovisual use allowed; source audio excluded from portable ZIP.';assets.append(a)
    lic={'verified':True,'sync_allowed':True,'edit_allowed':True,'source_url':'user-provided:MA_DHDMusic_BlinkBlink_30s.wav','license_url':'user-instruction:2026-11-13-use-new-bgm','checked_at':'2026-11-13','allowed_contexts':['online_video'],'raw_redistribution_allowed':False,'basis':'User explicitly supplies this track for this project; not a public stock license claim.'}
    assets.append({'id':'blink','kind':'music','role':'usable','path':'assets/bgm.wav','sha256':hashlib.sha256((ROOT/'assets/bgm.wav').read_bytes()).hexdigest(),'tags':['rhythmic','electronic'],'license':lic})
    write_json(ROOT/'audio-registry.json',{'schema_version':1,'assets':assets})
    specs=[('hero',4.202812,'tone'),('hero-word',4.736871,None),('hero-lock',5.781769,'tone'),('collect',6.838277,None),('grab',7.349116,'click'),('fly-peak',8.161814,'air'),('drop',8.417234,'tone'),('drop2',9.462132,'tone'),('ai',10.518639,None),('scan-start',11.052698,None),('scan-pass',11.563537,'air'),('tag1',12.097596,'tone'),('tag2',12.620045,'click'),('tag3',13.154104,'tone'),('ai-done',13.676553,None),('claim',14.210612,None),('claim2',14.721451,None),('wall-start',15.801179,'click'),('wall-pulse',16.834467,'tone'),('wall-pulse2',17.368526,None),('wall-pulse3',17.879365,None),('wall-full',18.413424,'tone'),('search',18.935873,None),('search-click',19.992381,'click'),('fire-peak',20.52644,'whoosh'),('results',21.571338,'tone'),('result-copy',22.093787,None),('morph',23.150295,None),('morph-peak',23.684354,'air'),('logo',24.195193,'tone'),('name',24.729252,None),('subtitle',25.251701,None),('url',25.78576,None)]
    events=[]
    for id,source,sfx in specs:
        f=round((source-START)*60);e={'id':id,'anchor_frame':f,'window_frames':[f,f],'locked':True,'kind':'motion_peak' if sfx in ['air','whoosh'] else 'contact','source_music_time':source,'music_basis':'measured transient, editorially selected; musical semantics unreviewed'}
        if sfx:
            e.update(sfx_id=sfx,gain_db={'click':-5,'tone':3,'air':-9,'whoosh':-11}[sfx],pan= .3 if id in ['fly-peak','drop'] else 0,feature='peak',fade_in=.002,fade_out=.035)
            if sfx=='click':e.update(source_in=0,source_out=.18)
            if sfx=='air':e.update(source_in=.40,source_out=1)
            if sfx=='whoosh':e.update(source_in=.70,source_out=1.32)
        events.append(e)
    motion={'schema_version':1,'fps':'60','total_frames':1485,'supports_retime':False,'events':events}
    write_json(ROOT/'input-motion.json',motion)
    brief={'tags':['rhythmic','electronic'],'publish_context':'online_video','music_asset_id':'blink','music_regions':[{'asset_id':'blink','bus':'bgm','source_in':START,'source_out':START+24.75,'output_start':0,'gain_db':-8,'fade_in':.004,'fade_out':.65,'section_role':'continuous source passage, original speed; opening 4.20 seconds and last 0.97 seconds omitted'}],'phrase_review':'not_performed','target_i':-16,'target_tp':-1.5,'duck_music_db':1.5}
    write_json(ROOT/'brief.json',brief)
    sheet=plan(ROOT/'audio-registry.json',ROOT/'input-motion.json',ROOT/'brief.json',ROOT/'timeline')
    e={x['id']:x['anchor_frame']/60 for x in events}
    shots=[('intro',0,e['collect']),('collect',e['collect'],e['ai']),('ai',e['ai'],e['claim']),('claim',e['claim'],e['wall-start']),('wall',e['wall-start'],e['search']),('search',e['search'],e['morph']),('brand',e['morph'],24.75)]
    write_json(ROOT/'shot-map.json',{'fps':60,'total_frames':1485,'shots':[{'id':id,'start':a,'end':b} for id,a,b in shots],'changes':['96 tiles; no title during full-screen wall','scan only after picture settles, clipped to picture transform','original 500 ms native curved flight with redesigned glass box','12-subframe motion blur, 60 fps; original-speed BGM with separate SFX'],'listening_review':'not_performed'})
    print({k:round(v,3) for k,v in e.items()},flush=True)
if __name__=='__main__':main()
