"""Road props for the game (speed bump module, traffic cone, barrier, warning sign) -> Exports/Props/props.glb.
Speed bump module is 1.0 m wide (local Y), 0.5 m long (X), 7 cm high; the game tiles it across the road."""
import bpy, bmesh, math, os
ROOT = os.environ.get("SIM_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, col, rough=0.6, metal=0.0, em=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*col, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if em: b.inputs["Emission Color"].default_value = (*em, 1); b.inputs["Emission Strength"].default_value = 2
    return m
Y = mat("M_Bump_Yellow", (0.95, 0.72, 0.02), 0.55); K = mat("M_Bump_Black", (0.02, 0.02, 0.02), 0.8)
O = mat("M_Cone_Orange", (1.0, 0.25, 0.02), 0.5); W = mat("M_Reflective_White", (0.9, 0.9, 0.9), 0.3)
R = mat("M_Barrier_Red", (0.75, 0.05, 0.04), 0.5); G = mat("M_Sign_Metal", (0.6, 0.6, 0.62), 0.3, 1.0)

def obj(name, bm, mats):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

# speed bump module: hump profile extruded across 1 m in 4 stripes (alternating yellow / black)
bm = bmesh.new()
prof = [(-0.25 + 0.5 * i / 12, 0.07 * math.sin(math.pi * i / 12) ** 1.2) for i in range(13)]
for k in range(4):
    y0, y1 = -0.5 + k * 0.25, -0.25 + k * 0.25
    vs0 = [bm.verts.new((x, y0, z)) for x, z in prof]; vs1 = [bm.verts.new((x, y1, z)) for x, z in prof]
    for i in range(12):
        f = bm.faces.new((vs0[i], vs0[i + 1], vs1[i + 1], vs1[i])); f.material_index = k % 2
    for vs, rev in ((vs0, True), (vs1, False)):
        f = bm.faces.new(list(reversed(vs)) if rev else vs); f.material_index = k % 2
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj("PROP_SpeedBump", bm, [Y, K])

# traffic cone
bm = bmesh.new()
bmesh.ops.create_cube(bm, size=1, matrix=__import__("mathutils").Matrix.Diagonal((0.36, 0.36, 0.03, 1)) @ __import__("mathutils").Matrix.Translation((0, 0, 0.5)))
for f in bm.faces: f.material_index = 2
def ring(z0, z1, r0, r1, mi, segs=20):
    a = [bm.verts.new((r0 * math.cos(2 * math.pi * i / segs), r0 * math.sin(2 * math.pi * i / segs), z0)) for i in range(segs)]
    b = [bm.verts.new((r1 * math.cos(2 * math.pi * i / segs), r1 * math.sin(2 * math.pi * i / segs), z1)) for i in range(segs)]
    for i in range(segs):
        f = bm.faces.new((a[i], a[(i + 1) % segs], b[(i + 1) % segs], b[i])); f.material_index = mi
    return b
h = [(0.03, 0.15, 0), (0.25, 0.115, 0), (0.33, 0.10, 1), (0.42, 0.085, 0), (0.48, 0.075, 1), (0.70, 0.03, 0)]
z, r = 0.03, 0.15
for z1, r1, mi in h[1:]:
    ring(z, z1, r, r1, 0 if mi == 0 else 1); z, r = z1, r1
me_c = bm
for f in bm.faces:
    if f.material_index == 0: pass
o = obj("PROP_Cone", bm, [O, W, K])

# jersey barrier (red/white) + warning sign
bm = bmesh.new()
from mathutils import Matrix
for k, (x, mi) in enumerate(((-0.75, 0), (-0.25, 1), (0.25, 0), (0.75, 1))):
    r_ = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((x, 0, 0.42)) @ Matrix.Diagonal((0.5, 0.45, 0.84, 1)))
    for v in r_["verts"]:
        if v.co.z > 0.3: v.co.y *= 0.45
    for f in {f for v in r_["verts"] for f in v.link_faces}: f.material_index = mi
obj("PROP_Barrier", bm, [R, W])
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.035, radius2=0.035, depth=2.2, matrix=Matrix.Translation((0, 0, 1.1)))
for f in bm.faces: f.material_index = 0
s = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0.03, 0, 2.0)) @ Matrix.Rotation(math.pi / 4, 4, 'X') @ Matrix.Diagonal((0.02, 0.55, 0.55, 1)))
for f in {f for v in s["verts"] for f in v.link_faces}: f.material_index = 1
obj("PROP_SignBump", bm, [G, Y])

out = os.path.join(ROOT, "Exports", "Props", "props.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True)
print("EXPORTED", out, os.path.getsize(out))
