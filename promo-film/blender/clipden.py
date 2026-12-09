"""Blender Cycles 3D plates for the ClipDen launch film.
Shots: hook, open, dive, library, out, pond
Usage:
  blender -b -P clipden.py -- <shot> <outdir> [test f1,f2,...]
Env:
  SAMPLES (32), RES (1280x720), FPS (30), FRAMES (a-b), DEVICE (GPU|CPU), KIND (CUDA|OPTIX)
"""
import bpy, math, os, sys, random, bmesh
from types import SimpleNamespace
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SHOT = argv[0] if argv else "hook"
OUT = argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plates", f"p-{SHOT}")
TEST = argv[3] if len(argv) > 3 and argv[2] == "test" else None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, "tex")

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
KIND = os.environ.get("KIND", "CUDA")
prefs.compute_device_type = KIND
prefs.get_devices()
for d in prefs.devices:
    d.use = (d.type == KIND)
sc.cycles.device = os.environ.get("DEVICE", "GPU")
sc.cycles.samples = int(os.environ.get("SAMPLES", "32"))
sc.cycles.use_denoising = True
sc.cycles.denoiser = "OPENIMAGEDENOISE"
sc.cycles.denoising_prefilter = "ACCURATE"
sc.cycles.max_bounces = 6
sc.cycles.transmission_bounces = 5
sc.cycles.glossy_bounces = 3
sc.cycles.diffuse_bounces = 2
sc.cycles.transparent_max_bounces = 10
sc.cycles.use_adaptive_sampling = True
sc.cycles.adaptive_threshold = 0.025 if sc.cycles.samples < 64 else 0.01
sc.cycles.sample_clamp_indirect = 8.0
sc.render.use_persistent_data = True
sc.render.resolution_x, sc.render.resolution_y = map(int, os.environ.get("RES", "1280x720").split("x"))
sc.render.use_motion_blur = os.environ.get("MB", "1") == "1"
sc.render.motion_blur_shutter = 0.48
sc.render.motion_blur_position = "START"
sc.render.fps = 30
sc.view_settings.view_transform = "AgX"
try:
    sc.view_settings.look = os.environ.get("LOOK", "AgX - Medium High Contrast")
except Exception:
    pass
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 96

w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[1].default_value = 0

CYAN = (0.012, 0.875, 0.937)
GREEN = (0.353, 0.827, 0.388)
BLUE = (0.125, 0.686, 1.0)
COOL = (0.88, 0.94, 1.0)
STEEL = (0.76, 0.84, 0.96)

lerp = lambda a, b, u: a + (b - a) * u
cl = lambda u: max(0.0, min(1.0, u))
sm = lambda u: cl(u) ** 2 * (3 - 2 * cl(u))
def sm5(u):
    u = cl(u)
    return u * u * u * (u * (u * 6 - 15) + 10)
expo = lambda u: 1 - 2 ** (-10 * cl(u)) if u < 1 else 1.0
pr = lambda f, a, b: cl((f - a) / (b - a))

# ───────── Materials ─────────
def plain(name, **kw):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    for k, v in kw.items():
        if k in b.inputs:
            b.inputs[k].default_value = v
    return m

def metal(name, color, rough, **kw):
    return plain(name, **{"Base Color": (*color, 1), "Metallic": 1.0, "Roughness": rough, **kw})

IMAGES = {}
def img(name):
    if name not in IMAGES:
        p = name if os.path.isabs(name) else os.path.join(TEX, name)
        IMAGES[name] = bpy.data.images.load(p)
    return IMAGES[name]

def screen(name, image, emis=1.2):
    m = plain(name, **{"Base Color": (0.01, 0.012, 0.015, 1), "Roughness": 0.18, "Coat Weight": 0.45, "Coat Roughness": 0.05, "Emission Strength": emis})
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tx = nt.nodes.new("ShaderNodeTexImage")
    tx.image = image
    tx.extension = "CLIP"
    nt.links.new(tx.outputs["Color"], b.inputs["Emission Color"])
    nt.links.new(tx.outputs["Alpha"], b.inputs["Alpha"])
    return m

def worn(m, scale, rough, tint=0.02):
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 3.0
    nz.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.3
    mr.inputs["From Max"].default_value = 0.7
    mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = rough
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], b.inputs["Roughness"])
    if tint and not b.inputs["Base Color"].is_linked:
        c = b.inputs["Base Color"].default_value
        mx = nt.nodes.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        nt.links.new(nz.outputs["Fac"], mx.inputs[0])
        mx.inputs[6].default_value = tuple(v * (1 - tint) for v in c[:3]) + (1,)
        mx.inputs[7].default_value = tuple(min(1, v * (1 + tint)) for v in c[:3]) + (1,)
        nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    return m

FLOOR = worn(plain("floor", **{"Base Color": (0.14, 0.16, 0.19, 1), "Roughness": 0.28, "Specular IOR Level": 0.62}), 0.35, (0.20, 0.34), 0.03)
FRAME = metal("frame", (0.04, 0.045, 0.052), 0.22)
FIBRE = plain("fibre", **{"Base Color": (0.02, 0.65, 0.75, 1), "Emission Color": (0.04, 0.86, 0.94, 1), "Emission Strength": 1.6})
PULSE = plain("pulse", **{"Emission Color": (0.75, 1.0, 0.96, 1), "Emission Strength": 10.0})
M_LIVE = plain("live", **{"Base Color": (0, 0, 0, 1), "Emission Color": (*CYAN, 1), "Emission Strength": 7.0})
STATUS = plain("status", **{"Base Color": (0, 0, 0, 1), "Emission Color": (0.5, 0.92, 1.0, 1), "Emission Strength": 4.5})
PLINTH_ALU = metal("plinth-alu", (0.22, 0.24, 0.28), 0.28)
PLINTH_TOP = plain("plinth-top", **{"Base Color": (0.04, 0.05, 0.065, 1), "Roughness": 0.08, "Coat Weight": 0.7, "Coat Roughness": 0.04})

