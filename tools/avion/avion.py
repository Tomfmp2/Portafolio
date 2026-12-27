"""Models and renders the toy flight of the Vuelo world, always seen from straight above:

    avion     the plane with the roof taken off, nose up
    sillas    a strip of seats: empty, the visitor's, and six passengers
    nubes     four clouds in a row
    pared     the inside wall of the cabin with a window that is a real hole

    flatpak run --filesystem=$PWD --filesystem=<salida> org.blender.Blender -b -P $PWD/tools/avion/avion.py -- <salida> <parte> [muestras] [escala]

One unit is one row of seats. Row 1 is at y = 4.5 and row 10 at y = -4.5.
"""
import math
import random
import sys

import bpy
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:]
OUT, PART = ARGS[:2]
SAMPLES = int(ARGS[2]) if len(ARGS) > 2 else 64
SCALE = float(ARGS[3]) if len(ARGS) > 3 else 1

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def rgb(code):
    """An sRGB hex code as the linear colour that Blender expects."""
    parts = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts), 1)


PAINT = {}


def paint(code, rough=0.42, coat=0.0, metal=0.0, soft=0.0):
    key = (code, rough, coat, metal, soft)
    if key not in PAINT:
        material = bpy.data.materials.new(code)
        material.use_nodes = True
        shader = material.node_tree.nodes["Principled BSDF"]
        shader.inputs["Base Color"].default_value = rgb(code)
        shader.inputs["Roughness"].default_value = rough
        shader.inputs["Metallic"].default_value = metal
        shader.inputs["Coat Weight"].default_value = coat
        shader.inputs["Coat Roughness"].default_value = 0.12
        if soft:
            shader.inputs["Subsurface Weight"].default_value = soft
            shader.inputs["Subsurface Radius"].default_value = (0.5, 0.6, 0.8)
            shader.inputs["Subsurface Scale"].default_value = 0.35
        PAINT[key] = material
    return PAINT[key]


def add(name, vertices, faces, material, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in vertices], [], faces)
    mesh.validate()
    mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
    mesh.materials.append(material)
    thing = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(thing)
    return thing


def loft(name, rings, material, caps=True):
    """A skin over closed rings that all have the same number of points."""
    n = len(rings[0])
    vertices = [p for ring in rings for p in ring]
    faces = [(r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i)
             for r in range(len(rings) - 1) for i in range(n)]
    if caps:
        faces += [tuple(reversed(range(n))), tuple((len(rings) - 1) * n + i for i in range(n))]
    thing = add(name, vertices, faces, material)
    bpy.context.view_layer.objects.active = thing
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return thing


def box(size, at, radius, material, tilt=(0, 0, 0)):
    x, y, z = (s / 2 for s in size)
    corners = [(i, j, k) for k in (-z, z) for j in (-y, y) for i in (-x, x)]
    thing = add("caja", corners, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], material)
    bevel = thing.modifiers.new("canto", "BEVEL")
    bevel.width, bevel.segments, bevel.limit_method = min(radius, min(size) * 0.49), 5, "NONE"
    thing.location, thing.rotation_euler = at, tilt
    return thing


def ball(at, radius, material, squash=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=radius, location=at)
    thing = bpy.context.object
    thing.scale = squash
    thing.data.polygons.foreach_set("use_smooth", [True] * len(thing.data.polygons))
    thing.data.materials.append(material)
    return thing


def limb(a, b, radius, material, end=None):
    """A capsule from one point to another."""
    a, b = Vector(a), Vector(b)
    axis = (b - a).normalized()
    side = axis.cross(Vector((0.3, 0.2, 1))).normalized()
    up = axis.cross(side)
    end = end or radius
    rings = []
    for centre, r, sign in ((a, radius, -1), (b, end, 1)):
        turns = range(6) if sign < 0 else range(5, -1, -1)
        for t in turns:
            angle = t / 5 * math.pi / 2
            rings.append([centre + axis * sign * r * math.cos(angle) + (side * math.cos(k) + up * math.sin(k)) * max(r * math.sin(angle), 1e-4)
                          for k in (i / 20 * math.tau for i in range(20))])
    return loft("miembro", rings, material, caps=False)


