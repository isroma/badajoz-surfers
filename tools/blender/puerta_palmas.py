"""
Puerta de Palmas as a designed low-poly model (run headless):
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/puerta_palmas.py -- <out.glb> [preview.png]

Two round crenellated towers either side of an arched gate with a pediment. Chunky, bevelled,
every stone course its own tone, soft contact shade baked into the vertex colours. Metres, Z up
in Blender (exported Y up), the gate's passage along Y, centred on the origin, standing on z = 0.
"""
import bpy, bmesh, math, random, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "/tmp/puerta_palmas.glb"
PREVIEW = argv[1] if len(argv) > 1 else None
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
STONE = [(0.80, 0.66, 0.42), (0.76, 0.61, 0.38), (0.84, 0.71, 0.47), (0.72, 0.58, 0.36)]
TRIM = (0.90, 0.82, 0.64)
DARK = (0.30, 0.24, 0.18)
ROOF = (0.62, 0.30, 0.20)

parts = []

def finish(obj, bevel=0.12):
    """Bevel the edges so every block catches the light, and keep the faces flat."""
    m = obj.modifiers.new("bevel", "BEVEL")
    m.width = bevel
    m.segments = 1
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(40)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="bevel")
    parts.append(obj)
    return obj

def paint(obj, colour_of):
    me = obj.data
    layer = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    for poly in me.polygons:
        c = colour_of(poly)
        for li in poly.loop_indices:
            layer.data[li].color = (*c, 1.0)

