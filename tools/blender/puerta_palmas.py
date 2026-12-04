"""
Puerta de Palmas as a designed low-poly model (run headless):
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/puerta_palmas.py -- <out.glb> [preview.png]

Its real shape (two round crenellated towers either side of an arched gate under a pediment) in
the concept's manner: big clean faceted planes in warm ochre stone, a few stone blocks picked out
instead of every course, crisp merlons, strong light and warm shade, the shade of corners baked
into the vertex colours. Metres, Z up in Blender (exported Y up), the passage along Y, centred on
the origin, standing on z = 0.
"""
import bpy, bmesh, math, random, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "/tmp/puerta_palmas.glb"
PREVIEW = argv[1] if len(argv) > 1 and not argv[1].startswith("--") else None
def arg(name, default):
    return float(argv[argv.index(name) + 1]) if name in argv else default
# The opening the game needs: half its width and the height its arch springs from (the runner's
# three lanes pass through it; src/art/city/landmarks.ts palmasGate gives both).
HALF = arg("--half", 3.81)
SPRING = arg("--spring", 5.01)
random.seed(11)
bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(c):
    """sRGB (as picked) to the linear values Blender stores."""
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)

STONE = lin((0.93, 0.77, 0.50))
STONE_B = lin((0.89, 0.72, 0.45))
BLOCKS = [lin((0.80, 0.62, 0.37)), lin((0.93, 0.79, 0.54)), lin((0.76, 0.58, 0.34))]
TRIM = lin((0.95, 0.84, 0.62))
DARK = lin((0.27, 0.18, 0.12))
SHIELD = lin((0.70, 0.30, 0.22))
parts = []

def done(o, colour, bevel=0.05):
    if bevel > 0:
        m = o.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 1, "ANGLE", math.radians(50)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="bevel")
    layer = o.data.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    o.data.color_attributes.active_color = layer
    for poly in o.data.polygons:
        c = colour(poly) if callable(colour) else colour
        for li in poly.loop_indices:
            layer.data[li].color = (*c, 1.0)
    parts.append(o)
    return o

def raw_box(w, d, h, x, y, z, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=rot)
    o = bpy.context.active_object
    o.scale = (w, d, h)
    bpy.ops.object.transform_apply(rotation=True, scale=True)
    return o

def box(w, d, h, x, y, z, colour=STONE, bevel=0.05, rot=(0, 0, 0)):
    return done(raw_box(w, d, h, x, y, z, rot), colour, bevel)

def raw_drum(r, h, x, y, z, sides=16, taper=1.0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r * taper, depth=h, location=(x, y, z + h / 2), rotation=rot)
    o = bpy.context.active_object
    bpy.ops.object.transform_apply(rotation=True)
    return o

def drum(r, h, x, y, z, colour=STONE, sides=16, taper=1.0, bevel=0.05):
    return done(raw_drum(r, h, x, y, z, sides, taper), colour, bevel)

def cut(target, cutter):
    m = target.modifiers.new("cut", "BOOLEAN")
    m.operation, m.object, m.solver = "DIFFERENCE", cutter, "EXACT"
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier="cut")
    bpy.data.objects.remove(cutter, do_unlink=True)

