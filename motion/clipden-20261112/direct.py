from pathlib import Path
import json, sys, hashlib
ROOT=Path(__file__).resolve().parent
def write(p,x):p.write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding='utf-8')
def main():
    shots=[
      ('remember',0,168,'我存过。','大字与周边素材相互让位；建立找素材的情境。','R08: oversized typography / density contrast'),
      ('collect',168,300,'拖一下，就收好了。','同一张日出照片落入 ClipDen 收纳窗口。','R05: object identity across UI and macro'),
      ('understand',300,492,'让画面，变成线索。','日出照片推近；AI 扫描，中文标签与摘要生成。','R05: camera into native control'),
      ('connect',492,648,'山川 / 日出 / 旅行','日出标签进入拼片，继而展开成同一搜索框。','R08 capsule contraction and release; R07 control causality'),
      ('find',648,882,'搜一个词，找回那一帧。','官网真实演示 UI；搜索日出得到匹配结果，摄影机移向结果。','R05: macro -> full UI -> macro'),
      ('rediscover',882,1032,'就在这。','同一搜索结果铺满画面，留出阅读与欣赏的呼吸。','R08: scale and density contrast'),
      ('brand',1032,1200,'让灵感，有迹可循。','照片收为拼片，原始品牌标识与 Windows 下载 CTA 落定。','R08: grouped brand ending')]
    write(ROOT/'shot-map.json',{'schema_version':1,'product':'ClipDen','mode':'cross-brand adaptation','fps':'60','total_frames':1200,'size':[1920,1080],
        'shots':[{'id':s[0],'start_frame':s[1],'end_frame_exclusive':s[2],'copy':s[3],'action':s[4],'reference_grammar':s[5]} for s in shots],
        'shared_objects':{'hero-photo':'assets/clip-08.jpg from collection to analysis to search result to full-frame','sunrise-tag':'AI output -> organic mosaic -> search field','brand-mark':'unaltered paths from official clipden.svg'},
        'minimum_reading_seconds':{'intro':1.25,'collect':1.3,'analysis_title':2,'search':1.7,'rediscover':1.3,'brand':2.15}})
    def e(id,kind,frame,sfx=None,**kw):
        x={'id':id,'kind':kind,'anchor_frame':frame,'window_frames':[frame,frame],'locked':True,'priority':.9,**kw}
        if sfx:x['sfx_id']=sfx
        return x
    events=[
      e('intro-word', 'settle',36,object_id='intro-copy'),
      e('collect-flight','motion_peak',210,'whoosh',feature='peak',source_in=.5,source_out=1.32,gain_db=-17,pan=-.15,object_id='hero-photo',motion_interval_frames=[168,252],motion_curve='quintic smoothstep; derivative maximum at center'),
      e('drop-contact','contact',252,'click',feature='attack',source_out=.2,gain_db=-7,object_id='hero-photo'),
      e('scan-complete','settle',390,'tone',feature='attack',gain_db=-4,object_id='scan-line'),
      e('tags-resolve','settle',414,object_id='sunrise-tag'),
      e('mosaic-flight','motion_peak',528,'air',feature='peak',bus='texture',source_in=.25,source_out=1.65,gain_db=-19,pan=.2,object_id='sunrise-tag',motion_interval_frames=[498,558],motion_curve='quintic smoothstep; derivative maximum at center',velocity_envelope=[{'relative_frame':-30,'gain_db':-20},{'relative_frame':0,'gain_db':0},{'relative_frame':30,'gain_db':-20}]),
      e('tag-to-search','motion_peak',624,'whoosh',feature='peak',source_in=.5,source_out=1.32,gain_db=-18,pan=.25,object_id='sunrise-tag',motion_interval_frames=[600,648],motion_curve='quintic smoothstep; derivative maximum at center'),
      e('search-contact','contact',696,'click',feature='attack',source_out=.2,gain_db=-7,object_id='search-field'),
      e('result-resolve','settle',738,'tone',feature='attack',gain_db=-12,object_id='hero-photo'),
      e('result-push','motion_peak',852,'air',feature='peak',bus='texture',source_in=.25,source_out=1.65,gain_db=-17,pan=-.1,object_id='hero-photo',motion_interval_frames=[816,888],motion_curve='quintic smoothstep; derivative maximum at center',velocity_envelope=[{'relative_frame':-36,'gain_db':-20},{'relative_frame':0,'gain_db':0},{'relative_frame':36,'gain_db':-20}]),
      e('found-word','settle',918,object_id='found-copy'),
      e('brand-resolve','settle',1056,'tone',feature='attack',gain_db=-5,object_id='brand-mark'),
      e('cta-resolve','settle',1092,object_id='download-cta')]
    write(ROOT/'input-motion.json',{'schema_version':1,'fps':'60','total_frames':1200,'supports_retime':False,'events':events})
    write(ROOT/'brief.json',{'product':'ClipDen','tags':['clean-ui','rhythmic-underscore','technology'],'publish_context':'online_video',
      'music_asset_id':'bgm_clean','music_source_in':73.6,'music_regions':[{'asset_id':'bgm_clean','source_in':73.6,'source_out':93.6,'output_start':0,'gain_db':-8,'fade_in':.12,'fade_out':.08,'section_role':'one continuous ending passage; no phrase splices'}],
      'phrase_review':'not_performed','reviewed_music_anchors':[],'target_i':-16,'target_tp':-1.5,'duck_music_db':2.0,
      'music_choice_basis':'Lower measured density/level than Deep Techno, slower candidate pulse than Cat Walk, and a continuous measured decay available at source 91.5-93.6. Not an asserted listening audition.',
      'visual_timing_basis':'Narrative/readability and continuous object transforms. Signal candidates considered for editorial placement; no inferred transient is labeled a confirmed musical downbeat.',
      'listening_review':'not_performed','delivery_status':'review_version_pending_auditory_review'})
    write(ROOT/'analysis/music-selection.json',{'selected':'Close Up','author':'Michael Ramir C.','asset_id':'bgm_clean','source_in':73.6,'source_out':93.6,
      'alternatives':[{'id':'bgm_type','title':'Cat Walk','author':'Arulo','candidate_bpm':129.199,'decision':'Denser rapid pulse; less room for Chinese reading and subtle UI gestures.'},{'id':'bgm_3d','title':'Deep Techno Ambience','author':'Alejandro Magaña (A. M.)','candidate_bpm':126.048,'decision':'Much higher measured RMS and more sculptural/techno emphasis than this creator library needs.'}],
      'ending':{'measured_decay_source':[91.5,93.6],'output':[17.9,20],'perceived_resolution':'unreviewed'},
      'candidate_bpm':105.469,'bpm_status':'algorithmic candidate, not a reviewed beat grid','phrase_review':'not_performed','listening_review':'not_performed',
      'primary_pages':['https://mixkit.co/free-stock-music/instrument/synth/','https://mixkit.co/free-stock-music/house/','https://mixkit.co/free-stock-music/techno/'],
      'license_pages':['https://mixkit.co/license/modal/musicFree/','https://mixkit.co/license/modal/sfxFree/'],'checked_at':'2026-11-12'})
    write(ROOT/'analysis/reference-review.json',{'reference_type':'cross-product motion and sound-structure adaptation; no pixel matching claim',
      'main_visual':{'id':'R05','file':'eJUKwIx8X48LLjVZRh7kBAsFjM.webm','source_fps':30,'audio':'silent_track','adopted':'UI -> isolated object -> tag -> UI, with one persistent object'},
      'support':[{'id':'R08','source_fps':30,'audio':'effective','adopted':'oversized short copy, capsule shrink/hold/release, density contrast','signal_note':'final quarter measured energy falls strongly; no musical semantics inferred'},{'id':'R07','source_fps':60,'audio':'effective','adopted':'causal control transitions; peak sound aligned to main speed peak'}],
      'visual_inspection':['05-2fps-01.jpg','08-2fps-01.jpg','fine-R07-circle-expansion.jpg'],
      'audio_separation':'No source stems available; no mixed reference track treated as reusable SFX or music.',
      'listening_review':{'status':'not_performed','reviewer':None,'reason':'No auditory perception interface in this execution environment.'},'reference_audio_reused':False})
    print('20 seconds / 1200 actual frames / 7 shots / 13 renderer-driven events')
if __name__=='__main__':main()
