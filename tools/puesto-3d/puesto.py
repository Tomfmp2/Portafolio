"""The hero's retro desk, modelled by code and lit twice (day and night) with Cycles.

blender -b -P puesto.py -- <work folder> [atlas size, 0 to skip the bake] [samples]

The work folder holds cc0/ (Poly Haven models) and decals/ (see README.md). Writes puesto.glb and
the baked light as day/night PNGs, all in the same UV layout, ready for encode.sh.
"""
import bpy, bmesh, json, math, os, sys, time
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
WORK = args[0]
SIZE = int(args[1]) if len(args) > 1 else 512
SAMPLES = int(args[2]) if len(args) > 2 else 24
HERE = os.path.dirname(os.path.abspath(__file__))

# The site's palette (lib/palette.ts) plus the plastics around it.
CREAM, GREY, INK, ORANGE, PAPER = "#E4E1DA", "#B9B6AE", "#1C1C1D", "#FF5A1F", "#F4F2EC"

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.engine = "CYCLES"
S.cycles.device = "CPU"
S.render.threads_mode = "FIXED"
S.render.threads = max(1, (os.cpu_count() or 4) - 2)   # leaves the computer usable while it bakes


# ---------- materials ----------
def linear(hex_colour):
    c = [int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]


def material(name, colour, emission=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = linear(colour)
    b.inputs["Roughness"].default_value = .5
    if emission:
        b.inputs["Emission Color"].default_value = linear(colour)
        b.inputs["Emission Strength"].default_value = emission
    return m


def decal(m, name, origin, u, v, facing):
    """Prints decals/<name>.png on every surface of `m` that looks towards `facing`, projected from world space."""
    t = m.node_tree
    base = t.nodes["Principled BSDF"].inputs["Base Color"]
    geo = t.nodes.new("ShaderNodeNewGeometry")
    rel = t.nodes.new("ShaderNodeVectorMath"); rel.operation = "SUBTRACT"; rel.inputs[1].default_value = origin
    t.links.new(geo.outputs["Position"], rel.inputs[0])
    uv = t.nodes.new("ShaderNodeCombineXYZ")
    for i, axis in enumerate((Vector(u), Vector(v))):
        d = t.nodes.new("ShaderNodeVectorMath"); d.operation = "DOT_PRODUCT"; d.inputs[1].default_value = axis / axis.length_squared
        t.links.new(rel.outputs[0], d.inputs[0]); t.links.new(d.outputs["Value"], uv.inputs[i])
    img = t.nodes.new("ShaderNodeTexImage"); img.extension = "CLIP"
    img.image = bpy.data.images.load(f"{WORK}/decals/{name}.png"); t.links.new(uv.outputs[0], img.inputs[0])
    side = t.nodes.new("ShaderNodeVectorMath"); side.operation = "DOT_PRODUCT"; side.inputs[1].default_value = facing
    t.links.new(geo.outputs["Normal"], side.inputs[0])
    gate = t.nodes.new("ShaderNodeMath"); gate.operation = "GREATER_THAN"; gate.inputs[1].default_value = .8; t.links.new(side.outputs["Value"], gate.inputs[0])
    alpha = t.nodes.new("ShaderNodeMath"); alpha.operation = "MULTIPLY"; t.links.new(img.outputs["Alpha"], alpha.inputs[0]); t.links.new(gate.outputs[0], alpha.inputs[1])
    mix = t.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"
    colours = [s for s in mix.inputs if s.type == "RGBA"]
    if base.links: t.links.new(base.links[0].from_socket, colours[0])
    else: colours[0].default_value = base.default_value
    t.links.new(alpha.outputs[0], mix.inputs[0]); t.links.new(img.outputs["Color"], colours[1])
    t.links.new([s for s in mix.outputs if s.type == "RGBA"][0], base)


# ---------- modelling helpers ----------
def finish(o, m, smooth=True):
    o.data.materials.clear()
    o.data.materials.append(m)
    if smooth: o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    return o


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_all(o):
    activate(o)
    for mod in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=mod.name)


