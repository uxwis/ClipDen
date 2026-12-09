from pathlib import Path
import subprocess,sys
ROOT=Path(__file__).resolve().parent
def run(*args):subprocess.run([str(x) for x in args],cwd=ROOT,check=True)
def main():
    for d in ['audio','output','qa','timeline']:(ROOT/d).mkdir(exist_ok=True)
    if not (ROOT/'assets/user-audio.mp3').exists():raise SystemExit('请将原始 配音.mp3 复制为 assets/user-audio.mp3，再运行。')
    run(sys.executable,'direct.py')
    run(sys.executable,'tools/mix_audio.py','--cues','timeline/cue-sheet.json','--out','audio')
    run(sys.executable,'render.py')
    run('ffmpeg','-y','-hide_banner','-loglevel','warning','-i','output/picture.mp4','-i','audio/mix.wav','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','320k','-ar','48000','-ac','2','-t','30','-movflags','+faststart','output/ClipDen-v2-1080p60-review.mp4')
    run(sys.executable,'verify.py')
if __name__=='__main__':main()
