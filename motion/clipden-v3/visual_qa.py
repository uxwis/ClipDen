from pathlib import Path
import json,subprocess,threading,socketserver,hashlib
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
from render import Handler
ROOT=Path(__file__).resolve().parent
def sheet(name,times):
    target=ROOT/'qa/encoded-frames'/name;target.mkdir(parents=True,exist_ok=True)
    montage=Image.new('RGB',(1920,299*((len(times)+3)//4)),'#151517');d=ImageDraw.Draw(montage);font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',19)
    for i,t in enumerate(times):
        file=target/f'{i:02}.jpg';subprocess.run(['ffmpeg','-y','-v','error','-ss',str(t),'-i',str(ROOT/'output/ClipDen-v3-BlinkBlink-1080p60.mp4'),'-frames:v','1','-q:v','2',str(file)],check=True)
        x=i%4*480;y=i//4*299;montage.paste(Image.open(file).resize((480,270)),(x,y));d.text((x+14,y+275),f'{t:.2f}s',fill='white',font=font)
    montage.save(ROOT/'qa'/f'{name}-encoded.jpg',quality=95)
def main():
    sheet('storyboard',[.05,.65,1.8,3.3,4,5.6,6.7,7.35,9.3,10.9,12.8,14.3,16.3,17.95,19.4,22.3])
    sheet('scan',[6.317,6.433,6.583,6.817,6.85,7.0,7.183,7.367,7.60,7.90,8.417,8.95])
    sheet('type-to-wall',[11.35,11.45,11.5,11.583,11.6,11.7,11.9,12.1,12.633,13.167,13.683,14.217])
    sheet('fireworks',[15.8,16,16.1,16.167,16.233,16.317,16.4,16.5,16.65,16.9,17.367,17.95])
    with socketserver.TCPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True)
            page=b.new_page();page.goto(f'http://127.0.0.1:{server.server_address[1]}/film.html');page.evaluate('window.ready')
            data=page.evaluate('''()=>{let samples=[];let f0=Math.round(E['fire-peak']*60);for(let f=f0-14;f<=f0+14;f++){let a=draw(f/60).tiles.find(t=>t.id===0);if(a)samples.push({frame:f,x:a.x,y:a.y})}return {samples,expected_peak_frame:f0,scan_start:E['scan-start'],image_settle:E.ai+.26,title_exit:SC.claim.end,wall_entry:E['wall-start'],morph_velocity_peak:(E.morph+E.logo)/2,morph_audio_peak:E['morph-peak']}}''')
            speeds=[{'frame':b['frame'],'speed':((c['x']-a['x'])**2+(c['y']-a['y'])**2)**.5*30} for a,b,c in zip(data['samples'],data['samples'][1:],data['samples'][2:])]
            data['observed_peak']=max(speeds,key=lambda x:x['speed']);data['peak_error_frames']=data['observed_peak']['frame']-data['expected_peak_frame'];data['source_sha256']=hashlib.sha256((ROOT/'film.js').read_bytes()).hexdigest()
            (ROOT/'qa/kinematics.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8');assert abs(data['peak_error_frames'])<=1
            b.close();print('Visual audit ready. Firework peak frame error:',data['peak_error_frames'],flush=True)
        server.shutdown()
if __name__=='__main__':main()