def glass(name="liquid", front=0.05, frost=0.15, rim=0.008, uneven=0.05, absorb=0.8):
    m = plain(name, **{"Base Color": (0.96, 0.985, 1.0, 1), "Transmission Weight": 1.0, "IOR": 1.5})
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    N, L = nt.nodes.new, nt.links.new
    def op(o, a, c=0.0):
        n = N("ShaderNodeMath"); n.operation = o
        for i, v in enumerate((a, c)):
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L(v, n.inputs[i])
        return n.outputs[0]
    tc = N("ShaderNodeTexCoord"); sp = N("ShaderNodeSeparateXYZ"); L(tc.outputs["Normal"], sp.inputs[0])
    nz = N("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 1.6; nz.inputs["Detail"].default_value = 3.0; L(tc.outputs["Object"], nz.inputs["Vector"])
    fr = N("ShaderNodeMix"); fr.data_type = "FLOAT"; L(op("LESS_THAN", sp.outputs["Y"], -0.9), fr.inputs["Factor"]); fr.inputs["A"].default_value = rim; fr.inputs["B"].default_value = front
    bk = N("ShaderNodeMix"); bk.data_type = "FLOAT"; L(op("GREATER_THAN", sp.outputs["Y"], 0.9), bk.inputs["Factor"]); L(fr.outputs["Result"], bk.inputs["A"])
    L(op("MULTIPLY", op("ADD", op("MULTIPLY", op("SUBTRACT", nz.outputs["Fac"], 0.5), 2 * uneven), 1.0), frost), bk.inputs["B"])
    L(bk.outputs["Result"], b.inputs["Roughness"])
    va = N("ShaderNodeVolumeAbsorption"); va.inputs["Color"].default_value = (0.76, 0.94, 0.92, 1); va.inputs["Density"].default_value = absorb
    L(va.outputs[0], nt.nodes["Material Output"].inputs["Volume"])
    return m

LIQUID = glass("liquid")

def face(name, image, emis):
    m = plain(name, **{"Base Color": (0, 0, 0, 1), "Roughness": 1.0, "Specular IOR Level": 0.0, "Emission Strength": emis})
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = image; tx.extension = "CLIP"; tx.interpolation = "Cubic"
    nt.links.new(tx.outputs["Color"], b.inputs["Emission Color"])
    geo = nt.nodes.new("ShaderNodeNewGeometry"); fwd = nt.nodes.new("ShaderNodeMath"); fwd.operation = "SUBTRACT"; fwd.inputs[0].default_value = 1.0
    nt.links.new(geo.outputs["Backfacing"], fwd.inputs[1])
    a = nt.nodes.new("ShaderNodeMath"); a.operation = "MULTIPLY"
    nt.links.new(tx.outputs["Alpha"], a.inputs[0]); nt.links.new(fwd.outputs[0], a.inputs[1]); nt.links.new(a.outputs[0], b.inputs["Alpha"])
    dim = nt.nodes.new("ShaderNodeMix"); dim.data_type = "RGBA"; dim.blend_type = "MULTIPLY"; dim.inputs[0].default_value = 1.0; dim.inputs[7].default_value = (0.2, 0.2, 0.2, 1)
    nt.links.new(tx.outputs["Color"], dim.inputs[6]); nt.links.new(dim.outputs[2], b.inputs["Base Color"])
    return m

# ───────── Geometry Helpers ─────────
def link(o, parent=None):
    sc.collection.objects.link(o)
    if parent: o.parent = parent
    return o

def empty(name, loc=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None); o.location = loc; return link(o, parent)

def plane(name, w_, h_, loc, material, uv=(0, 0, 1, 1), parent=None):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); u0, v0, u1, v1 = uv
    vs = [bm.verts.new(p) for p in ((-w_ / 2, 0, -h_ / 2), (w_ / 2, 0, -h_ / 2), (w_ / 2, 0, h_ / 2), (-w_ / 2, 0, h_ / 2))]
    f = bm.faces.new(vs); lay = bm.loops.layers.uv.new()
    for lp, c in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))): lp[lay].uv = c
    bm.to_mesh(me); bm.free(); me.materials.append(material)
    o = bpy.data.objects.new(name, me); o.location = loc; return link(o, parent)

def box(name, size, loc, material, bevel=0.0, parent=None):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    bm.to_mesh(me); bm.free(); me.materials.append(material)
    o = bpy.data.objects.new(name, me); o.location = loc; link(o, parent)
    if bevel:
        md = o.modifiers.new("bevel", "BEVEL"); md.width = bevel; md.segments = 4
        for p in me.polygons: p.use_smooth = True
    return o

def rbox(name, w_, h_, d, r, loc, material, parent=None, bevel=0.0):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); pts = []; n = 12; r = min(r, w_ / 2 - 1e-4, h_ / 2 - 1e-4)
    for cx, cz, a0 in ((w_ / 2 - r, h_ / 2 - r, 0), (-(w_ / 2 - r), h_ / 2 - r, 90), (-(w_ / 2 - r), -(h_ / 2 - r), 180), (w_ / 2 - r, -(h_ / 2 - r), 270)):
        for k in range(n + 1): a = math.radians(a0 + 90 * k / n); pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    fr = [bm.verts.new((x, -d / 2, z)) for x, z in pts]; bk = [bm.verts.new((x, d / 2, z)) for x, z in pts]; N = len(pts)
    bm.faces.new(fr[::-1]); bm.faces.new(bk)
    for i in range(N): bm.faces.new((fr[i], fr[(i + 1) % N], bk[(i + 1) % N], bk[i])).smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.materials.append(material)
    o = bpy.data.objects.new(name, me); o.location = loc; link(o, parent)
    if bevel:
        md = o.modifiers.new("bevel", "BEVEL"); md.width = bevel; md.segments = 4; md.limit_method = "ANGLE"; md.angle_limit = math.radians(50)
    return o

def cyl(name, r0, r1, h, loc, material, segs=48, parent=None, cap=True):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=cap, segments=segs, radius1=r0, radius2=r1, depth=h)
    bm.to_mesh(me); bm.free(); me.materials.append(material)
    for p in me.polygons: p.use_smooth = len(p.vertices) == 4
    o = bpy.data.objects.new(name, me); o.location = loc; return link(o, parent)

