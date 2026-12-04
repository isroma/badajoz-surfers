"""
Draft: a real stretch of the lap (the approach to Puerta de Palmas) built wholly in Blender in the
concept's manner, rendered from where the game's camera stands. Not the game: a picture of how the
game could look if its art were made this way. Input: a JSON export of the map (frames of the
route with its lanes, building footprints and heights, trees, the gate's placement).

  Blender -b -P tools/blender/stretch_draft.py -- <stretch.json> <gate.glb> <out.png> [runner s]
"""
import bpy, bmesh, json, math, random, sys
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
DATA = json.load(open(argv[0]))
GATE, OUT = argv[1], argv[2]
RUN_S = float(argv[3]) if len(argv) > 3 else 5076.0
random.seed(5)
bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(c):
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)
def hexc(h):
    return lin(((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255))

F = DATA["frames"]
def frame(s):
    i = min(len(F) - 1, max(0, round((s - F[0]["s"]) / 1.5)))
    return F[i]
def P(f, lat, y=0.0):
    """Game (x, y up, z) at a lateral of a frame → Blender (x, -z, y)."""
    return Vector((f["x"] + f["nx"] * lat, -(f["z"] + f["nz"] * lat), f["h"] + y))
# the square the street crosses is flat: level with the lowest point of the route off the bridge
H0 = min(f["h"] for f in F if not f["bridge"]) - 0.02

# ---- one vertex-coloured mesh builder ------------------------------------------------------
class Mesh:
    def __init__(self, name):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new("Col")
        self.name = name
    def face(self, pts, c):
        try:
            f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        except ValueError:
            return None
        for l in f.loops:
            l[self.col] = (*c, 1)
        return f
    def prism(self, base, h, c, top=None):
        """Extrude a ring of points (counter-clockwise from above) up by h; returns the top face."""
        up = Vector((0, 0, h))
        n = len(base)
        for i in range(n):
            a, b = base[i], base[(i + 1) % n]
            self.face([a, b, b + up, a + up], c)
        return self.face([p + up for p in base], top or c)
    def box(self, centre, axis_x, axis_y, w, d, h, c, top=None):
        ax, ay = axis_x.normalized() * (w / 2), axis_y.normalized() * (d / 2)
        base = [centre - ax - ay, centre + ax - ay, centre + ax + ay, centre - ax + ay]
        return self.prism(base, h, c, top)
    def done(self, shade_smooth=False):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        o = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(MAT)
        return o

MAT = bpy.data.materials.new("vertex")
MAT.use_nodes = True
_b = MAT.node_tree.nodes["Principled BSDF"]
_a = MAT.node_tree.nodes.new("ShaderNodeVertexColor")
_a.layer_name = "Col"
MAT.node_tree.links.new(_a.outputs["Color"], _b.inputs["Base Color"])
_b.inputs["Roughness"].default_value = 1.0
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# ---- ground --------------------------------------------------------------------------------
g = Mesh("ground")
c0 = P(frame(RUN_S), 0)
g.box(Vector((c0.x, c0.y, H0 - 1.0)), X, Y, 1400, 1400, 0.98, hexc(0xd9c7a4))
for area in DATA.get("green", []):
    r = area["ring"]
    pts = [Vector((r[i], -r[i + 1], H0 + 0.0)) for i in range(0, len(r) - 2, 2)]
    if len(pts) >= 3:
        g.face(pts, hexc(0x86b85a))
g.done()

# ---- the lanes: thick slabs, each its own tone, grass between them, kerb stones along the edges
SLAB = [hexc(h) for h in (0xefe4d0, 0xe6d9c3, 0xf4ebdb, 0xdfd0b9, 0xeadfcc, 0xe3d2bc)]
lanes = Mesh("lanes")
for i in range(len(F) - 1):
    a, b = F[i], F[i + 1]
    if a["bridge"]:
        continue
    for k in range(3):
        oa, wa = a["lanes"][k]
        ob, wb = b["lanes"][k]
        gap = 0.22
        lo_a, hi_a, lo_b, hi_b = oa - wa / 2 + gap, oa + wa / 2 - gap, ob - wb / 2 + gap, ob + wb / 2 - gap
        split = random.random() < 0.4
        cuts = [0, 0.4 + random.random() * 0.2, 1] if split else [0, 1]
        for j in range(len(cuts) - 1):
            u0, u1 = cuts[j], cuts[j + 1]
            j0 = 0.03 if j > 0 else 0.0
            j1 = 0.03 if j < len(cuts) - 2 else 0.0
            base = [P(a, lo_a + (hi_a - lo_a) * u0 + j0, 0) + Vector((a["tx"], -a["tz"], 0)) * 0.03,
                    P(a, lo_a + (hi_a - lo_a) * u1 - j1, 0) + Vector((a["tx"], -a["tz"], 0)) * 0.03,
                    P(b, lo_b + (hi_b - lo_b) * u1 - j1, 0) - Vector((b["tx"], -b["tz"], 0)) * 0.03,
                    P(b, lo_b + (hi_b - lo_b) * u0 + j0, 0) - Vector((b["tx"], -b["tz"], 0)) * 0.03]
            lanes.prism(base, 0.09, hexc(0xb9a482), random.choice(SLAB))
    # grass between the lanes and outside them
    for k in range(2):
        e_a = a["lanes"][k][0] + a["lanes"][k][1] / 2
        e_b = b["lanes"][k][0] + b["lanes"][k][1] / 2
        lanes.face([P(a, e_a - 0.22, 0.03), P(a, e_a + 0.22, 0.03), P(b, e_b + 0.22, 0.03), P(b, e_b - 0.22, 0.03)], hexc(0x7fb24a))
    # kerb stones, one every other step
    if i % 2 == 0:
        for side in (-1, 1):
            k = 0 if side < 0 else 2
            e_a = a["lanes"][k][0] + side * a["lanes"][k][1] / 2
            e_b = b["lanes"][k][0] + side * b["lanes"][k][1] / 2
            base = [P(a, e_a + side * 0.02, 0), P(a, e_a + side * 0.5, 0), P(b, e_b + side * 0.5, 0) - Vector((b["tx"], -b["tz"], 0)) * 0.25, P(b, e_b + side * 0.02, 0) - Vector((b["tx"], -b["tz"], 0)) * 0.25]
            if side < 0:
                base.reverse()
            lanes.prism(base, 0.3, hexc(0xc9b286), hexc(0xe2cfa6))
lanes.done()

# ---- buildings: chunky volumes from the real footprints, a parapet, few large windows ---------
WALLS = {"casco": [0xf2dcae, 0xeec892, 0xe9b98a, 0xf6ead0, 0xe7a98a], "render": [0xf3e7cf, 0xefd3a8, 0xeac4a2, 0xf7f0e0], "stone": [0xdcb574], "public": [0xf1e4c6, 0xe9cfa0]}
cam_f = frame(RUN_S)
cam_p = P(cam_f, 0)
bld = Mesh("buildings")
win = Mesh("windows")
for b in DATA["buildings"]:
    ring = [Vector((p[0], -p[1], 0)) for p in b["ring"]]
    if len(ring) < 3:
        continue
    area = sum(ring[i].x * ring[(i + 1) % len(ring)].y - ring[(i + 1) % len(ring)].x * ring[i].y for i in range(len(ring))) / 2
    if area < 0:
        ring.reverse()
    h = max(3.0, b["top"] - b["g"])
    z0 = H0 if abs(b["g"] - H0) < 6 else b["g"]
    rnd = random.Random(b["id"])
    wall = hexc(rnd.choice(WALLS.get(b["typ"], WALLS["render"])))
    roof = hexc(0xcf6a45) if b["typ"] == "casco" else hexc(0xe6d6b6)
    base = [Vector((p.x, p.y, z0)) for p in ring]
    # a plinth a shade darker, the body, then a cornice band
    plinth = tuple(v * 0.82 for v in wall)
    for i in range(len(base)):
        a, c = base[i], base[(i + 1) % len(base)]
        bld.face([a, c, c + Z * 0.9, a + Z * 0.9], plinth)
        bld.face([a + Z * 0.9, c + Z * 0.9, c + Z * (h - 0.5), a + Z * (h - 0.5)], wall)
        bld.face([a + Z * (h - 0.5), c + Z * (h - 0.5), c + Z * h, a + Z * h], tuple(min(1, v * 1.12) for v in wall))
    top = bld.face([p + Z * h for p in base], roof)
    centre = sum(base, Vector()) / len(base)
    if (centre - cam_p).length > 150 or b["typ"] == "stone":
        continue
    # windows: one per 3.4 m of wall and per floor, a pale frame round blue glass, standing proud
    floors = max(1, int((h - 1.6) // 3.1))
    for i in range(len(base)):
        a, c = base[i], base[(i + 1) % len(base)]
        L = (c - a).length
        if L < 3.2:
            continue
        t = (c - a).normalized()
        nrm = Vector((t.y, -t.x, 0))
        n = max(1, int(L // 4.4))
        for fl in range(floors):
            for k in range(n):
                p = a + t * ((k + 0.5) * L / n) + Z * (1.5 + fl * 3.1)
                door = fl == 0 and rnd.random() < 0.3
                wh = 2.3 if door else 1.6
                pz = p - Z * (0.6 if door else 0)
                win.box(pz + nrm * 0.06, t, nrm, 1.3, 0.14, wh, hexc(0xf6efe0))
                win.box(pz + nrm * 0.12 + Z * 0.14, t, nrm, 0.98, 0.1, wh - 0.28, hexc(0x8a5a3c) if door else hexc(0x44688f), hexc(0x44688f))
                if not door and rnd.random() < 0.35:
                    win.box(pz + nrm * 0.3 - Z * 0.12, t, nrm, 1.9, 0.5, 0.12, hexc(0xd9d0c0))
bld.done()
win.done()

# ---- trees -----------------------------------------------------------------------------------
def palm(m, p, h):
    trunk = hexc(0xa67c52)
    r = 0.26
    z = 0.0
    seg = 6
    lean = Vector((random.uniform(-0.05, 0.05), random.uniform(-0.05, 0.05), 0))
    for i in range(seg):
        w = r * (1 - 0.35 * i / seg) * (1.12 if i % 2 else 1.0)
        m.box(p + lean * i * (h / seg) + Z * z, X, Y, w * 2, w * 2, h * 0.86 / seg, trunk if i % 2 else tuple(v * 0.88 for v in trunk))
        z += h * 0.86 / seg
    top = p + lean * seg * (h / seg) + Z * (h * 0.86)
    for k in range(8):
        a = k / 8 * math.tau + random.random() * 0.3
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0))
        g1 = hexc(0x4f9a44 if k % 2 else 0x69ad4c)
        mid = top + d * 1.5 + Z * 0.55
        tip = top + d * 3.0 - Z * 0.5
        m.face([top - side * 0.25, top + side * 0.25, mid + side * 0.6, mid - side * 0.6], g1)
        m.face([mid - side * 0.6, mid + side * 0.6, tip], tuple(v * 0.9 for v in g1))
        m.face([top + side * 0.25, top - side * 0.25, mid - side * 0.6, mid + side * 0.6], tuple(v * 0.75 for v in g1))
        m.face([mid + side * 0.6, mid - side * 0.6, tip], tuple(v * 0.7 for v in g1))
    m.box(top - Z * 0.3, X, Y, 0.7, 0.7, 0.5, tuple(v * 0.8 for v in trunk))

trees = Mesh("trees")
crowns = []
for t in DATA["trees"]:
    p = Vector((t[0], -t[1], H0))
    if (p - cam_p).length > 220:
        continue
    h = max(4.5, t[2])
    if t[4] > 0:
        palm(trees, p, min(h, 9))
    else:
        trees.box(p, X, Y, 0.34, 0.34, h * 0.5, hexc(0x8a6a48))
        crowns.append((p + Z * (h * 0.62), max(1.6, min(t[3], 3.4)), h))
# a row of palms either side of the lanes, as the concept has them
for i in range(0, len(F) - 1, 8):
    f = F[i]
    if f["bridge"] or abs(f["s"] - DATA["gate"]["s"]) < 14:
        continue
    for side in (-1, 1):
        k = 0 if side < 0 else 2
        lat = f["lanes"][k][0] + side * (f["lanes"][k][1] / 2 + 2.4)
        palm(trees, P(f, lat, 0), 6.5 + random.random() * 2)
trees.done()
for c, r, h in crowns:
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=c)
    o = bpy.context.active_object
    o.scale = (1, 1, 0.85)
    for v in o.data.vertices:
        v.co += Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1))) * r * 0.14
    layer = o.data.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for poly in o.data.polygons:
        cc = hexc(random.choice((0x4f9a44, 0x69ad4c, 0x3f8a48)))
        for li in poly.loop_indices:
            layer.data[li].color = (*cc, 1)
    o.data.materials.append(MAT)