def box(size, at, m, bevel=.05, seg=3, rot=(0, 0, 0), taper=None, axis=2):
    """A bevelled block. `taper` narrows the end that points along +axis."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if taper:
        for v in o.data.vertices:
            if v.co[axis] > 0:
                for i in range(3):
                    if i != axis: v.co[i] *= taper
    if bevel:
        b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = seg; b.harden_normals = True
    return finish(o, m)


def cyl(r, h, at, m, bevel=.02, rot=(0, 0, 0), sides=40, seg=2):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=at, rotation=rot, vertices=sides)
    o = bpy.context.object
    b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = seg; b.limit_method = "ANGLE"; b.harden_normals = True
    return finish(o, m)


def cut(o, size, at, bevel=0.0):
    c = box(size, at, o.data.materials[0], bevel, 4)
    mod = o.modifiers.new("cut", "BOOLEAN"); mod.object = c; mod.solver = "EXACT"
    activate(o); bpy.ops.object.modifier_apply(modifier="cut")
    bpy.data.objects.remove(c)


def drop(o, hidden):
    """Deletes the faces nobody can see: `hidden(normal, centre, area)` tells which, in world units."""
    bm = bmesh.new(); bm.from_mesh(o.data); at = o.matrix_world
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if hidden(f.normal, at @ f.calc_center_median(), f.calc_area())], context="FACES")
    bm.to_mesh(o.data); bm.free()


def soften(o, angle=28):
    activate(o)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    w = o.modifiers.new("w", "WEIGHTED_NORMAL"); w.keep_sharp = True


def seam(o, behind=None):
    """Cuts a round piece open for its texture where nobody looks: at its sharp edges and along the side
    that faces `behind` (an angle around its own axis). Without it, keeps the cuts its author made."""
    apply_all(o)
    if behind is None:
        bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.seams_from_islands(mark_seams=True, mark_sharp=False); bpy.ops.object.mode_set(mode="OBJECT")
    else:
        bm = bmesh.new(); bm.from_mesh(o.data)
        angle = lambda v: math.atan2(v.co.y, v.co.x)
        gap = lambda a, b: abs((a - b + math.pi) % math.tau - math.pi)
        line = min((angle(v) for v in bm.verts if v.co.xy.length > .01), key=lambda a: gap(a, behind))
        on_line = lambda v: v.co.xy.length < .01 or gap(angle(v), line) < .001
        for e in bm.edges:
            e.seam = all(on_line(v) for v in e.verts) or (len(e.link_faces) == 2 and e.calc_face_angle() > math.radians(40))
        bm.to_mesh(o.data); bm.free()
    chosen = o.data.attributes.new("seamed", "BOOLEAN", "FACE"); chosen.data.foreach_set("value", [True] * len(o.data.polygons))
    return o


def tube(points, r, m, at_floor=True):
    c = bpy.data.curves.new("tube", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = 2; c.resolution_u = 10
    s = c.splines.new("BEZIER"); s.bezier_points.add(len(points) - 1)
    for p, q in zip(s.bezier_points, points): p.co = q; p.handle_left_type = p.handle_right_type = "AUTO"
    o = bpy.data.objects.new("tube", c); S.collection.objects.link(o); activate(o); bpy.ops.object.convert(target="MESH")
    return finish(bpy.context.object, m)


front = (math.pi / 2, 0, 0)
cream, grey, ink, orange = material("cream", CREAM), material("grey", GREY), material("ink", INK), material("orange", ORANGE)
paper, coffee = material("paper", PAPER), material("coffee", "#2B1A12")
shell, tower_mat = material("shell", CREAM), material("tower", CREAM)
cover1, cover2 = material("cover1", INK), material("cover2", ORANGE)
A, B = [], []   # objects per light atlas: the computer and its keyboard; everything around them

# ---------- the computer ----------
Z = 1.67   # centre of the case
bezel = box((2.7, .46, 2.75), (0, -.92, Z), shell, .12, 5); apply_all(bezel)
cut(bezel, (2.24, .60, 1.70), (0, -1.15, 2.02), .15)
cut(bezel, (.92, .16, .07), (.66, -1.15, .74), .015)
cut(bezel, (.20, .10, .13), (.66, -1.17, .74), .03)
for i in range(3): cut(bezel, (.5, .30, .028), (.87, -1.15, .50 - i * .055))
drop(bezel, lambda n, c, a: a > .5 and (n.y > .9 or (n.y < -.9 and c.y > -.9)))   # its back, and the wall behind the glass
soften(bezel)
back = box((2.58, 1.98, 2.60), (0, .24, Z), shell, .10, 4, taper=.86, axis=1); apply_all(back)
for i in range(11): cut(back, (1.6, .055, .60), (0, -.42 + i * .125, Z + 1.30 - i * .0125))
for i in range(9):
    for x in (-1, 1): cut(back, (.60, .05, .95), (x * 1.27, .0 + i * .11, Z + .1))
drop(back, lambda n, c, a: a > .5 and n.y < -.9)   # against the bezel
soften(back)
A += [bezel, back, box((2.0, 1.75, .10), (0, -.02, .07), grey, .04), cyl(.78, .2, (0, -.05, .19), grey, .03, sides=56)]
A += [cyl(.036, .04, (.07, -1.155, .74), orange, .01, front, 20), box((.94, .02, .10), (.66, -1.085, .74), ink, 0), box((.52, .02, .16), (.87, -1.02, .445), ink, 0)]
for x in (-.10, -.28): A += [cyl(.058, .06, (x, -1.16, .74), grey, .014, front, 24)]
decal(shell, "badge", (-1.20, -1.2, .64), (.74, 0, 0), (0, 0, .185), (0, -1, 0))
decal(shell, "ts", (-1.0, -1.2, .39), (.20, 0, .03), (-.03, 0, .20), (0, -1, 0))

# the CRT glass: bulged, with a plain 0-1 UV so the site draws on it
bpy.ops.mesh.primitive_grid_add(x_subdivisions=32, y_subdivisions=24, size=1, location=(0, -.98, 2.02), rotation=front)
glass = bpy.context.object
for v in glass.data.vertices: v.co.x *= 2.3; v.co.y *= 1.76; v.co.z = .09 * (1 - (v.co.x / 1.15) ** 2) * (1 - (v.co.y / .88) ** 2)
glow = material("glass", "#D9D6CC"); finish(glass, glow); glass.name = "pantalla"
apply_all(glass)

# ---------- keyboard ----------
rows = json.load(open(f"{HERE}/../../lib/keyboard.json", encoding="utf8"))   # shared with the site
UNIT, KY, TILT = .2, -2.32, math.radians(6)
KW, KD = 15 * UNIT, 5 * UNIT
up = Vector((0, math.cos(TILT), math.sin(TILT))); out = Vector((0, -math.sin(TILT), math.cos(TILT)))
centre = Vector((0, KY, .16))
A += [box((KW + .16, KD + .20, .17), centre - out * .02, grey, .05, 4, (TILT, 0, 0))]
legend = material("keys", CREAM); legend2 = material("keys2", GREY); legend3 = material("keys3", ORANGE)
for m in (legend, legend2, legend3):
    decal(m, "keys", tuple(centre + Vector((-KW / 2, 0, 0)) - up * KD / 2), (KW, 0, 0), tuple(up * KD), tuple(out))
keys, index = [], 0
for r, row in enumerate(rows):
    x = -KW / 2
    for key in row:
        label, w = key[0], (key[1] if len(key) > 1 else 1) * UNIT
        m = legend3 if label == "Enter" else legend2 if len(label) > 1 else legend
        k = box((w - .018, UNIT - .018, .13), centre + Vector((x + w / 2, 0, 0)) + up * (KD / 2 - (r + .5) * UNIT) + out * .115, m, .02, 2, (TILT, 0, 0), .86)
        apply_all(k)
        uv = k.data.uv_layers.new(name="idx")
        uv.data.foreach_set("uv", [(index + .5) / 64, .5] * len(k.data.loops))
        keys.append(k); x += w; index += 1

# ---------- the server ----------
TX = 2.62
case = box((1.0, 1.95, 3.55), (TX, .32, 1.86), tower_mat, .04); apply_all(case); drop(case, lambda n, c, a: a > .5 and n.y < -.9)   # behind the front panel
face = box((1.08, .2, 3.7), (TX, -.72, 1.88), tower_mat, .06, 4); apply_all(face)
for z in (3.33, 2.99): cut(face, (.86, .06, .27), (TX, -.82, z), .02)
cut(face, (.86, .06, .17), (TX, -.82, 2.72), .02)
for i in range(17): cut(face, (.74, .26, .038), (TX, -.82, 1.75 - i * .082))
drop(face, lambda n, c, a: a > .5 and n.y > .9)
soften(face)
B += [case, face, box((.76, .02, 1.42), (TX, -.70, 1.094), ink, 0)]   # and the dark behind its vents
for z in (3.33, 2.99):
    B += [box((.83, .04, .245), (TX, -.80, z), grey, .02, 2), box((.60, .02, .02), (TX - .06, -.825, z + .03), ink, .004, 1), box((.10, .03, .04), (TX + .30, -.82, z - .06), cream, .01, 1)]
B += [box((.83, .04, .145), (TX, -.80, 2.72), grey, .02, 2), box((.5, .02, .018), (TX, -.825, 2.73), ink, .004, 1)]
led = material("led", ORANGE, 4)
B += [cyl(.026, .03, (TX - .30 + i * .1, -.825, 2.30), led if i == 0 else ink, .005, front, 16) for i in range(3)]
B += [cyl(.155, .05, (TX + .22, -.82, 2.30), ink, .015, front)]
button = cyl(.115, .09, (TX + .22, -.845, 2.30), orange, .02, front); button.name = "boton"
decal(tower_mat, "cs", (TX - .5, .22, 2.55), (0, -.52, .06), (0, .06, .52), (-1, 0, 0))

# ---------- books, mug, mouse ----------
def book(at, w, d, t, turn, cover):
    rot = (0, 0, turn); place = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z")
    p = lambda x, y, z: tuple(place @ Vector((x, y, z)))
    return [box((w, d, .025), p(0, 0, t / 2 - .0125), cover, .008, 1, rot), box((w, d, .025), p(0, 0, -t / 2 + .0125), cover, .008, 1, rot),
            box((w, .03, t), p(0, -d / 2 + .015, 0), cover, .01, 2, rot), box((w - .05, d - .06, t - .05), p(0, .005, 0), paper, 0, 1, rot)]
BX, BY = -2.42, -1.45
B += book((BX, BY, .12), 1.3, .95, .24, .10, cover1) + book((BX + .02, BY, .345), 1.18, .88, .21, -.06, cover2)
for m, name, z, w, h, turn in ((cover1, "spine1", .12, 1.3, .24, .10), (cover2, "spine2", .345, 1.18, .21, -.06)):
    ux = Vector((math.cos(turn), math.sin(turn), 0)); fy = Vector((math.sin(turn), -math.cos(turn), 0))
    decal(m, name, tuple(Vector((BX, BY, z)) + fy * .45 - ux * w / 2 - Vector((0, 0, h * .42))), tuple(ux * h * .84 * 6), (0, 0, h * .84), tuple(fy))

MZ, BEHIND = .45, math.radians(63)   # BEHIND: the direction away from the hero's camera
prof = [(0, 0), (.24, 0), (.27, .03), (.27, .58), (.255, .595), (.238, .58), (.238, .05), (0, .05)]
bm = bmesh.new(); vs = [bm.verts.new((r, 0, z)) for r, z in prof]; es = [bm.edges.new(p) for p in zip(vs, vs[1:])]
bmesh.ops.spin(bm, geom=vs + es, cent=(0, 0, 0), axis=(0, 0, 1), angle=math.tau, steps=48); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0005); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new("mug"); bm.to_mesh(me); mug = bpy.data.objects.new("mug", me); S.collection.objects.link(mug); mug.location = (BX, BY, MZ); finish(mug, cream); soften(mug, 40); seam(mug, BEHIND)
bpy.ops.mesh.primitive_torus_add(location=(BX - .28, BY - .05, MZ + .30), rotation=(math.pi / 2, 0, .2), major_radius=.16, minor_radius=.036, major_segments=32, minor_segments=10)
B += [mug, finish(bpy.context.object, cream), seam(cyl(.274, .12, (BX, BY, MZ + .22), orange, .002, sides=48), BEHIND), cyl(.236, .02, (BX, BY, MZ + .49), coffee, .002)]
mouse = box((.40, .64, .20), (2.12, -2.3, .115), cream, .09, 5, (0, 0, -.12)); apply_all(mouse)
B += [mouse, box((.012, .26, .012), (2.095, -2.48, .214), ink, 0, 1, (0, 0, -.12)), box((.075, .14, .03), (2.09, -2.49, .212), orange, .012, 2, (0, 0, -.12))]
B += [tube([(2.15, -1.98, .08), (2.10, -1.55, .03), (1.75, -1.2, .03), (1.5, -.5, .03)], .022, ink), tube([(-.95, -1.74, .12), (-1.0, -1.45, .04), (-.8, -1.15, .03), (-.6, -.8, .03)], .022, ink)]


# ---------- Poly Haven pieces (CC0) ----------
def haven(name, scale, turn, at, keep=None):
    before = set(S.objects)
    bpy.ops.import_scene.gltf(filepath=f"{WORK}/cc0/{name}/{name}.gltf")
    new = [o for o in S.objects if o not in before]
    for o in [o for o in new if o.type == "MESH"]:
        world = o.matrix_world.copy(); o.parent = None
        o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(scale, 4) @ (Matrix.Translation(keep) if keep else Matrix()) @ world); o.matrix_world = Matrix()
        for m in o.data.materials:
            b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            for s in ("Metallic", "Roughness"):   # the bake keeps diffuse light only; the site adds the shine
                for l in list(b.inputs[s].links): m.node_tree.links.remove(l)
            b.inputs["Metallic"].default_value = 0
        yield o


LS, LAMP, TURN = 5.9, (-2.35, .62, 0), math.radians(-146)
lamp = list(haven("desk_lamp_arm_01", LS, TURN, LAMP))[0]
bm = bmesh.new(); bm.from_mesh(lamp.data)   # its desk clamp goes: here it stands on a round foot
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < .022 * LS], context="VERTS"); bm.to_mesh(lamp.data); bm.free()
apply_all(lamp)
d = lamp.modifiers.new("d", "DECIMATE"); d.ratio = .42; seam(lamp)
B += [lamp, seam(cyl(.52, .10, (LAMP[0], LAMP[1], .05), ink, .03, sides=56), BEHIND), cyl(.06, .16, (LAMP[0], LAMP[1], .13), ink, .01, sides=20)]
B += [seam(o) for o in haven("potted_plant_04", 5.0, .6, (TX, .15, 3.62))]
bulb_at = Matrix.Translation(LAMP) @ Matrix.Rotation(TURN, 4, "Z") @ Vector((-.005 * LS, .20 * LS, .625 * LS))   # just under the bulb, which would shadow it

# ---------- the floor ----------
bpy.ops.mesh.primitive_plane_add(size=16, location=(0, -.4, 0)); floor = finish(bpy.context.object, material("floor", "#D8D8D6"), False); floor.name = "suelo"

# ---------- join, unwrap, one atlas per group ----------
for o in S.objects:
    if o.type == "MESH" and o.modifiers: apply_all(o)


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objects) > 1: bpy.ops.object.join()
    objects[0].name = name
    return objects[0]


computer, keyboard, around = join(A, "equipo"), join(keys, "teclas"), join(B, "mesa")
join([button], "boton"); join([glass], "pantalla"); join([floor], "suelo")
for o in (computer, around): drop(o, lambda n, c, a: n.z < -.9 and c.z < .1)   # what rests on the floor
drop(keyboard, lambda n, c, a: n.z < -.9)   # the underside of the keys


def cull_hidden(objects, reach=.05):
    """Deletes the big faces pressed against another surface or buried in it: nobody sees them and they waste atlas space."""
    trees = []
    for o in objects:
        bm = bmesh.new(); bm.from_mesh(o.data); trees.append((o, bm, BVHTree.FromBMesh(bm)))

    def covered(point, normal):
        for _, _, tree in trees:
            at, facing, _, distance = tree.ray_cast(point + normal * .0008, normal)
            # Something right in front, or a wall seen from behind: the point is inside that piece.
            if at and (distance < reach or facing.dot(normal) > 0): return True
        return False

    for o, bm, _ in trees:
        hidden = []
        for f in bm.faces:
            if f.calc_area() < .02: continue
            points = [f.calc_center_median().lerp(l.vert.co, k) for l in f.loops for k in (.0, .45, .9)]
            if all(covered(p, f.normal) for p in points): hidden.append(f)
        print("DATOS ocultas", o.name, len(hidden)); bmesh.ops.delete(bm, geom=hidden, context="FACES")
    for o, bm, _ in trees: bm.to_mesh(o.data); bm.free()


def unwrap(objects, denser=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        uv = o.data.uv_layers.get("UVMap") or o.data.uv_layers.new(name="UVMap"); uv.active_render = True
        o.data.uv_layers.active = o.data.uv_layers.new(name="bake"); o.select_set(True)
        # Blender stretches the unwrap to the proportion of each material's active image: make sure it's a square.
        for m in o.data.materials: target(m, square)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.0, area_weight=.2, correct_aspect=False)
    if any("seamed" in o.data.attributes for o in objects):   # the pieces with chosen cuts are opened along them instead
        bpy.ops.object.mode_set(mode="OBJECT")
        for o in objects:
            chosen = o.data.attributes.get("seamed"); flags = np.zeros(len(o.data.polygons), dtype=bool)
            if chosen: chosen.data.foreach_get("value", flags)
            o.data.polygons.foreach_set("select", flags); o.data.update()
        bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_mode(type="FACE")
        bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0, correct_aspect=False)
        bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.average_islands_scale()
    if denser:
        bpy.ops.object.mode_set(mode="OBJECT")
        o, factor = denser; uv = np.empty(len(o.data.loops) * 2, dtype=np.float32); o.data.uv_layers["bake"].data.foreach_get("uv", uv); o.data.uv_layers["bake"].data.foreach_set("uv", uv * factor)
        bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=.0022, shape_method="CONCAVE" if SIZE >= 2048 else "AABB")
    bpy.ops.object.mode_set(mode="OBJECT")


def target(m, image):
    """The image this material bakes into."""
    n = m.node_tree.nodes.get("target") or m.node_tree.nodes.new("ShaderNodeTexImage"); n.name = "target"; n.image = image; m.node_tree.nodes.active = n


square = bpy.data.images.new("square", 8, 8)
cull_hidden([computer, keyboard, around, button])
unwrap([computer, keyboard], denser=(keyboard, 1.7)); unwrap([around, button])
floor.data.uv_layers.active.name = "bake"

# ---------- light ----------
world = bpy.data.worlds.new("w"); S.world = world; world.use_nodes = True; sky = world.node_tree.nodes["Background"].inputs


def light(kind, at, energy, colour=(1, 1, 1), size=1.0, look=(0, -.5, 1.2)):
    l = bpy.data.lights.new(kind, kind); l.energy = energy; l.color = colour
    if kind == "AREA": l.size = size
    else: l.shadow_soft_size = size
    o = bpy.data.objects.new(kind, l); o.location = at
    o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o)
    return o


day = [light("AREA", (-6.5, -5.5, 8.5), 980, (1, .95, .88), 2.2), light("AREA", (7, -5, 5), 150, (.86, .92, 1), 5), light("AREA", (1, 8, 7), 300, (1, 1, 1), 3)]
night = [light("POINT", bulb_at, 210, (1, .72, .45), .10), light("AREA", (5, 7, 6), 60, (.45, .58, 1), 4)]
emission = lambda m, v: setattr(m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"], "default_value", v)
glow.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.01, .01, .01, 1)
glow.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (1, .80, .66, 1)
bulb = next(m for m in bpy.data.materials if m.name.endswith("_light")); bulb_bsdf = next(n for n in bulb.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
for l in list(bulb_bsdf.inputs["Emission Color"].links): bulb.node_tree.links.remove(l)
bulb_bsdf.inputs["Emission Color"].default_value = (1, .78, .5, 1)


def set_time(is_night):
    for o in day: o.hide_render = is_night
    for o in night: o.hide_render = not is_night
    sky[0].default_value = (.30, .38, .62, 1) if is_night else (.90, .92, .95, 1); sky[1].default_value = .02 if is_night else .42
    emission(glow, .4 if is_night else .05); emission(led, 9 if is_night else 1.2); bulb_bsdf.inputs["Emission Strength"].default_value = 9 if is_night else 0


def bake(objects, name, size):
    img = bpy.data.images.new(name, size, size, float_buffer=True, is_data=True)
    mats = {m for o in objects for m in o.data.materials}
    for m in mats: target(m, img)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    S.cycles.samples = SAMPLES; S.cycles.max_bounces = 5
    S.render.bake.margin = max(4, size // 170); S.render.bake.margin_type = "EXTEND"
    bpy.ops.object.bake(type="COMBINED", pass_filter={"DIRECT", "INDIRECT", "DIFFUSE", "EMIT"})
    img.filepath_raw = f"{WORK}/bake/{name}.exr"; img.file_format = "OPEN_EXR"; img.save()


os.makedirs(f"{WORK}/bake", exist_ok=True)
for o in S.objects:
    if o.type == "MESH": o.data.calc_loop_triangles()
print("DATOS", {o.name: len(o.data.loop_triangles) for o in S.objects if o.type == "MESH"}, "bulb", [round(v, 2) for v in bulb_at])
bpy.ops.wm.save_as_mainfile(filepath=f"{WORK}/puesto.blend")
if SIZE:
    for time_name, is_night in (("dia", False), ("noche", True)):
        set_time(is_night)
        for objects, name, size in (([computer, keyboard], "equipo", SIZE), ([around, button], "mesa", SIZE), ([floor], "suelo", SIZE // 2)):
            t0 = time.time(); bake(objects, f"{name}-{time_name}", size); print("DATOS bake", name, time_name, round(time.time() - t0, 1), "s", flush=True)

# ---------- export: geometry only, the site builds the materials ----------
plain = bpy.data.materials.new("plain")
for o in [o for o in S.objects if o.type == "MESH"]:
    if o.data.uv_layers.get("bake") and o.data.uv_layers.get("UVMap"): o.data.uv_layers.remove(o.data.uv_layers["UVMap"])
    if o.name == "teclas":   # atlas first, key index second
        layers = o.data.uv_layers; values = np.empty(len(o.data.loops) * 2, dtype=np.float32); layers["idx"].data.foreach_get("uv", values); layers.remove(layers["idx"])
        layers.new(name="idx").data.foreach_set("uv", values)
    o.data.materials.clear(); o.data.materials.append(plain)
bpy.ops.object.select_all(action="DESELECT")
for o in S.objects: o.select_set(o.type == "MESH" and o.name != "pantalla")   # the site builds the glass itself
bpy.ops.export_scene.gltf(filepath=f"{WORK}/puesto.glb", use_selection=True, export_materials="NONE", export_animations=False)