def tower(x):
    R, H = 3.3, SPRING + HALF + 3.2
    # one clean shaft on a spreading foot; alternate facets a touch different so the roundness reads
    drum(R + 0.55, 1.5, x, 0, 0, taper=0.87, colour=STONE_B)
    drum(R, H - 1.5, x, 0, 1.5, colour=lambda p: STONE if p.index % 2 else STONE_B, bevel=0)
    # a few blocks picked out of the masonry, lying on the facets
    for _ in range(16):
        a = (random.randrange(16) + 0.5) / 16 * math.tau
        zz = 1.9 + random.random() * (H - 4.2)
        rr = R * math.cos(math.pi / 16) + 0.02
        box(0.95 + random.random() * 0.35, 0.1, 0.48, x + math.cos(a) * rr, math.sin(a) * rr, zz, colour=random.choice(BLOCKS), bevel=0.02, rot=(0, 0, a + math.pi / 2))
    # a string course, the corbels that carry the parapet, the parapet and its merlons
    drum(R + 0.14, 0.26, x, 0, H * 0.56, colour=TRIM, bevel=0.03)
    z = H
    n = 16
    for k in range(n):
        a = (k + 0.5) / n * math.tau
        box(0.42, 0.62, 0.62, x + math.cos(a) * (R + 0.2), math.sin(a) * (R + 0.2), z - 0.62, colour=STONE_B, bevel=0.03, rot=(0, 0, a + math.pi / 2))
    drum(R + 0.52, 0.3, x, 0, z, colour=TRIM, bevel=0.03)
    drum(R + 0.42, 1.0, x, 0, z + 0.3, colour=lambda p: STONE if p.index % 2 else STONE_B, bevel=0.03)
    for k in range(8):
        a = (k + 0.5) / 8 * math.tau
        box(1.25, 0.62, 0.95, x + math.cos(a) * (R + 0.1), math.sin(a) * (R + 0.1), z + 1.3, colour=STONE, bevel=0.03, rot=(0, 0, a + math.pi / 2))
    drum(R - 0.2, 0.2, x, 0, z + 1.0, colour=STONE_B, bevel=0)   # the walk behind the merlons
    # arrow slits
    for zz, a in ((H * 0.3, -math.pi / 2), (H * 0.7, -math.pi / 2), (H * 0.3, math.pi / 2), (H * 0.7, math.pi / 2)):
        rr = R - 0.02
        box(0.26, 0.2, 1.25, x + math.cos(a) * rr, math.sin(a) * rr, zz, colour=DARK, bevel=0, rot=(0, 0, a + math.pi / 2))

def gate():
    AW = 2 * HALF
    spring = SPRING
    W, D, H = AW + 4.6, 4.6, SPRING + HALF + 1.7
    body = raw_box(W, D, H, 0, 0, 0)
    cut(body, raw_box(AW, D + 2, spring, 0, 0, -0.01))
    cut(body, raw_drum(AW / 2, D + 2, 0, 0, spring - (D + 2) / 2, sides=20, rot=(math.pi / 2, 0, 0)))
    done(body, lambda p: DARK if abs(p.normal.y) < 0.5 and abs(p.center.x) < AW / 2 + 0.01 and p.center.z < spring + AW / 2 + 0.01 and abs(p.center.y) < D / 2 - 0.01 else STONE, bevel=0)
    # the arch's ring of wedge stones and the two imposts it springs from, on both faces
    r = AW / 2
    n = 15
    for face in (-1, 1):
        y = face * (D / 2 + 0.06)
        for k in range(n):
            a = math.pi * (k + 0.5) / n
            box(0.98, 0.3, 0.8, math.cos(a) * (r + 0.42), y, spring + math.sin(a) * (r + 0.42) - 0.4, colour=TRIM if k % 2 == 0 else BLOCKS[1], bevel=0.03, rot=(0, math.pi / 2 - a, 0))
        for sx in (-1, 1):
            box(1.05, 0.34, 0.4, sx * (r + 0.42), y, spring - 0.4, colour=TRIM, bevel=0.03)
            box(0.86, 0.26, spring - 0.4, sx * (r + 0.42), y, 0, colour=BLOCKS[1], bevel=0.03)
            # a medallion either side of the arch
            done(raw_drum(0.62, 0.22, sx * (r + 1.25), y, spring + r + 0.55 - 0.11, sides=12, rot=(math.pi / 2, 0, 0)), TRIM, 0.03)
            done(raw_drum(0.36, 0.3, sx * (r + 1.25), y, spring + r + 0.55 - 0.15, sides=12, rot=(math.pi / 2, 0, 0)), BLOCKS[0], 0.02)
        for _ in range(4):   # a few blocks picked out of the wall
            box(0.9 + random.random() * 0.4, 0.1, 0.45, (random.random() - 0.5) * (W - 1.6), face * (D / 2 + 0.01), spring + r + 0.9 + random.random() * 0.5, colour=random.choice(BLOCKS), bevel=0.02)
    # cornice, then the pediment with the coat of arms on the outer face
    box(W + 0.5, D + 0.5, 0.36, 0, 0, H, colour=TRIM, bevel=0.04)
    box(5.4, D - 0.5, 2.3, 0, 0, H + 0.36, colour=STONE)
    box(5.9, D - 0.1, 0.3, 0, 0, H + 2.66, colour=TRIM, bevel=0.04)
    box(2.0, 0.24, 1.5, 0, -(D - 0.5) / 2 - 0.06, H + 0.75, colour=TRIM, bevel=0.04)
    box(1.2, 0.3, 0.95, 0, -(D - 0.5) / 2 - 0.1, H + 1.0, colour=SHIELD, bevel=0.06)
    for sx in (-1, 0, 1):
        box(0.5, 0.5, 0.5, sx * 2.5, 0, H + 2.96, colour=TRIM, bevel=0.04)
        done(raw_drum(0.26, 1.0, sx * 2.5, 0, H + 3.46, sides=8, taper=0.15), TRIM, 0.02)