# ---- the gate (the Blender model already in the game) ------------------------------------------
bpy.ops.import_scene.gltf(filepath=GATE)
gate = [o for o in bpy.context.selected_objects if o.type == "MESH"][0]
gt = DATA["gate"]
gate.rotation_mode = "XYZ"
gate.location = (gt["c"]["x"], -gt["c"]["z"], gt["g0"])
gate.rotation_euler = (math.radians(90), 0, gt["ry"]) if abs(gate.rotation_euler.x) > 0.1 else (0, 0, gt["ry"])
gate.data.materials.clear()
gate.data.materials.append(MAT)
if "Col" not in gate.data.color_attributes and len(gate.data.color_attributes):
    gate.data.color_attributes[0].name = "Col"

# ---- what the game puts on the lanes: acorns, cones, a works barrier, a stopped car; the runner --
props = Mesh("props")
def along(ds, lane, y=0.0):
    f = frame(RUN_S + ds)
    return P(f, f["lanes"][lane][0], y), Vector((f["tx"], -f["tz"], 0)), Vector((f["nx"], -f["nz"], 0))
for i in range(7):                      # acorns: a golden nut under a darker cap
    p, t, n = along(8 + i * 2.2, 2, 0.75)
    props.box(p, t, n, 0.42, 0.42, 0.46, hexc(0xf2b632), hexc(0xffd24a))
    props.box(p + Z * 0.46, t, n, 0.56, 0.56, 0.2, hexc(0xc47a1e))
    props.box(p + Z * 0.66, t, n, 0.1, 0.1, 0.16, hexc(0x8a5a2a))
