"""Generate ClipDen's silver film archive and Cycles radiance views."""
import bpy
from mathutils import Vector, Matrix
import numpy as np
from math import sin, cos, atan2, pi, radians, tau
from pathlib import Path
import sys, json, math, os
import re
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out" / "views"
ARGS = sys.argv[sys.argv.index("--") + 1:]
SHOT = ARGS[0]
TEST = "--test" in ARGS
FPS = 60
W, H = (1280, 720) if TEST else (2400, 1350)
SAMPLES = 12 if TEST else 96
# Start/end positions, target points and focal lengths. Coordinates are metres in the set.
SHOTS = {
 "macro": (0,110,7, (1.8,-3.15,2.85),(0.48,-0.39,.56),66, (1.9,-4.55,3.8),(.15,-.12,.52),56),
 "array": (110,225,7, (1.9,-4.55,3.8),(.15,-.12,.52),56, (5.5,-13,21.5),(.0,.85,.23),30),
 "vault": (225,346,6, (-1.75,-9.8,3.7),(0,0,1.18),31, (3.2,-9.3,3.45),(0,0,2.45),31),
 "reader": (346,450,3, (-.9,-7.4,2.95),(-.1,-2.2,2.35),48, (.1,-6.65,2.7),(.15,-2.22,2.43),48),
 "search": (450,675,3, (3.9,-11.0,6.7),(0,0,1.95),35,(1.0,-10.4,6.1),(0,0,1.8),36),
 "edit": (675,900,3, (-5.6,-9.0,8.0),(0,.35,1.2),37,(-3.55,-8.3,6.4),(0,.0,1.2),40),
 "outro": (900,1125,3, (2.4,-5.5,3.2),(-.35,0,.4),53,(2.1,-6.75,4.25),(-.65,0,.32),49),
}
dest = OUT / ("proof" if TEST else "production") / SHOT
dest.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.world=bpy.data.worlds.new("Studio bounce")
sc.world.use_nodes=True
sc.render.engine="CYCLES"
sc.cycles.samples=SAMPLES
sc.cycles.use_adaptive_sampling=True
sc.cycles.adaptive_threshold=.028 if SHOT=="macro" else .05
if SHOT!="macro": sc.cycles.adaptive_min_samples=8
sc.cycles.max_bounces=5
sc.cycles.glossy_bounces=3
sc.cycles.use_denoising=True
prefs=bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type="OPTIX"
    prefs.refresh_devices()
    gpu=[d for d in prefs.devices if d.type=="OPTIX"]
    if gpu:
        for d in prefs.devices: d.use=d.type=="OPTIX"
        sc.cycles.device="GPU"
        sc.cycles.denoiser="OPTIX"
except (TypeError, RuntimeError): pass
sc.render.resolution_x,sc.render.resolution_y=W,H
sc.render.resolution_percentage=100
sc.render.use_persistent_data=True
sc.render.image_settings.file_format="PNG"
sc.render.image_settings.color_mode="RGB"
sc.render.image_settings.compression=10
sc.view_settings.view_transform="AgX"
sc.render.film_transparent=False
sc.cycles.filter_width=1.1
world=sc.world.node_tree.nodes["Background"]
high=SHOT in ("macro","array")
world.inputs[0].default_value=(.60,.68,.80,1) if high else (.16,.19,.22,1)
world.inputs[1].default_value=.58 if high else .32

def mat(name, color, metal=0, rough=.32, emission=0, grain=False):
    m=bpy.data.materials.new(name); m.use_nodes=True
    tree=m.node_tree; b=tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value=(*color,1)
    b.inputs["Metallic"].default_value=metal; b.inputs["Roughness"].default_value=rough
    if emission:
        b.inputs["Emission Color"].default_value=(*color,1); b.inputs["Emission Strength"].default_value=emission
    if grain:
        noise=tree.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value=240; noise.inputs["Detail"].default_value=2
        tc=tree.nodes.new("ShaderNodeTexCoord"); tree.links.new(tc.outputs["Object"],noise.inputs[0])
        ramp=tree.nodes.new("ShaderNodeMapRange"); ramp.inputs["To Min"].default_value=rough-.06; ramp.inputs["To Max"].default_value=rough+.08
        tree.links.new(noise.outputs["Fac"],ramp.inputs["Value"]); tree.links.new(ramp.outputs["Result"],b.inputs["Roughness"])
        bump=tree.nodes.new("ShaderNodeBump"); bump.inputs["Distance"].default_value=.0008; bump.inputs["Strength"].default_value=.14
        tree.links.new(noise.outputs["Fac"],bump.inputs["Height"]); tree.links.new(bump.outputs[0],b.inputs["Normal"])
    return m