def box(w, d, h, x, y, z, colour=None, bevel=0.12, rot=(0.0, 0.0, 0.0)):
    """A block w x d x h whose centre is h / 2 above (x, y, z), turned by `rot` about that centre."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=rot)
    o = bpy.context.active_object
    o.scale = (w, d, h)
    bpy.ops.object.transform_apply(rotation=True, scale=True)
    finish(o, bevel)
    paint(o, (lambda p: colour) if colour else (lambda p: random.choice(STONE)))
    return o

def drum(r, h, x, y, z, sides=14, colour=None, bevel=0.14, taper=1.0):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r * taper, depth=h, location=(x, y, z + h / 2))
    o = bpy.context.active_object
    finish(o, bevel)
    paint(o, (lambda p: colour) if colour else (lambda p: random.choice(STONE)))
    return o

def tower(x):
    R = 3.3
    # a battered base, the shaft in courses (each a drum a touch narrower: visible stone bands)
    drum(R + 0.45, 1.6, x, 0, 0, taper=0.92)
    z = 1.6
    for i in range(5):
        drum(R - 0.02 * i, 1.9, x, 0, z, colour=STONE[i % len(STONE)])
        z += 1.9
    # a projecting ring, the parapet and its merlons
    drum(R + 0.5, 0.55, x, 0, z, colour=TRIM)
    z += 0.55
    drum(R + 0.3, 1.0, x, 0, z)
    z += 1.0
    n = 9
    for k in range(n):
        a = k / n * math.tau
        box(1.05, 0.7, 1.0, x + math.cos(a) * (R + 0.02), math.sin(a) * (R + 0.02), z, colour=random.choice(STONE), rot=(0, 0, a + math.pi / 2))
    # a low cone inside the parapet
    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=R - 0.5, radius2=0.0, depth=2.4, location=(x, 0, z + 0.9))
    c = bpy.context.active_object
    parts.append(c)
    paint(c, lambda p: ROOF)
    # slit windows
    for zz in (4.5, 8.3):
        box(0.42, 0.3, 1.5, x, -R + 0.02, zz, colour=DARK, bevel=0.03)

def gate():
    W, D, H = 9.0, 3.6, 9.6          # the body between the towers
    AW, AH = 4.6, 6.4                # the opening
    side = (W - AW) / 2
    for sx in (-1, 1):
        cx = sx * (AW / 2 + side / 2)
        z = 0.0
        for i in range(4):           # piers in courses
            box(side, D, 1.6, cx, 0, z, colour=STONE[(i + (sx > 0)) % len(STONE)])
            z += 1.6
    # the arch: wedge stones round a semicircle springing at 4.1 m
    spring, r = AH - AW / 2, AW / 2
    n = 9
    for k in range(n):
        a = math.pi * (k + 0.5) / n
        box(1.0, D + 0.3, 0.85, math.cos(a) * (r + 0.42), 0, spring + math.sin(a) * (r + 0.42) - 0.425, colour=TRIM if k % 2 == 0 else STONE[0], bevel=0.08, rot=(0, math.pi / 2 - a, 0))
    # the wall over the arch, a cornice, and the pediment with its panel
    box(W, D, H - AH - 0.6, 0, 0, AH + 0.6)
    box(AW + 0.2, D - 0.3, 1.2, 0, 0, AH - 0.35)
    box(W + 0.9, D + 0.7, 0.5, 0, 0, H, colour=TRIM)
    box(5.2, D - 0.4, 2.4, 0, 0, H + 0.5)
    box(2.2, 0.3, 1.5, 0, -(D - 0.4) / 2 - 0.1, H + 0.95, colour=TRIM, bevel=0.06)
    box(5.9, D, 0.45, 0, 0, H + 2.9, colour=TRIM)
    for sx in (-1, 0, 1):            # finials
        drum(0.38, 1.3, sx * 2.5, 0, H + 3.35, sides=8, colour=TRIM, bevel=0.06, taper=0.3)

tower(-7.6)
tower(7.6)
gate()

# join everything into one mesh
bpy.ops.object.select_all(action="DESELECT")
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
model = bpy.context.active_object
model.name = "puerta-palmas"

# soft contact shade into the vertex colours: darker where a corner is close to other faces
def bake_shade(obj, reach=1.6, strength=0.55):
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromBMesh(bm)
    col = bm.loops.layers.color.get("Col")
    dirs = []
    for i in range(14):
        t = (i + 0.5) / 14
        ph = i * 2.399963
        zc = 0.25 + 0.75 * t
        rr = math.sqrt(max(0.0, 1 - zc * zc))
        dirs.append(Vector((math.cos(ph) * rr, math.sin(ph) * rr, zc)))
    for f in bm.faces:
        n = f.normal
        t1 = n.orthogonal().normalized()
        t2 = n.cross(t1)
        for loop in f.loops:
            p = loop.vert.co.lerp(f.calc_center_median(), 0.12) + n * 0.03
            hit = 0.0
            for d in dirs:
                w = (t1 * d.x + t2 * d.y + n * d.z).normalized()
                loc, _, _, dist = tree.ray_cast(p, w, reach)
                if loc is not None:
                    hit += 1.0 - dist / reach
            k = 1.0 - strength * (hit / len(dirs))
            # the shade leans blue, like sky light in a corner
            c = loop[col]
            loop[col] = (c[0] * k, c[1] * (k + (1 - k) * 0.08), c[2] * (k + (1 - k) * 0.2), 1.0)
    bm.to_mesh(me)
    bm.free()

bake_shade(model)
for p in model.data.polygons:
    p.use_smooth = False

mat = bpy.data.materials.new("vertex")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes.get("Principled BSDF")
attr = nt.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "Col"
nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 1.0
model.data.materials.append(mat)

print("TRIS", sum(len(p.vertices) - 2 for p in model.data.polygons))
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=True)

if PREVIEW:
    scene = bpy.context.scene
    bpy.ops.mesh.primitive_plane_add(size=120, location=(0, 0, 0))
    g = bpy.context.active_object
    gm = bpy.data.materials.new("ground")
    gm.diffuse_color = (0.86, 0.78, 0.62, 1)
    gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.86, 0.78, 0.62, 1)
    g.data.materials.append(gm)
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 2.4
    sun.angle = math.radians(3)
    so = bpy.data.objects.new("sun", sun)
    so.rotation_euler = (math.radians(52), 0, math.radians(-38))
    scene.collection.objects.link(so)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.45, 0.66, 0.95, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.45
    scene.world = world
    cam = bpy.data.cameras.new("cam")
    cam.lens = 32
    co = bpy.data.objects.new("cam", cam)
    co.location = (17, -30, 9)
    scene.collection.objects.link(co)
    co.rotation_euler = (Vector((0, 0, 6.5)) - co.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = co
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            scene.render.engine = eng
            break
        except TypeError:
            pass
    scene.render.resolution_x, scene.render.resolution_y = 1400, 900
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
