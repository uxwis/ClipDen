from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import subprocess,json,threading,socketserver,hashlib,sys
from playwright.sync_api import sync_playwright
from render import Handler
ROOT=Path(__file__).resolve().parent
def sheet(name,times):
    out=ROOT/'qa/encoded-frames'/name;out.mkdir(parents=True,exist_ok=True)
    canvas=Image.new('RGB',(1920,299*((len(times)+3)//4)),'#121214');draw=ImageDraw.Draw(canvas);font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',19)
    for i,t in enumerate(times):
        p=out/f'{i:02}.jpg'
        subprocess.run(['ffmpeg','-y','-v','error','-ss',str(t),'-i',str(ROOT/'output/ClipDen-v2-1080p60-review.mp4'),'-frames:v','1','-q:v','2',str(p)],check=True)
        x=i%4*480;y=i//4*299;canvas.paste(Image.open(p).resize((480,270)),(x,y));draw.text((x+10,y+275),f'{t:.3f}s | frame {round(t*60)}',font=font,fill='white')
    canvas.save(ROOT/'qa'/f'{name}-encoded.jpg',quality=95)
def main():
    if '--measure-only' not in sys.argv:
        sheet('storyboard',[1.2,3.6,6.1,9.5,11.8,14.2,16.9,19.3,20.15,22.2,24.6,27.5])
        sheet('fireworks',[19.55,19.8,20,20.05,20.1,20.15,20.2,20.35,20.6,21,21.35,21.683333])
        sheet('drop',[3.3,3.416667,3.5,3.583333,3.666667,3.75,3.833333,3.916667,3.983333,4.066667,4.2,4.4])
        sheet('logo',[23.5,23.75,24,24.25,24.5,24.75,25,25.25,25.5,25.75,25.966667,27.5])
    with socketserver.TCPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True,args=['--no-first-run'])
            page=browser.new_page();page.goto(f'http://127.0.0.1:{server.server_address[1]}/film.html');page.evaluate('window.ready')
            k=page.evaluate('''()=>{let samples=[];for(let f=1190;f<1230;f++){let a=draw(f/60).objects.tiles.find(t=>t.i===7);if(a)samples.push({frame:f,x:a.x,y:a.y,rotation:a.rotation,scale:a.scale})}return {samples,shot_map_consumed:SC,events:E}}''')
            speeds=[{'frame':b['frame'],'pixels_per_second':((c['x']-a['x'])**2+(c['y']-a['y'])**2)**.5*30} for a,b,c in zip(k['samples'],k['samples'][1:],k['samples'][2:])]
            k['speed_peak']=max(speeds,key=lambda x:x['pixels_per_second']);k['expected_peak_frame']=round(k['events']['fireworks-peak']*60);k['peak_frame_error']=k['speed_peak']['frame']-k['expected_peak_frame']
            k['source_sha256']=hashlib.sha256((ROOT/'film.js').read_bytes()).hexdigest();k['measurement_basis']='central difference of original renderer world-space coordinates, one nonmatching tile; final encoded frames inspected separately'
            k['background_samples']=page.evaluate('''()=>[1.2,20.6,24.6,27.5].map(t=>{window.renderFrame(Math.round(t*60));return {seconds:t,rgba:[...ctx.getImageData(1910,10,1,1).data]}})''')
            print('Raw background samples:',k['background_samples'],flush=True)
            k['background_max_channel_difference']=max(abs(c-target) for x in k['background_samples'] for c,target in zip(x['rgba'],[32,32,34,255]))
            assert k['background_max_channel_difference']<=2 and all(x['rgba'][2]>=x['rgba'][1] and abs(x['rgba'][0]-x['rgba'][1])<=1 for x in k['background_samples'])
            (ROOT/'qa/kinematics.json').write_text(json.dumps(k,ensure_ascii=False,indent=2),encoding='utf8')
            page.goto(f'http://127.0.0.1:{server.server_address[1]}/preview.html');page.wait_for_function('loaded===true')
            page.locator('#play').click();page.wait_for_timeout(300);progress=page.evaluate('sound.currentTime');page.locator('#play').click()
            page.locator('#seek').evaluate("e=>{e.value=19.533333;e.dispatchEvent(new Event('input'))}")
            preview={'playback_advances':progress>0,'seek_seconds':page.evaluate('+seek.value'),'seek_label':page.locator('#time').text_content()}
            (ROOT/'qa/preview-check.json').write_text(json.dumps(preview,indent=2),encoding='utf8');assert preview['playback_advances'] and abs(preview['seek_seconds']-19.533333)<.02
            browser.close();print('Firework speed peak:',k['speed_peak'],'frame error:',k['peak_frame_error'],'Background and preview checks passed',flush=True)
        server.shutdown()
if __name__=='__main__':main()
