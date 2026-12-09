"""Reproject Cycles views onto the evaluated Blender mesh for each 60 fps camera pose."""
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"out"/"python-libs"))
import moderngl

VERT = """
#version 330
uniform mat4 camera;
in vec3 pos;
out vec3 world;
#ifdef REVEAL_RIBBON
in float arcLength;
in vec3 sourceUv;
out float ribbonArc;
out vec2 filmUv;
flat out int filmMaterial;
#endif
void main() {
    world = pos;
    gl_Position = camera * vec4(pos,1.0);
    #ifdef REVEAL_RIBBON
    ribbonArc = arcLength;
    filmUv = sourceUv.xy;
    filmMaterial = int(sourceUv.z + .5);
    #endif
}
"""
FRAG = """
#version 330
in vec3 world;
uniform mat4 eyeA, eyeB;
uniform sampler2D imageA, imageB, depthA, depthB;
uniform float blend;
#ifdef REVEAL_RIBBON
in float ribbonArc;
in vec2 filmUv;
flat in int filmMaterial;
uniform float ribbonHead;
uniform float filmLit;
uniform sampler2DArray filmStills;
#endif
#ifdef FILM_REFLECTIONS
uniform sampler2D grownA, grownB, grownDepthA, grownDepthB;
uniform float contactMix;
#endif
out vec4 frag;
vec4 projected(mat4 eye, sampler2D img, sampler2D depthMap) {
    vec4 q = eye * vec4(world, 1.);
    vec3 ndc = .5 * q.xyz/q.w + .5;
    float delta = ndc.z-texture(depthMap,ndc.xy).r;
    float inside = float(all(greaterThanEqual(ndc.xy,vec2(0.))) && all(lessThanEqual(ndc.xy,vec2(1.))) && q.w > 0.);
    float bias = .000035 + min(.0005, 1.8 * fwidth(ndc.z));
    float visible = inside * (1.-smoothstep(bias,2.5*bias,delta));
    return vec4(texture(img,ndc.xy).rgb,visible);
}
void main() {
    #ifdef REVEAL_RIBBON
    if (ribbonArc > ribbonHead) discard;
    #endif
    vec4 a=projected(eyeA,imageA,depthA), b=projected(eyeB,imageB,depthB);
    vec2 weights=vec2((1.-blend)*a.a,blend*b.a);
    float sum=weights.x+weights.y;
    vec3 c = sum>.0001 ? (weights.x*a.rgb+weights.y*b.rgb)/sum : mix(a.rgb,b.rgb,blend);
    #ifdef REVEAL_RIBBON
    // The exposed film can be hidden by later turns in both full Cycles views.
    // Sample its source image in that case, instead of painting a later turn onto it.
    vec3 outward = normalize(vec3(world.xy, 0.));
    float softbox = pow(max(dot(outward, normalize(vec3(-.48, -.88, 0.))), 0.), 12.);
    vec3 base = vec3(.071,.072,.071) + softbox*vec3(.11,.105,.095);
    if (filmMaterial > 0 && filmMaterial < 9) {
        vec3 image = texture(filmStills, vec3(filmUv, float(filmMaterial-1))).rgb;
        base = vec3(.026) + .84*image + softbox*.027;
    } else if (filmMaterial == 9) {
        base = vec3(.61,.34,.15) + softbox*.10;
    }
    c = mix(base,c,filmLit*smoothstep(.04,.74,sum));
    #endif
    #ifdef FILM_REFLECTIONS
    // Fade in the full film's reflections only on surfaces seen by that camera.
    vec4 ga = projected(eyeA,grownA,grownDepthA), gb = projected(eyeB,grownB,grownDepthB);
    c += contactMix * ((1.-blend)*ga.a*(ga.rgb-c) + blend*gb.a*(gb.rgb-c));
    #endif
    frag=vec4(c,1.);
}
"""
SCHEDULE=["macro","array","vault","reader","search","edit","outro"]
GROUPS=["archive","scan","search","edit","brand"]
ctx=moderngl.create_standalone_context()
ctx.enable(moderngl.DEPTH_TEST)
program=ctx.program(vertex_shader=VERT,fragment_shader=FRAG)
depth_program=ctx.program(vertex_shader=VERT,fragment_shader="#version 330\nvoid main(){}")
size=(1920,1080)
msaa=ctx.framebuffer([ctx.renderbuffer(size,3,samples=4)],ctx.depth_renderbuffer(size,samples=4))
resolved=ctx.simple_framebuffer(size,components=3)
for i,key in enumerate(["imageA","imageB","depthA","depthB"]): program[key].value=i

