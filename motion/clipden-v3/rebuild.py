from pathlib import Path
import sys,subprocess
ROOT=Path(__file__).resolve().parent
def run(*args):subprocess.run([str(x) for x in args],cwd=ROOT,check=True)
def main():
    run(sys.executable,'direct.py')
    run(sys.executable,'tools/mix_audio.py','--cues','timeline/cue-sheet.json','--out','audio')
    run(sys.executable,'render.py')
    run('ffmpeg','-y','-v','warning','-i','output/picture.mp4','-i','audio/mix.wav','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','320k','-ar','48000','-ac','2','-t','24.75','-movflags','+faststart','output/ClipDen-v3-BlinkBlink-1080p60.mp4')
    run(sys.executable,'verify.py')
if __name__=='__main__':main()