# ---------------------------------------------------------------- plane

WIDEST, NOSE, TAIL = 3.45, 11.2, -13.0
CABIN_FRONT, CABIN_BACK = 6.6, -6.0


def girth(y):
    if y > CABIN_FRONT:
        return WIDEST * max(0.0, 1 - ((y - CABIN_FRONT) / (NOSE - CABIN_FRONT)) ** 2.15) ** 0.6
    if y < CABIN_BACK:
        t = (CABIN_BACK - y) / (CABIN_BACK - TAIL)
        return WIDEST * (1 - 0.9 * t ** 1.75)
    return WIDEST


def hull(y, angle, out=0.0):
    r = girth(y) + out
    lift = 1.3 * max(0, (CABIN_BACK - y) / 7) ** 2 - 0.35 * max(0, (y - CABIN_FRONT) / 4.6) ** 2
    return (r * math.sin(angle), y, r * math.cos(angle) * 0.92 + lift)


def tube(name, stations, bend, material, points=160, caps=True):
    """A length of fuselage. `bend` curves its cross cut, so the bands of paint sweep back."""
    def ring(y, share):
        return [hull(y + bend * share * (1 - math.cos(a)) / 2, a) for a in (i / points * math.tau for i in range(points))]
    return loft(name, [ring(y, share) for y, share in stations], material, caps)


def rounded(half_x, front, back, radius, z, points=14):
    ring = []
    for cx, cy, start in ((half_x - radius, front - radius, 0), (-half_x + radius, front - radius, 1), (-half_x + radius, back + radius, 2), (half_x - radius, back + radius, 3)):
        for i in range(points + 1):
            a = (start + i / points) * math.pi / 2
            ring.append((cx + radius * math.cos(a), cy + radius * math.sin(a), z))
    return ring


