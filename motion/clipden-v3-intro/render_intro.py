from pathlib import Path
import argparse,base64,json,threading,http.server,socketserver,subprocess,time
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
BASE=ROOT/'baseline/ClipDen-v3-BlinkBlink-1080p60.mp4'
FINAL=ROOT/'output/ClipDen-v3-intro-refined-1080p60.mp4'
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw):super().__init__(*a,directory=str(ROOT),**kw)
    def log_message(self,*a):pass
def run(*cmd):subprocess.run([str(x) for x in cmd],check=True)
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--preview',action='store_true');args=ap.parse_args()
    (ROOT/'qa/frames').mkdir(parents=True,exist_ok=True)
    with socketserver.TCPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True,args=['--no-first-run'])
            page=b.new_page(viewport={'width':1920,'height':1080},device_scale_factor=1);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(f'http://127.0.0.1:{server.server_address[1]}/film.html');page.evaluate('window.ready')
            times=[0,.10,.20,.30,.40,.50,.60,.80,1.2,1.6,2.0,2.6]
            if args.preview:
                sheet=Image.new('RGB',(1920,897),'#151517');d=ImageDraw.Draw(sheet);font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',18)
                for j,t in enumerate(times):
                    result=page.evaluate('f=>renderFrame(f)',round(t*60));file=ROOT/'qa/frames'/f'intro-{j:02}.jpg';file.write_bytes(base64.b64decode(result['jpeg']));x=j%4*480;y=j//4*299;sheet.paste(Image.open(file).resize((480,270)),(x,y));d.text((x+12,y+275),f'{t:.2f} s',font=font,fill='white')
                sheet.save(ROOT/'qa/intro-storyboard.jpg',quality=95);print('Intro preview ready',flush=True)
            else:
                cmd=['ffmpeg','-y','-v','warning','-f','image2pipe','-vcodec','mjpeg','-framerate','60','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','17','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',str(ROOT/'output/intro.mp4')]
                with (ROOT/'qa/render.log').open('w') as log:
                    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stderr=log)
                    for f in range(158):
                        r=page.evaluate('f=>renderFrame(f)',f);proc.stdin.write(base64.b64decode(r['jpeg']))
                        if f%60==0:print(f'Rendered {f}/158 intro frames',flush=True)
                    proc.stdin.close();assert proc.wait()==0
                # Preserve every encoded frame after the existing chapter keyframe.
                run('ffmpeg','-y','-v','warning','-ss','2.633333333','-i',BASE,'-map','0:v:0','-c:v','copy','-an',ROOT/'output/original-tail.mp4')
                (ROOT/'output/concat.txt').write_text("file 'intro.mp4'\nduration 2.633333333\nfile 'original-tail.mp4'\n",encoding='utf8')
                run('ffmpeg','-y','-v','warning','-f','concat','-safe','0','-i',ROOT/'output/concat.txt','-map','0:v:0','-c:v','copy',ROOT/'output/joined-picture.mp4')
                run('ffmpeg','-y','-v','warning','-i',ROOT/'output/joined-picture.mp4','-i',BASE,'-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart',FINAL)
                print('New intro combined with original tail and untouched soundtrack',flush=True)
            if errors:raise RuntimeError(errors)
            b.close()
        server.shutdown()
if __name__=='__main__':main()