def area(name, loc, size, energy, rot, color=(1, 1, 1), visible=False):
    l = bpy.data.lights.new(name, "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = size; l.energy = energy; l.color = color
    o = bpy.data.objects.new(name, l); o.location = loc; o.rotation_euler = rot; o.visible_camera = visible; o.visible_volume_scatter = False
    return link(o)

def key(o, f, **kw):
    for k, v in kw.items(): setattr(o, k, v); o.keyframe_insert(k, frame=f)

CARDS = []
def unlit(light_obj, objs):
    c = bpy.data.collections.new(light_obj.name + "-not")
    for o in objs: c.objects.link(o)
    light_obj.light_linking.receiver_collection = c
    for co in c.collection_objects: co.light_linking.link_state = "EXCLUDE"
    return light_obj

def lit_only(light_obj, objs):
    c = bpy.data.collections.new(light_obj.name + "-only")
    for o in objs: c.objects.link(o)
    light_obj.light_linking.receiver_collection = c
    return light_obj

class Card:
    def __init__(s, name, tex, x, z, w_, y=0.0, emis=1.35, r=44 / 760):
        im = img(tex)
        s.w, s.h = w_, w_ * im.size[1] / im.size[0]
        s.x, s.y, s.z = x, y, z
        R = r * w_
        T = 0.14 * w_ / 3
        s.root = empty("c-" + name, (x, y, z))
        plane(name, s.w, s.h, (0, -T / 2 - 0.002, 0), face(name, im, emis), parent=s.root)
        g = rbox(name + "-g", s.w, s.h, T, R, (0, 0, 0), LIQUID, s.root)
        CARDS.append(g)
        md = g.modifiers.new("edge", "BEVEL"); md.width = T * 0.45; md.segments = 8; md.limit_method = "ANGLE"; md.angle_limit = math.radians(50); md.profile = 0.5
    def p(s, u=0.0, v=0.0, d=0.0):
        return Vector((s.x + u * s.w, s.y + d, s.z + v * s.h))

def fibre(p0, p1, grow=None, phase=0):
    cu = bpy.data.curves.new("e", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 0.01; cu.bevel_resolution = 3
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(1); q0, q1 = sp.bezier_points
    k = max(0.5, abs(p1.x - p0.x) * 0.5)
    q0.co, q1.co = p0, p1
    for q in (q0, q1): q.handle_left_type = q.handle_right_type = "FREE"
    q0.handle_left, q0.handle_right = p0 - Vector((k, 0, 0)), p0 + Vector((k, 0, 0))
    q1.handle_left, q1.handle_right = p1 - Vector((k, 0, 0)), p1 + Vector((k, 0, 0))
    ob = link(bpy.data.objects.new("e", cu)); cu.materials.append(FIBRE)
    me = bpy.data.meshes.new("pu"); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.032)
    bm.to_mesh(me); bm.free(); me.materials.append(PULSE)
    pu = link(bpy.data.objects.new("pu", me)); con = pu.constraints.new("FOLLOW_PATH"); con.target = ob; con.use_fixed_location = True
    f0 = grow[1] if grow else 1
    for k_ in range(8):
        for f, v in ((f0 + phase + k_ * 28, 0.0), (f0 + phase + k_ * 28 + 27, 1.0)):
            con.offset_factor = v; con.keyframe_insert("offset_factor", frame=f)
    if grow:
        for f, v in ((grow[0], 0.0), (grow[1], 1.0)): cu.bevel_factor_end = v; cu.keyframe_insert("bevel_factor_end", frame=f)
        for f, v in ((grow[1] - 1, 0.0), (grow[1], 1.0)): pu.scale = (v,) * 3; pu.keyframe_insert("scale", frame=f)
    return ob

# ───────── ClipDen Hero 3D Storage Box (modelled after drop-reference.png & empty-states.js) ─────────
def rounded_rect_ring(bm, hx, hy, R, z, n=16):
    r = min(R, hx - 1e-4, hy - 1e-4)
    pts = []
    for cx, cy, a0 in ((hx - r, hy - r, 0), (-(hx - r), hy - r, 90), (-(hx - r), -(hy - r), 180), (hx - r, -(hy - r), 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append(bm.verts.new((cx + r * math.cos(a), cy + r * math.sin(a), z)))
    return pts

def loft_rings(name, rings_spec, mat, parent=None, cap_bot=True, cap_top=True):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    rings = [rounded_rect_ring(bm, hx, hy, r, z, 14) for hx, hy, r, z in rings_spec]
    M = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(M):
            bm.faces.new((a[k], a[(k + 1) % M], b[(k + 1) % M], b[k])).smooth = True
    if cap_bot: bm.faces.new(rings[0][::-1])
    if cap_top: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for e in bm.edges: e.smooth = len(e.link_faces) != 2 or e.calc_face_angle(0) < math.radians(38)
    bm.to_mesh(me); bm.free(); me.materials.append(mat)
    return link(bpy.data.objects.new(name, me), parent)

def clipden_box(loc=(0, 9.5, 0), lid_deg=0.0):
    root = empty("clipden-box", loc)

    # Pearl body shader: frosted satin white-pearl -> azure base glow
    PEARL = plain("box-pearl", **{"Roughness": 0.22, "Coat Weight": 0.75, "Coat Roughness": 0.05, "Subsurface Weight": 0.2})
    nt = PEARL.node_tree; b = nt.nodes["Principled BSDF"]; N, L = nt.nodes.new, nt.links.new
    tc = N("ShaderNodeTexCoord"); sp = N("ShaderNodeSeparateXYZ"); L(tc.outputs["Object"], sp.inputs[0])
    mr = N("ShaderNodeMapRange"); mr.inputs["From Min"].default_value = 0.0; mr.inputs["From Max"].default_value = 0.72
    L(sp.outputs["Z"], mr.inputs["Value"])
    cr = N("ShaderNodeValToRGB"); cr.color_ramp.elements[0].position = 0.08; cr.color_ramp.elements[0].color = (0.04, 0.56, 0.96, 1)
    e1 = cr.color_ramp.elements.new(0.45); e1.color = (0.58, 0.85, 0.96, 1)
    cr.color_ramp.elements[-1].position = 0.88; cr.color_ramp.elements[-1].color = (0.94, 0.98, 1.0, 1)
    L(mr.outputs["Result"], cr.inputs["Fac"]); L(cr.outputs["Color"], b.inputs["Base Color"])

    # Rim gradient shader (green -> cyan -> azure)
    RIM = plain("box-rim", **{"Roughness": 0.14, "Coat Weight": 0.85, "Coat Roughness": 0.03, "Emission Strength": 0.35})
    nt = RIM.node_tree; b = nt.nodes["Principled BSDF"]; N, L = nt.nodes.new, nt.links.new
    tc = N("ShaderNodeTexCoord"); sp = N("ShaderNodeSeparateXYZ"); L(tc.outputs["Object"], sp.inputs[0])
    mr = N("ShaderNodeMapRange"); mr.inputs["From Min"].default_value = -0.85; mr.inputs["From Max"].default_value = 0.85
    L(sp.outputs["X"], mr.inputs["Value"])
    cr = N("ShaderNodeValToRGB"); cr.color_ramp.elements[0].color = (*GREEN, 1)
    m_el = cr.color_ramp.elements.new(0.5); m_el.color = (*CYAN, 1)
    cr.color_ramp.elements[-1].color = (*BLUE, 1)
    L(mr.outputs["Result"], cr.inputs["Fac"]); L(cr.outputs["Color"], b.inputs["Base Color"]); L(cr.outputs["Color"], b.inputs["Emission Color"])

    # Translucent glowing green-cyan-blue lid
    LID = plain("box-lid", **{"Roughness": 0.14, "Transmission Weight": 0.35, "IOR": 1.48, "Coat Weight": 0.9, "Coat Roughness": 0.03, "Emission Strength": 0.45})
    nt = LID.node_tree; b = nt.nodes["Principled BSDF"]; N, L = nt.nodes.new, nt.links.new
    tc = N("ShaderNodeTexCoord"); sp = N("ShaderNodeSeparateXYZ"); L(tc.outputs["Object"], sp.inputs[0])
    mr = N("ShaderNodeMapRange"); mr.inputs["From Min"].default_value = -0.9; mr.inputs["From Max"].default_value = 0.9
    L(sp.outputs["X"], mr.inputs["Value"])
    cr = N("ShaderNodeValToRGB"); cr.color_ramp.elements[0].color = (0.45, 0.92, 0.48, 1)
    m_el = cr.color_ramp.elements.new(0.45); m_el.color = (0.28, 0.95, 0.94, 1)
    cr.color_ramp.elements[-1].color = (0.12, 0.68, 1.0, 1)
    L(mr.outputs["Result"], cr.inputs["Fac"]); L(cr.outputs["Color"], b.inputs["Base Color"]); L(cr.outputs["Color"], b.inputs["Emission Color"])

    CAVITY = plain("box-cavity", **{"Base Color": (0.02, 0.14, 0.22, 1), "Roughness": 0.35, "Emission Color": (0.01, 0.45, 0.55, 1), "Emission Strength": 0.55})

    # Outer tapered shell
    body_spec = [
        (0.66, 0.48, 0.20, 0.02),
        (0.70, 0.51, 0.21, 0.05),
        (0.82, 0.58, 0.25, 0.58),
        (0.84, 0.60, 0.26, 0.64),
        (0.80, 0.56, 0.24, 0.68),
    ]
    loft_rings("box-body", body_spec, PEARL, root, cap_bot=True, cap_top=True)

    # Rim collar
    rim_spec = [
        (0.84, 0.60, 0.26, 0.64),
        (0.86, 0.62, 0.27, 0.68),
        (0.83, 0.59, 0.25, 0.72),
    ]
    loft_rings("box-rim", rim_spec, RIM, root, cap_bot=False, cap_top=False)

    # Dark teal cavity well inside top
    cav_spec = [
        (0.70, 0.47, 0.18, 0.38),
        (0.75, 0.51, 0.20, 0.70),
        (0.77, 0.53, 0.21, 0.725),
    ]
    loft_rings("box-cavity", cav_spec, CAVITY, root, cap_bot=True, cap_top=False)

    # Front inlaid 3-pebble ClipDen mark
    peb_m = plain("box-pebbles", **{"Base Color": (0, 0, 0, 1), "Roughness": 0.15, "Coat Weight": 0.8, "Emission Strength": 1.15})
    nt = peb_m.node_tree; b = nt.nodes["Principled BSDF"]
    tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = img("clipden-pebbles.png"); tx.extension = "CLIP"
    nt.links.new(tx.outputs["Color"], b.inputs["Emission Color"]); nt.links.new(tx.outputs["Alpha"], b.inputs["Alpha"])
    nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
    # Front wall slope: y goes from -0.51 at z=0.05 to -0.58 at z=0.58 -> tilt ~ -7.5 deg
    peb = plane("box-mark", 0.38, 0.38, (0, -0.556, 0.32), peb_m, parent=root)
    peb.rotation_euler = (math.radians(-7.5), 0, 0)
    peb.visible_shadow = False

    # Under-box cyan aura ring
    halo = rbox("box-halo", 1.38, 0.98, 0.02, 0.38, (0, 0, 0.01), M_LIVE, root)
    halo.rotation_euler = (math.radians(90), 0, 0)

    # Hinged Lid (pivot at back edge y = +0.58, z = 0.72)
    pivot = empty("lid-pivot", (0, 0.58, 0.72), root)
    pivot.rotation_euler = (math.radians(lid_deg), 0, 0)
    lid_spec = [
        (0.84, 0.60, 0.26, 0.0),
        (0.87, 0.62, 0.27, 0.045),
        (0.85, 0.60, 0.26, 0.105),
        (0.79, 0.55, 0.23, 0.13),
    ]
    lid_obj = loft_rings("box-lid", lid_spec, LID, pivot, cap_bot=True, cap_top=True)
    lid_obj.location = (0, -0.58, 0.0)

    # Internal cyan glow light inside box cavity
    il = bpy.data.lights.new("box-inner-light", "POINT")
    il.color = (0.12, 0.92, 0.98); il.energy = 120; il.shadow_soft_size = 0.25
    ilo = link(bpy.data.objects.new("box-inner-light", il), root)
    ilo.location = (0, 0, 0.56)

    return SimpleNamespace(root=root, pivot=pivot, inner_light=il, halo=halo)

# ───────── Studio Rotunda & Plinths ─────────
AX, AY = 0.0, 9.5
BAR = 30 * 4 * 60 / 128.0   # 56.25 frames per bar @ 30fps
RING_W = 8.0
DISC = 8
PLINTH_D = 2.0

def sway(x, y, still=()):
    r = math.hypot(x - AX, y - AY)
    w = sm((r - 1.4) / 3.0) * (1 - sm((r - 18.0) / 2.6))
    for cx, cy, rr in still:
        w *= sm((math.hypot(x - cx, y - cy) - rr) / 1.6)
    return w

def ripple(o, start, height=0.35):
    md = o.modifiers.new("ripple", "WAVE")
    md.use_x = md.use_y = md.use_cyclic = True
    md.start_position_x, md.start_position_y = AX, AY
    md.vertex_group = "sway"
    md.width = RING_W / 2
    md.narrowness = 1.6 / md.width
    md.speed = RING_W / BAR
    md.time_offset = start
    md.height = height

def plinth_lib():
    r = empty("plinth-lib")
    rbox("p-base", 0.96, 0.62, 0.14, 0.14, (0, 0, 0.07), PLINTH_ALU, r, bevel=0.015).rotation_euler = (math.radians(90), 0, 0)
    rbox("p-glass", 0.88, 0.54, 0.02, 0.11, (0, 0, 0.15), PLINTH_TOP, r).rotation_euler = (math.radians(90), 0, 0)
    box("p-led", (0.16, 0.012, 0.015), (0, -0.312, 0.07), STATUS, parent=r)
    c = bpy.data.collections.new("lib-plinth")
    for o in [r] + list(r.children_recursive):
        sc.collection.objects.unlink(o); c.objects.link(o)
    return c

def field_plinths(still=(), wave=None):
    me = bpy.data.meshes.new("plinths"); bm = bmesh.new(); dv = bm.verts.layers.deform.verify()
    for j in range(-DISC, DISC + 1):
        for i in range(-DISC, DISC + 1):
            if i == 0 and j == 0: continue
            x, y = AX + i * PLINTH_D, AY + j * PLINTH_D
            if math.hypot(i, j) > DISC + 0.4 or any(math.hypot(x - cx, y - cy) < rr + 0.8 for cx, cy, rr in still): continue
            vs = [bm.verts.new((x + dx, y + dy, 0)) for dx, dy in ((-0.4, -0.4), (0.4, -0.4), (0.4, 0.4), (-0.4, 0.4))]
            for v in vs: v[dv][0] = sway(v.co.x, v.co.y, still)
            bm.faces.new(vs)
    bm.to_mesh(me); bm.free(); o = link(bpy.data.objects.new("plinths", me)); o.vertex_groups.new(name="sway")
    # Instance plinth collection manually as empties or child? Use faces instancer!
    lib = plinth_lib()
    # Cleanest: place collection instances at vertex positions via python, or simple cube mesh child
    o.hide_render = True
    pts = []
    for p in me.polygons:
        c = p.center
        pts.append((c.x, c.y, sway(c.x, c.y, still)))
    inst_objs = []
    for idx, (x, y, sw) in enumerate(pts):
        e = empty(f"pl-{idx}", (x, y, 0))
        e.instance_type = "COLLECTION"; e.instance_collection = lib
        inst_objs.append((e, x, y, sw))
    return inst_objs

def floor_mesh(still=(), wave=None):
    me = bpy.data.meshes.new("floor"); bm = bmesh.new(); dv = bm.verts.layers.deform.verify(); N = 192
    radii = [0.18 * k for k in range(1, 130)] + [24.5]
    hub = bm.verts.new((AX, AY, 0)); hub[dv][0] = 0.0; loops = []
    for r in radii:
        loops.append([bm.verts.new((AX + r * math.cos(j * math.tau / N), AY + r * math.sin(j * math.tau / N), 0)) for j in range(N)])
        for v in loops[-1]: v[dv][0] = sway(v.co.x, v.co.y, still)
    for j in range(N): bm.faces.new((hub, loops[0][j - 1], loops[0][j])).smooth = True
    for a, b in zip(loops, loops[1:]):
        for j in range(N): bm.faces.new((a[j - 1], b[j - 1], b[j], a[j])).smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.materials.append(FLOOR)
    o = link(bpy.data.objects.new("floor", me)); o.vertex_groups.new(name="sway")
    if wave is not None: ripple(o, wave, 0.32)
    return o

def lathe_ring(name, mat, outlines, segs=192):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    cs = [(math.cos(j * math.tau / segs), math.sin(j * math.tau / segs)) for j in range(segs)]
    for pts in outlines:
        loops = [[bm.verts.new((r * c, r * s_, z)) for c, s_ in cs] for r, z in pts]
        for a, b in zip(loops, loops[1:] + loops[:1]):
            for j in range(segs): bm.faces.new((a[j], a[j - 1], b[j - 1], b[j])).smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for e in bm.edges: e.smooth = e.calc_face_angle(0) < math.radians(35)
    bm.to_mesh(me); bm.free(); me.materials.append(mat)
    return link(bpy.data.objects.new(name, me))

band = lambda r0, r1, z0, z1: [(r0, z0), (r1, z0), (r1, z1), (r0, z1)]

def rotunda(still=(), wave=None, door=(), lid_deg=0.0):
    floor_mesh([(AX, AY, 1.5)] + list(still), wave)
    field_plinths([(AX, AY, 1.6)] + list(still), wave)
    b_box = clipden_box((AX, AY, 0.0), lid_deg=lid_deg)

    # Architectural surrounding monolith wall (dark fluted towers + cyan hairlines)
    R_WALL = 21.0
    WALL_H = 12.5
    n_col = 48
    WALL_MAT = metal("wall-tower", (0.045, 0.05, 0.06), 0.38)
    me = bpy.data.meshes.new("walls"); bm = bmesh.new()
    me_h = bpy.data.meshes.new("wall-hairs"); bm_h = bmesh.new()
    for b_i in range(n_col):
        if b_i in door: continue
        a = (b_i + 0.5) * math.tau / n_col
        cx, cy = AX + R_WALL * math.cos(a), AY + R_WALL * math.sin(a)
        c, s_ = math.cos(a), math.sin(a)
        for v in bmesh.ops.create_cube(bm, size=1)["verts"]:
            x, y = v.co.x * 1.1, v.co.y * 2.1
            v.co = Vector((cx + x * c - y * s_, cy + x * s_ + y * c, WALL_H / 2 + v.co.z * WALL_H))
        if b_i % 2 == 0:
            hx, hy = AX + (R_WALL - 0.57) * math.cos(a), AY + (R_WALL - 0.57) * math.sin(a)
            for v in bmesh.ops.create_cube(bm_h, size=1)["verts"]:
                x, y = v.co.x * 0.02, v.co.y * 0.02
                v.co = Vector((hx + x * c - y * s_, hy + x * s_ + y * c, WALL_H / 2 + v.co.z * (WALL_H - 1.6)))
    bm.to_mesh(me); bm.free(); me.materials.append(WALL_MAT); link(bpy.data.objects.new("walls", me))
    bm_h.to_mesh(me_h); bm_h.free(); me_h.materials.append(STATUS); link(bpy.data.objects.new("wall-hairs", me_h))

    # Overhead circular light raft + dark concentric louvers
    ZC, RR = WALL_H + 1.8, 8.2
    GLOW = plain("raft", **{"Base Color": (0, 0, 0, 1), "Emission Color": (*COOL, 1), "Emission Strength": 2.4})
    SLAT = plain("slat", **{"Base Color": (0.16, 0.17, 0.19, 1), "Roughness": 0.6})
    COVE = plain("cove", **{"Base Color": (0, 0, 0, 1), "Emission Color": (*COOL, 1), "Emission Strength": 1.2})
    box("soffit", (2 * R_WALL + 8, 2 * R_WALL + 8, 0.1), (AX, AY, ZC), plain("soffit", **{"Base Color": (0.05, 0.055, 0.065, 1), "Roughness": 0.7}))
    raft = cyl("raft", RR, RR, 0.02, (AX, AY, ZC - 0.1), GLOW, 192)
    cove = lathe_ring("cove", COVE, [band(R_WALL - 1.8, R_WALL - 1.4, ZC - 0.08, ZC - 0.06)]); cove.location = (AX, AY, 0)
    slats = lathe_ring("slats", SLAT, [band(k * 0.62 - 0.025, k * 0.62 + 0.025, ZC - 0.72, ZC - 0.11) for k in range(1, int(RR / 0.62) + 1)] + [band(RR + 0.1, RR + 0.18, ZC - 0.76, ZC - 0.06)])
    slats.location = (AX, AY, 0)

    # Studio pool spot + soft ambient disk fill
    l = bpy.data.lights.new("pool", "SPOT")
    l.energy, l.color, l.spot_size, l.spot_blend, l.shadow_soft_size = 20000, COOL, math.radians(82), 1.0, 2.2
    lo = link(bpy.data.objects.new("pool", l)); lo.location = (AX, AY, WALL_H + 0.8); lo.visible_glossy = False
    fill = area("fill", (AX, AY, WALL_H + 0.8), (22, 22), 180, (0, 0, 0), COOL).data; fill.shape = "DISK"
    lights = [l, fill]
    for m in range(16):
        a = (m + 0.5) * math.tau / 16; rw = R_WALL - 3.2; chord = 2 * rw * math.tan(math.pi / 16)
        lights.append(area("wash", (AX + rw * math.cos(a), AY + rw * math.sin(a), ZC - 0.8), (1.0, chord), 70 * chord, (0, math.radians(-58), a), COOL).data)
        lights[-1].spread = math.radians(110)

    levels = [(d, "energy", d.energy) for d in lights] + [
        (m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"], "default_value", m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value)
        for m in (GLOW, COVE)
    ]
    def dim(*keys):
        for f, v in keys:
            for d, k, base in levels: setattr(d, k, base * v); d.keyframe_insert(k, frame=f)

    return SimpleNamespace(box=b_box, R=R_WALL, dim=dim)

def post(bloom=0.22, streak=0.0, air=0.55, haze=(8.0, 48.0)):
    t = bpy.data.node_groups.new("comp", "CompositorNodeTree"); sc.compositing_node_group = t; sc.render.use_compositing = True
    t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor"); rl = t.nodes.new("CompositorNodeRLayers"); rl.scene = sc; cur = rl.outputs["Image"]
    if air:
        bpy.context.view_layer.use_pass_mist = True; ms = sc.world.mist_settings; ms.start, ms.depth, ms.falloff = *haze, "QUADRATIC"
        mx = t.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.inputs[7].default_value = (0.045, 0.055, 0.072, 1)
        k = t.nodes.new("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = air
        t.links.new(rl.outputs["Mist"], k.inputs[0]); t.links.new(k.outputs[0], mx.inputs[0]); t.links.new(cur, mx.inputs[6]); cur = mx.outputs[2]
    for kind, strength, kw in (("Bloom", bloom, {"Threshold": 1.0, "Size": 0.55}), ("Streaks", streak, {"Threshold": 5.0, "Streaks": 2, "Fade": 0.94, "Iterations": 4, "Streaks Angle": 0.0, "Color Modulation": 0.1})):
        if strength:
            n = t.nodes.new("CompositorNodeGlare"); n.inputs["Type"].default_value = kind; n.inputs["Strength"].default_value = strength
            for k, v in kw.items(): n.inputs[k].default_value = v
            t.links.new(cur, n.inputs["Image"]); cur = n.outputs["Image"]
    el = t.nodes.new("CompositorNodeEllipseMask"); el.inputs["Size"].default_value = (1.15, 1.15)
    bl = t.nodes.new("CompositorNodeBlur"); bl.inputs["Size"].default_value = (240, 240); t.links.new(el.outputs["Mask"], bl.inputs["Image"])
    fall = t.nodes.new("ShaderNodeMix"); fall.data_type = "RGBA"; fall.inputs[6].default_value = (0.82, 0.84, 0.87, 1); fall.inputs[7].default_value = (1, 1, 1, 1)
    t.links.new(bl.outputs["Image"], fall.inputs[0])
    vg = t.nodes.new("ShaderNodeMix"); vg.data_type = "RGBA"; vg.blend_type = "MULTIPLY"; vg.inputs[0].default_value = 1.0
    t.links.new(cur, vg.inputs[6]); t.links.new(fall.outputs[2], vg.inputs[7]); cur = vg.outputs[2]
    t.links.new(cur, t.nodes.new("NodeGroupOutput").inputs[0])

# ───────── Camera Rig ─────────
cd = bpy.data.cameras.new("cam"); cd.sensor_width = 36; cd.clip_start = 0.05; cd.clip_end = 600
cam = link(bpy.data.objects.new("cam", cd)); sc.camera = cam

def shoot(nf, fn, fstop=None):
    cd.dof.use_dof = fstop is not None; cd.dof.aperture_fstop = fstop or 2.8
    for f in range(1, nf + 1):
        res = fn(f)
        pos, tgt, lens = res[:3]; roll = (res[3:] or (0,))[0]
        pos, tgt = Vector(pos), Vector(tgt)
        cd.dof.focus_distance = (tgt - pos).length; cd.dof.keyframe_insert("focus_distance", frame=f)
        e = (tgt - pos).normalized().to_track_quat("-Z", "Y").to_euler(); e.rotate_axis("Z", roll); e.make_compatible(cam.rotation_euler)
        cam.rotation_euler = e; cam.location = pos; cd.lens = lens
        cam.keyframe_insert("location", frame=f); cam.keyframe_insert("rotation_euler", frame=f); cd.keyframe_insert("lens", frame=f)
    return nf

def glide(K, f, rest=(True, True)):
    i = max(k for k in range(len(K) - 1) if K[k][0] <= f) if f > K[0][0] else 0
    f = min(max(f, K[0][0]), K[-1][0])
    val = lambda j, c: Vector(K[j][c]) if c else Vector((K[j][3], 0, 0))
    rate = lambda a, b, c: (val(b, c) - val(a, c)) / (K[b][0] - K[a][0])
    def tan(j, c):
        if 0 < j < len(K) - 1:
            m, cap = rate(j - 1, j + 1, c), 2 * min(rate(j - 1, j, c).length, rate(j, j + 1, c).length)
            return m * min(1, cap / m.length) if m.length > 1e-9 else m
        return Vector((0, 0, 0)) if rest[0 if j == 0 else 1] else rate(*((0, 1) if j == 0 else (len(K) - 2, len(K) - 1)), c)
    h = K[i + 1][0] - K[i][0]; u = (f - K[i][0]) / h
    h00, h10, h01, h11 = 2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u, -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2
    at = lambda c: h00 * val(i, c) + h10 * h * tan(i, c) + h01 * val(i + 1, c) + h11 * h * tan(i + 1, c)
    return at(1), at(2), at(0).x

def tele(fn, subject, lens_to, w):
    def g(f):
        r = fn(f); pos, tgt, lens = Vector(r[0]), Vector(r[1]), r[2]; k = w(f)
        if k <= 0: return r
        d = (tgt - pos).normalized(); s_ = (Vector(subject) - pos).dot(d); L = lerp(lens, lens_to, k); q = pos - d * s_ * (L / lens - 1)
        return (q, q + d * s_ * L / lens, L) + tuple(r[3:])
    return g

# ───────── Shots ─────────
D0 = 3.0 / (1300 / 1920) * 35 / 36

def s_hook():
    S = rotunda(lid_deg=0.0)
    S.dim((1, 0.32), (45, 0.32), (113, 1.0))
    S.box.inner_light.energy = 25
    st = area("strip", (0, AY - 2.4, 3.0), (8, 4.0), 340, (0, 0, 0), COOL)
    for f in range(1, 114):
        key(st, f, location=(0, AY + lerp(-2.6, 2.2, sm(pr(f, 1, 55))), 3.0 + 3.0 * sm(pr(f, 40, 100))))
    area("box-key", (AX - 2.5, AY - 4.0, 2.2), (3.5, 2.5), 240, (math.radians(65), 0, math.radians(-28)), COOL)
    area("box-rim", (AX + 2.6, AY + 2.8, 1.8), (3.0, 2.0), 380, (math.radians(-115), 0, math.radians(35)), (0.35, 0.92, 1.0))
    def fn(f):
        u = sm5(pr(f, 20, 113))
        pos = Vector((lerp(0.0, -0.75, u), AY - lerp(2.2, 8.6, u), lerp(2.3, 2.5, u)))
        tgt = Vector((AX, AY, lerp(0.75, 0.85, u)))
        return pos, tgt, lerp(58, 26, u), math.radians(-14 * (1 - u))
    nf = shoot(113, fn, fstop=2.8)
    for f in range(1, nf + 1):
        cd.dof.aperture_fstop = lerp(4.2, 1.2, sm(pr(f, 55, 113))); cd.dof.keyframe_insert("aperture_fstop", frame=f)
    return nf

def s_open():
    S = rotunda(wave=1, lid_deg=0.0)
    S.dim((1, 1.0), (113, 0.88))
    area("box-key", (AX - 2.8, AY - 4.8, 2.8), (4.0, 2.5), 280, (math.radians(62), 0, math.radians(-28)), COOL)
    area("box-rim", (AX + 3.0, AY + 3.0, 2.2), (3.5, 2.0), 420, (math.radians(-115), 0, math.radians(35)), (0.35, 0.94, 1.0))
    for f in range(1, 114):
        op = sm5(pr(f, 1, 36))
        key(S.box.pivot, f, rotation_euler=(math.radians(-108 * op), 0, 0))
        S.box.inner_light.energy = lerp(25, 260, op); S.box.inner_light.keyframe_insert("energy", frame=f)
    def fn(f):
        u = sm(pr(f, 1, 113))
        pos = Vector((lerp(-0.75, 0.55, u), AY - lerp(8.6, 5.4, u), lerp(2.5, 2.25, u)))
        tgt = Vector((AX, AY, lerp(0.85, 0.72, u)))
        return pos, tgt, lerp(26, 36, u)
    return shoot(113, fn, fstop=1.4)

def s_dive():
    c = Card("run", "dive-card.png", 0, 2.9, 3.0)
    S = rotunda(still=[(0, 8.2, 5.2)], lid_deg=-96)
    S.dim((1, 0.0), (20, 0.0), (65, 0.85))
    post(bloom=0.42, streak=0.18, air=0.5, haze=(6.0, 42.0))

    # 6 keyframe video slabs orbiting around a glowing cyan vision core
    ring_c = Vector((AX, AY, 1.75))
    names = ["frame-sunset", "frame-neon", "frame-ocean", "frame-studio", "frame-aurora", "frame-macro"]
    orbit = empty("orbit", ring_c)
    for i, nm in enumerate(names):
        a = i * math.tau / 6
        R_orb = 2.65
        fc = Card(f"kf{i}", f"{nm}.png", R_orb * math.cos(a), 0.12 * math.sin(i * 1.3), 1.55, y=R_orb * math.sin(a), emis=1.55, r=28 / 640)
        fc.root.parent = orbit
        fc.root.rotation_euler = (0, 0, a + math.pi / 2)
    for f in range(1, 170):
        key(orbit, f, rotation_euler=(0, 0, math.radians(lerp(18, 86, sm(pr(f, 35, 169))))))

    # Glowing AI Vision scan ring sweeping vertically
    SCAN = plain("scan", **{"Base Color": (0, 0, 0, 1), "Emission Color": (*CYAN, 1), "Emission Strength": 16.0})
    ring_o = lathe_ring("scan-ring", SCAN, [band(2.85, 2.90, -0.02, 0.02)], 128)
    for f in range(1, 170):
        z = lerp(0.55, 2.75, 0.5 - 0.5 * math.cos(pr(f, 55, 169) * math.tau))
        key(ring_o, f, location=(AX, AY, z))

    area("cards-soft", (0, -7, 6.5), (12, 4), 160, (math.radians(55), 0, 0), COOL)
    def fn(f):
        u = sm5(pr(f, 6, 105))
        y = lerp(-D0, 3.8, u)
        d = sm(pr(f, 28, 105))
        z = lerp(2.9, 2.35, d)
        return (0, y, z), (0, y + 8.5, z - 1.15 * d), lerp(35, 32, sm(pr(f, 80, 169)))
    nf = shoot(169, fn, fstop=2.8)
    for f in range(1, nf + 1):
        cd.dof.aperture_fstop = lerp(32, 2.0, sm(pr(f, 45, 110))); cd.dof.keyframe_insert("aperture_fstop", frame=f)
    # Hide dive card while lens crosses slab
    at = lambda y: next((f for f in range(1, nf + 1) if fn(f)[0][1] > c.y + y), nf)
    for o in c.root.children:
        for f, h in ((1, False), (at(-0.08 - cd.clip_start), True), (at(0.08), False)):
            o.hide_render = h; o.keyframe_insert("hide_render", frame=f)
    return nf

def s_library():
    rotunda(wave=1, lid_deg=-96)
    random.seed(11)
    area("key", (-3, 2.2, 5), (4.5, 4.5), 260, (math.radians(55), 0, math.radians(-22)), COOL)
    def tiles(tex, cx, cy, cz, W, H, rects, t0, dt):
        m = screen(tex, img(tex), 1.2)
        bk = rbox(tex + "-b", W + 0.08, H + 0.08, 0.05, 0.08, (cx, cy + 0.045, cz), FRAME, None, 0.008)
        for f, s_ in ((1, 0.0), (max(1, t0 - 8), 0.0), (t0 + 5, 1.0)): key(bk, f, scale=(s_, 1, s_))
        for i, (u0, v0, u1, v1) in enumerate(rects):
            rest = Vector((cx + ((u0 + u1) / 2 - 0.5) * W, cy, cz + ((v0 + v1) / 2 - 0.5) * H))
            a = t0 + i * dt
            o = plane(f"{tex}{i}", (u1 - u0) * W - 0.012, (v1 - v0) * H - 0.012, rest, m, (u0, v0, u1, v1))
            far = rest + Vector((random.uniform(-3.6, 3.6), random.uniform(-3.5, 4.0), random.uniform(-1.4, 2.4)))
            rot = (random.uniform(-0.9, 0.9), random.uniform(-0.7, 0.7), random.uniform(-0.9, 0.9))
            for f in range(1, 170):
                u = expo(pr(f, a - 18, a))
                o.location = far.lerp(rest, u)
                o.rotation_euler = tuple(r * (1 - u) for r in rot)
                s_ = lerp(0.5, 1, u) if f > a - 19 else 0.0
                o.scale = (s_,) * 3
                for k in ("location", "rotation_euler", "scale"): o.keyframe_insert(k, frame=f)

    tiles("ui-library.png", -0.82, 6.2, 2.2, 3.6, 3.6 * 800 / 1280,
          [(0, .88, 1, 1), (0, .44, .37, .88), (.37, .44, .74, .88), (0, 0, .37, .44), (.37, 0, .74, .44), (.74, 0, 1, .88)], 18, 8)
    tiles("ui-mosaic.png", 2.05, 5.9, 2.2, 1.85, 1.85 * 760 / 680,
          [(0, .5, .5, 1), (.5, .5, 1, 1), (0, 0, .5, .5), (.5, 0, 1, .5)], 72, 9)

    for i, (x, y, z, a) in enumerate(((0.86, 6.1, 1.02, 118), (2.78, 5.8, 1.24, 130))):
        o = Card(f"ok{i}", "check.png", x, z, 0.34, y=y - 0.07, emis=4.2, r=0.5).root
        for f in range(1, 170):
            s_ = 0.0001 if f < a else 1 + 0.45 * math.exp(-(f - a) * 0.4) * math.cos((f - a) * 0.85)
            key(o, f, scale=(max(s_, 0.0001),) * 3)
    return shoot(169, lambda f: ((lerp(-3.2, 0.95, sm(f / 169)), lerp(0.2, 0.8, sm(f / 169)), lerp(1.5, 2.25, sm(f / 169))), (0.5, 6.1, 2.1), 36), fstop=0.9)

def s_out():
    S = rotunda(wave=1, door=range(34, 39), lid_deg=-102)
    S.dim((1, 1.0), (50, 1.0), (140, 0.58))
    DZ = 1.6
    c_drop = Card("drop", "card-drop.png", -4.0, 4.1 + DZ, 2.6)
    c_vis = Card("vis", "done-vision.png", -4.0, 1.6 + DZ, 2.6)
    c_lib = Card("lib", "ui-library.png", 0.3, 3.0 + DZ, 3.6, r=26 / 1280)
    c_mos = Card("mos", "ui-mosaic.png", 4.1, 4.1 + DZ, 2.0, r=26 / 680)
    c_drw = Card("drw", "ui-drawer.png", 4.2, 1.4 + DZ, 1.7, r=32 / 440)
    c_rel = Card("rel", "done-relink.png", 7.6, 2.8 + DZ, 2.6)

    for a, b, g in ((c_drop, c_lib, (10, 45)), (c_vis, c_lib, (18, 52)), (c_lib, c_mos, (40, 75)), (c_lib, c_drw, (48, 82)), (c_mos, c_rel, (75, 110)), (c_drw, c_rel, (82, 118))):
        fibre(a.p(0.5), b.p(-0.5), grow=g)

    st = unlit(area("strip", (-10, -3, 5 + DZ), (0.4, 9), 180, (math.radians(58), 0, math.radians(90))), CARDS)
    key(st, 1, location=(-10, -3, 5 + DZ)); key(st, 169, location=(14, -3, 5 + DZ))
    area("soft", (2, -9, 7 + DZ), (18, 5), 240, (math.radians(62), 0, 0), COOL)
    lit_only(area("cardrim", (2.0, 3.5, 7.5 + DZ), (18, 1.5), 1400, (math.radians(-125), 0, 0), COOL), CARDS)

    K = [
        (1,   (0, 6.0, 1.65), (AX, AY, 0.5), 42),
        (55,  (0.4, -3.5, 3.0 + DZ), (0.4, 0, 2.9 + DZ), 34),
        (115, (1.4, -10.5, 3.2 + DZ), (1.4, 0, 2.9 + DZ), 32),
        (169, (1.9, -15.0, 3.5 + DZ), (1.8, 0, 2.9 + DZ), 32),
    ]
    return shoot(169, lambda f: glide(K, f), fstop=0.8)

def s_pond():
    rotunda(wave=-112, lid_deg=-96)
    a = math.radians(-58)
    return shoot(113, lambda f: ((AX + 16.5 * math.cos(a), AY + 16.5 * math.sin(a), 9.6), (AX - 1.0, AY + 0.8, 0.4), 24), fstop=6.0)

nf = {"hook": s_hook, "open": s_open, "dive": s_dive, "library": s_library, "out": s_out, "pond": s_pond}[SHOT]()
sc.frame_start, sc.frame_end = 1, nf
for a in bpy.data.actions:
    for layer in getattr(a, "layers", []):
        for strip in layer.strips:
            for cb in strip.channelbags:
                for fc in cb.fcurves:
                    if "offset_factor" in fc.data_path:
                        for kp in fc.keyframe_points: kp.interpolation = "LINEAR"

os.makedirs(OUT, exist_ok=True)
if sc.compositing_node_group is None:
    post()

def frame(o):
    path = os.path.join(OUT, f"{o:04d}.jpg")
    if os.path.exists(path): return
    sc.frame_set(o)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)

if TEST:
    for f in [int(x) for x in TEST.split(",")]: frame(f)
else:
    a, b = (map(int, os.environ["FRAMES"].split("-")) if os.environ.get("FRAMES") else (1, nf))
    for o in range(a, min(b, nf) + 1): frame(o)
