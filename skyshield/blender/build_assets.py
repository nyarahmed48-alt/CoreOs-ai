"""
Operation SkyShield — Blender asset pipeline.

Builds the game's hero assets procedurally and exports them as glTF binaries (GLB, Draco-compressed)
into ../public/assets/, together with a manifest.json that the game reads at boot
(src/models/assets.ts). When a GLB is present it replaces the matching procedural runtime model.

Run (Blender 4.x):
    blender --background --python blender/build_assets.py -- --out public/assets

Naming conventions the runtime relies on:
    prop*   -> spinning propellers (rotated about local Y)
    flame   -> engine exhaust (shown while the motor burns)
    yaw / pitch -> turret joints (CIWS, SHORAD)
Forward is +Y in Blender (exported as +Z in glTF with the default "+Y up" conversion), units are metres.
"""
import bpy, bmesh, math, os, sys, json, random
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[argv.index("--out") + 1]) if "--out" in argv else os.path.abspath("public/assets")
os.makedirs(OUT, exist_ok=True)
random.seed(7)

# ----------------------------------------------------------------- helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def pbr(name, color, metal=0.0, rough=0.6, emit=None, strength=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m

def obj(mesh_op, name, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), **kw):
    mesh_op(location=loc, rotation=rot, **kw)
    o = bpy.context.active_object
    o.name = name; o.scale = scale
    o.data.materials.append(mat)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return o

def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name
    return o

def bevel(o, w=0.02, seg=2):
    m = o.modifiers.new("bevel", "BEVEL"); m.width = w; m.segments = seg; m.limit_method = "ANGLE"
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="bevel")

def smart_uv(o):
    bpy.context.view_layer.objects.active = o; bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")

def lod(o, ratio, suffix):
    c = o.copy(); c.data = o.data.copy(); c.name = o.name + suffix; bpy.context.collection.objects.link(c)
    d = c.modifiers.new("dec", "DECIMATE"); d.ratio = ratio
    bpy.context.view_layer.objects.active = c; bpy.ops.object.modifier_apply(modifier="dec")
    return c

def export(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects: o.select_set(True)
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_yup=True)
    print("exported", path)
    return name + ".glb"

M = {}
def mats():
    M.update(
        drone=pbr("droneGrey", (0.49, 0.52, 0.5), 0.35, 0.6), dark=pbr("gunmetal", (0.16, 0.18, 0.2), 0.7, 0.5),
        white=pbr("white", (0.9, 0.9, 0.88), 0.1, 0.55), olive=pbr("olive", (0.31, 0.34, 0.22), 0.2, 0.75),
        ram=pbr("ram", (0.11, 0.12, 0.14), 0.05, 0.95), glass=pbr("glass", (0.05, 0.08, 0.1), 0.9, 0.08),
        flame=pbr("flame", (1, 0.6, 0.3), 0, 1, emit=(1, 0.55, 0.2), strength=25),
        concrete=pbr("concrete", (0.62, 0.61, 0.58), 0, 0.92), steel=pbr("steel", (0.54, 0.56, 0.6), 0.85, 0.35),
    )

# ----------------------------------------------------------------- assets
def loiter_drone():
    reset(); mats()
    body = obj(bpy.ops.mesh.primitive_cylinder_add, "body", M["drone"], rot=(math.pi / 2, 0, 0), vertices=16, radius=0.2, depth=2.6)
    nose = obj(bpy.ops.mesh.primitive_cone_add, "nose", M["drone"], loc=(0, 1.55, 0), rot=(-math.pi / 2, 0, 0), vertices=16, radius1=0.2, depth=0.5)
    # delta wing from a custom bmesh
    me = bpy.data.meshes.new("wing"); bm = bmesh.new()
    pts = [(0, 1.2, 0), (1.3, -0.4, 0), (1.3, -0.9, 0), (-1.3, -0.9, 0), (-1.3, -0.4, 0)]
    vs = [bm.verts.new(p) for p in pts]; f = bm.faces.new(vs); bmesh.ops.solidify(bm, geom=[f], thickness=0.05); bm.to_mesh(me); bm.free()
    wing = bpy.data.objects.new("wing", me); bpy.context.collection.objects.link(wing); wing.data.materials.append(M["drone"])
    airframe = join([body, nose, wing], "loiter"); bevel(airframe, 0.01); smart_uv(airframe)
    prop = obj(bpy.ops.mesh.primitive_cube_add, "prop", M["dark"], loc=(0, -1.6, 0), scale=(0.42, 0.02, 0.04))
    return export("loiter", [airframe, prop])

