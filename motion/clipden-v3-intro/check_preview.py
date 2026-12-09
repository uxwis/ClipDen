import threading,socketserver,json
from playwright.sync_api import sync_playwright
from render_intro import Handler,ROOT
with socketserver.TCPServer(('127.0.0.1',0),Handler) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True)
        page=b.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_address[1]}/preview.html');page.wait_for_function('loaded===true && sound.readyState>=2')
        page.locator('#play').click();page.wait_for_timeout(350);time=page.evaluate('sound.currentTime');page.locator('#play').click()
        page.locator('#seek').evaluate("e=>{e.value=2.0;e.dispatchEvent(new Event('input'))}")
        result={'playback_advanced':time>0,'seek_time':page.evaluate('+seek.value'),'audio_duration':page.evaluate('sound.duration'),'javascript_errors':errors}
        (ROOT/'qa/preview-check.json').write_text(json.dumps(result,indent=2),encoding='utf8');assert result['playback_advanced'] and abs(result['seek_time']-2)<.02 and not errors
        b.close();print(result)
    server.shutdown()
