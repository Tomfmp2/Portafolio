"""Renders the velvet of the Feria world: one curtain panel and one swag of the
valance that tiles sideways, both on a transparent background.

    flatpak run --filesystem=$PWD org.blender.Blender -b -P $PWD/tools/telon/telon.py -- <carpeta de salida> <panel|bambalina>
"""
import math
import sys

import bpy

OUT, PART = sys.argv[sys.argv.index("--") + 1:][:2]
CRIMSON = (0.36, 0.008, 0.022, 1)
SHEEN = (1.0, 0.32, 0.34, 1)
GOLD = (0.83, 0.47, 0.12, 1)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def velvet():
    material = bpy.data.materials.new("terciopelo")
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = CRIMSON
    shader.inputs["Roughness"].default_value = 0.82
    shader.inputs["Specular IOR Level"].default_value = 0.12
    shader.inputs["Sheen Weight"].default_value = 0.75
    shader.inputs["Sheen Roughness"].default_value = 0.34
    shader.inputs["Sheen Tint"].default_value = SHEEN
    return material


def gold():
    material = bpy.data.materials.new("oro")
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = GOLD
    shader.inputs["Metallic"].default_value = 0.75
    shader.inputs["Roughness"].default_value = 0.42
    return material


def sheet(name, columns, rows, point, material):
    """A grid whose vertex (u, v) in 0..1 sits where `point` says."""
    vertices = [point(i / columns, j / rows) for j in range(rows + 1) for i in range(columns + 1)]
    faces = [(j * (columns + 1) + i, j * (columns + 1) + i + 1, (j + 1) * (columns + 1) + i + 1, (j + 1) * (columns + 1) + i)
             for j in range(rows) for i in range(columns)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(material)
    thing = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(thing)
    return thing


def threads(name, points, length, radius, material):
    """The fringe: a hanging thread from every point."""
    vertices, faces = [], []
    for n, (x, y, z) in enumerate(points):
        long = length * (0.94 + 0.06 * math.sin(n * 12.9))
        base = len(vertices)
        for level, (drop, thick) in enumerate([(0, 1), (0.5, 1.15), (1, 0.75)]):
            for side in range(5):
                a = side / 5 * math.tau
                vertices.append((x + math.cos(a) * radius * thick, y - math.sin(a) * radius * thick, z - drop * long))
            if level:
                for side in range(5):
                    a, b = base + (level - 1) * 5 + side, base + (level - 1) * 5 + (side + 1) % 5
                    faces.append((a, b, b + 5, a + 5))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(material)
    scene.collection.objects.link(bpy.data.objects.new(name, mesh))


def area(location, target, size, power, colour):
    light = bpy.data.lights.new("luz", "AREA")
    light.shape, light.size, light.size_y = "RECTANGLE", *size
    light.energy, light.color = power, colour
    thing = bpy.data.objects.new("luz", light)
    thing.location = location
    direction = [t - o for t, o in zip(target, location)]
    from mathutils import Vector
    thing.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(thing)


def camera(x, z, width, pixels):
    lens = bpy.data.cameras.new("camara")
    lens.type = "ORTHO"
    lens.ortho_scale = max(width, width * pixels[1] / pixels[0])
    thing = bpy.data.objects.new("camara", lens)
    thing.location = (x, -20, z)
    thing.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(thing)
    scene.camera = thing
    scene.render.resolution_x, scene.render.resolution_y = pixels


# Velvet hangs in front of the viewer: x to the right, z up, y away from the camera.
if PART == "panel":
    W, H, FOLDS = 4.4, 6.0, 8.5

    def phase(x):
        return x / W * FOLDS * math.tau + 1.1 * math.sin(x * 2.3 + 0.6) + 0.55 * math.sin(x * 5.1)

    def depth(x, v):
        p = phase(x) + 0.25 * math.sin(v * 3.1 + x)
        fold = math.sin(p) + 0.24 * math.sin(2 * p + 0.9) + 0.1 * math.sin(3.3 * p)
        return -(0.10 + 0.13 * v) * fold - 0.02 * math.sin(v * 9 + x * 4) * v

    def curtain(u, v):
        x = u * W
        hem = 0.045 * math.sin(phase(x)) * v
        return (x + 0.03 * v * math.sin(phase(x) + 1.2), depth(x, v), H * (1 - v) + hem)

    sheet("telon", 900, 90, curtain, velvet())
    trim = gold()
    band = lambda u, v: (lambda p: (p[0], p[1] - 0.012, p[2] + 0.02 - v * 0.055))(curtain(u, 1))
    sheet("galon", 900, 2, band, trim)
    threads("fleco", [(p[0], p[1] - 0.008, p[2] - 0.03) for p in (curtain(i / 520, 1) for i in range(521))], 0.2, 0.0052, trim)
    area((1.2, -5, 8.5), (2.2, 0, 3.4), (3, 2), 520, (1, 0.86, 0.72))
    area((6.5, -5, 3.5), (2.2, 0, 3), (1.4, 5), 150, (1, 0.62, 0.45))
    area((2.2, -3.4, -0.8), (2.2, 0, 1.4), (4, 0.5), 90, (1, 0.74, 0.4))
    camera(W / 2, H / 2 - 0.1, W, (1100, 1550))
else:
    W, H = 3.0, 1.75

    def swag(u, v):
        belly = math.sin(math.pi * u) ** 0.72
        drop = 0.42 + 0.92 * belly
        folds = math.sin(v * math.pi * 6.4 + 0.5 * math.sin(math.pi * u)) * (0.045 + 0.075 * belly) * (0.35 + 0.65 * min(1, v * 3))
        gather = 0.03 * math.sin(u * 46) * (1 - belly) * v
        return (u * W, -0.16 * belly * math.sin(math.pi * min(1, v * 1.02)) - folds - gather, H - drop * v ** 0.93)

    def jabot(centre):
        def point(u, v):
            x = (u - 0.5) * (0.30 + 0.36 * v)
            p = u * math.tau * 3.5
            return (centre + x, -0.2 - (0.05 + 0.03 * v) * math.sin(p), H - v * (1.02 - 0.22 * abs(u - 0.5) * 2) + 0.012 * math.sin(p) * v)
        return point

    cloth, trim = velvet(), gold()
    sheet("festón", 260, 120, swag, cloth)
    threads("fleco", [(p[0], p[1] - 0.01, p[2] + 0.004) for p in (swag(i / 330, 1) for i in range(331))], 0.12, 0.0048, trim)
    sheet("galón", 260, 2, lambda u, v: (lambda p: (p[0], p[1] - 0.014, p[2] + 0.028 - v * 0.034))(swag(u, 1)), trim)
    for seam in (0, W):
        fall = jabot(seam)
        sheet("caída", 110, 60, fall, cloth)
        threads("fleco", [(p[0], p[1] - 0.006, p[2]) for p in (fall(i / 84, 1) for i in range(85))], 0.1, 0.0046, trim)
    sheet("barra", 4, 4, lambda u, v: (u * W * 1.2 - 0.3, -0.27, H + 0.02 - v * 0.07), trim)
    area((0.6, -4, 5), (1.5, 0, 0.9), (3, 1.6), 170, (1, 0.86, 0.72))
    area((1.5, -3, -1.6), (1.5, 0, 0.8), (3.4, 0.5), 42, (1, 0.74, 0.4))
    camera(W / 2, H / 2, W, (960, 560))

world = bpy.data.worlds.new("sala")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.24, 0.05, 0.06, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.35
scene.world = world
scene.render.engine = "CYCLES"
scene.cycles.samples = 72
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.view_settings.view_transform = "Standard"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = f"{OUT}/{PART}.png"
bpy.ops.render.render(write_still=True)
