"""ClipDen 20 s motion film. 1200 unique frame evaluations, shared hero/tag world objects.

Edit shot-map.json, input-motion.json and this source; run direct.py + plan_audio before
rendering whenever events change. The authoritative finalized motion table is consumed here.
"""
from pathlib import Path
from functools import lru_cache
import argparse, json, hashlib, math, subprocess, sys, time
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops, ImageOps

ROOT=Path(__file__).resolve().parent
W,H=1920,1080
WHITE=(239,245,247); MUTED=(142,164,176); ICE=(186,224,237); DARK=(21,28,32)
R=Image.Resampling
def read(p):return json.loads(p.read_text(encoding='utf-8'))
MOTION=read(ROOT/'timeline/motion-events.json')
SHOTS=read(ROOT/'shot-map.json')
EVENTS={e['id']:e for e in MOTION['events']}
FPS=int(MOTION['fps']); TOTAL=MOTION['total_frames']
def et(id):return EVENTS[id]['anchor_frame']/FPS
def cl(x):return max(0.,min(1.,x))
def mix(a,b,p):return a+(b-a)*p
def lerp(a,b,p):return tuple(mix(x,y,p) for x,y in zip(a,b))
def q(x):x=cl(x);return x*x*x*(x*(x*6-15)+10)
def out(x):return 1-(1-cl(x))**3
def phase(t,a,b,curve=q):return curve((t-a)/(b-a))
def visible(t,a,b,fi=.25,fo=.25):return phase(t,a,a+fi)* (1-phase(t,b-fo,b))
def rgba(c,a=1):return (*c[:3],round(255*cl(a)))

ASSETS={i:Image.open(ROOT/'assets'/f'clip-{i:02}.jpg').convert('RGB') for i in range(1,9)}
LOGO=Image.open(ROOT/'assets/logo.png').convert('RGBA')
UI=Image.open(ROOT/'assets/ui-search-base.png').convert('RGBA')
CARD=Image.open(ROOT/'assets/ui-result-card.png').convert('RGBA')
BOUNDS=read(ROOT/'assets/ui-bounds.json')
# Remove the raster photo from the native card shell so the live world object is the only photo.
_pb=BOUNDS['photo'];_cb=BOUNDS['card']
ImageDraw.Draw(CARD).rectangle((round((_pb['x']-_cb['x'])*1.5),round((_pb['y']-_cb['y'])*1.5),round((_pb['x']-_cb['x']+_pb['width'])*1.5),round((_pb['y']-_cb['y']+_pb['height'])*1.5)),fill=(37,41,43,255))

@lru_cache(maxsize=64)
def font(size,bold=False,latin=False):
    path=Path('C:/Windows/Fonts')/('segoeuib.ttf' if latin and bold else 'segoeui.ttf' if latin else 'msyhbd.ttc' if bold else 'msyh.ttc')
    return ImageFont.truetype(str(path),max(8,int(size)))

@lru_cache(maxsize=200)
def text_plate(s,size,color=WHITE,bold=False,latin=False):
    f=font(size,bold,latin); b=f.getbbox(s); pad=12
    im=Image.new('RGBA',(b[2]-b[0]+pad*2,b[3]-b[1]+pad*2))
    ImageDraw.Draw(im).text((pad-b[0],pad-b[1]),s,font=f,fill=color)
    return im

def paste(im,layer,x,y,alpha=1):
    if alpha<=.002:return
    if alpha<.999:
        layer=layer.copy();layer.putalpha(layer.getchannel('A').point(lambda v:round(v*cl(alpha))))
    im.paste(layer,(round(x),round(y)),layer)

def txt(im,s,x,y,size=42,color=WHITE,bold=False,align='center',alpha=1,scale=1,latin=False):
    p=text_plate(s,round(size),color,bold,latin)
    if abs(scale-1)>.003:p=p.resize((max(1,round(p.width*scale)),max(1,round(p.height*scale))),R.BICUBIC)
    xx=x-p.width/2 if align=='center' else x
    paste(im,p,xx,y-p.height/2,alpha)

