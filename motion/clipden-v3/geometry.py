from pathlib import Path
import json
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
def main():
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True)
        page=b.new_page();page.set_content('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
        page.add_script_tag(path=str(ROOT/'native/tag-mosaic.js'))
        tiles=page.evaluate('''()=>{const sample=d=>{let p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',d);document.querySelector('svg').append(p);let l=p.getTotalLength();let a=Array.from({length:96},(_,i)=>{let v=p.getPointAtLength(l*i/96);return [v.x,v.y]});p.remove();return a};let groups=[];for(let r=0;r<8;r++){let row=[];for(let c=0;c<12;c++){let i=r*12+c;row.push([{x:(c+.5+.25*Math.sin(i*7.31))*160,y:(r+.5+.24*Math.cos(i*5.7))*135,row:r,column:c,bias:0,weight:.04+.06*(i%3)}])}groups.push(row)}return tessellateMosaic([{x:-12,y:-12},{x:1932,y:-12},{x:1932,y:1092},{x:-12,y:1092}],groups,160,135).map((p,i)=>{let t=mosaicTile(p,i);t.points=sample(t.path);return t})}''')
        g=json.loads((ROOT/'assets/geometry.json').read_text());g['tiles']=tiles;(ROOT/'assets/geometry.json').write_text(json.dumps(g),encoding='utf8');b.close()
    print('96 weighted mosaic paths prepared')
if __name__=='__main__':main()
