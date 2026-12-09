from pathlib import Path
import argparse,base64,json,threading,http.server,socketserver,subprocess,time,hashlib
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw):super().__init__(*a,directory=str(ROOT),**kw)
    def log_message(self,*a):pass

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--preview',action='store_true');a=ap.parse_args()
    (ROOT/'qa/frames').mkdir(parents=True,exist_ok=True)
    with socketserver.TCPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True,args=['--no-first-run'])
            page=browser.new_page(viewport={'width':1920,'height':1080},device_scale_factor=1)
            errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(f'http://127.0.0.1:{server.server_address[1]}/film.html');page.evaluate('window.ready')
            times=[.25,1.8,3.3,4,6.7,7.35,9.3,10.9,12.8,14.3,16.3,17.8,19.4,22.3]
            if a.preview:
                sheet=Image.new('RGB',(1920,4*299),'#121214');d=ImageDraw.Draw(sheet)
                font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',19)
                for j,t in enumerate(times):
                    r=page.evaluate('f=>window.renderFrame(f)',round(t*60));f=ROOT/'qa/frames'/f'preview-{t:04.1f}.jpg';f.write_bytes(base64.b64decode(r['jpeg']))
                    x=(j%4)*480;y=(j//4)*299;sheet.paste(Image.open(f).resize((480,270)),(x,y));d.text((x+12,y+274),f'{t:.1f} s',fill='#fff',font=font)
                sheet.crop((0,0,1920,1196)).save(ROOT/'qa/storyboard.jpg',quality=95)
                print('Preview contact sheet ready',flush=True)
            else:
                cmd=['ffmpeg','-y','-hide_banner','-loglevel','warning','-f','image2pipe','-vcodec','mjpeg','-framerate','60','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','17','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',str(ROOT/'output/picture.mp4')]
                with (ROOT/'qa/render-ffmpeg.log').open('w') as log:
                    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stderr=log)
                    anchors=json.loads((ROOT/'timeline/motion-events.json').read_text())['events']
                    evidenceframes={e['anchor_frame']+d for e in anchors for d in [-1,0,1]}
                    evidenceframes.update(round(t*60) for t in times)
                    start=time.time();counts=[]
                    for f in range(1485):
                        r=page.evaluate('f=>window.renderFrame(f)',f);raw=base64.b64decode(r['jpeg']);proc.stdin.write(raw)
                        counts.append({'frame':f,**r['state']})
                        if f in evidenceframes:(ROOT/'qa/frames'/f'frame-{f:04}.jpg').write_bytes(raw)
                        if f%120==0:print(f'Rendered {f}/1485 frames, {time.time()-start:.1f}s',flush=True)
                    proc.stdin.close();code=proc.wait()
                    if code:raise RuntimeError(f'ffmpeg failed: {code}')
                evidence=page.evaluate('window.getEvidence()');evidence['renderer']['source_sha256']=hashlib.sha256((ROOT/'film.js').read_bytes()).hexdigest()
                (ROOT/'qa/visual-events.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding='utf8')
                (ROOT/'qa/frame-counts.json').write_text(json.dumps(counts),encoding='utf8')
                print('All 1485 frames rendered',flush=True)
            if errors:raise RuntimeError(errors)
            browser.close()
        server.shutdown()
if __name__=='__main__':main()