def upload(matrix):
    return np.asarray(matrix,np.float32).T.copy().tobytes()

def write_tracking(frames):
    """Project the selected transparency and hiker onto the actual output frame."""
    def on_film(u,z):
        a=(u-.5)*2*np.pi/10.5-np.pi/2
        r=2.984+.12*np.sin(a*1.5)
        return np.array([r*np.cos(a),r*np.sin(a),.99+(12+u)*.151+z,1])
    tracks=[]
    for camera in frames:
        def screen(u,z):
            p=np.asarray(camera)@on_film(u,z)
            return [round((1+p[0]/p[3])*960,1),round((1-p[1]/p[3])*540,1)]
        left,top=screen(.492,.068)
        right,bottom=screen(.665,-.334)
        border=[screen(u,z) for u,z in ((.034,.425),(.966,.425),(.966,-.425),(.034,-.425))]
        tracks.append({"box":[left,top,right-left,bottom-top],"border":border})
    (ROOT/"assets"/"tracking.json").write_text(json.dumps(tracks),encoding="utf8")

def mesh_buffers(folder, prefix="", sky=False):
    positions = np.fromfile(folder / f"{prefix}positions.bin", dtype="<f4").reshape(-1, 3)
    triangles = np.fromfile(folder / f"{prefix}triangles.bin", dtype="<u4")
    if sky:
        boundary = np.array([[-55,-55,-15],[55,-55,-15],[55,55,-15],[-55,55,-15],
                             [-55,-55,45],[55,-55,45],[55,55,45],[-55,55,45]], np.float32)
        faces = np.array([0,1,2,0,2,3,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,
                          2,3,7,2,7,6,3,0,4,3,4,7], np.uint32)
        triangles = np.concatenate((triangles, faces + len(positions)))
        positions = np.vstack((positions, boundary))
    return ctx.buffer(positions.tobytes()), ctx.buffer(triangles.tobytes())

def load_views(folder, prefix, matrices, depth_vaos):
    textures, depths = [], []
    for index, matrix in enumerate(matrices):
        with Image.open(folder / f"{prefix}{index:02}.png") as im:
            picture=im.convert("RGB").transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        tex=ctx.texture(picture.size,3,picture.tobytes());tex.build_mipmaps()
        tex.filter=(moderngl.LINEAR_MIPMAP_LINEAR,moderngl.LINEAR);tex.anisotropy=8
        tex.repeat_x=tex.repeat_y=False;textures.append(tex)
        depth=ctx.depth_texture(picture.size);depth.compare_func="";depth.filter=(moderngl.NEAREST,moderngl.NEAREST)
        depth.repeat_x=depth.repeat_y=False;depths.append(depth)
        buf=ctx.framebuffer(depth_attachment=depth);buf.use();buf.clear(depth=1)
        depth_program["camera"].write(upload(matrix))
        for vao in depth_vaos:
            vao.render()
        buf.release()
    return textures, depths

def bind_views(shader, matrices, left, right, weight, camera, views, unit=0):
    images, depths = views
    for slot, texture in enumerate((images[left], images[right], depths[left], depths[right]), unit):
        texture.use(slot)
    shader["camera"].write(upload(camera))
    shader["eyeA"].write(upload(matrices[left]))
    shader["eyeB"].write(upload(matrices[right]))
    shader["blend"].value = weight

def shader_variant(flag):
    def define(source):
        return source.replace("#version 330", f"#version 330\n#define {flag}", 1)
    shader = ctx.program(vertex_shader=define(VERT), fragment_shader=define(FRAG))
    for unit, name in enumerate(("imageA", "imageB", "depthA", "depthB")):
        shader[name].value = unit
    return shader

def growth_at(frame, fps=60):
    p = max(0, min(1, (frame/fps - .065) / 1.61))
    return .13*p + .87*p*p*(3-2*p)

def source_images():
    size = (960, 576)
    layers = []
    for index in range(1, 9):
        with Image.open(ROOT / "assets" / f"clip-{index:02}.jpg") as image:
            layer = image.convert("RGB").resize(size, Image.Resampling.LANCZOS).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            layers.append(layer.tobytes())
    texture = ctx.texture_array((*size, len(layers)), 3, b"".join(layers))
    texture.build_mipmaps()
    texture.filter = (moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR)
    texture.repeat_x = texture.repeat_y = False
    return texture