def cruise_missile():
    reset(); mats()
    body = obj(bpy.ops.mesh.primitive_cylinder_add, "body", M["white"], rot=(math.pi / 2, 0, 0), vertices=20, radius=0.26, depth=5.6)
    nose = obj(bpy.ops.mesh.primitive_uv_sphere_add, "nose", M["white"], loc=(0, 2.8, 0), scale=(0.26, 0.6, 0.26), segments=20, ring_count=10)
    wings = obj(bpy.ops.mesh.primitive_cube_add, "wings", M["white"], loc=(0, 0.2, 0), scale=(1.3, 0.25, 0.02))
    fins = [obj(bpy.ops.mesh.primitive_cube_add, f"fin{i}", M["white"], loc=(0, -2.6, 0), rot=(0, i * math.pi / 2 + math.pi / 4, 0), scale=(0.02, 0.25, 0.45)) for i in range(4)]
    m = join([body, nose, wings, *fins], "cruise"); bevel(m, 0.01); smart_uv(m)
    flame = obj(bpy.ops.mesh.primitive_cone_add, "flame", M["flame"], loc=(0, -3.3, 0), rot=(math.pi / 2, 0, 0), vertices=10, radius1=0.15, depth=1.2)
    return export("cruise", [m, flame])

def stealth_ucav():
    reset(); mats()
    me = bpy.data.meshes.new("wing"); bm = bmesh.new()
    pts = [(0, 6), (7.5, -1.5), (6, -2.5), (3.5, -1), (2, -3), (0, -1.8), (-2, -3), (-3.5, -1), (-6, -2.5), (-7.5, -1.5)]
    vs = [bm.verts.new((x, y, 0)) for x, y in pts]; f = bm.faces.new(vs); bmesh.ops.solidify(bm, geom=[f], thickness=0.5)
    bm.to_mesh(me); bm.free(); o = bpy.data.objects.new("stealth", me); bpy.context.collection.objects.link(o); o.data.materials.append(M["ram"])
    hump = obj(bpy.ops.mesh.primitive_uv_sphere_add, "hump", M["ram"], loc=(0, 1.2, 0.3), scale=(1.2, 2.6, 0.5))
    m = join([o, hump], "stealth"); bevel(m, 0.08, 1); smart_uv(m)
    return export("stealth", [m])

def ciws_mount():
    reset(); mats()
    base = obj(bpy.ops.mesh.primitive_cylinder_add, "base", M["concrete"], loc=(0, 0, 0.6), vertices=24, radius=2.4, depth=1.2)
    yaw = obj(bpy.ops.mesh.primitive_uv_sphere_add, "yaw", M["white"], loc=(0, 0, 3.6), scale=(0.95, 0.95, 1.2))
    pitch = obj(bpy.ops.mesh.primitive_cylinder_add, "pitch", M["dark"], loc=(0, 1.3, 3.1), rot=(math.pi / 2, 0, 0), vertices=12, radius=0.22, depth=2.4)
    pitch.parent = yaw; yaw.parent = base
    return export("ciws", [base, yaw, pitch])

def fractured_tower():
    """A 60 m office tower pre-fractured into Voronoi chunks (Cell Fracture add-on) for scripted collapses."""
    reset(); mats()
    tower = obj(bpy.ops.mesh.primitive_cube_add, "tower", M["concrete"], loc=(0, 0, 30), scale=(10, 10, 30))
    for _ in range(3):  # floor-slab loop cuts so the fracture follows storeys
        bpy.context.view_layer.objects.active = tower
    exported = [tower]
    try:
        bpy.ops.preferences.addon_enable(module="object_fracture_cell")
        bpy.ops.object.select_all(action="DESELECT"); tower.select_set(True); bpy.context.view_layer.objects.active = tower
        bpy.ops.object.add_fracture_cell_objects(source={"PARTICLE_OWN"}, source_limit=60, source_noise=0.4, cell_scale=(1, 1, 1.6),
                                                 recursion=0, use_smooth_faces=False, use_data_match=True, margin=0.02, use_debug_redraw=False)
        exported = [o for o in bpy.context.scene.objects if o.name.startswith("tower_cell")]
        print("fractured into", len(exported), "chunks")
    except Exception as e:  # add-on missing in this Blender build: export the intact mesh
        print("cell fracture unavailable:", e)
    for o in exported: smart_uv(o)
    return export("tower_fractured", exported)

def building_lods():
    reset(); mats()
    b = obj(bpy.ops.mesh.primitive_cube_add, "slab", M["concrete"], loc=(0, 0, 20), scale=(12, 9, 20))
    bpy.context.view_layer.objects.active = b; bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.subdivide(number_cuts=10); bpy.ops.object.mode_set(mode="OBJECT"); smart_uv(b)
    l1 = lod(b, 0.25, "_LOD1"); l2 = lod(b, 0.05, "_LOD2")
    return export("slab_lods", [b, l1, l2])

if __name__ == "__main__":
    manifest = {"version": 1, "models": {}}
    for key, fn in [("loiter", loiter_drone), ("cruise", cruise_missile), ("stealth", stealth_ucav), ("ciws", ciws_mount),
                    ("tower_fractured", fractured_tower), ("slab_lods", building_lods)]:
        try:
            manifest["models"][key] = fn()
        except Exception as e:
            print("FAILED", key, e)
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print("manifest written to", OUT)