def shape(im,box,fill,radius=28,outline=None,width=1,alpha=1):
    x,y,w,h=box
    if w<=0 or h<=0:return
    if alpha>=.999:ImageDraw.Draw(im).rounded_rectangle((x,y,x+w,y+h),radius=max(0,radius),fill=fill,outline=outline,width=width)
    else:
        lay=Image.new('RGBA',(max(1,math.ceil(w)+4),max(1,math.ceil(h)+4)))
        ImageDraw.Draw(lay).rounded_rectangle((1,1,w+1,h+1),radius=max(0,radius),fill=fill,outline=outline,width=width)
        paste(im,lay,x-1,y-1,alpha)

def centered(im,box,fill,radius=28,**kw):
    x,y,w,h=box;shape(im,(x-w/2,y-h/2,w,h),fill,radius,**kw)

@lru_cache(maxsize=96)
def roundmask(w,h,r):
    m=Image.new('L',(w*2,h*2));ImageDraw.Draw(m).rounded_rectangle((0,0,w*2-1,h*2-1),max(0,r*2),fill=255)
    return m.resize((w,h),R.LANCZOS)

@lru_cache(maxsize=40)
def organicmask(w,h,variant=0):
    # Rounded asymmetric cells, derived from the website's interlocking mosaic grammar.
    points=[(.05,.02),(.98,.01),(.91,.83),(.78,.99),(.02,.92),(.0,.16)] if variant%2==0 else [(.15,.01),(.99,.08),(.98,.95),(.1,.99),(.01,.78),(.04,.23)]
    pts=np.array([(x*w*2,y*h*2) for x,y in points])
    for _ in range(4):
        nxt=np.roll(pts,-1,axis=0);pts=np.stack([.75*pts+.25*nxt,.25*pts+.75*nxt],axis=1).reshape(-1,2)
    m=Image.new('L',(w*2,h*2));ImageDraw.Draw(m).polygon([tuple(p) for p in pts],fill=255)
    return m.resize((w,h),R.LANCZOS)

def image_rect(im,source,rect,radius=20,alpha=1,rotate=0,organic=False,zoom=1):
    x,y,w,h=rect;w=max(2,round(w));h=max(2,round(h))
    if alpha<.003 or w>7000 or h>5000:return
    # Avoid materializing huge invisible offscreen objects.
    if x+w<0 or y+h<0 or x>W or y>H:return
    crop=ImageOps.fit(source,(w,h),R.BICUBIC,centering=(.5,.5))
    if zoom>1.001:
        crop=crop.resize((round(w*zoom),round(h*zoom)),R.BICUBIC);crop=ImageOps.fit(crop,(w,h),R.BICUBIC)
    if crop.mode!='RGBA':crop=crop.convert('RGBA')
    mask=organicmask(w,h,0) if organic else roundmask(w,h,round(radius))
    crop.putalpha(ImageChops.multiply(crop.getchannel('A'),mask))
    if abs(rotate)>.01:
        crop=crop.rotate(rotate,R.BICUBIC,expand=True);x=x+w/2-crop.width/2;y=y+h/2-crop.height/2
    paste(im,crop,x,y,alpha)

def photo(im,i,box,**kw):
    x,y,w,h=box;image_rect(im,ASSETS[i],(x-w/2,y-h/2,w,h),**kw)

def photo_becomes_mark(im,box,p):
    """One surface changes its outline and material, with no second centered logo layer."""
    cx,cy,w,h=box;ww=max(2,round(w));hh=max(2,round(h))
    source=ImageOps.fit(ASSETS[8],(ww,hh),R.BICUBIC)
    mark=LOGO.resize((ww,hh),R.BICUBIC)
    surface=Image.blend(source,mark.convert('RGB'),p).convert('RGBA')
    mask=Image.blend(roundmask(ww,hh,round(mix(0,65,p))),mark.getchannel('A'),p)
    surface.putalpha(mask);paste(im,surface,cx-ww/2,cy-hh/2)