def render_shot(shot, proof=False):
    folder = ROOT / "out" / "views" / "production" / shot
    data = json.loads((folder/"camera.json").read_text(encoding="utf8"))
    if shot == "reader" and not proof:
        write_tracking(data["frames"])
    growth = shot == "vault"
    vbo, ibo = mesh_buffers(folder, sky=True)
    stage_shader = shader_variant("FILM_REFLECTIONS") if growth else program
    stage_vao = ctx.vertex_array(stage_shader, [(vbo, "3f", "pos")], ibo)
    stage_depth = ctx.vertex_array(depth_program, [(vbo, "3f", "pos")], ibo)
    resources = [stage_vao, stage_depth, vbo, ibo]
    matrices = data["views"]
    if proof:
        complete = 0
        for index in range(len(matrices)):
            prefixes = ("", "stage-") if growth else ("",)
            if not all((folder / f"{p}{index:02}.png").is_file() for p in prefixes):
                break
            complete += 1
        if complete < 2:
            raise ValueError("Proof requires two complete camera views")
        matrices = matrices[:complete]
    if growth:
        for unit, name in enumerate(("grownA", "grownB", "grownDepthA", "grownDepthB"), 4):
            stage_shader[name].value = unit
        ribbon_shader = shader_variant("REVEAL_RIBBON")
        ribbon_shader["filmStills"].value = 8
        rb, ri = mesh_buffers(folder, "ribbon-")
        arc = ctx.buffer((folder / "ribbon-lengths.bin").read_bytes())
        surface = ctx.buffer((folder / "ribbon-surfaces.bin").read_bytes())
        film_stills = source_images()
        ribbon_vao = ctx.vertex_array(ribbon_shader, [(rb, "3f", "pos"), (arc, "1f", "arcLength"), (surface, "3f", "sourceUv")], ri)
        ribbon_depth = ctx.vertex_array(depth_program, [(rb, "3f", "pos")], ri)
        stage_views = load_views(folder, "stage-", matrices, [stage_depth])
        full_views = load_views(folder, "", matrices, [stage_depth, ribbon_depth])
        resources += [stage_shader, ribbon_shader, ribbon_vao, ribbon_depth, rb, ri, arc, surface, film_stills,
                      *full_views[0], *full_views[1]]
    else:
        stage_views = load_views(folder, "", matrices, [stage_depth])
    resources += [*stage_views[0], *stage_views[1]]
    proof_frames = {0, 10, 21, 36, 56, 77, 98, 120} if growth else {0, round((len(data["frames"])-1)/(len(data["views"])-1)/2)}
    written = 0
    for local,camera in enumerate(data["frames"]):
        p = local / (len(data["frames"])-1) * (len(data["views"])-1)
        if proof and (local not in proof_frames or p > len(matrices)-1):
            continue
        number=local+data["start"]
        dest=ROOT/"assets"/"frames"/GROUPS[number//225]/f"{number%225:04}.jpg"
        if proof:dest=ROOT/"out"/"project-proof"/shot/f"{local:04}.jpg"
        dest.parent.mkdir(exist_ok=True,parents=True)
        a = min(int(p), len(matrices) - 2)
        b = a + 1
        msaa.use();msaa.clear(0,0,0,1,depth=1)
        bind_views(stage_shader, matrices, a, b, p-a, camera, stage_views)
        if growth:
            fraction = growth_at(local)
            bind_views(stage_shader, matrices, a, b, p-a, camera, full_views, unit=4)
            stage_shader["contactMix"].value = fraction*fraction
        stage_vao.render()
        if growth and fraction > 0:
            bind_views(ribbon_shader, matrices, a, b, p-a, camera, full_views)
            film_stills.use(8)
            ribbon_shader["ribbonHead"].value = -2 + 26*fraction
            lighting = max(0, min(1, (fraction-.55)/.42))
            ribbon_shader["filmLit"].value = lighting*lighting*(3-2*lighting)
            ribbon_vao.render()
        ctx.copy_framebuffer(resolved,msaa)
        image=Image.frombytes("RGB",size,resolved.read(components=3,alignment=1)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        tmp=dest.with_suffix(".tmp.jpg");image.save(tmp,"JPEG",quality=98,subsampling=0);tmp.replace(dest)
        written += 1
    for obj in resources:
        obj.release()
    print(f"{shot}: {written} native-resolution frames",flush=True)

if __name__=="__main__":
    for name in ([a for a in sys.argv[1:] if a!="--proof"] or SCHEDULE):
        if name not in SCHEDULE: raise ValueError(name)
        render_shot(name,"--proof" in sys.argv)