for dx in (-0.7, 0, 0.7):               # cones
    p, t, n = along(15, 0)
    q = p + n * dx
    props.box(q, t, n, 0.5, 0.5, 0.08, hexc(0x2f2f36))
    for j in range(4):
        w = 0.4 - j * 0.08
        props.box(q + Z * (0.08 + j * 0.2), t, n, w, w, 0.2, hexc(0xf4f0e6) if j == 2 else hexc(0xef7d2c))
p, t, n = along(24, 1)                  # a striped works barrier
for j in range(6):
    props.box(p + n * (-1.05 + j * 0.42), t, n, 0.42, 0.42, 1.0, hexc(0xe5484d) if j % 2 else hexc(0xf6f1e6))
props.box(p - n * 1.2, t, n, 0.5, 0.7, 0.16, hexc(0x3a3f4b))
props.box(p + n * 1.2, t, n, 0.5, 0.7, 0.16, hexc(0x3a3f4b))
p, t, n = along(34, 2)                  # a stopped car: body, cabin, wheels, lamps
body = hexc(0x3e7bd6)
props.box(p + Z * 0.32, n, t, 1.9, 4.3, 0.62, body)
props.box(p + Z * 0.94 + t * 0.2, n, t, 1.7, 2.3, 0.56, hexc(0x9fc0d6), tuple(v * 0.9 for v in body))
for sx in (-1, 1):
    for sz in (-1.35, 1.35):
        props.box(p + n * sx * 0.86 + t * sz + Z * 0.02, n, t, 0.3, 0.72, 0.64, hexc(0x2a2a30))
    props.box(p + n * sx * 0.62 - t * 2.16 + Z * 0.55, n, t, 0.4, 0.06, 0.2, hexc(0xfff2c8))
