from pathlib import Path
import json,zipfile,hashlib
ROOT=Path(__file__).resolve().parent

def main():
    selected=[]
    for name in ['render.py','direct.py','rebuild.py','qa_visual.py','make_delivery.py','README.md','requirements.txt','shot-map.json','input-motion.json','brief.json','review.html','验收说明.md']:
        selected.append(ROOT/name)
    for folder in ['assets','tools','analysis','licenses','timeline']:
        selected.extend(p for p in (ROOT/folder).rglob('*') if p.is_file() and '__pycache__' not in p.parts and p.suffix.lower() in ['.py','.json','.md','.png','.jpg','.svg','.html','.csv'])
    selected.extend(p for p in (ROOT/'qa').glob('*') if p.suffix in ['.json','.jpg'] and not p.name.startswith(('preview-','event-','decoded-')))
    selected.append(ROOT/'audio/registry.json')
    zip_path=ROOT/'output/ClipDen-editable-source.zip'
    manifest={}
    with zipfile.ZipFile(zip_path,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for p in sorted(set(selected)):
            name=str(p.relative_to(ROOT)).replace('\\','/');data=p.read_bytes()
            if name=='timeline/cue-sheet.json':
                cue=json.loads(data);cue['registry']='audio/registry.json';data=json.dumps(cue,ensure_ascii=False,indent=2).encode('utf-8')
            z.writestr('ClipDen-motion/'+name,data);manifest[name]=hashlib.sha256(data).hexdigest()
        z.writestr('ClipDen-motion/source-manifest.json',json.dumps({'files':manifest,'omitted':'All stock audio source bytes, internal stems, reference videos and fonts. See README to bind local audio.','date':'2026-11-12'},ensure_ascii=False,indent=2))
    with zipfile.ZipFile(zip_path) as z:
        assert not any(Path(n).suffix.lower() in ['.wav','.mp3','.mp4','.webm','.ttf','.otf','.ttc'] for n in z.namelist())
        assert z.testzip() is None
    print(zip_path,len(manifest),'files',zip_path.stat().st_size)

if __name__=='__main__':main()