def stroke_ring(im,cx,cy,r,a=1,width=2,color=ICE):
    if a<=.003:return
    lay=Image.new('RGBA',(W,H));ImageDraw.Draw(lay).ellipse((cx-r,cy-r,cx+r,cy+r),outline=rgba(color,a),width=width);im.paste(lay,(0,0),lay)

def cursor(im,x,y,press=0,alpha=1):
    lay=Image.new('RGBA',(80,90));d=ImageDraw.Draw(lay)
    d.polygon([(8,8),(12,54),(24,39),(43,55),(50,48),(31,33),(52,28)],fill=rgba(WHITE,alpha),outline=rgba((40,68,82),alpha),width=2)
    paste(im,lay,x-8,y-8)
    if press>0:stroke_ring(im,x,y,18+press*42,(1-press)*alpha,2)

def logo(im,cx,cy,size,alpha=1):
    p=LOGO.resize((round(size),round(size)),R.LANCZOS);paste(im,p,cx-size/2,cy-size/2,alpha)

def sparkle(im,x,y,size=20,alpha=1,color=ICE):
    lay=Image.new('RGBA',(size*2+4,size*2+4));c=size+2;d=ImageDraw.Draw(lay)
    d.polygon([(c,2),(c+size*.23,c-size*.23),(size*2+2,c),(c+size*.23,c+size*.23),(c,size*2+2),(c-size*.23,c+size*.23),(2,c),(c-size*.23,c-size*.23)],fill=rgba(color,alpha))
    paste(im,lay,x-c,y-c)

def tag(im,label,box,fill=ICE,alpha=1,organic=False,size=48):
    x,y,w,h=box
    if organic:
        ww=max(2,round(w));hh=max(2,round(h));p=Image.new('RGBA',(ww,hh),fill);p.putalpha(organicmask(ww,hh,0));paste(im,p,x-w/2,y-h/2,alpha)
    else:centered(im,box,fill,radius=h/2,alpha=alpha)
    txt(im,label,x,y,size,DARK,alpha=alpha)

def search_field(im,box,alpha=1,query='日出',press=0):
    x,y,w,h=box
    centered(im,box,(28,34,38),radius=h/2,outline=ICE,width=2,alpha=alpha)
    ratio=h/64;left=x-w/2
    lay=Image.new('RGBA',(W,H));d=ImageDraw.Draw(lay);r=9*ratio;xx=left+28*ratio;yy=y-2*ratio
    d.ellipse((xx-r,yy-r,xx+r,yy+r),outline=rgba(MUTED,alpha),width=max(1,round(2*ratio)))
    d.line((xx+r*.7,yy+r*.7,xx+r*1.5,yy+r*1.5),fill=rgba(MUTED,alpha),width=max(1,round(2*ratio)));im.paste(lay,(0,0),lay)
    txt(im,query,left+52*ratio,y,round(29*ratio),WHITE,align='left',alpha=alpha)
    if press>0:stroke_ring(im,x+w/2-30*ratio,y,20+press*30,(1-press)*alpha,2)

def background():
    yy,xx=np.mgrid[0:H,0:W];g=np.exp(-((xx-1090)**2/(900**2)+(yy-840)**2/(650**2)))
    n=np.random.default_rng(31).normal(0,.45,(H,W))
    a=np.zeros((H,W,3),np.uint8)
    for k,c in enumerate([20,24,27]):a[:,:,k]=np.clip(c+g*[4,9,13][k]+n,0,255)
    return Image.fromarray(a)
BG=background()

