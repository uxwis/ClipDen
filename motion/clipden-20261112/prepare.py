"""Prepare traceable product assets and sound candidates; never reuse reference audio."""
from pathlib import Path
import json, shutil, hashlib, urllib.request, re, sys, subprocess, os

ROOT=Path(__file__).resolve().parent
WEB=Path(os.environ.get('CLIPDEN_WEBSITE_DIST', ROOT.parents[2]/'clipden-website/dist')).resolve()
SKILL=Path.home()/'.codex/skills/product-motion-rhythm'
CACHE=Path('D:/Skill/动效宣传片/研究资料/audio-upgrade/library')

def write(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')

def main():
    for name in ['assets','audio/library','timeline','qa','output','tools','analysis','licenses']:
        (ROOT/name).mkdir(parents=True,exist_ok=True)
    for name in ['clipden.svg','credits.json']+[f'clip-{i:02}.jpg' for i in range(1,9)]:
        shutil.copy2(WEB/'assets'/name,ROOT/'assets'/name)
    for name in ['analyze_audio.py','plan_audio.py','mix_audio.py','check_audio.py','audio_common.py','motion_math.py']:
        shutil.copy2(SKILL/'scripts'/name,ROOT/'tools'/name)
    reg=json.loads((CACHE/'registry.json').read_text(encoding='utf-8'))
    out=[]
    for asset in reg['assets']:
        if asset['id'] not in ['bgm_clean','bgm_type','bgm_3d','click','tone','air','whoosh']:continue
        src=CACHE/asset['path']
        digest=hashlib.sha256(src.read_bytes()).hexdigest()
        if digest!=asset['sha256']:raise ValueError('Cache hash changed: '+asset['id'])
        shutil.copy2(src,ROOT/'audio/library'/src.name)
        asset['path']='library/'+src.name
        asset['license']['checked_at']='2026-11-12'
        asset['license']['license_url']='https://mixkit.co/license/modal/'+('musicFree/' if asset['kind']=='music' else 'sfxFree/')
        asset['license']['verification_note']='Current primary license page verified with web tool 2026-11-12; original cache SHA256 verified. Online synchronized video only. Raw files and stems excluded from portable source ZIP.'
        asset.pop('analysis',None)
        out.append(asset)
    write(ROOT/'audio/registry.json',{'schema_version':1,'assets':out})
    for url,name in [('https://mixkit.co/license/modal/musicFree/','music-license'),('https://mixkit.co/license/modal/sfxFree/','sfx-license'),('https://unsplash.com/license','image-license')]:
        try:
            data=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=30).read()
            (ROOT/'licenses'/f'{name}.html').write_bytes(data)
            print(name,len(data),flush=True)
        except Exception as e:print(name,type(e).__name__,str(e)[:100],flush=True)
    meta={'product':'ClipDen','source_of_truth':['clipden-website/dist/index.html','clipden-website/dist/app.js','clipden-desktop/README.md'],
          'promise':'让灵感，有迹可循。','story':'从「我存过」到「就在这」：拖入素材、AI 中文标签与摘要、关键词查找。',
          'ui':'Official website interactive demo, captured locally. Example media and generated results are identified as examples.',
          'constraints':['Windows x64','AI labeling requires a configured model','Original videos stay at their source paths','No claim of full-video cloud upload or automatic offline setup'],
          'reference_policy':'R05 visual only: silent track. R07 and R08 effective audio measured; semantics unreviewed. All reference audio is reference_only and excluded.',
          'listening_review':'not_performed','reason':'This execution environment provides signal and image inspection but no actual auditory perception.',
          'publish_context':'online_video','date':'2026-11-12'}
    write(ROOT/'analysis/product-narrative.json',meta)
    print('prepared',str(ROOT),flush=True)

if __name__=='__main__':main()
