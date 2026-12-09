from pathlib import Path
import json, threading, http.server, socketserver, os
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent
WEB=Path(os.environ.get('CLIPDEN_WEBSITE_DIST', ROOT.parents[2]/'clipden-website/dist')).resolve()

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.svg':'image/svg+xml','.js':'application/javascript','.css':'text/css'}
    def __init__(self,*a,**kw):super().__init__(*a,directory=str(WEB),**kw)
    def log_message(self,*a):pass

def main():
    if not (WEB/'index.html').is_file():
        raise FileNotFoundError(f'Set CLIPDEN_WEBSITE_DIST to the website dist directory. Missing {WEB / "index.html"}')
    with socketserver.TCPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True,args=['--disable-gpu','--no-first-run'])
            page=browser.new_page(viewport={'width':1600,'height':1100},device_scale_factor=1.5)
            page.goto(f'http://127.0.0.1:{server.server_address[1]}',wait_until='networkidle')
            page.locator('#demo').scroll_into_view_if_needed()
            page.wait_for_timeout(1200)
            page.add_style_tag(content='*{animation:none!important;transition:none!important;caret-color:transparent!important}.demo-pointer,.demo-cursor,.tab-click-halo,.tab-pointer{display:none!important}')
            app=page.locator('.app-window')
            if app.count()==0:
                print(page.locator('#demo').inner_html()[:1800]);raise RuntimeError('Find official demo container')
            app.screenshot(path=str(ROOT/'assets/ui-library.png'))
            page.locator('#demo-search').fill('日出')
            page.wait_for_timeout(80)
            app.screenshot(path=str(ROOT/'assets/ui-search.png'))
            rootbox=app.bounding_box()
            boxes={}
            for key,selector in [('search','.demo-search'),('photo','.clip-thumb img'),('card','.clip-card'),('tabs','.app-tabs')]:
                el=page.locator(selector).first
                if el.count():
                    b=el.bounding_box()
                    boxes[key]={k:b[k]-rootbox[k] if k in ['x','y'] else b[k] for k in ['x','y','width','height']}
            boxes['screen_size']={k:rootbox[k] for k in ['width','height']}
            # Transparent removal keeps the same hero photo alive as an independent layer.
            page.locator('.clip-card').first.screenshot(path=str(ROOT/'assets/ui-result-card.png'))
            page.locator('.clip-card').first.evaluate('(el)=>el.style.visibility="hidden"')
            page.locator('.demo-search').evaluate('(el)=>el.style.visibility="hidden"')
            app.screenshot(path=str(ROOT/'assets/ui-search-base.png'))
            page.locator('.clip-card').first.evaluate('(el)=>el.style.visibility="visible"')
            page.locator('.demo-search').evaluate('(el)=>el.style.visibility="visible"')
            page.locator('.clip-card').first.click()
            page.locator('#clip-dialog').screenshot(path=str(ROOT/'assets/ui-detail.png'))
            page.locator('#clip-dialog .dialog-close').click()
            page.locator('#tag-tab').click()
            page.locator('#demo-search').fill('')
            page.wait_for_timeout(100)
            app.screenshot(path=str(ROOT/'assets/ui-tags.png'))
            page.set_viewport_size({'width':1600,'height':1100})
            page.goto(f'http://127.0.0.1:{server.server_address[1]}',wait_until='networkidle')
            page.wait_for_timeout(1200)
            page.screenshot(path=str(ROOT/'assets/official-homepage.png'))
            # Rasterize the exact original vector with the browser's SVG engine.
            svg=(ROOT/'assets/clipden.svg').read_text(encoding='utf-8')
            page.set_content('<html style="background:transparent"><body style="margin:0;background:transparent">'+svg+'</body></html>')
            page.locator('svg').evaluate('(e)=>{e.style.width="512px";e.style.height="512px"}')
            page.locator('svg').screenshot(path=str(ROOT/'assets/logo.png'),omit_background=True)
            (ROOT/'assets/ui-bounds.json').write_text(json.dumps(boxes,indent=2),encoding='utf-8')
            browser.close()
        server.shutdown()
    print(json.dumps(boxes),flush=True)

if __name__=='__main__':main()