def shot_at(t):
    f=max(0,min(TOTAL-1,math.floor(t*FPS)))
    return next(s for s in SHOTS['shots'] if s['start_frame']<=f<s['end_frame_exclusive'])

def render_frame(t,collect_evidence=False):
    im=BG.copy();state={'t':round(t,6),'shot':shot_at(t)['id'],'objects':{},'executed_events':[]}
    frame=round(t*FPS)
    def mark(id,**data):
        if collect_evidence and frame==EVENTS[id]['anchor_frame']:
            state['executed_events'].append({'event_id':id,'actual_frame':frame,'renderer_call':data.pop('call','render_frame'),'evaluated_state':data})
    # 1. Large typography and small collected images, then the hero physically flies into the tray.
    if t<5.0:
        intro_a=1-phase(t,2.2,2.75)
        for idx,(i,x,y,w,h,rot) in enumerate([(1,170,295,380,230,-9),(2,1690,270,330,250,8),(6,200,850,340,230,7),(4,1660,840,390,220,-8)]):
            a=phase(t,.12+idx*.06,.8+idx*.06)*intro_a
            photo(im,i,(x+math.sin(t*.8+idx)*16,y+math.cos(t*.7+idx)*12,w,h),rotate=rot,alpha=a*.8)
        title_a=phase(t,0,.6)*intro_a
        title_scale=mix(1.14,1,out(t/.65))*mix(1,.78,phase(t,2.1,2.75))
        txt(im,'我存过。',960,490,182,WHITE,True,alpha=title_a,scale=title_scale)
        txt(im,'那些，一眼心动的画面。',960,662,34,MUTED,alpha=title_a)
        mark('intro-word',call='txt:我存过。',opacity=title_a,scale=title_scale)
        # Hero-photo is shared from here to the end of the result push.
        if t<2.8:
            hero=(1680,790,390,232);hero_a=phase(t,.45,1.05)
        else:
            flight=phase(t,et('collect-flight')-.7,et('collect-flight')+.7)
            hero=lerp((1680,790,390,232),(960,580,700,416),flight);hero_a=1
            a=phase(t,2.75,3.1)
            centered(im,(960,575,800,570),(32,40,45),42,outline=(69,88,99),width=2,alpha=a)
            logo(im,626,335,44,a)
            txt(im,'ClipDen',665,334,25,WHITE,align='left',alpha=a,latin=True)
            txt(im,'拖一下，就收好了。',960,170,76,WHITE,True,alpha=a)
            txt(im,'素材留在原处，灵感收进 ClipDen。',960,262,28,MUTED,alpha=a)
            for j in range(2):
                dd=1-flight
                photo(im,[3,7][j],(mix(200+j*1450,960,flight),mix(960,580,flight),mix(220,660,flight),mix(130,390,flight)),alpha=dd*.7,rotate=(1-flight)*(-9+18*j))
            mark('collect-flight',call='hero-photo quintic flight',bbox=hero,speed_phase=flight)
            p=cl((t-et('drop-contact'))/.5)
            if t>=et('drop-contact'):
                stroke_ring(im,960,580,240+p*130,(1-p)*.65,3)
                mark('drop-contact',call='hero-photo contact ring',bbox=hero,contact=True)
            txt(im,'收纳完成',960,826,27,ICE,alpha=phase(t,4.2,4.4))
        photo(im,8,hero,alpha=hero_a,radius=24)
        state['objects']['hero-photo']=list(hero)
    # 2. One photograph becomes the AI interpretation stage; tags are native outputs.
    if 5<=t<8.8:
        cam=phase(t,5,5.55);hero=lerp((960,580,700,416),(595,570,790,470),cam)
        a=phase(t,5,5.4)*(1-phase(t,7.8,8.35))
        txt(im,'让画面，变成线索。',190,177,76,WHITE,True,align='left',alpha=a)
        sparkle(im,217,274,16,a)
        txt(im,'AI 中文标签与摘要',250,273,27,ICE,align='left',alpha=a)
        photo(im,8,hero,radius=24,alpha=1-phase(t,7.85,8.5))
        state['objects']['hero-photo']=list(hero)
        # Scan position is evaluated, not a faked event-only annotation.
        scan=phase(t,5.35,et('scan-complete'))
        if t<et('scan-complete'):
            sy=hero[1]-hero[3]/2+hero[3]*scan
            lay=Image.new('RGBA',(W,H));d=ImageDraw.Draw(lay)
            for k in range(30):d.line((hero[0]-hero[2]/2+3,sy-k,hero[0]+hero[2]/2-3,sy-k),fill=rgba(ICE,.4*(1-k/30)),width=1)
            im.paste(lay,(0,0),lay)
        # Two ROI corners describe the sample frame content.
        if 5.5<t<7.8:
            lay=Image.new('RGBA',(W,H));d=ImageDraw.Draw(lay);cx=hero[0]+hero[2]*.05;cy=hero[1]+hero[3]*.13
            for xx,yy,dx,dy in [(cx-72,cy-95,1,1),(cx+72,cy-95,-1,1),(cx-72,cy+95,1,-1),(cx+72,cy+95,-1,-1)]:
                d.line([(xx+dx*24,yy),(xx,yy),(xx,yy+dy*24)],fill=rgba(ICE,.65*a),width=2)
            im.paste(lay,(0,0),lay)
        mark('scan-complete',call='scan reaches image bottom',scan_progress=scan,scan_y=hero[1]+hero[3]/2)
        reveal=phase(t,6,6.6)*a
        txt(im,'日出与徒步者',1120,412,46,WHITE,True,align='left',alpha=reveal)
        txt(im,'橙色日出照亮山顶。',1120,490,29,MUTED,align='left',alpha=reveal)
        txt(im,'徒步者走过山脊，光线逐渐铺开。',1120,539,29,MUTED,align='left',alpha=reveal)
        txt(im,'配置模型后，自动生成',1120,780,24,MUTED,align='left',alpha=reveal)
        for j,(label,cx) in enumerate([('山川',1190),('旅行',1580)]):
            aa=phase(t,6.25+j*.14,6.75+j*.14)*a
            tag(im,label,(cx,658+24*(1-aa),160,82),(104,139,152),aa,size=34)
        mark('tags-resolve',call='AI text and tag output',summary_opacity=reveal,sunrise_tag_visible=True)
    # 3. The exact sunrise tag migrates to the mosaic, then opens into a search field.
    if 6.25<=t<11.65:
        pp=phase(t,et('mosaic-flight')-.5,et('mosaic-flight')+.5)
        tagbox=lerp((1385,658,170,82),(960,540,600,250),pp)
        if t>=8.2:
            # Cells occupy different depths and scales; they leave room for the selected tag.
            p=phase(t,8.2,9.2);leave=phase(t,10,10.8)
            cells=[(1,370,270,610,320,-1),(2,1525,250,580,340,1),(6,1450,835,750,340,1),(4,340,820,570,380,-1)]
            for j,(i,cx,cy,ww,hh,direction) in enumerate(cells):
                xx=cx+(1-p)*direction*700+leave*direction*1200
                yy=cy+(1-p)*(-180 if j<2 else 230)+math.sin(t*.7+j)*8
                photo(im,i,(xx,yy,ww,hh),organic=True,alpha=.94)
                lab=['森林','城市','海岸','建筑'][j]
                txt(im,lab,xx,yy,48,WHITE,alpha=p*(1-leave))
            for lab,bb,col in [('山川',(690,940,390,170),(117,162,178)),('光影',(1230,110,420,180),(163,208,219))]:
                xx=bb[0]+leave*(800 if bb[0]>960 else -800)
                tag(im,lab,(xx,bb[1],bb[2],bb[3]),col,p*(1-leave),True,44)
            mark('mosaic-flight',call='shared sunrise-tag mosaic flight',bbox=tagbox,quintic_progress=pp)
        if t<10:
            tag(im,'日出',tagbox,ICE,phase(t,6.25,6.8),organic=t>=7.75,size=mix(34,92,cl((tagbox[2]-170)/430)))
        else:
            p=phase(t,10,10.8)
            bb=lerp((960,540,600,250),(960,540,1000,130),p)
            target=BOUNDS['search'];s=1560/1280
            dest=((target['x']+target['width']/2)*s+180,(target['y']+target['height']/2)*s+225,target['width']*s,target['height']*s)
            fly=phase(t,10.8,11.65)
            bb=lerp(bb,dest,fly)
            # Surface changes from label to a real input field without duplicating the object.
            col=tuple(round(v) for v in lerp(ICE,(28,34,38),p))
            centered(im,bb,col,radius=mix(60,bb[3]/2,p),outline=ICE,width=2)
            if p<1:
                sz=round(mix(92,29*bb[3]/64,p))
                dest_x=bb[0]-bb[2]/2+52*(bb[3]/64)+text_plate('日出',sz).width/2
                label_x=mix(bb[0],dest_x,p)
                txt(im,'日出',label_x,bb[1],sz,tuple(round(v) for v in lerp(DARK,WHITE,p)))
                ia=phase(p,.55,1)
                if ia>.001:
                    ratio=bb[3]/64;xx=bb[0]-bb[2]/2+28*ratio;yy=bb[1]-2*ratio;rr=9*ratio
                    lay=Image.new('RGBA',(W,H));dd=ImageDraw.Draw(lay)
                    dd.ellipse((xx-rr,yy-rr,xx+rr,yy+rr),outline=rgba(MUTED,ia),width=max(1,round(2*ratio)))
                    dd.line((xx+rr*.7,yy+rr*.7,xx+rr*1.5,yy+rr*1.5),fill=rgba(MUTED,ia),width=max(1,round(2*ratio)));im.paste(lay,(0,0),lay)
            else:search_field(im,bb)
            mark('tag-to-search',call='same tag surface opens to field',bbox=bb,morph_progress=p)
        state['objects']['sunrise-tag']=list(tagbox if t<10 else bb)
    # 4. Real captured website demo, with its photo/control removed and reinserted as the same world objects.
    if 10.8<=t<14.8:
        reveal=phase(t,10.8,11.65)
        push=phase(t,et('result-push')-.6,et('result-push')+.6)
        s0=1560/1280;s=mix(s0,1960/BOUNDS['photo']['width'],push)
        x=mix(180,-20-BOUNDS['photo']['x']*s,push)
        y=mix(225,540-(BOUNDS['photo']['y']+BOUNDS['photo']['height']/2)*s,push)
        # Main UI is composited behind the live field/object; no cross-faded duplicate edges.
        plate=UI.transform((W,H),Image.Transform.AFFINE,(1.5/s,0,-x*1.5/s,0,1.5/s,-y*1.5/s),R.BICUBIC)
        paste(im,plate,0,0,reveal)
        b=BOUNDS['search'];field=(x+(b['x']+b['width']/2)*s,y+(b['y']+b['height']/2)*s,b['width']*s,b['height']*s)
        # While field is moving, redraw it over the UI using the same trajectory as prior stage.
        if t<11.65:
            field=lerp((960,540,1000,130),(180+(b['x']+b['width']/2)*s0,225+(b['y']+b['height']/2)*s0,b['width']*s0,b['height']*s0),reveal)
        search_field(im,field)
        result=phase(t,11.7,et('result-resolve'))
        cb=BOUNDS['card'];cardbox=(x+cb['x']*s,y+cb['y']*s,cb['width']*s,cb['height']*s)
        # Native card shell as a single original raster; image itself remains separately transformable.
        if result>.001:
            cp=CARD.resize((max(1,round(cardbox[2])),max(1,round(cardbox[3]))),R.BICUBIC)
            paste(im,cp,cardbox[0],cardbox[1],result)
        b=BOUNDS['photo'];hero=(x+(b['x']+b['width']/2)*s,y+(b['y']+b['height']/2)*s,b['width']*s,b['height']*s)
        # Constant image crop and camera prevent two independently redrawn photos meeting at a seam.
        photo(im,8,hero,radius=mix(11*s,0,push),alpha=result)
        state['objects']['hero-photo']=list(hero)
        if t<13.6:
            text_a=phase(t,11.9,12.3)*(1-phase(t,13.15,13.6))
            txt(im,'搜一个词。',1180,545,76,WHITE,True,alpha=text_a)
            txt(im,'找回那一帧。',1180,655,62,ICE,alpha=text_a)
        if 11.3<t<12:
            px=field[0]+field[2]/2-30;py=field[1]+12
            cursor(im,px,py,max(.0001,cl((t-et('search-contact'))/.35)) if t>=et('search-contact') else 0,visible(t,11.3,12,.12,.18))
        mark('search-contact',call='cursor contact on live search field',bbox=field,cursor_contact=True)
        mark('result-resolve',call='website native result/photo fully revealed',bbox=hero,result_opacity=result)
        mark('result-push',call='same photo and UI camera push',bbox=hero,quintic_progress=push,world_scale=s)
    # 5. Result breathes full screen and returns to the mark.
    if 14.8<=t<17.6:
        end=phase(t,16.4,17.6)
        hero=lerp((960,540,1960,1135),(960,274,208,208),end)
        if t<16.9:photo(im,8,hero,radius=mix(0,65,end),zoom=1+.016*cl((t-14.8)/1.6))
        else:photo_becomes_mark(im,hero,phase(t,16.9,17.6))
        if t<16.65:
            shade=Image.new('RGBA',(W,H),(0,0,0,35));im.paste(shade,(0,0),shade)
            a=phase(t,14.8,et('found-word'))*(1-phase(t,16.15,16.6))
            txt(im,'就在这。',960,510,176,WHITE,True,alpha=a)
            txt(im,'让收藏的每一帧，再次出场。',960,700,35,WHITE,alpha=a)
        state['objects']['hero-photo']=list(hero)
        mark('found-word',call='txt:就在这。 fully readable',bbox=hero,title_opacity=a if t<16.65 else 0)
    # 6. Unaltered official logo and quiet final CTA.
    if t>=17.2:
        brand=phase(t,17.2,et('brand-resolve'))
        if t>=17.6:logo(im,960,274,208)
        txt(im,'ClipDen',960,485,142,WHITE,True,alpha=brand,latin=True)
        txt(im,'让灵感，有迹可循。',960,654,60,WHITE,alpha=phase(t,17.55,18.05))
        txt(im,'你的本地视频素材库',960,744,29,MUTED,alpha=phase(t,17.75,18.2))
        ca=phase(t,17.9,et('cta-resolve'))
        centered(im,(960,865,420,82),ICE,41,alpha=ca)
        # Windows glyph drawn as four native squares, not a missing font character.
        for dx in [0,17]:
            for dy in [0,17]:shape(im,(797+dx,850+dy,13,13),DARK,1,alpha=ca)
        txt(im,'下载 Windows 版',1000,865,32,DARK,alpha=ca)
        txt(im,'Windows x64  ·  v0.3.1',960,949,23,MUTED,alpha=ca,latin=True)
        mark('brand-resolve',call='unaltered official vector mark and wordmark',logo_bbox=[856,170,208,208],wordmark_opacity=brand)
        mark('cta-resolve',call='Windows download CTA',opacity=ca,bbox=[750,824,420,82])
    return im,state

