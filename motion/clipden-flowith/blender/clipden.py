"""Build and render ClipDen's original 3D plates without a .blend file."""

import argparse
import json
from math import radians
from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
FILM = json.loads((ROOT / "film.json").read_text(encoding="utf-8"))
SECONDS = FILM["beatsPerShot"] * 60 / FILM["bpm"]


def material(name, color, metal=0, rough=0.4, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = emission
    return mat


def image_material(index):
    path = ROOT / "assets" / f"clip-{index:02}.jpg"
    image = bpy.data.images.load(str(path), check_existing=True)
    mat = bpy.data.materials.new(path.stem)
    mat.use_nodes = True
    tree = mat.node_tree
    surface = tree.nodes.new("ShaderNodeEmission")
    surface.inputs["Strength"].default_value = 0.92
    texture = tree.nodes.new("ShaderNodeTexImage")
    texture.image = image
    tree.links.new(texture.outputs["Color"], surface.inputs["Color"])
    tree.links.new(surface.outputs[0], tree.nodes.get("Material Output").inputs["Surface"])
    return mat


def block(name, location, dimensions, mat, bevel=0.025, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = location
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        edges = obj.modifiers.new("Machined edges", "BEVEL")
        edges.width = bevel
        edges.segments = 3
        normals = obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
        normals.keep_sharp = True
    return obj


def photo(index, width, height, parent):
    mat = image_material(index)
    w, h = width / 2, height / 2
    vertices = [(-w, -0.088, -h), (w, -0.088, -h), (w, -0.088, h), (-w, -0.088, h)]
    mesh = bpy.data.meshes.new("Screen")
    mesh.from_pydata(vertices, [], [(0, 1, 2, 3)])
    screen = bpy.data.objects.new(f"Video {index:02}", mesh)
    bpy.context.collection.objects.link(screen)
    screen.parent = parent
    screen.data.materials.append(mat)
    uv = mesh.uv_layers.new()
    ratio = mat.node_tree.nodes.get("Image Texture").image.size
    crop = (width / height) / (ratio[0] / ratio[1])
    dx, dy = min(1 / crop, 1) / 2, min(crop, 1) / 2
    for loop, coords in zip(uv.data, [(-dx, -dy), (dx, -dy), (dx, dy), (-dx, dy)]):
        loop.uv = (0.5 + coords[0], 0.5 + coords[1])


def card(index, location, width, tilt=0):
    root = bpy.data.objects.new(f"Cartridge {index:02}", None)
    bpy.context.collection.objects.link(root)
    root.location = location
    root.rotation_euler.z = radians(tilt)
    height = width * 0.59
    block("Bezel", (0, 0, 0), (width + 0.15, 0.17, height + 0.23), alloy, 0.048, root)
    block("Lower grip", (0, -0.086, -height / 2 - 0.06), (width * 0.94, 0.016, 0.08), black, 0.014, root)
    block("Status lamp", (width * 0.43, -0.098, -height / 2 - 0.06), (0.078, 0.01, 0.016), aqua, 0.005, root)
    photo(index, width, height, root)
    return root


def area(name, location, target, power, color, size, height):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = power
    data.color = color
    data.shape = "RECTANGLE"
    data.size, data.size_y = size, height
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def stage():
    block("Floor", (0, 2, -0.18), (80, 80, 0.32), black, 0)
    block("Rear wall", (0, 7.0, 4.5), (60, 0.55, 9.3), black, 0.08)
    for x in range(-15, 17, 2):
        block("Wall seam", (x, 6.65, 3.5), (0.032, 0.13, 7), alloy, 0.008)
    for side in (-1, 1):
        block("Recessed light", (side * 6.1, 5.35, 2.85), (0.035, 0.08, 5.5), aqua, 0.01)
    area("Overhead softbox", (0, -1.0, 7), (0, 0, 0), 860, (0.77, 0.9, 1), 8, 3)
    area("Teal rim", (-5, 2, 4.5), (0, 0, 1.2), 760, (0.27, 0.83, 1), 5, 2)
    area("Warm bounce", (4, -2.5, 3), (1, 0, 1.4), 285, (1, 0.65, 0.38), 3, 2)


def rails(x, y, width):
    for offset in (-0.75, 0.75):
        block("Guide rail", (x, y + offset, 0.14), (width, 0.12, 0.16), alloy, 0.023)
        block("Guide light", (x, y + offset, 0.224), (width - 0.15, 0.014, 0.009), aqua, 0.003)


def archive():
    for row, layout in enumerate(((2, 3, 5, 1), (4, 8, 6, 7))):
        for column, index in enumerate(layout):
            start = 0.30 + column * 1.66
            tile = card(index, (start, row * 0.42, 0.93 + row * 1.18), 1.50, -7)
            if index == 8:
                tile.location.y -= 0.23
    for z in (0.31, 1.47, 2.73):
        block("Archive shelf", (2.79, 0.73, z), (6.78, 0.96, 0.12), alloy, 0.032)
        block("Shelf light", (2.79, 0.235, z), (6.70, 0.02, 0.015), aqua, 0.005)
    rails(2.6, 0.25, 7.2)

    def move(t):
        camera_at((-2.15 + 2.05 * t, -7.7 + 1.55 * t, 3.58 - 0.77 * t),
                  (0.38 + 0.35 * t, 0.50, 1.62), 38 + 2 * t)

    return move


def scan():
    tile = card(8, (-1.84, 0.1, 1.92), 3.38, -3)
    block("Scanner plinth", (-1.8, 0.42, 0.25), (3.9, 2.14, 0.5), alloy, 0.085)
    for x in (-3.72, 0.02):
        block("Scanner upright", (x, 0.29, 1.35), (0.118, 0.26, 2.64), alloy, 0.024)
        block("Scanner channel", (x, 0.142, 1.35), (0.018, 0.021, 2.55), aqua, 0.005)
    head = block("Read head", (-1.85, -0.19, 1.14), (3.56, 0.055, 0.028), aqua, 0.009)
    rails(-1.85, 0.58, 5.5)

    def move(t):
        sweep = smooth((t - 0.10) / 0.43)
        head.location.z = 0.90 + 2.07 * sweep
        tile.location.y = 0.1 - 0.08 * smooth(t / 0.6)
        camera_at((0.08 - 0.20 * t, -7.3 + 0.58 * t, 3.20 - 0.37 * t),
                  (-0.08 - 0.28 * t, 0.12, 1.72), 39 + 1.3 * t)

    return move


def search():
    for i, index in enumerate((3, 2, 6, 5, 1, 4)):
        card(index, (-5.2 + i * 0.72, 0.7 + i * 0.56, 1.38 + (i % 2) * 0.34), 2.06, 18)
    rails(-3.0, 1.0, 12)

    def move(t):
        camera_at((-2.0 + 0.86 * t, -8.2 + 0.85 * t, 4.2 - t),
                  (0.23 + 0.24 * t, 0.6, 1.63), 42)

    return move


def edit():
    for i in range(7):
        x = -4.8 + i * 1.6
        block("Workbench track", (x, 1.85, 0.34), (0.14, 7.2, 0.35), alloy, 0.025)
        if i % 2 == 0:
            block("Track light", (x, 1.85, 0.523), (0.020, 7.16, 0.012), aqua, 0.006)
    block("Desk", (0, 2.1, 0.17), (13.4, 8.3, 0.32), black, 0.055)

    def move(t):
        camera_at((3.2 - t * 1.78, -8.6 + t * 0.6, 5.8 - 0.9 * t),
                  (0.1, 0.65, 0.7), 33)

    return move


def brand():
    block("Archive dock", (2.05, 0, 0.65), (3.65, 2.4, 1.06), alloy, 0.13)
    block("Dock front", (2.05, -1.22, 0.70), (3.31, 0.11, 0.77), black, 0.08)
    block("Status line", (2.05, -1.29, 0.47), (2.91, 0.012, 0.026), aqua, 0.008)
    for i, index in enumerate((4, 6, 8)):
        card(index, (2.08 + i * 0.055, 0.60 - i * 0.41, 2.12 - i * 0.15), 2.92, -9)
    rails(2.00, 0.7, 5.2)

    def move(t):
        camera_at((-0.25 + 1.48 * t, -8.40 + 1.04 * t, 4.1 - 0.41 * t),
                  (0.28 + 0.23 * t, 0, 1.56), 39)

    return move


def smooth(value):
    value = min(1.0, max(0.0, value))
    return value * value * (3 - 2 * value)


def camera_at(position, target, focal_length):
    camera.location = position
    camera.rotation_euler = (Vector(target) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = focal_length


def configure(args):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    if args.device != "CPU":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for device_type in (("OPTIX", "CUDA") if args.device == "AUTO" else (args.device,)):
            try:
                prefs.compute_device_type = device_type
                prefs.refresh_devices()
            except (RuntimeError, TypeError):
                continue
            devices = [device for device in prefs.devices if device.type == device_type]
            if devices:
                for device in prefs.devices:
                    device.use = device.type == device_type
                scene.cycles.device = "GPU"
                print(f"Plate device: {devices[0].name}, {device_type}", flush=True)
                break
        else:
            if args.device != "AUTO":
                raise RuntimeError(f"Cycles device unavailable: {args.device}")
    scene.cycles.samples = args.samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPTIX" if scene.cycles.device == "GPU" and device_type == "OPTIX" else "OPENIMAGEDENOISE"
    scene.cycles.denoising_use_gpu = scene.cycles.denoiser == "OPTIX"
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 2
    scene.render.use_persistent_data = True
    scene.render.resolution_x, scene.render.resolution_y = map(int, args.size.split("x"))
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 96
    scene.render.fps = 30
    scene.view_settings.view_transform = "AgX"
    scene.world.use_nodes = True
    world = scene.world.node_tree.nodes.get("Background")
    world.inputs["Color"].default_value = (0.16, 0.23, 0.39, 1)
    world.inputs["Strength"].default_value = 0.20
    return scene


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("shot", choices=FILM["shots"])
    parser.add_argument("out", type=Path)
    parser.add_argument("--fps", type=int, default=60)
    parser.add_argument("--size", default="960x540")
    parser.add_argument("--samples", type=int, default=6)
    parser.add_argument("--device", choices=("AUTO", "CPU", "CUDA", "OPTIX"), default="AUTO")
    parser.add_argument("--frames", type=int, nargs="+")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = configure(args)
    alloy = material("Blue anodized aluminum", (0.075, 0.124, 0.155), 0.67, 0.28)
    black = material("Graphite", (0.016, 0.024, 0.035), 0.38, 0.32)
    aqua = material("Blue status light", (0.035, 0.56, 0.76), 0.25, 0.25, 2.2)
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera
    stage()
    move = globals()[args.shot]()
    count = round(SECONDS * args.fps)
    args.out.mkdir(parents=True, exist_ok=True)
    for index in args.frames or range(count):
        if not 0 <= index < count:
            raise ValueError(f"Plate frame {index} outside 0–{count - 1}")
        output = args.out / f"{index:04}.jpg"
        if output.is_file():
            continue
        frame = 1 + index * scene.render.fps / args.fps
        scene.frame_set(int(frame), subframe=frame % 1)
        move(index / count)
        temporary = output.with_suffix(".tmp.jpg")
        scene.render.filepath = str(temporary.resolve())
        bpy.ops.render.render(write_still=True)
        temporary.replace(output)