p, t, n = along(0, 1)                   # the runner, as blocks: cap, hoodie, shorts, legs mid-stride
skin, hood, navy = hexc(0xd9a57e), hexc(0xff6a13), hexc(0x1f2c4e)
props.box(p + n * 0.11 + t * 0.18 + Z * 0.0, n, t, 0.16, 0.3, 0.1, hexc(0xf4f0e6))
props.box(p + n * 0.11 + t * 0.12 + Z * 0.1, n, t, 0.13, 0.13, 0.72, skin)
props.box(p - n * 0.11 - t * 0.3 + Z * 0.32, n, t, 0.16, 0.3, 0.1, hexc(0xf4f0e6))
props.box(p - n * 0.11 - t * 0.12 + Z * 0.42, n, t, 0.13, 0.13, 0.42, skin)
props.box(p + Z * 0.78, n, t, 0.44, 0.28, 0.3, navy)
props.box(p + Z * 1.06, n, t, 0.5, 0.3, 0.5, hood)
props.box(p - n * 0.31 + t * 0.12 + Z * 1.05, n, t, 0.13, 0.36, 0.42, hood)
props.box(p + n * 0.31 - t * 0.12 + Z * 1.05, n, t, 0.13, 0.36, 0.42, hood)
props.box(p + Z * 1.58, n, t, 0.26, 0.26, 0.26, skin)
props.box(p + Z * 1.8, n, t, 0.3, 0.3, 0.1, hexc(0x1d6fd8))
props.done()