silver=mat("Bead-blasted aluminium",(.61,.65,.69),.88,.245,grain=True)
polish=mat("Turned bright edge",(.82,.85,.88),.96,.145)
steel=mat("Machined graphite",(.085,.095,.102),.82,.29,grain=True)
black=mat("Film base",(.018,.016,.014),.32,.25)
gasket=mat("Recessed anodized channel",(.009,.013,.018),.6,.34)
amber=mat("Film stock markings",(.84,.39,.088),.25,.29,.47)
white=mat("Studio strip",(.83,.93,1),0,.25,3.4)
warm=mat("Amber read head",(1,.36,.055),.08,.19,3.4)
ink=mat("Printed carbon",(.023,.027,.031),.24,.37)
floor=mat("Light table" if high else "Smoked slate",(.58,.62,.65) if high else (.035,.041,.046),.18,.35,grain=True)

def mesh(name, verts, faces, material):
    data=bpy.data.meshes.new(name); data.from_pydata(verts,[],faces); data.materials.append(material); data.update()
    obj=bpy.data.objects.new(name,data); sc.collection.objects.link(obj); return obj

def finish(o,m,bevel=0):
    o.data.materials.append(m)
    if bevel:
        mod=o.modifiers.new("Machined fillet","BEVEL"); mod.width=bevel; mod.segments=4
        mod=o.modifiers.new("Face normals","WEIGHTED_NORMAL"); mod.keep_sharp=True
    return o

def box(name,loc,size,m,bevel=0):
    x,y,z=(length*.5 for length in size)
    verts=[(-x,-y,-z),(x,-y,-z),(x,y,-z),(-x,y,-z),(-x,-y,z),(x,-y,z),(x,y,z),(-x,y,z)]
    faces=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    o=mesh(name,verts,faces,m);o.location=loc
    if bevel:
        mod=o.modifiers.new("Rounded corners","BEVEL");mod.width=bevel;mod.segments=3
        o.modifiers.new("Face normals","WEIGHTED_NORMAL")
    return o

def cyl(name,r,depth,z,m,n=128,bev=0,xy=(0,0)):
    verts=[(r*cos(tau*j/n),r*sin(tau*j/n),h) for h in (-depth*.5,depth*.5) for j in range(n)]
    fs=[tuple(reversed(range(n))),tuple(range(n,2*n))]
    fs.extend((j,(j+1)%n,(j+1)%n+n,j+n) for j in range(n))
    o=mesh(name,verts,fs,m);o.location=(*xy,z)
    for p in o.data.polygons:p.use_smooth=len(p.vertices)==4
    if bev:
        mod=o.modifiers.new("Edge radius","BEVEL");mod.width=bev;mod.segments=3
        o.modifiers.new("Normals","WEIGHTED_NORMAL")
    return o

