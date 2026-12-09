from pathlib import Path
import threading,http.server,socketserver,json
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.svg':'image/svg+xml','.js':'application/javascript'}
    def __init__(self,*a,**k):super().__init__(*a,directory=str(ROOT),**k)
    def log_message(self,*a):pass
def main():
    (ROOT/'assets/drop').mkdir(exist_ok=True)
    with socketserver.TCPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True,args=['--no-first-run'])
            page=browser.new_page(viewport={'width':420,'height':220},device_scale_factor=3,bypass_csp=True)
            page.add_init_script('window.tagger={onBoxReset(){},onBoxDismiss(){},boxHover(){}}')
            page.goto(f'http://127.0.0.1:{server.server_address[1]}/native/drop.html')
            page.add_style_tag(content='html,body,.target{background:transparent!important}*{animation:none!important;transition:none!important}')
            page.evaluate('''()=>{target.dataset.phase='working';target.classList.add('stack');receipt.textContent='+3';receipt.hidden=false;
            window.anims={enter:box.animate([{opacity:0,transform:'translate(10px,6px) scale(.86)'},{opacity:1,transform:'translate(0,0) scale(1)'}],{duration:280,easing:'cubic-bezier(.22,.75,.3,1)',fill:'both'}),
            lid:document.querySelector('.lid').animate([{transform:'perspective(100px) rotateX(0deg)'},{transform:'perspective(100px) rotateX(127deg)'}],{duration:300,easing:'cubic-bezier(.25,.75,.25,1.12)',fill:'both'}),
            close:document.querySelector('.lid').animate([{transform:'perspective(100px) rotateX(127deg)'},{transform:'perspective(100px) rotateX(0deg)'}],{delay:1100,duration:300,easing:'cubic-bezier(.25,.75,.25,1.12)',fill:'forwards'}),
            fly:fly({x:75,y:70}),
            front:document.querySelector('.front').animate([{transform:'none',offset:0},{transform:'scale(1.07,.9)',offset:.28},{transform:'scale(.99,1.02)',offset:.65},{transform:'none',offset:1}],{delay:1100,duration:320,easing:'cubic-bezier(.22,.75,.32,1)',fill:'both'}),
            sparks:document.querySelector('.sparks').animate([{opacity:0,transform:'translateY(5px) scale(.82)',offset:0},{opacity:1,offset:.25},{opacity:0,transform:'translateY(-8px) scale(1.12)',offset:1}],{delay:1100,duration:360,easing:'ease-out',fill:'both'}),
            receipt:receipt.animate([{opacity:0,transform:'translateY(6px) scale(.75)'},{opacity:1,transform:'none'}],{delay:1220,duration:240,easing:'cubic-bezier(.22,.75,.32,1.2)',fill:'both'})};Object.values(anims).forEach(a=>a.pause());}''')
            trace=[]
            for f in range(109):
                ms=f/60*1000
                v=page.evaluate('''ms=>{for(const [k,a] of Object.entries(anims)) a.currentTime=k==='fly'?ms-600:ms;clip.style.visibility=ms<600?'hidden':'visible';target.classList.toggle('accepted',ms>=1100);return {matrix:getComputedStyle(clip).transform,opacity:getComputedStyle(clip).opacity,lid:getComputedStyle(document.querySelector('.lid')).transform,front:getComputedStyle(document.querySelector('.front')).transform}}''',ms)
                page.screenshot(path=str(ROOT/'assets/drop'/f'{f:03}.png'),omit_background=True)
                trace.append({'frame':f,'seconds':f/60,**v})
            (ROOT/'qa/native-drop-trace.json').write_text(json.dumps({'native_source':['native/drop.js','native/drop.css','native/drop.html'],'method':'Execute original fly() unchanged; use original CSS/WAAPI keyframes at exact currentTime; 3x device raster capture','fps':60,'frames':trace},indent=2),encoding='utf-8')
            # Use the actual weighted tessellation and rounded path implementation from the desktop.
            page.set_content('<html><body></body></html>')
            page.add_script_tag(path=str(ROOT/'native/tag-mosaic.js'))
            svg=(ROOT/'assets/clipden.svg').read_text(encoding='utf-8')
            data=page.evaluate('''svg=>{document.body.innerHTML=svg;const sample=d=>{let p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',d);document.querySelector('svg').append(p);const len=p.getTotalLength();let pts=Array.from({length:96},(_,i)=>{let q=p.getPointAtLength(i*len/96);return [q.x,q.y]});p.remove();return pts};let logos=[...document.querySelectorAll('svg>path')].map(p=>({d:p.getAttribute('d'),color:p.getAttribute('fill'),points:sample(p.getAttribute('d'))}));let groups=[];for(let r=0;r<6;r++){let row=[];for(let c=0;c<8;c++){const j=r*8+c;row.push([{x:(c+.5+.19*Math.sin(j*7.31))*240,y:(r+.5+.21*Math.cos(j*5.7))*180,row:r,column:c,bias:0,weight:0.04+.06*(j%3)}])}groups.push(row)}const cells=tessellateMosaic([{x:-10,y:-10},{x:1930,y:-10},{x:1930,y:1090},{x:-10,y:1090}],groups,240,180);return {logos,tiles:cells.map((poly,i)=>{const t=mosaicTile(poly,i);t.points=sample(t.path);return t})}}''',svg)
            (ROOT/'assets/geometry.json').write_text(json.dumps(data,ensure_ascii=False),encoding='utf-8')
            browser.close()
        server.shutdown()
    print('Captured 109 native frames and 48 actual tessellation cells',flush=True)
if __name__=='__main__':main()
