"""Rebuild using verified project-local audio, or the --library directory from this workspace."""
from pathlib import Path
import argparse,subprocess,sys,json,shutil,hashlib,os
ROOT=Path(__file__).resolve().parent

def run(*args):subprocess.run([str(x) for x in args],cwd=ROOT,check=True)
def main():
    p=argparse.ArgumentParser();p.add_argument('--library',type=Path,help='Directory containing the original verified bgm_clean.mp3, click.wav, tone.wav, air.wav, whoosh.wav');p.add_argument('--picture-only',action='store_true');a=p.parse_args()
    os.chdir(ROOT)
    for folder in ['audio/library','timeline','output','qa']:(ROOT/folder).mkdir(parents=True,exist_ok=True)
    reg=json.loads((ROOT/'audio/registry.json').read_text(encoding='utf-8'))
    # Portable source omits raw licensed sounds. Restore only files whose recorded hashes match.
    required={'bgm_clean','click','tone','whoosh','air'}
    for asset in reg['assets']:
        if asset['id'] not in required:continue
        target=ROOT/'audio'/asset['path']
        if not target.exists() and a.library:
            src=a.library/target.name
            if src.exists():shutil.copy2(src,target)
        if not target.exists() and not a.picture_only:
            raise SystemExit(f'Missing licensed source: {target.name}. Restore from the project workspace or its listed provider, then pass --library DIR. No synthetic replacement is generated.')
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest()!=asset['sha256']:
            raise SystemExit('Audio hash mismatch: '+target.name)
    # Choose only restored music; unused candidate files are intentionally optional.
    reg['assets']=[x for x in reg['assets'] if x['id'] in required]
    (ROOT/'audio/registry.json').write_text(json.dumps(reg,ensure_ascii=False,indent=2),encoding='utf-8')
    if not a.picture_only:
        run(sys.executable,'direct.py')
        run(sys.executable,'tools/plan_audio.py','--registry','audio/registry.json','--motion','input-motion.json','--brief','brief.json','--out','timeline')
        run(sys.executable,'tools/mix_audio.py','--cues','timeline/cue-sheet.json','--out','audio')
    run(sys.executable,'render.py','--render')
    if not a.picture_only:
        final=ROOT/'output/ClipDen-20s-1080p60-review.mp4'
        run('ffmpeg','-y','-hide_banner','-loglevel','error','-i','output/picture.mp4','-i','audio/mix.wav','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','256k','-ar','48000','-movflags','+faststart',final)
        run(sys.executable,'tools/check_audio.py','--video',final,'--cues','timeline/cue-sheet.json','--visual-events','timeline/visual-events.json','--out','qa/audio-qa.json')
        run(sys.executable,'qa_visual.py')

if __name__=='__main__':main()