def foil(t, a=0.0, b=1.0, points=26):
    """Outline of a symmetrical wing section between two fractions of the chord."""
    def half(x):
        return 5 * t * (0.2969 * math.sqrt(x) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
    xs = [a + (b - a) * (0.5 - 0.5 * math.cos(i / points * math.pi)) for i in range(points + 1)]
    return [(x, half(x) + 0.004) for x in xs] + [(x, -half(x) - 0.004) for x in reversed(xs)]


def blade(sections, a, b, material):
    """A piece of wing over (x, leading edge y, trailing edge y, z, thickness) sections."""
    return loft("ala", [[(x, lead + (trail - lead) * c, z + h * abs(lead - trail)) for c, h in foil(t, a, b)]
                        for x, lead, trail, z, t in sections], material)


def between(sections, x):
    for left, right in zip(sections, sections[1:]):
        if abs(left[0]) <= abs(x) <= abs(right[0]):
            k = (abs(x) - abs(left[0])) / (abs(right[0]) - abs(left[0]))
            return tuple(p + (q - p) * k for p, q in zip(left, right))
    raise ValueError(x)


def plane():
    white = paint("#f7f8f6", 0.32, 0.5)
    wing = paint("#dde6ec", 0.36, 0.35)
    orange = paint("#ff5a1f", 0.32, 0.6)
    yellow = paint("#ffcf1f", 0.34, 0.5)
    steel = paint("#c9d2d8", 0.22, 0, 0.9)
    glass = paint("#14202e", 0.06, 1)
    seam = paint("#8fa0ab", 0.6)

    # Body: the white part is a closed solid, because the cabin is carved out of it.
    steps = lambda a, b, n: [a + (b - a) * i / n for i in range(n + 1)]
    nose = [NOSE - 4.6 * (1 - math.cos(i / 46 * math.pi / 2)) for i in range(47)]
    nose[0] -= 0.004
    body = tube("casco", [(y, 0) for y in nose] + [(y, 0) for y in steps(6.4, -6, 30)] + [(y, k / 12) for k, y in enumerate(steps(-6.1, -7.6, 12))], -1.1, white)
    tube("banda", [(-7.6, 1), (-7.85, 1), (-8.1, 1)], -1.1, yellow, caps=False)
    tube("cola", [(y, 1 - max(0, k - 8) / 22) for k, y in enumerate(steps(-8.1, -12.95, 30))], -1.1, orange)

    carve = loft("cabina", [rounded(2.94, 6.02, -5.62, 0.85, -0.5), rounded(3.1, 6.18, -5.78, 0.95, 1.6), rounded(3.1, 6.18, -5.78, 0.95, 6)], paint("#e9edee", 0.6))
    cut = body.modifiers.new("cabina", "BOOLEAN")
    cut.object, cut.operation, cut.solver, cut.material_mode = carve, "DIFFERENCE", "EXACT", "TRANSFER"
    carve.hide_render = True

    # Cabin: carpet, the lit strips of the aisle, the galley and the two rear walls.
    box((5.86, 11.6, 0.04), (0, 0.2, -0.47), 0.01, paint("#3a4d70", 0.95))
    box((0.8, 11.6, 0.05), (0, 0.2, -0.46), 0.01, paint("#50668f", 0.95))
    lamp = paint("#ffe27a", 0.5)
    for x in (-0.42, 0.42):
        for i in range(24):
            box((0.035, 0.26, 0.05), (x, 5.6 - i * 0.48, -0.445), 0.01, lamp)
    for side in (-1, 1):
        box((2.3, 0.62, 1.5), (side * 1.68, 5.62, 0.2), 0.1, paint("#f3f1ea", 0.5))
        for i in range(3):
            box((0.62, 0.42, 0.06), (side * (0.94 + i * 0.74), 5.62, 0.98), 0.05, paint("#cfd6d8", 0.35, 0, 0.3))
        box((2.3, 0.16, 1.5), (side * 1.68, -5.42, 0.2), 0.05, paint("#f3f1ea", 0.5))

    # Windscreen: six panes laid on the skin of the nose.
    def pane(a0, a1, y0, y1, slant):
        def point(u, v):
            # A superellipse turns the square patch into a pane with round corners.
            p, q = u * 2 - 1, v * 2 - 1
            p, q = p * math.sqrt(1 - 0.18 * q * q), q * math.sqrt(1 - 0.18 * p * p)
            angle = a0 + (a1 - a0) * (p + 1) / 2
            return hull(y0 + (y1 - y0) * (q + 1) / 2 - slant * angle * angle, angle, 0.02)
        n = 18
        add("vidrio", [point(i / n, j / n) for j in range(n + 1) for i in range(n + 1)],
            [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)], glass)
    for side in (-1, 1):
        pane(side * 0.035, side * 0.44, 8.55, 9.45, 0.75)
        pane(side * 0.50, side * 0.88, 8.55, 9.42, 0.75)
        pane(side * 0.94, side * 1.24, 8.6, 9.3, 0.75)

    # Wings: a fixed part and, behind a real gap, the flaps.
    for side in (-1, 1):
        spans = [(side * 2.6, 3.95, -2.95, -1.55, 0.115), (side * 5.6, 1.95, -2.75, -1.25, 0.105), (side * 9.35, -0.75, -3.55, -0.85, 0.095)]
        dense = [between(spans, side * x) for x in steps(2.6, 9.35, 27)]
        blade(dense, 0, 0.74, wing)
        for a, b in ((3.5, 5.55), (5.65, 7.55), (7.65, 9.25)):
            blade([between(spans, side * a), between(spans, side * (a + b) / 2), between(spans, side * b)], 0.76, 1, wing)
        tip = [spans[-1], (side * 9.8, -1.1, -3.6, -0.8, 0.09), (side * 10.12, -1.55, -3.66, -0.62, 0.08), (side * 10.3, -2.0, -3.72, -0.2, 0.07), (side * 10.36, -2.5, -3.8, 0.5, 0.06)]
        blade(tip, 0, 1, orange)
        for i in range(4):
            x, lead, trail, z, t = between(spans, side * (4.1 + i * 0.95))
            box((0.8, 0.62, 0.02), (x, lead + (trail - lead) * 0.6, z + t * 0.40 * (lead - trail) + 0.006), 0.005, seam, (0.10, side * -0.08, side * -0.18))
            box((0.76, 0.58, 0.024), (x, lead + (trail - lead) * 0.6, z + t * 0.40 * (lead - trail) + 0.012), 0.005, wing, (0.10, side * -0.08, side * -0.18))

        # Engine
        def cowl(profile, material, name="motor"):
            return loft(name, [[(side * 5.55 + r * math.sin(a), y, -2.0 + r * math.cos(a)) for a in (i / 72 * math.tau for i in range(72))] for y, r in profile], material)
        cowl([(4.42, 0.70), (4.50, 0.76), (4.52, 0.83), (4.46, 0.88), (4.3, 0.92)], steel)
        cowl([(4.3, 0.925), (3.9, 0.98), (3.3, 1.0), (3.05, 1.0)], orange)
        cowl([(3.05, 1.0), (2.85, 1.0)], yellow)
        cowl([(2.85, 1.0), (2.2, 0.97), (1.4, 0.86), (0.7, 0.72)], orange)

        # Tailplane
        rear = [(side * 0.3, -9.2, -11.9, 1.0, 0.11), (side * 4.1, -10.95, -12.5, 1.35, 0.095)]
        blade([between(rear, side * x) for x in steps(0.3, 4.1, 12)], 0, 0.7, wing)
        blade([between(rear, side * 0.9), between(rear, side * 4.0)], 0.73, 1, wing)
        blade([rear[-1], (side * 4.45, -11.3, -12.55, 1.42, 0.08), (side * 4.62, -11.8, -12.6, 1.5, 0.06)], 0, 1, orange)

    # Fin: the same section, standing up.
    fin = lambda a, b, material: loft("deriva", [[(h * chord, y0 - c * chord, z) for c, h in foil(0.11, a, b)] for z, y0, chord in ((1.6, -8.4, 4.0), (3.4, -9.7, 3.1), (5.6, -11.2, 2.1), (5.9, -11.6, 1.6))], material)
    fin(0, 0.72, white)
    fin(0.75, 1, yellow)
    ball((0, -7.0, 3.05), 0.12, paint("#d0211c", 0.2, 1), (1, 1.5, 1))