# ---- light, sky, camera: where the game's camera stands behind the runner ----------------------
scene = bpy.context.scene
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.angle, sun.color = 3.3, math.radians(1.2), (1.0, 0.93, 0.8)
so = bpy.data.objects.new("sun", sun)
tdir = Vector((cam_f["tx"], -cam_f["tz"], 0))
ndir = Vector((cam_f["nx"], -cam_f["nz"], 0))
sun_from = (-tdir * 0.35 + ndir * 0.7 + Z * 1.0).normalized()     # high, behind and to the right of the runner
so.rotation_euler = (-sun_from).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(so)
world = bpy.data.worlds.new("w")
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (*lin((0.52, 0.74, 0.98)), 1)
bg.inputs[1].default_value = 0.5
scene.world = world
cam = bpy.data.cameras.new("cam")
cam.sensor_fit = "VERTICAL"
cam.angle_y = math.radians(62)
cam.clip_end = 2000
co = bpy.data.objects.new("cam", cam)
co.location = P(frame(RUN_S - 5.3), cam_f["lanes"][1][0], 2.8)
scene.collection.objects.link(co)
look = P(frame(RUN_S + 7), frame(RUN_S + 7)["lanes"][1][0], 1.3)
co.rotation_euler = (look - co.location).to_track_quat("-Z", "Y").to_euler()
scene.camera = co
for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try:
        scene.render.engine = eng
        break
    except TypeError:
        pass
for attr, val in (("use_gtao", True), ("gtao_distance", 2.0), ("use_shadows", True), ("use_raytracing", True)):
    if hasattr(scene.eevee, attr):
        try:
            setattr(scene.eevee, attr, val)
        except Exception:
            pass
scene.render.resolution_x, scene.render.resolution_y = 1400, 788
scene.view_settings.view_transform = "Standard"
scene.render.filepath = OUT
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects if o.type == "MESH")
print("TRIS", tris, "OBJECTS", len([o for o in scene.objects if o.type == "MESH"]))
bpy.ops.render.render(write_still=True)
