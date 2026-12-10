# Meridian traffic-police drone ("Kestrel"): quadcopter for the Vigil roof carrier.
# Run: SIM_RENDER=1 python build_drone.py  -> Exports/Vehicles/Game/drone.glb (+ Documentation/Renders/Cars/drone.png)
# Front is +X (same as the cars). Named parts the game animates:
#   Drone_Rotor_0..3 (spin about Z), Drone_Blur_0..3 (motion discs), Drone_LED_R / Drone_LED_B (strobes), Drone_Cam (gimbal)
import bpy, bmesh, math, os
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "Exports", "Vehicles", "Game", "drone.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def mat(name, col, metal=0.0, rough=0.5, emit=None, estr=0.0, alpha=1.0, coat=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = rough
    if coat: b.inputs["Coat Weight"].default_value = coat
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = estr
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha; m.blend_method = 'BLEND'
    return m


M = dict(
    shell=mat("D_Shell_White", (0.92, 0.93, 0.95), rough=0.18, coat=1.0),
    belly=mat("D_Belly_Graphite", (0.03, 0.035, 0.04), rough=0.45),
    carbon=mat("D_Carbon", (0.012, 0.012, 0.014), metal=0.0, rough=0.38),
    motor=mat("D_Motor", (0.25, 0.26, 0.28), metal=1.0, rough=0.2),
    prop=mat("D_Prop", (0.015, 0.015, 0.02), rough=0.45),
    guard=mat("D_Guard_Yellow", (1.0, 0.62, 0.0), rough=0.3),
    blue=mat("D_Livery_Blue", (0.05, 0.22, 0.75), rough=0.3),
    yellow=mat("D_Livery_Yellow", (0.98, 0.78, 0.06), rough=0.3),
    glass=mat("D_Canopy", (0.02, 0.03, 0.05), metal=0.2, rough=0.04, coat=1.0),
    lens=mat("D_Lens", (0.01, 0.01, 0.012), metal=0.5, rough=0.02),
    led_r=mat("D_LED_Red", (0.6, 0.0, 0.0), emit=(1.0, 0.05, 0.03), estr=6),
    led_b=mat("D_LED_Blue", (0.0, 0.05, 0.6), emit=(0.1, 0.3, 1.0), estr=6),
    led_w=mat("D_LED_White", (0.9, 0.9, 0.9), emit=(1, 1, 1), estr=4),
    blur=mat("D_Prop_Blur", (0.05, 0.05, 0.06), rough=0.6, alpha=0.22),
)