# ---------------------------------------------------------------- seats and people

def seat(x, cloth, rest):
    box((0.64, 0.56, 0.24), (x, 0.08, 0.40), 0.11, cloth)
    box((0.68, 0.2, 0.82), (x, -0.30, 0.76), 0.095, cloth, (0.2, 0, 0))
    box((0.46, 0.17, 0.24), (x, -0.40, 1.16), 0.08, rest, (0.2, 0, 0))
    for side in (-1, 1):
        box((0.085, 0.52, 0.07), (x + side * 0.385, 0.0, 0.70), 0.035, paint("#5b6b7d", 0.5))
        box((0.06, 0.08, 0.7), (x + side * 0.385, -0.12, 0.36), 0.02, paint("#46566a", 0.5))


def person(x, skin, hair, shirt, trousers, extra):
    skin, shirt, trousers = paint(skin, 0.55), paint(shirt, 0.8), paint(trousers, 0.85)
    mane = paint(hair, 0.6) if hair else None
    ball((x, -0.10, 0.80), 0.24, shirt, (1.1, 0.75, 1.15))
    limb((x - 0.2, -0.12, 0.98), (x + 0.2, -0.12, 0.98), 0.135, shirt)
    for side in (-1, 1):
        limb((x + side * 0.13, 0.05, 0.62), (x + side * 0.15, 0.46, 0.62), 0.115, trousers, 0.095)
        limb((x + side * 0.15, 0.46, 0.60), (x + side * 0.15, 0.52, 0.1), 0.09, trousers, 0.07)
        ball((x + side * 0.15, 0.60, 0.06), 0.085, paint("#f4f4f2", 0.5), (0.9, 1.5, 0.8))
        limb((x + side * 0.3, -0.1, 0.96), (x + side * 0.35, 0.14, 0.78), 0.078, shirt, 0.068)
        limb((x + side * 0.35, 0.14, 0.78), (x + side * 0.19, 0.33, 0.80), 0.055, skin, 0.05)
        ball((x + side * 0.17, 0.35, 0.80), 0.068, skin)
    ball((x, -0.09, 1.30), 0.195, skin, (0.95, 1, 1.05))
    ball((x, 0.105, 1.28), 0.036, skin)
    for side in (-1, 1):
        ball((x + side * 0.19, -0.08, 1.28), 0.042, skin)
    if mane:
        ball((x, -0.125, 1.335), 0.208, mane, (1.0, 0.98, 1.0))
    extra(x, skin, mane, shirt)