tower(-(HALF + 4.3))
tower(HALF + 4.3)
gate()

bpy.ops.object.select_all(action="DESELECT")
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
model = bpy.context.active_object
model.name = "puerta-palmas"

def bake_shade(obj, reach=1.8, strength=0.5):
    """Darken corners that sit close to other faces: warm shade, as in sunlit stone."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)
    col = bm.loops.layers.float_color.get("Col")
    dirs = []
    for i in range(16):
        t, ph = (i + 0.5) / 16, i * 2.399963
        zc = 0.2 + 0.8 * t
        rr = math.sqrt(max(0.0, 1 - zc * zc))
        dirs.append(Vector((math.cos(ph) * rr, math.sin(ph) * rr, zc)))
    for f in bm.faces:
        n = f.normal
        t1 = n.orthogonal().normalized()
        t2 = n.cross(t1)
        mid = f.calc_center_median()
        for loop in f.loops:
            p = loop.vert.co.lerp(mid, 0.15) + n * 0.04
            hit = 0.0
            for d in dirs:
                loc, _, _, dist = tree.ray_cast(p, (t1 * d.x + t2 * d.y + n * d.z).normalized(), reach)
                if loc is not None:
                    hit += 1.0 - dist / reach
            k = 1.0 - strength * (hit / len(dirs))
            c = loop[col]
            loop[col] = (c[0] * k, c[1] * k * (0.94 + 0.06 * k), c[2] * k * (0.84 + 0.16 * k), 1.0)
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
bpy.ops.object.select_all(action="DESELECT")
model.select_set(True)
model.data.color_attributes.active_color = model.data.color_attributes["Col"]
model.data.color_attributes.render_color_index = model.data.color_attributes.find("Col")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_vertex_color="ACTIVE", export_materials="NONE", export_normals=False, export_texcoords=False)

if PREVIEW:
    scene = bpy.context.scene
    def flat(name, rgb):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*lin(rgb), 1)
        b.inputs["Roughness"].default_value = 1.0
        return m
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, -0.02))
    bpy.context.active_object.data.materials.append(flat("grass", (0.50, 0.70, 0.33)))
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
    road = bpy.context.active_object
    road.scale = (6.5, 120, 1)
    road.data.materials.append(flat("paving", (0.90, 0.84, 0.72)))
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy, sun.angle, sun.color = 4.6, math.radians(1.5), (1.0, 0.93, 0.8)
    so = bpy.data.objects.new("sun", sun)
    so.rotation_euler = (math.radians(50), 0, math.radians(-50))
    scene.collection.objects.link(so)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*lin((0.62, 0.74, 0.95)), 1)
    bg.inputs[1].default_value = 0.55
    scene.world = world
    cam = bpy.data.cameras.new("cam")
    cam.lens = 30
    co = bpy.data.objects.new("cam", cam)
    co.location = (19, -36, 8.5)
    scene.collection.objects.link(co)
    co.rotation_euler = (Vector((0, 0, 6.2)) - co.location).to_track_quat("-Z", "Y").to_euler()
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