def lathe(name,profile,m,n=200,xy=(0,0)):
    v=[(xy[0]+r*cos(tau*j/n),xy[1]+r*sin(tau*j/n),z) for r,z in profile for j in range(n)]
    f=[(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(len(profile)-1) for j in range(n)]
    o=mesh(name,v,f,m)
    for p in o.data.polygons:p.use_smooth=True
    return o

def text3(s,loc,size,m,rot=0,align="CENTER"):
    c=bpy.data.curves.new(s,"FONT");c.body=s;c.align_x=align;c.align_y="CENTER";c.size=size;c.space_character=1.13
    o=bpy.data.objects.new(s,c);sc.collection.objects.link(o);o.location=loc;o.rotation_euler.z=rot;c.materials.append(m);return o

def arc_text(s,r,start,z,size,m):
    for i,ch in enumerate(s):
        a=start-i*size*.67/r
        if ch!=" ":text3(ch,(r*cos(a),r*sin(a),z),size,m,a-pi/2)

def inlay():
    """Extrude the three Bezier contours from the supplied ClipDen logo."""
    tones=[(.012,.37,.94),(.11,.60,.15),(.0,.65,.69)]
    for path,color in zip(ElementTree.parse(ROOT/"assets"/"clipden.svg").getroot(),tones):
        curve=bpy.data.curves.new("Enamel inlay","CURVE")
        curve.dimensions="2D";curve.fill_mode="BOTH";curve.extrude=.003;curve.bevel_depth=.0015
        points=[];current=np.zeros(2)
        for op,numbers in re.findall(r"([MCLZ])([^MCLZ]*)",path.get("d")):
            vals=np.asarray([float(n) for n in re.findall(r"-?(?:\d*\.\d+|\d+)",numbers)])
            if op in ("M","L"):
                current=vals[-2:];points.append(current)
            elif op=="C":
                for a,b,c in vals.reshape(-1,3,2):
                    for t in np.linspace(0,1,7)[1:]:
                        points.append((1-t)**3*current+3*(1-t)**2*t*a+3*(1-t)*t*t*b+t**3*c)
                    current=c
        spline=curve.splines.new("POLY");spline.points.add(len(points)-1)
        for v,(x,y) in zip(spline.points,points):v.co=((x-118)*.0026,(118-y)*.0026,0,1)
        spline.use_cyclic_u=True
        obj=bpy.data.objects.new("ClipDen enamel",curve);sc.collection.objects.link(obj)
        obj.location.z=.781;obj.rotation_euler.z=.44
        curve.materials.append(mat("Enamel",color,.48,.18,.13))

def lamp(name,pt,target,power,size,sy,color):
    d=bpy.data.lights.new(name,"AREA"); d.shape="RECTANGLE";d.energy=power;d.size=size;d.size_y=sy;d.color=color
    o=bpy.data.objects.new(name,d);sc.collection.objects.link(o);o.location=pt
    o.rotation_euler=(Vector(target)-o.location).to_track_quat("-Z","Y").to_euler()

def decklights():
    lamp("Long key",(-4,-3,8),(0,0,0),1450,(7 if high else 5),2.2,(.92,.96,1))
    lamp("Raking strip",(5,1,5),(0,0,1),1160,6,.54,(1,.81,.62))
    lamp("Back silver",(-2,6,6),(0,0,1),1550,5,2,(.77,.86,1))
    lamp("Front fill",(0,-6,4),(0,0,1),360,4,4,(1,.93,.83))

def ticks(radius,z,count,m):
    vs=[];fs=[]
    for i in range(count):
        a=tau*i/count; length=.12 if i%10==0 else .067 if i%5==0 else .036
        ux,uy=cos(a),sin(a);offset=len(vs)
        for r,w in ((radius,-.005),(radius,.005),(radius-length,.005),(radius-length,-.005)):
            vs.append((r*ux-w*uy,r*uy+w*ux,z))
        fs.append(tuple(offset+j for j in range(4)))
    mesh("Etched index",vs,fs,m)

def reel():
    # Six windows cut through the flange and reveal the darker wound emulsion.
    cyl("Resting foot",1.68,.12,.10,gasket,160,.025)
    cyl("Lower flange",2.02,.10,.21,silver,200,.026)
    cyl("Film winding",1.86,.31,.408,black,180,.014)
    for i in range(9):
        lathe("Wind separation",[(1.855,.268+i*.033),(1.867,.271+i*.033),(1.86,.275+i*.033)],steel,176)
    disc=cyl("Upper flange",2.02,.116,.617,silver,256)
    for i in range(6):
        a=tau*i/6+.24
        cutter=cyl("Window tool",.415,.45,.62,ink,64,xy=(1.17*cos(a),1.17*sin(a)))
        cutter.scale.x=1.23;cutter.rotation_euler.z=a
        mod=disc.modifiers.new("Core window","BOOLEAN"); mod.operation="DIFFERENCE";mod.object=cutter
        bpy.context.view_layer.objects.active=disc; bpy.ops.object.modifier_apply(modifier=mod.name); bpy.data.objects.remove(cutter,do_unlink=True)
    edge=disc.modifiers.new("Cut edges","BEVEL");edge.width=.017;edge.segments=4
    disc.modifiers.new("Planar normals","WEIGHTED_NORMAL")
    lathe("Polished flange lip",[(1.968,.669),(1.987,.677),(2.007,.668),(2.022,.644)],polish,256)
    for r in (.66,.695,1.72,1.747,1.93):
        lathe("Concentric machining",[(r-.003,.676),(r,.679),(r+.003,.676)],steel,240)
    for j in range(8):
        r=.48+j*.018
        lathe("Spindle grooves",[(r-.003,.726),(r,.73),(r+.002,.726)],polish,168)
    cyl("Spindle surround",.638,.052,.70,steel,160,.014)
    cyl("Hub face",.447,.058,.739,polish,128,.018)
    cyl("Hub inlay",.365,.010,.771,gasket,128,.006)
    inlay()
    for j in range(52):
        r=.70+j*.021
        lathe("Wound film edge",[(r,.562),(r+.003,.568),(r+.007,.562)],black,148)
    arc_text("C L I P D E N",1.79,2.05,.678,.091,ink)
    arc_text("MOTION PICTURE LIBRARY",1.79,-.55,.679,.062,ink)
    ticks(1.898,.677,180,ink)
    for i in range(3):
        a=tau*i/3+.77; x,y=.88*cos(a),.88*sin(a)
        cyl("Countersunk fastener",.057,.012,.682,polish,32,.004,(x,y))
        slot=box("Slot",(x,y,.689),(.066,.013,.002),gasket);slot.rotation_euler.z=a+.55

def environment():
    box("Soundstage",(0,0,-.115),(100,100,.22),floor)
    decklights()

def reel_models(archive_aluminum=None):
    # Reuse the hero's pierced flange, spindle and visible winding grooves.
    parts = {"Resting foot", "Lower flange", "Film winding", "Upper flange",
             "Polished flange lip", "Spindle surround", "Hub face", "Hub inlay"}
    parts.update(f"Wound film edge.{i:03}" for i in range(5, 52, 6))
    graph = bpy.context.evaluated_depsgraph_get()
    models = []
    for name in sorted(parts):
        source = bpy.data.objects[name]
        baked = bpy.data.meshes.new_from_object(source.evaluated_get(graph))
        if archive_aluminum and name in {"Lower flange", "Upper flange", "Polished flange lip", "Hub face"}:
            baked.materials[0] = archive_aluminum
        models.append((name, baked, source.matrix_world.copy()))
    return models

def place_reel(models, location, angle, scale=None):
    placement = Matrix.Translation(location) @ Matrix.Rotation(angle, 4, "Z")
    if scale:
        placement = placement @ Matrix.Diagonal((*scale, 1))
    for name, model, local in models:
        instance = bpy.data.objects.new(name + " / reel", model)
        sc.collection.objects.link(instance)
        instance.matrix_world = placement @ local

def field():
    models = reel_models()
    for row in range(-4, 6):
        for column in range(-5, 6):
            if (row, column) == (0, 0):
                continue
            angle = radians(((row * 7 + column * 11) % 31) - 15)
            place_reel(models, (column * 4.65, row * 4.65, 0), angle)

def archive_reels():
    # Build a shared model without leaving a full-size reel under the turntable.
    existing = set(sc.objects)
    reel()
    originals = [obj for obj in sc.objects if obj not in existing]
    satin = mat("Archive satin aluminum", (.44, .48, .52), .88, .33, grain=True)
    models = reel_models(satin)
    for obj in originals:
        bpy.data.objects.remove(obj, do_unlink=True)

    for row in range(3):
        radius = 5.3 + row * 2.05
        count = round(tau * radius / 2.15)
        for index in range(count):
            angle = tau * (index + .4 * row) / count
            spin = angle + radians(((index * 13 + row * 7) % 37) - 18)
            place_reel(models, (radius * cos(angle), radius * sin(angle), 0),
                       spin, (.37, .37, .49))

def cabinet():
    enamel=mat("Gunmetal louvres",(.021,.028,.037),.57,.38)
    vents=[];faces=[]
    for j in range(92):
        a=tau*j/92;x,y=12.5*cos(a),12.5*sin(a)
        wall=box("Archive tower",(x,y,3.42),(.82,.49,6.85),enamel,.024); wall.rotation_euler.z=a+pi/2
        for k in range(12):
            zz=.34+k*.53
            slat=box("Drawer lip",(12.21*cos(a),12.21*sin(a),zz),(.75,.073,.042),polish);slat.rotation_euler.z=a+pi/2
            for slit in range(4):
                first=len(vents);h=zz+.075+slit*.071
                for dr,w,dz in [(12.232,-.32,0),(12.232,.32,0),(12.246,.32,.022),(12.246,-.32,.022)]:
                    vents.append((dr*cos(a)-w*sin(a),dr*sin(a)+w*cos(a),h+dz))
                faces.append(tuple(first+t for t in range(4)))
        bar=box("Vertical mullion",(12.13*cos(a+.031),12.13*sin(a+.031),3.42),(.028,.05,6.83),silver);bar.rotation_euler.z=a
    mesh("Archive drawer louvers",vents,faces,gasket)
    for z in (.15,6.82,7.04):
        lathe("Ring light",[(12.05,z),(12.05,z+.045)],white,320)
    cyl("Reading pedestal",3.90,.28,.16,steel,200,.055)
    cyl("Polished plinth",3.79,.08,.34,polish,200,.022)
    cyl("Turntable",3.69,.12,.42,gasket,200,.025)
    for r in (3.25,3.38,3.58):
        lathe("Platter rings",[(r,.483),(r+.012,.488),(r+.022,.483)],polish,240)
    archive_reels()

def photo_mat(idx):
    m=mat("Transparency "+str(idx),(.15,.15,.15),0,.31)
    tr=m.node_tree;b=tr.nodes["Principled BSDF"];tex=tr.nodes.new("ShaderNodeTexImage");tex.image=bpy.data.images.load(str(ROOT/"assets"/f"clip-{idx:02}.jpg"),check_existing=True)
    b.inputs["Base Color"].default_value=(.009,.009,.009,1)
    tr.links.new(tex.outputs["Color"],b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value=.92;b.inputs["Specular IOR Level"].default_value=.055
    return m

def mount_supply_reel():
    existing = set(sc.objects)
    reel()
    mount = Matrix.Translation((0, 0, .483)) @ Matrix.Diagonal((.92, .92, .72, 1))
    bpy.context.view_layer.update()
    for obj in sc.objects:
        if obj not in existing:
            obj.matrix_world = mount @ obj.matrix_world

def film(feed=False):
    mats=[photo_mat(i) for i in range(1,9)]
    panels=24; per_turn=10.5; span=tau/per_turn
    ribbon = []
    # Arc length in frame widths. The negative interval goes from the supply reel to the helix.
    def point(i,u,z,offset=0):
        length = i + u
        a = (length - 12.5) * span - pi/2
        r = 2.98 + .12*sin(a*1.5)
        height = .99 + length*.151
        if length < 0:
            t = (length + 2) / 2
            opening = t*t*(3-2*t)
            r = 1.67 + (r-1.67)*opening
            height = .81 + .18*opening
            z *= .19 + .81*opening
        return ((r+offset)*cos(a), (r+offset)*sin(a), height+z)
    def patch(i,u0,u1,z0,z1,material,n,offset=0):
        vs=[];fs=[]
        for j in range(n+1):
            u=u0+(u1-u0)*j/n;vs.extend((point(i,u,z0,offset),point(i,u,z1,offset)))
            if j:
                k=2*j-2;fs.append((k,k+2,k+3,k+1))
        o=mesh("Film ribbon",vs,fs,material)
        ribbon.append(o)
        if feed:
            progress = o.data.attributes.new("arc_length", "FLOAT", "POINT")
            progress.data.foreach_set("value", [i+u0+(u1-u0)*(j//2)/n for j in range(len(vs))])
            surface = mats.index(material)+1 if material in mats else 9 if material == amber else 0
            source = o.data.attributes.new("source_uv", "FLOAT_VECTOR", "POINT")
            source.data.foreach_set("vector", [value for j in range(len(vs)) for value in ((j//2)/n, j%2, surface)])
        if material in mats:
            uv=o.data.uv_layers.new()
            for p in o.data.polygons:
                for li in p.loop_indices:
                    k=o.data.loops[li].vertex_index;uv.data[li].uv=(k//2/n,k%2)
    order=(1,4,6,3,5,7,2,8,4,3,6,5,8,1,7,2,4,5,3,8,6,2,1,7)
    for i in range(-2 if feed else 0, panels):
        patch(i,0,1,-.47,.47,black,24)
        if i >= 0:
            patch(i,.034,.966,-.425,.425,mats[order[i]-1],24,.004)
        for sign in (-1,1):
            z0,z1=sorted((sign*.47,sign*.50));patch(i,0,1,z0,z1,black,24)
            z0,z1=sorted((sign*.587,sign*.63));patch(i,0,1,z0,z1,black,24)
            z0,z1=sorted((sign*.50,sign*.587))
            for k in range(8):
                patch(i,k/8,(k+.53)/8,z0,z1,black,2)
            z0,z1=sorted((sign*.604,sign*.612));patch(i,.055,.24,z0,z1,amber,4,.003)
    return ribbon

environment()
ribbon = []
if SHOT in ("macro","array","outro"):
    reel()
    if SHOT=="array":field()
else:
    cabinet()
    if SHOT == "vault":
        mount_supply_reel()
    ribbon = film(feed=SHOT == "vault")

cam_data=bpy.data.cameras.new("Cinema camera");cam=bpy.data.objects.new("Cinema camera",cam_data);sc.collection.objects.link(cam);sc.camera=cam
cam_data.clip_start=.05;cam_data.clip_end=150
a,b,anchors,p0,q0,l0,p1,q1,l1=SHOTS[SHOT]
def matrix_at(t,overscan=1):
    t=max(0,min(1,t));p=t*t*(3-2*t)*.62+.38*t
    if SHOT == "array":
        p = .978*t*t*(3-2*t) + .022*t
    cam.location=Vector(p0).lerp(Vector(p1),p)
    target=Vector(q0).lerp(Vector(q1),p)
    lens = l0 + (l1-l0)*p
    if SHOT == "vault":
        # Open the framing as the upper turn comes into view.
        lift = max(0, min(1, (t-.60)/.22))
        lift = lift*lift*(3-2*lift)
        target.z += .65*lift
        lens -= 4.5*lift
    cam.rotation_euler=(target-cam.location).to_track_quat("-Z","Y").to_euler()
    cam_data.lens=lens/overscan;bpy.context.view_layer.update()
    projection=cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(),x=W,y=H)
    return np.asarray(projection @ cam.matrix_world.inverted()).round(8).tolist()

def geometry(objects, prefix="", with_length=False):
    dg=bpy.context.evaluated_depsgraph_get();positions=[];indices=[];base=0
    lengths, surfaces = [], []
    for o in objects:
        if o.type not in ("MESH","FONT","CURVE"): continue
        ev=o.evaluated_get(dg);me=ev.to_mesh();me.calc_loop_triangles()
        co=np.empty(len(me.vertices)*3,np.float32);me.vertices.foreach_get("co",co);co=co.reshape(-1,3)
        mw=np.asarray(o.matrix_world,dtype=np.float32);pos=co@mw[:3,:3].T+mw[:3,3];positions.append(pos)
        tri=np.empty(len(me.loop_triangles)*3,np.int32);me.loop_triangles.foreach_get("vertices",tri);indices.append(tri+base)
        if with_length:
            values = np.empty(len(pos), np.float32)
            me.attributes["arc_length"].data.foreach_get("value", values)
            lengths.append(values)
            uv = np.empty(len(pos)*3, np.float32)
            me.attributes["source_uv"].data.foreach_get("vector", uv)
            surfaces.append(uv)
        base+=len(pos);ev.to_mesh_clear()
    np.concatenate(positions).astype("<f4").tofile(dest / f"{prefix}positions.bin")
    np.concatenate(indices).astype("<u4").tofile(dest / f"{prefix}triangles.bin")
    if with_length:
        np.concatenate(lengths).astype("<f4").tofile(dest / f"{prefix}lengths.bin")
        np.concatenate(surfaces).astype("<f4").tofile(dest / f"{prefix}surfaces.bin")

if not TEST:
    if SHOT == "vault":
        film_objects = set(ribbon)
        geometry([obj for obj in sc.objects if obj not in film_objects])
        geometry(ribbon, "ribbon-", with_length=True)
    else:
        geometry(sc.objects)
    data={"start":a,"end":b,"frames":[matrix_at(i/(b-a-1)) for i in range(b-a)],
          "views":[matrix_at(i/(anchors-1),1.085) for i in range(anchors)]}
    (dest/"camera.json").write_text(json.dumps(data),encoding="utf8")
for idx in ([] if "--geometry-only" in ARGS else [0] if TEST else range(anchors)):
    matrix_at(.43 if TEST else idx/(anchors-1),1 if TEST else 1.085)
    passes = ("stage-", "") if SHOT == "vault" and not TEST else ("",)
    for prefix in passes:
        path = dest / f"{prefix}{idx:02}.png"
        if path.exists(): continue
        if len(passes) > 1:
            for obj in ribbon:
                obj.hide_render = prefix == "stage-"
        sc.render.filepath = str(path.with_suffix(".tmp.png"))
        bpy.ops.render.render(write_still=True)
        path.with_suffix(".tmp.png").replace(path)