def long_hair(x, skin, mane, shirt):
    for i in range(9):
        a = math.pi * (1.06 + 0.88 * i / 8)
        limb((x + 0.15 * math.cos(a), -0.12 + 0.13 * math.sin(a), 1.36), (x + 0.23 * math.cos(a), -0.13 + 0.19 * math.sin(a), 1.02), 0.075, mane, 0.05)
    box((0.40, 0.27, 0.025), (x, 0.40, 0.84), 0.012, paint("#fffdf4", 0.7), (0.25, 0, 0))
    box((0.012, 0.27, 0.03), (x, 0.40, 0.85), 0.004, paint("#c4bda6", 0.7), (0.25, 0, 0))


def laptop(x, skin, mane, shirt):
    box((0.44, 0.28, 0.03), (x, 0.38, 0.86), 0.014, paint("#aab4bd", 0.3, 0, 0.7))
    box((0.36, 0.15, 0.034), (x, 0.355, 0.863), 0.008, paint("#39434e", 0.6))
    box((0.44, 0.3, 0.025), (x, 0.60, 0.96), 0.012, paint("#aab4bd", 0.3, 0, 0.7), (1.05, 0, 0))
    box((0.39, 0.25, 0.012), (x, 0.587, 0.966), 0.004, paint("#7fe3ff", 0.4), (1.05, 0, 0))


def straw_hat(x, skin, mane, shirt):
    straw, band = paint("#e9c477", 0.85), paint("#b3121f", 0.7)
    ball((x, -0.09, 1.44), 0.36, straw, (1, 1, 0.09))
    ball((x, -0.09, 1.46), 0.215, band, (1, 1, 0.42))
    ball((x, -0.09, 1.50), 0.205, straw, (1, 1, 0.62))


def headphones(x, skin, mane, shirt):
    shell = paint("#1f2937", 0.35, 0.6)
    for side in (-1, 1):
        ball((x + side * 0.215, -0.09, 1.30), 0.085, shell, (0.6, 1, 1))
    arch = [(x + 0.225 * math.cos(a), -0.09, 1.33 + 0.235 * math.sin(a)) for a in (math.pi * i / 10 for i in range(11))]
    for a, b in zip(arch, arch[1:]):
        limb(a, b, 0.03, shell)
    box((0.13, 0.24, 0.02), (x + 0.06, 0.38, 0.88), 0.02, paint("#10151c", 0.15, 1), (0.3, 0, 0.2))


def bun(x, skin, mane, shirt):
    ball((x, -0.27, 1.43), 0.105, mane)
    pillow = paint("#2fb8a6", 0.9)
    ring = [(x + 0.2 * math.cos(a), -0.09 + 0.2 * math.sin(a), 1.11) for a in (math.pi * (0.72 + 1.56 * i / 14) for i in range(15))]
    for a, b in zip(ring, ring[1:]):
        limb(a, b, 0.085, pillow)


def newspaper(x, skin, mane, shirt):
    white_hair = paint("#e8e8e6", 0.8)
    for i in range(12):
        a = math.pi * (0.98 + 1.04 * i / 11)
        ball((x + 0.175 * math.cos(a), -0.10 + 0.16 * math.sin(a), 1.28), 0.062, white_hair)
    for side in (-1, 1):
        box((0.27, 0.36, 0.014), (x + side * 0.135, 0.43, 0.92), 0.005, paint("#f1efe6", 0.9), (0.2, side * 0.12, 0))
        for k in range(4):
            box((0.19, 0.022, 0.016), (x + side * 0.135, 0.53 - k * 0.065, 0.94 - k * 0.013), 0.002, paint("#8d8b84", 0.9), (0.2, side * 0.12, 0))


