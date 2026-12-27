"""Turns the baked light (EXR) into the site's textures: denoise, expose, encode as sRGB PNG.

blender -b -P develop.py -- <work folder>
"""
import bpy, os, sys
import numpy as np

WORK = sys.argv[sys.argv.index("--") + 1]
EXPOSURE = {"dia": .92, "noche": 1.5}


def denoise(path):
    """Runs the image through the compositor's Denoise node (Intel OIDN) and returns its linear pixels."""
    src = bpy.data.images.load(path); src.colorspace_settings.name = "Non-Color"
    size = src.size[0]
    s = bpy.data.scenes.new("denoise"); s.render.resolution_x = s.render.resolution_y = size; s.render.resolution_percentage = 100
    tree = bpy.data.node_groups.new("denoise", "CompositorNodeTree"); s.compositing_node_group = tree
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    image, clean, out = tree.nodes.new("CompositorNodeImage"), tree.nodes.new("CompositorNodeDenoise"), tree.nodes.new("NodeGroupOutput")
    image.image = src
    tree.links.new(image.outputs["Image"], clean.inputs["Image"]); tree.links.new(clean.outputs[0], out.inputs[0])
    s.view_settings.view_transform = "Raw"; s.render.image_settings.file_format = "OPEN_EXR"; s.render.image_settings.color_depth = "32"
    s.render.filepath = path.replace(".exr", ".clean.exr")
    camera = bpy.data.objects.new("c", bpy.data.cameras.new("c")); s.collection.objects.link(camera); s.camera = camera
    bpy.ops.render.render(write_still=True, scene=s.name)
    result = bpy.data.images.load(s.render.filepath); result.colorspace_settings.name = "Non-Color"
    px = np.empty(size * size * 4, dtype=np.float32); result.pixels.foreach_get(px)
    os.remove(s.render.filepath)
    return px.reshape(size, size, 4)[..., :3]


def shoulder(c, start=.76):
    """Leaves colours alone up to `start` and rolls the rest off below white, keeping the hue (as Khronos PBR Neutral does)."""
    peak = c.max(axis=-1, keepdims=True)
    d = 1 - start
    rolled = 1 - d * d / (peak + d - start)
    k = np.where(peak > start, rolled / np.maximum(peak, 1e-6), 1)
    out = c * k
    fade = 1 - 1 / (.15 * np.maximum(peak - rolled, 0) + 1)
    return np.where(peak > start, out * (1 - fade) + rolled * fade, out)


def save(name, rgb):
    size = rgb.shape[0]
    srgb = np.where(rgb <= .0031308, rgb * 12.92, 1.055 * np.maximum(rgb, 1e-8) ** (1 / 2.4) - .055)
    img = bpy.data.images.new(name, size, size); img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.dstack([np.clip(srgb, 0, 1), np.ones((size, size))]).astype(np.float32).ravel())
    img.filepath_raw = f"{WORK}/bake/{name}.png"; img.file_format = "PNG"; img.save()


for when, exposure in EXPOSURE.items():
    for part in ("equipo", "mesa", "suelo"):
        rgb = denoise(f"{WORK}/bake/{part}-{when}.exr")
        if part == "suelo" and when == "dia":
            # How much light the objects take from the floor: the site multiplies the page by it.
            n = rgb.shape[0]; edge = np.concatenate([rgb[:n // 24].reshape(-1, 3), rgb[-n // 24:].reshape(-1, 3)])
            far = np.median(edge, axis=0); print("DATOS suelo lejos", far.round(3))
            rgb = np.clip(rgb / far, 0, 1)
        else:
            print("DATOS", part, when, "p50", np.percentile(rgb.max(-1), 50).round(3), "p95", np.percentile(rgb.max(-1), 95).round(3)); rgb = shoulder(rgb * exposure)
        save(f"{part}-{when}", rgb)