class MB:
    """Collects geometry into one bmesh with per-face materials, then becomes one object."""
    def __init__(self):
        self.bm = bmesh.new(); self.mats = []

    def _mi(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)

    def _add(self, tmp, m, mtx):
        tmp.transform(mtx); mi = self._mi(m)
        for f in tmp.faces: f.material_index = mi
        me = bpy.data.meshes.new("t"); tmp.to_mesh(me); tmp.free()
        self.bm.from_mesh(me); bpy.data.meshes.remove(me)

    def box(self, size, loc=(0, 0, 0), rot=(0, 0, 0), m=None):
        t = bmesh.new(); bmesh.ops.create_cube(t, size=1.0)
        mtx = Matrix.Translation(loc) @ (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X')) @ Matrix.Diagonal((*size, 1))
        self._add(t, m, mtx)

    def cyl(self, r, h, loc=(0, 0, 0), rot=(0, 0, 0), m=None, segs=24, r2=None):
        t = bmesh.new(); bmesh.ops.create_cone(t, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h)
        mtx = Matrix.Translation(loc) @ (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
        self._add(t, m, mtx)

    def ell(self, size, loc=(0, 0, 0), m=None, segs=32, rings=16, zcut=None):
        t = bmesh.new(); bmesh.ops.create_uvsphere(t, u_segments=segs, v_segments=rings, radius=1.0)
        if zcut is not None:   # keep only the part above zcut (domes)
            bmesh.ops.delete(t, geom=[v for v in t.verts if v.co.z < zcut], context='VERTS')
        self._add(t, m, Matrix.Translation(loc) @ Matrix.Diagonal((*size, 1)))

    def torus(self, R, r, loc=(0, 0, 0), m=None, segs=40, rsegs=10):
        t = bmesh.new(); vs = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ring = []
            for j in range(rsegs):
                b = 2 * math.pi * j / rsegs
                ring.append(t.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
            vs.append(ring)
        for i in range(segs):
            for j in range(rsegs):
                t.faces.new((vs[i][j], vs[(i + 1) % segs][j], vs[(i + 1) % segs][(j + 1) % rsegs], vs[i][(j + 1) % rsegs]))
        self._add(t, m, Matrix.Translation(loc))

    def obj(self, name, loc=(0, 0, 0), smooth=True):
        me = bpy.data.meshes.new(name); self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(m)
        if smooth:
            for p in me.polygons: p.use_smooth = True
        ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob); ob.location = loc
        return ob


root = bpy.data.objects.new("Drone", None); scene.collection.objects.link(root)
def parent(ob): ob.parent = root; return ob

# ---- body: sleek shell, graphite belly, tinted canopy, police check band
b = MB()
b.ell((0.20, 0.13, 0.065), loc=(0, 0, 0.17), m=M["shell"], zcut=-0.15)
b.ell((0.19, 0.12, 0.045), loc=(0, 0, 0.155), m=M["belly"])
b.ell((0.085, 0.07, 0.045), loc=(0.07, 0, 0.215), m=M["glass"], zcut=0.0)
for k in range(8):   # yellow/blue check band round the sides
    x = -0.15 + k * 0.04
    for s in (1, -1):
        b.box((0.038, 0.004, 0.022), loc=(x, s * 0.118 * math.sqrt(max(0.05, 1 - (x / 0.2) ** 2)), 0.168), m=M["blue"] if k % 2 else M["yellow"])
b.box((0.05, 0.10, 0.03), loc=(-0.19, 0, 0.17), m=M["belly"])            # battery hatch / tail
parent(b.obj("Drone_Body"))

# ---- arms, motors, guards, skids
a = MB()
ARM = [(0.27, 0.27), (0.27, -0.27), (-0.27, -0.27), (-0.27, 0.27)]
for (x, y) in ARM:
    L = math.hypot(x, y); ang = math.atan2(y, x)
    a.box((L - 0.06, 0.03, 0.022), loc=(x / 2, y / 2, 0.175), rot=(0, 0, ang), m=M["carbon"])
    a.cyl(0.034, 0.05, loc=(x, y, 0.19), m=M["motor"], segs=24)
    a.cyl(0.036, 0.008, loc=(x, y, 0.163), m=M["carbon"], segs=24)
    a.torus(0.165, 0.008, loc=(x, y, 0.215), m=M["guard"], segs=48, rsegs=8)          # prop guard ring
    for k in range(3):                                                                # guard struts
        t = ang + math.pi + (k - 1) * 0.9
        a.box((0.15, 0.01, 0.008), loc=(x + math.cos(t) * 0.09, y + math.sin(t) * 0.09, 0.205), rot=(0, 0, t), m=M["carbon"])
for s in (1, -1):                                                                     # landing skids
    a.box((0.30, 0.018, 0.018), loc=(0, s * 0.11, 0.012), m=M["carbon"])
    for x in (-0.09, 0.09):
        a.box((0.016, 0.016, 0.13), loc=(x, s * 0.095, 0.075), rot=(s * 0.25, 0, 0), m=M["carbon"])
parent(a.obj("Drone_Frame"))

# ---- rotors (spin in game) and blur discs
for i, (x, y) in enumerate(ARM):
    r = MB()
    r.cyl(0.016, 0.02, loc=(0, 0, 0.0), m=M["motor"], segs=16)
    for s in (0, math.pi):
        r.box((0.15, 0.022, 0.004), loc=(math.cos(s) * 0.075, math.sin(s) * 0.075, 0.002), rot=(0.18 * (1 if s == 0 else -1), 0, s), m=M["prop"])
    parent(r.obj(f"Drone_Rotor_{i}", loc=(x, y, 0.222)))
    d = MB(); d.cyl(0.152, 0.002, m=M["blur"], segs=40)
    parent(d.obj(f"Drone_Blur_{i}", loc=(x, y, 0.223)))

# ---- gimbal camera under the nose
c = MB()
c.box((0.03, 0.05, 0.03), loc=(0, 0, 0.02), m=M["belly"])
c.ell((0.035, 0.035, 0.035), loc=(0, 0, -0.015), m=M["belly"])
c.cyl(0.018, 0.012, loc=(0.03, 0, -0.015), rot=(0, math.pi / 2, 0), m=M["lens"], segs=20)
parent(c.obj("Drone_Cam", loc=(0.12, 0, 0.11)))

# ---- lights: white nav lamps front, red/blue strobes on the rear arms
lw = MB()
for (x, y) in ARM[:2]: lw.ell((0.012, 0.012, 0.008), loc=(x, y, 0.162), m=M["led_w"])
lw.box((0.006, 0.06, 0.008), loc=(0.2, 0, 0.175), m=M["led_w"])
parent(lw.obj("Drone_LED_W"))
lr = MB(); lr.ell((0.014, 0.014, 0.01), loc=(ARM[3][0], ARM[3][1], 0.162), m=M["led_r"]); lr.box((0.02, 0.03, 0.012), loc=(-0.12, 0.05, 0.226), m=M["led_r"]); parent(lr.obj("Drone_LED_R"))
lb = MB(); lb.ell((0.014, 0.014, 0.01), loc=(ARM[2][0], ARM[2][1], 0.162), m=M["led_b"]); lb.box((0.02, 0.03, 0.012), loc=(-0.12, -0.05, 0.226), m=M["led_b"]); parent(lb.obj("Drone_LED_B"))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, use_selection=False)
print("EXPORTED", OUT)

if os.environ.get("SIM_RENDER"):
    for i in range(4): bpy.data.objects[f"Drone_Blur_{i}"].hide_render = True
    floor = bpy.data.meshes.new("floor"); fb = bmesh.new(); bmesh.ops.create_grid(fb, x_segments=1, y_segments=1, size=6); fb.to_mesh(floor); fb.free()
    fo = bpy.data.objects.new("Floor", floor); scene.collection.objects.link(fo); fo.data.materials.append(mat("Floor", (0.6, 0.62, 0.65), rough=0.6))
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); scene.collection.objects.link(cam); scene.camera = cam
    cam.location = (0.95, -0.75, 0.62); cam.data.lens = 50
    d = Vector((0, 0, 0.15)) - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    for loc, e in (((2, -2, 3), 600), ((-2, 1.5, 2), 250)):
        L = bpy.data.objects.new("L", bpy.data.lights.new("L", 'AREA')); L.data.energy = e; L.data.size = 2; L.location = loc
        L.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); scene.collection.objects.link(L)
    w = bpy.data.worlds.new("W"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.82, 0.86, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.6; scene.world = w
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 48; scene.render.resolution_x = 1280; scene.render.resolution_y = 720
    scene.render.filepath = os.path.join(ROOT, "Documentation", "Renders", "Cars", "drone.png")
    bpy.ops.render.render(write_still=True); print("RENDERED drone")