def sampled_frame(f):
    t=f/FPS
    shot=shot_at(t);fast=any(a<=t<b for a,b in [(3.05,3.95),(8.4,9.2),(10.15,10.7),(13.85,14.55),(16.7,17.35)])
    if fast:
        images=[]
        # Four genuinely evaluated subframes, 180-degree shutter; clamp at hard boundaries.
        for dt in [-.375,-.125,.125,.375]:
            tt=max(shot['start_frame']/FPS,min((shot['end_frame_exclusive']-.001)/FPS,t+dt/FPS))
            images.append(np.asarray(render_frame(tt)[0],dtype=np.uint16))
        im=Image.fromarray((sum(images)//4).astype(np.uint8))
        _,state=render_frame(t,True)
    else:im,state=render_frame(t,True)
    return im,state

def preview():
    times=[1.1,3.8,6.8,8.95,10.65,12.5,14.6,15.6,18.65]
    sheet=Image.new('RGB',(1440,900),(10,14,17))
    for i,t in enumerate(times):
        im,_=render_frame(t)
        im.save(ROOT/'qa'/f'preview-{round(t*60):04}.jpg',quality=92)
        p=im.resize((480,270),R.LANCZOS);sheet.paste(p,((i%3)*480,(i//3)*300))
        ImageDraw.Draw(sheet).text(((i%3)*480+12,(i//3)*300+275),f'{t:.2f}s  /  {shot_at(t)["id"]}',font=font(17,latin=True),fill=WHITE)
    sheet.save(ROOT/'qa/contact-sheet.jpg',quality=94)
    print('preview',ROOT/'qa/contact-sheet.jpg',flush=True)

def render(start=0,end=None):
    end=TOTAL if end is None else min(TOTAL,end)
    outpath=ROOT/'output'/('picture.mp4' if start==0 and end==TOTAL else f'part-{start:04}-{end:04}.mp4')
    cmd=['ffmpeg','-y','-hide_banner','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','pipe:0','-an','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-preset','fast','-crf','17','-threads','6','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-color_range','tv','-movflags','+faststart',str(outpath)]
    process=subprocess.Popen(cmd,stdin=subprocess.PIPE,stderr=subprocess.PIPE)
    evidence=[];traces=[];begin=time.monotonic()
    targets={e['anchor_frame']+d for e in MOTION['events'] for d in [-1,0,1]}
    for f in range(start,end):
        im,state=sampled_frame(f)
        process.stdin.write(im.tobytes())
        evidence.extend(state['executed_events'])
        traces.append({'frame':f,'shot':state['shot'],'objects':state['objects']})
        if f in targets:im.save(ROOT/'qa'/f'event-{f:04}.jpg',quality=94)
        if f%60==0:print(f'frame {f}/{end} / {time.monotonic()-begin:.1f}s',flush=True)
    process.stdin.close();err=process.stderr.read().decode('utf-8',errors='replace');code=process.wait()
    if code:raise RuntimeError(err)
    canonical=json.dumps(MOTION,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode('utf-8')
    obj={'motion_events':MOTION,'renderer':{'name':'ClipDen deterministic Pillow compositor','source':'render.py','source_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'actual_unique_frames':end-start,'size':[W,H],'fps':FPS,'motion_blur':'4 evaluated subframes at fast motion; 180-degree shutter; hard-cut clamping','source_timeline_sha256':hashlib.sha256(canonical).hexdigest()},'executed_events':evidence}
    (ROOT/'timeline/visual-events.json').write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf-8')
    (ROOT/'qa/frame-traces.json').write_text(json.dumps(traces,ensure_ascii=False),encoding='utf-8')
    print('rendered',outpath,'events',len(evidence),'seconds',round(time.monotonic()-begin,1),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--preview',action='store_true');p.add_argument('--render',action='store_true');p.add_argument('--start',type=int,default=0);p.add_argument('--end',type=int);a=p.parse_args()
    if a.preview:preview()
    if a.render:render(a.start,a.end)