def visitor(x, skin, mane, shirt):
    # A cap turned backwards; the paper plane is what the visitor came with.
    cap = paint("#141414", 0.6)
    ball((x, -0.10, 1.37), 0.212, cap, (1, 1, 0.88))
    ball((x, -0.30, 1.37), 0.15, cap, (0.95, 0.8, 0.12))
    sheet = paint("#ffffff", 0.7)
    add("papel", [(x, 0.66, 0.96), (x - 0.17, 0.30, 0.98), (x - 0.03, 0.30, 0.94), (x, 0.31, 0.86), (x + 0.03, 0.30, 0.94), (x + 0.17, 0.30, 0.98)],
        [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)], sheet, smooth=False)


CELL = (1.16, 1.36)


def seats():
    free = (paint("#ffcf1f", 0.55), paint("#fff3c4", 0.8))
    mine = (paint("#ff5a1f", 0.55), paint("#ffd9c7", 0.8))
    taken = (paint("#5f7fa8", 0.7), paint("#cfdcec", 0.8))
    crew = [
        ("#f0c09a", "#5b3216", "#e2447f", "#2b3f63", long_hair),
        ("#8a5535", "#17110d", "#f4f4f2", "#3c4654", laptop),
        ("#d99e72", None, "#2aa869", "#d9c9a5", straw_hat),
        ("#f3c9a8", "#c98a2d", "#7a4ddb", "#27313f", headphones),
        ("#6d4128", "#120d0b", "#ff8a3c", "#39577f", bun),
        ("#efc4a2", None, "#2f7fd1", "#6b5b4b", newspaper),
    ]
    looks = [(free, None), (mine, ("#d9a47c", "#23170f", "#ffcf1f", "#27313f", visitor)), *((taken, look) for look in crew)]
    floor = add("piso", [(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [(0, 1, 2, 3)], paint("#ffffff"))
    floor.is_shadow_catcher = True
    casts = []
    for cloths, look in looks:
        known = set(scene.objects)
        seat(0, *cloths)
        if look:
            person(0, *look)
        casts.append(set(scene.objects) - known)
    return casts


# ---------------------------------------------------------------- clouds

def cloud(cx, seed, length, width, puffs):
    chance = random.Random(seed)
    blobs = []
    for i in range(puffs):
        # A few big domes in the middle and many small ones around them.
        a, k = chance.uniform(0, math.tau), (i / puffs) ** 0.55
        x, y = math.cos(a) * k * length, math.sin(a) * k * width
        r = (0.62 - 0.36 * k) * chance.uniform(0.85, 1.2)
        blobs.append(ball((cx + x, y, (1 - k) * 0.55 + chance.uniform(-0.04, 0.12)), r, paint("#ffffff"), (1, 1, 0.9)))
    bpy.ops.object.select_all(action="DESELECT")
    for blob in blobs:
        blob.select_set(True)
    bpy.context.view_layer.objects.active = blobs[0]
    bpy.ops.object.join()
    thing = bpy.context.object
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    remesh = thing.modifiers.new("fundir", "REMESH")
    remesh.mode, remesh.voxel_size, remesh.use_smooth_shade = "VOXEL", 0.045, True
    smooth = thing.modifiers.new("alisar", "SMOOTH")
    smooth.factor, smooth.iterations = 0.6, 4
    fluff = bpy.data.textures.new("vello", "CLOUDS")
    fluff.noise_scale, fluff.noise_depth = 0.24, 2
    push = thing.modifiers.new("vello", "DISPLACE")
    push.texture, push.strength, push.mid_level = fluff, 0.055, 0.5
    thing.data.materials.clear()
    thing.data.materials.append(paint("#ffffff", 1, 0, 0, 0.55))


def clouds():
    cloud(0, 4, 1.75, 0.9, 46)
    cloud(5, 11, 1.5, 1.05, 42)
    cloud(10, 23, 1.85, 0.7, 40)
    cloud(15, 37, 1.15, 0.85, 30)


# ---------------------------------------------------------------- wall

def wall():
    """Three windows; the one in the middle is where the visitor goes through."""
    plastic, trim, blind = paint("#ece9e2", 0.55, 0.1), paint("#faf9f5", 0.4, 0.3), paint("#dcd8ce", 0.6)

    def oval(half_x, half_y, z, k=2.9, n=96):
        ring = []
        for i in range(n):
            a = i / n * math.tau
            c, s = math.cos(a), math.sin(a)
            ring.append((math.copysign(abs(c) ** (2 / k), c) * half_x, math.copysign(abs(s) ** (2 / k), s) * half_y, z))
        return ring

    shift = lambda ring, x: [(p[0] + x, p[1], p[2]) for p in ring]
    panel = add("pared", [(x, y, z) for z in (-0.5, 0) for y in (-4.5, 4.5) for x in (-8, 8)],
                [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], plastic, smooth=False)
    for x in (-3.6, 0, 3.6):
        hole = loft("hueco", [shift(oval(1.02, 1.5, -2), x), shift(oval(1.02, 1.5, 2), x)], plastic)
        cut = panel.modifiers.new("hueco", "BOOLEAN")
        cut.object, cut.operation, cut.solver = hole, "DIFFERENCE", "EXACT"
        hole.hide_render = True
        # The deep bezel falls from the wall to the pane.
        profile = [(0.0, 0.0, 1.24), (0.05, 0.1, 1.20), (0.02, 0.15, 1.12), (-0.10, 0.13, 1.03), (-0.38, 0.0, 0.90), (-0.46, 0.0, 0.88), (-0.5, 0, 0.84), (-0.62, 0, 0.84)]
        loft("marco", [shift(oval(1.02 * f, 1.5 * f + 0.02, z + dz * 0.4), x) for z, dz, f in profile], trim, caps=False)
        if x:
            box((1.8, 0.9 if x < 0 else 1.7, 0.05), (x, 1.05 if x < 0 else 0.62, -0.44), 0.03, blind)
            box((0.5, 0.09, 0.07), (x, 0.66 if x < 0 else -0.16, -0.41), 0.03, trim)
    for x in (-5.4, -1.8, 1.8, 5.4):
        box((0.05, 9, 0.02), (x, 0, -0.004), 0.008, paint("#b9b4a8", 0.7))
    box((16, 0.05, 0.02), (0, -2.6, -0.004), 0.008, paint("#b9b4a8", 0.7))


# ---------------------------------------------------------------- shot

def render(name):
    scene.render.filepath = f"{OUT}/{name}.png"
    bpy.ops.render.render(write_still=True)


def shoot(centre, size, pixels):
    lens = bpy.data.cameras.new("camara")
    lens.type = "ORTHO"
    lens.ortho_scale = max(size)
    thing = bpy.data.objects.new("camara", lens)
    thing.location = (*centre, 30)
    scene.collection.objects.link(thing)
    scene.camera = thing
    scene.render.resolution_x, scene.render.resolution_y = (round(s * pixels * SCALE) for s in size)


sun = bpy.data.lights.new("sol", "SUN")
sun.energy, sun.color, sun.angle = 2.35, (1, 0.94, 0.84), math.radians(9)
star = bpy.data.objects.new("sol", sun)
# The seats are drawn one by one, so their shadows have to stay inside the cell.
star.rotation_euler = Vector((0.16, -0.14, -1) if PART == "sillas" else (0.55, -0.5, -1)).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(star)

if PART == "avion":
    plane()
    shoot((0, -0.9), (21.2, 24.6), 80)
elif PART == "sillas":
    casts = seats()
    shoot((0, 0.04), CELL, 124)
elif PART == "nubes":
    clouds()
    shoot((7.5, 0), (20, 3.6), 96)
else:
    wall()
    shoot((0, 0), (10.4, 6.5), 150)

world = bpy.data.worlds.new("cielo")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.80, 1, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.66
scene.world = world
scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.render.threads_mode = "FIXED"
scene.render.threads = 9
scene.render.film_transparent = True
scene.view_settings.view_transform = "Standard"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
if PART == "sillas":
    for i, cast in enumerate(casts):
        for other in casts:
            for thing in other:
                thing.hide_render = other is not cast
        render(f"silla-{i}")
else:
    render(PART)
