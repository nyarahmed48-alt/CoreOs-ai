"""
Procedural vehicle generator (all brands and designs original / fictional).

SIM_CAR=<id from car_specs.py>   SIM_GAME=1 -> lighter game build (no engine, simplified seats,
subsurf 1) exported to Exports/Vehicles/Game/<id>.glb.  SIM_CAR=solenne SIM_GAME=0 -> hero showcase
build with engine bay, opening hood and the 8 inspection renders.

Axes: +X forward, +Y left, +Z up. 1 unit = 1 metre. Origin = ground, between axles.
Run:  python build_veyra_solenne.py            (env SIM_ROOT = AutomotiveSimulator dir)
      SIM_RENDER=0 to skip renders.
"""
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from car_specs import SPECS
import numpy as np
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree

ROOT = os.environ.get("SIM_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
DO_RENDER = os.environ.get("SIM_RENDER", "1") == "1"
CAR = os.environ.get("SIM_CAR", "solenne")
GAME = os.environ.get("SIM_GAME", "0") == "1"
S = SPECS[CAR]
HERO = CAR == "solenne" and not GAME
HOOD = HERO or os.environ.get("SIM_HOOD", "0") == "1"
P = "VEH_" + S["model"]
SAMPLES = int(os.environ.get("SIM_SAMPLES", "40"))
UP = Vector((0, 0, 1))

# ----------------------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'

def coll(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or scene.collection).children.link(c)
    return c

C_ROOT = coll(f"VEH_{S['brand']}_{S['model']}")
C_EXT = coll(f"{S['model']}_Exterior", C_ROOT)
C_GLASS = coll(f"{S['model']}_Glass", C_ROOT)
C_LIGHTS = coll(f"{S['model']}_Lights", C_ROOT)
C_WHEELS = coll(f"{S['model']}_Wheels", C_ROOT)
C_INT = coll(f"{S['model']}_Interior", C_ROOT)
C_ENG = coll(S["model"] + "_Engine", C_ROOT)
C_SOCK = coll(f"{S['model']}_Sockets", C_ROOT)
C_TMP = coll("_Cutters")
C_STUDIO = coll("Studio")

# ----------------------------------------------------------------------------- materials
def mat(name, color=(0.5, 0.5, 0.5), metallic=0.0, rough=0.5, coat=0.0, coat_rough=0.03,
        transmission=0.0, ior=1.45, emission=None, estr=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    b.inputs["IOR"].default_value = ior
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = coat_rough
    b.inputs["Transmission Weight"].default_value = transmission
    if emission:
        b.inputs["Emission Color"].default_value = (*emission, 1)
        b.inputs["Emission Strength"].default_value = estr
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
    m.diffuse_color = (*color, 1)
    return m

M = {}
M["paint"] = mat("M_Paint_" + S["model"], S["paint"], metallic=0.55 if max(S["paint"]) < 0.6 else 0.25, rough=0.32, coat=1.0)
M["bed"] = mat("M_BedLiner", (0.015, 0.015, 0.016), rough=0.9)
M["taxi_sign"] = mat("M_Light_TaxiSign", (1.0, 0.85, 0.3), emission=(1.0, 0.8, 0.25), estr=3)
M["head_lamp"] = mat("M_Light_Head", (1, 1, 1), emission=(1.0, 0.97, 0.9), estr=8)
M["brake_lamp"] = mat("M_Light_Brake", (0.4, 0.0, 0.0), emission=(1.0, 0.0, 0.0), estr=4)
M["gloss_black"] = mat("M_Trim_GlossBlack", (0.008, 0.008, 0.009), rough=0.08, coat=1.0)
M["satin_black"] = mat("M_Plastic_SatinBlack", (0.02, 0.02, 0.022), rough=0.55)
M["chrome"] = mat("M_Chrome", (0.9, 0.9, 0.92), metallic=1.0, rough=0.05)
M["dark_chrome"] = mat("M_Chrome_Dark", (0.25, 0.26, 0.28), metallic=1.0, rough=0.12)
M["glass"] = mat("M_Glass_Tinted", (0.55, 0.6, 0.62), rough=0.0, transmission=1.0, ior=1.5)
M["lens"] = mat("M_Lens_Clear", (0.95, 0.95, 0.95), rough=0.0, transmission=1.0, ior=1.45)
M["lamp_housing"] = mat("M_Lamp_Housing", (0.03, 0.03, 0.035), metallic=0.8, rough=0.2)
M["drl"] = mat("M_Light_DRL", (1, 1, 1), emission=(0.85, 0.92, 1.0), estr=25)
M["tail"] = mat("M_Light_Tail", (0.4, 0.0, 0.0), emission=(1.0, 0.02, 0.01), estr=12)
M["tail_lens"] = mat("M_Lens_TailRed", (0.25, 0.0, 0.005), rough=0.05, coat=1.0)
M["rubber"] = mat("M_Rubber_Tyre", (0.025, 0.025, 0.025), rough=0.85)
M["rim"] = mat("M_Alloy_Graphite", (0.12, 0.125, 0.13), metallic=1.0, rough=0.28)
M["rim_machined"] = mat("M_Alloy_Machined", (0.8, 0.8, 0.82), metallic=1.0, rough=0.18)
M["disc"] = mat("M_Brake_Disc", (0.35, 0.35, 0.36), metallic=1.0, rough=0.45)
M["caliper"] = mat("M_Brake_Caliper_Bronze", (0.45, 0.25, 0.08), metallic=0.6, rough=0.3, coat=0.6)
M["grille"] = mat("M_Grille_Mesh", (0.01, 0.01, 0.012), metallic=0.5, rough=0.35)
M["leather"] = mat("M_Leather_Cognac", (0.22, 0.075, 0.025), rough=0.55, coat=0.15, coat_rough=0.4)
M["leather_black"] = mat("M_Leather_Black", (0.018, 0.016, 0.015), rough=0.5)
M["carpet"] = mat("M_Carpet_Charcoal", (0.03, 0.03, 0.032), rough=0.95)
M["alu"] = mat("M_Aluminium_Brushed", (0.7, 0.7, 0.72), metallic=1.0, rough=0.25)
M["ambient"] = mat("M_Light_Ambient", (0.05, 0.08, 0.12), emission=(0.25, 0.6, 1.0), estr=1.5)
M["eng_alu"] = mat("M_Engine_CastAlu", (0.55, 0.56, 0.57), metallic=1.0, rough=0.45)
M["eng_cover"] = mat("M_Engine_CoverCrinkle", (0.05, 0.05, 0.055), metallic=0.3, rough=0.6)
M["eng_red"] = mat("M_Engine_AccentRed", (0.5, 0.02, 0.02), rough=0.3, coat=1.0)
M["exhaust"] = mat("M_Exhaust_HeatSteel", (0.42, 0.3, 0.22), metallic=1.0, rough=0.35)
M["hose"] = mat("M_Hose_Rubber", (0.02, 0.02, 0.02), rough=0.7)
M["coolant"] = mat("M_Reservoir_Translucent", (0.9, 0.9, 0.85), rough=0.3, transmission=0.6)
M["radiator"] = mat("M_Radiator_Core", (0.08, 0.08, 0.085), metallic=0.8, rough=0.5)
M["bay"] = mat("M_EngineBay_Paint", (0.02, 0.025, 0.04), metallic=0.3, rough=0.45)
M["cabin_cut"] = mat("M_Interior_Trim", (0.02, 0.02, 0.02), rough=0.6)
M["badge"] = mat("M_Badge_Chrome", (0.95, 0.93, 0.88), metallic=1.0, rough=0.08)
M["disc_dark"] = mat("M_Brake_DiscVent", (0.03, 0.03, 0.03), metallic=0.6, rough=0.6)
M["hat"] = mat("M_Brake_Hat", (0.08, 0.08, 0.085), metallic=0.7, rough=0.4)
M["pad"] = mat("M_Brake_Pad", (0.05, 0.045, 0.04), rough=0.9)
M["tyre_letter"] = mat("M_Tyre_Lettering", (0.35, 0.35, 0.35), rough=0.7)
M["washer"] = mat("M_Reservoir_Washer", (0.15, 0.4, 0.9), rough=0.3, transmission=0.5)
M["yellow"] = mat("M_Plastic_Yellow", (0.95, 0.7, 0.05), rough=0.4)
M["red_plastic"] = mat("M_Plastic_Red", (0.7, 0.03, 0.02), rough=0.4)
M["hv"] = mat("M_Cable_HV_Orange", (0.95, 0.35, 0.02), rough=0.45)
M["copper"] = mat("M_Copper", (0.85, 0.45, 0.25), metallic=1.0, rough=0.3)
M["headliner"] = mat("M_Headliner_Fabric", (0.36, 0.35, 0.33), rough=0.95)
M["button"] = mat("M_Button_Backlit", (0.035, 0.037, 0.042), rough=0.35, emission=(0.6, 0.8, 1.0), estr=0.08)
M["dome"] = mat("M_Light_Dome", (0.8, 0.78, 0.7), emission=(1.0, 0.95, 0.85), estr=0.3)
M["mirror_glass"] = mat("M_Mirror_Glass", (0.6, 0.62, 0.65), metallic=1.0, rough=0.02)
M["stitch"] = mat("M_Leather_Stitch", (0.35, 0.30, 0.24), rough=0.6)
M["hazard"] = mat("M_Button_Hazard", (0.6, 0.02, 0.02), emission=(1.0, 0.1, 0.05), estr=0.5)
M["belt"] = mat("M_SeatBelt", (0.06, 0.06, 0.065), rough=0.8)
M["perf"] = mat("M_Leather_Perforated", tuple(c * 0.75 for c in (0.22, 0.075, 0.025)), rough=0.7)
M["wiper"] = mat("M_Wiper_Black", (0.012, 0.012, 0.013), rough=0.6)
M["bar_r"] = mat("M_Light_BarR", (0.5, 0.0, 0.0), emission=(1.0, 0.02, 0.02), estr=3)
M["bar_b"] = mat("M_Light_BarB", (0.0, 0.05, 0.5), emission=(0.05, 0.2, 1.0), estr=3)
M["bar_a"] = mat("M_Light_BarA", (0.5, 0.3, 0.0), emission=(1.0, 0.55, 0.0), estr=3)
M["bar_w"] = mat("M_Light_BarW", (0.8, 0.8, 0.8), emission=(1.0, 1.0, 1.0), estr=1)
LIV = {"traffic": (0.98, 0.78, 0.02), "police": (0.92, 0.92, 0.92), "dot": (0.95, 0.55, 0.02), "medic": (0.75, 0.03, 0.03), "bus": (0.98, 0.78, 0.02), "sweeper": (0.95, 0.42, 0.02)}
if S.get("livery"):
    M["livery"] = mat("M_Livery_" + S["livery"], LIV[S["livery"]], rough=0.35, coat=1.0)
    M["livery2"] = mat("M_Livery_Blue", (0.02, 0.12, 0.55), rough=0.35, coat=1.0)

# carbon fibre (procedural weave, exported as base colour only)
def carbon():
    m = mat("M_CarbonFibre", (0.02, 0.02, 0.02), metallic=0.2, rough=0.3, coat=1.0)
    nt = m.node_tree
    chk = nt.nodes.new("ShaderNodeTexChecker"); chk.inputs["Scale"].default_value = 250
    chk.inputs["Color1"].default_value = (0.015, 0.015, 0.017, 1)
    chk.inputs["Color2"].default_value = (0.06, 0.06, 0.065, 1)
    nt.links.new(chk.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m
M["carbon"] = carbon()

# ----------------------------------------------------------------------------- mesh builder
def frame(n, up=UP):
    n = n.normalized()
    x = up.cross(n)
    if x.length < 1e-4:
        x = Vector((1, 0, 0))
    x.normalize()
    y = n.cross(x).normalized()
    return Matrix((x, y, n)).transposed()  # columns x,y,z

def loc_rot_scale(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return Matrix.LocRotScale(Vector(loc), Euler(rot).to_quaternion(), Vector(scale))

class MB:
    """Accumulates many parts into one mesh (fewer draw calls on mobile)."""
    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []

    def _mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def _tag(self, n0, m, smooth):
        idx = self._mi(m)
        for f in self.new_faces(n0):
            f.material_index = idx
            f.smooth = smooth

    def _n(self):
        """Snapshot of the faces that exist now. BMesh reuses freed slots, so 'faces[n:]' is not 'the new ones'."""
        self.bm.faces.ensure_lookup_table()
        return frozenset(self.bm.faces)

    def new_faces(self, n0):
        self.bm.faces.ensure_lookup_table()
        if isinstance(n0, frozenset): return [f for f in self.bm.faces if f not in n0]
        return list(self.bm.faces[n0:])

    def box(self, size, loc=(0, 0, 0), rot=(0, 0, 0), m=None, smooth=False, matrix=None):
        n0 = self._n()
        mtx = (matrix or Matrix()) @ loc_rot_scale(loc, rot, size)
        bmesh.ops.create_cube(self.bm, size=1.0, matrix=mtx)
        self._tag(n0, m, smooth)

    def cyl(self, r, depth, loc=(0, 0, 0), rot=(0, 0, 0), m=None, segs=24, r2=None, smooth=True, matrix=None):
        n0 = self._n()
        mtx = (matrix or Matrix()) @ loc_rot_scale(loc, rot)
        bmesh.ops.create_cone(self.bm, cap_ends=True, segments=segs, radius1=r,
                              radius2=r if r2 is None else r2, depth=depth, matrix=mtx)
        self._tag(n0, m, smooth)

    def sphere(self, r, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), m=None, segs=24, matrix=None):
        n0 = self._n()
        mtx = (matrix or Matrix()) @ loc_rot_scale(loc, rot, scale)
        bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=segs // 2, radius=r, matrix=mtx)
        self._tag(n0, m, True)

    def lathe(self, prof, segs=48, m=None, matrix=None, closed=True, smooth=True):
        """Revolve (radius, height) profile around local Z."""
        n0 = self._n()
        mtx = matrix or Matrix()
        rings = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            rings.append([self.bm.verts.new(mtx @ Vector((r * ca, r * sa, h))) for r, h in prof])
        n = len(prof)
        for i in range(segs):
            a, b = rings[i], rings[(i + 1) % segs]
            for j in range(n if closed else n - 1):
                k = (j + 1) % n
                try:
                    self.bm.faces.new((a[j], b[j], b[k], a[k]))
                except ValueError:
                    pass
        self._tag(n0, m, smooth)

    def torus(self, R, r, m=None, matrix=None, segs=48, rsegs=12):
        prof = [(R + r * math.cos(2 * math.pi * i / rsegs), r * math.sin(2 * math.pi * i / rsegs)) for i in range(rsegs)]
        self.lathe(prof, segs, m, matrix)

    def prism(self, pts, depth, m=None, matrix=None):
        n0 = self._n()
        mtx = matrix or Matrix()
        top = [self.bm.verts.new(mtx @ Vector((x, y, depth))) for x, y in pts]
        bot = [self.bm.verts.new(mtx @ Vector((x, y, 0))) for x, y in pts]
        self.bm.faces.new(top)
        self.bm.faces.new(list(reversed(bot)))
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            self.bm.faces.new((bot[i], bot[j], top[j], top[i]))
        self._tag(n0, m, False)

    def add_mesh(self, me, matrix, m, smooth=False):
        n0 = self._n()
        tmp = me.copy(); tmp.transform(matrix)
        self.bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
        self._tag(n0, m, smooth)

    def pipe(self, pts, r, m=None, cyclic=False, res=16):
        cu = bpy.data.curves.new("tmp_pipe", 'CURVE'); cu.dimensions = '3D'
        cu.bevel_depth = r; cu.bevel_resolution = 3; cu.resolution_u = res
        sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
        for bp, p in zip(sp.bezier_points, pts):
            bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
        sp.use_cyclic_u = cyclic
        cu.use_fill_caps = not cyclic
        ob = bpy.data.objects.new("tmp_pipe", cu); scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
        self.add_mesh(me, Matrix(), m, smooth=True)
        bpy.data.meshes.remove(me)

    def obj(self, name, collection, loc=(0, 0, 0), mods=()):
        me = bpy.data.meshes.new(name)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-6) if False else None
        self.bm.to_mesh(me); self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        ob.location = loc
        collection.objects.link(ob)
        for kind, kw in mods:
            md = ob.modifiers.new(kind, kind)
            for k, v in kw.items():
                setattr(md, k, v)
        return ob

def soft(width=0.01, segs=3, sub=0):
    mods = [('BEVEL', dict(width=width, segments=segs, limit_method='ANGLE'))]
    if sub:
        mods.append(('SUBSURF', dict(levels=sub, render_levels=sub)))
    return mods

def bake(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear()
    old = ob.data
    ob.data = me
    me.name = ob.name
    if old.users == 0:
        bpy.data.meshes.remove(old)

def text_mesh(txt, size, depth, spacing=1.0):
    cu = bpy.data.curves.new("tmp_txt", 'FONT')
    cu.body = txt; cu.size = size; cu.extrude = depth; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    cu.space_character = spacing
    ob = bpy.data.objects.new("tmp_txt", cu); scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    return me

# ----------------------------------------------------------------------------- profiles
def interp(keys, x):
    xs = [k[0] for k in keys]; ys = [k[1] for k in keys]
    if x <= xs[0]: return ys[0]
    if x >= xs[-1]: return ys[-1]
    i = max(j for j in range(len(xs) - 1) if xs[j] <= x)
    x0, x1 = xs[i], xs[i + 1]; t = (x - x0) / (x1 - x0)
    p1, p2 = ys[i], ys[i + 1]
    m1 = (p2 - ys[i - 1]) / (x1 - xs[i - 1]) * (x1 - x0) if i > 0 else (p2 - p1)
    m2 = (ys[i + 2] - p1) / (xs[i + 2] - x0) * (x1 - x0) if i + 2 < len(xs) else (p2 - p1)
    t2, t3 = t * t, t * t * t
    return (2*t3 - 3*t2 + 1)*p1 + (t3 - 2*t2 + t)*m1 + (-2*t3 + 3*t2)*p2 + (t3 - t2)*m2

LEN = S["L"]
ZB, ZT, HW, ZTOP = S["ZB"], S["ZT"], S["HW"], S["ZTOP"]
zb = lambda x: interp(ZB, x)
zt = lambda x: interp(ZT, x)
hw = lambda x: interp(HW, x)
AXLE_F, AXLE_R = S["axles"]
WHEEL_R = S["wheel_r"]
TRACK_F, TRACK_R = S["track"]
GH0, GH1 = S["GH"]
SUBD = 1 if GAME else 2
WANT_INTERIOR = True

# ----------------------------------------------------------------------------- body shell
def body_section(x):
    b, t, w = zb(x), zt(x), hw(x)
    h = t - b; cr = 0.035; s1, s2 = S["shoulder"]
    right = [(0, b), (0.6*w, b), (0.9*w, b + 0.01), (0.975*w, b + 0.06), (w, b + 0.30*h),
             (w, b + 0.62*h), (0.985*w, b + 0.82*h), (s1*w, t - 0.015), (s2*w, t),
             (0.5*w, t + cr*0.8), (0, t + cr)]
    left = [(-y, z) for y, z in reversed(right[1:-1])]
    return [Vector((x, y, z)) for y, z in right + left]

def build_body():
    bm = bmesh.new()
    n = 72
    xs = [LEN * (0.5*s + 0.5*math.sin(math.pi/2*s)) for s in np.linspace(-1, 1, n)]
    rings = [[bm.verts.new(p) for p in body_section(x)] for x in xs]
    k = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for j in range(k):
            bm.faces.new((a[j], a[(j+1) % k], b[(j+1) % k], b[j]))
    bm.faces.new(rings[0]); bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = True
    me = bpy.data.meshes.new(P + "_Body"); bm.to_mesh(me); bm.free()
    me.materials.append(M["paint"])
    ob = bpy.data.objects.new(P + "_Body", me); C_EXT.objects.link(ob)
    return ob

def cutter(name, mb_fn, material):
    mb = MB(); mb_fn(mb, material)
    ob = mb.obj(name, C_TMP); ob.hide_render = True; ob.display_type = 'WIRE'
    return ob

def boolean(ob, cut, op='DIFFERENCE'):
    md = ob.modifiers.new(cut.name, 'BOOLEAN'); md.object = cut; md.operation = op
    md.solver = 'EXACT'
    try: md.material_mode = 'TRANSFER'
    except Exception: pass
    return md

body = build_body()

def arches(mb, m):
    for ax, tr in ((AXLE_F, TRACK_F), (AXLE_R, TRACK_R)):
        for s in (1, -1):
            mb.cyl(WHEEL_R + 0.05, 0.60, loc=(ax, s*(tr + 0.105), WHEEL_R + 0.014), rot=(math.pi/2, 0, 0), m=m, segs=64)
cuts = [cutter("CUT_Arches", arches, M["satin_black"])]

# interior pocket: dash sits under the windshield base, floor follows the car
DZ = zt(GH1) - 0.935
DX = GH1 - 1.0
SY = (hw(0.0) - 0.155) / 0.80
FLOOR = 0.35 + DZ
cab_x0 = GH0 + 0.17 if S["bed"] is None else GH0 + 0.06
cab_len = (GH1 - 0.08) - cab_x0
cuts.append(cutter("CUT_Cabin", lambda mb, m: mb.box((cab_len, 2*0.80*SY, 1.70), loc=(cab_x0 + cab_len/2, 0, FLOOR + 0.85), m=m), M["cabin_cut"]))
if S["bed"]:
    bx0, bx1, bz = S["bed"]
    cuts.append(cutter("CUT_Bed", lambda mb, m: mb.box((bx1 - bx0, 2*(hw(-1.5) - 0.07), 1.0), loc=((bx0 + bx1)/2, 0, bz + 0.5), m=m), M["bed"]))

if HOOD:
    if HERO: HOOD_X0, HOOD_X1, HOOD_Z0, HOOD_Z1 = 0.98, 2.16, 0.892, 0.745
    else:
        HOOD_X0 = GH1 - 0.02; HOOD_X1 = S["ZT"][-3][0] + 0.06
        HOOD_Z0 = zt(HOOD_X0) - 0.04; HOOD_Z1 = zt(HOOD_X1) - 0.05
    BAY_L = HOOD_X1 - HOOD_X0 - 0.06; BAY_X = (HOOD_X0 + HOOD_X1) / 2 + 0.03
    BAY_W = min(1.16 * SY, 2 * hw(BAY_X) - 0.42)
    hood_ang = math.atan2(HOOD_Z0 - HOOD_Z1, HOOD_X1 - HOOD_X0)
    def hoodbox(mb, m):
        mtx = Matrix.Translation((HOOD_X0, 0, HOOD_Z0)) @ Matrix.Rotation(hood_ang, 4, 'Y')
        mb.box((HOOD_X1 - HOOD_X0, 1.58, 0.6), loc=((HOOD_X1 - HOOD_X0)/2, 0, 0.3), m=m, matrix=mtx)
    cut_hood = cutter("CUT_Hood", hoodbox, M["bay"])
    cut_bay = cutter("CUT_Bay", lambda mb, m: mb.box((BAY_L, BAY_W, 1.0), loc=(BAY_X, 0, (0.28 if HERO else FLOOR - 0.07) + 0.5), m=m), M["bay"])
    cuts += [cut_hood, cut_bay]
    hood = bpy.data.objects.new(P + "_Hood", body.data); C_EXT.objects.link(hood)
    hood.modifiers.new("Sub", 'SUBSURF').levels = 2
    boolean(hood, cut_hood, 'INTERSECT')
    bake(hood)

sub = body.modifiers.new("Sub", 'SUBSURF'); sub.levels = SUBD; sub.render_levels = SUBD
for c in cuts:
    boolean(body, c)
bake(body)

# ----------------------------------------------------------------------------- greenhouse
def build_greenhouse():
    bm = bmesh.new()
    xs = np.linspace(GH0, GH1, max(40, int((GH1 - GH0) * 12)))
    G = S["glass"]
    rings = []
    for x in xs:
        z0 = zt(x) - 0.03; top = interp(ZTOP, x); h = top - z0
        wb = S["gh_w"] * hw(x); wt = wb - S["tumble"] * min(1.0, h / 0.4)
        right = [(wb, z0), (wb - 0.25*(wb - wt), z0 + 0.45*h), (wt, top - min(0.05, 0.4*h)),
                 (0.75*wt, top - 0.004), (0.35*wt, top + 0.008), (0, top + 0.012)]
        left = [(-y, z) for y, z in reversed(right[:-1])]
        rings.append([bm.verts.new((x, y, z)) for y, z in right + left])
    k = len(rings[0])
    mats = [M["paint"], M["glass"], M["gloss_black"]]
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        xm = 0.5 * (xs[i] + xs[i+1])
        for j in range(k - 1):
            f = bm.faces.new((a[j], b[j], b[j+1], a[j+1]))
            seg = min(j, k - 2 - j)
            mi = 0
            if seg in (0, 1):
                if G["side"][0] < xm < G["side"][1]:
                    mi = 2 if (G["b"] and G["b"][0] < xm < G["b"][1]) else 1
            elif seg == 2:
                mi = 0
            else:
                mi = 1 if (xm > G["ws"] or xm < G["rw"]) else (0 if S["taxi_sign"] or S["roof_rails"] or S["bed"] or S["id"] == "haul" else 2)
            f.material_index = mi; f.smooth = True
    bm.faces.new(rings[0]).material_index = 0
    bm.faces.new(list(reversed(rings[-1]))).material_index = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = True
    me = bpy.data.meshes.new(P + "_Greenhouse"); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    ob = bpy.data.objects.new(P + "_Greenhouse", me); C_EXT.objects.link(ob)
    ob.modifiers.new("Sub", 'SUBSURF').levels = SUBD
    bake(ob)
    return ob

greenhouse = build_greenhouse()

def split_material(ob, m, name, collection):
    """Move faces using material m into their own object (glass sorts separately in engines)."""
    idx = [i for i, s in enumerate(ob.data.materials) if s == m][0]
    me2 = ob.data.copy(); me2.name = name
    for target, keep in ((ob.data, False), (me2, True)):
        bm = bmesh.new(); bm.from_mesh(target)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.material_index == idx) != keep], context='FACES')
        bm.to_mesh(target); bm.free()
    o2 = bpy.data.objects.new(name, me2); collection.objects.link(o2)
    sol = o2.modifiers.new("Thickness", 'SOLIDIFY'); sol.thickness = 0.005
    return o2

glass = split_material(greenhouse, M["glass"], P + "_Glass", C_GLASS)
M["pillar"] = mat("M_Pillar_Trim", (0.05, 0.05, 0.055), rough=0.85)
while len(greenhouse.data.materials) < 6: greenhouse.data.materials.append(M["pillar"])
_sol = greenhouse.modifiers.new("InnerTrim", 'SOLIDIFY'); _sol.thickness = 0.014; _sol.offset = -1
_sol.material_offset = 3; _sol.material_offset_rim = 3; _sol.use_rim = True

# ----------------------------------------------------------------------------- surface tools (raycast onto body)
def make_bvh(objs):
    bm = bmesh.new()
    for o in objs:
        me = o.data.copy(); me.transform(o.matrix_world); bm.from_mesh(me); bpy.data.meshes.remove(me)
    return BVHTree.FromBMesh(bm)

BVH = make_bvh([body, hood] if HOOD else [body])
BVH_GH = make_bvh([greenhouse])

def hit(origin, direction, bvh=None):
    d = Vector(direction).normalized()
    p, n, _, _ = (bvh or BVH).ray_cast(Vector(origin), d)
    if p is None:
        return None
    if n.dot(d) > 0: n = -n
    return p, n

def strip(mb, origins, direction, half_w, off, m, depth=0.01, bvh=None, outward=False):
    """Conforming slab along the surface: lights, trims, shut lines."""
    hits = [h for o in origins for h in [hit(o, direction, bvh)] if h and (h[0] - Vector(o)).length < 3.2]   # a ray that misses the near face must not land on the far side of the car
    if outward:   # make the normal face back along the ray (out of the body)
        dv = Vector(direction); hits = [(p_, -n_ if n_.dot(dv) > 0 else n_) for p_, n_ in hits]
    if len(hits) < 2: return
    n0 = mb._n(); front, back = [], []
    for i, (p, n) in enumerate(hits):
        a = hits[max(i-1, 0)][0]; b = hits[min(i+1, len(hits)-1)][0]
        t = (b - a).normalized(); side = n.cross(t).normalized()
        for lst, o in ((front, off), (back, off - depth)):
            lst.append((mb.bm.verts.new(p + n*o + side*half_w), mb.bm.verts.new(p + n*o - side*half_w)))
    for i in range(len(hits) - 1):
        (fa, fb), (fc, fd) = front[i], front[i+1]
        (ba, bb), (bc, bd) = back[i], back[i+1]
        for q in ((fa, fc, fd, fb), (ba, bb, bd, bc), (fa, ba, bc, fc), (fb, fd, bd, bb)):
            mb.bm.faces.new(q)
    for (fa, fb), (ba, bb), rev in ((front[0], back[0], False), (front[-1], back[-1], True)):
        q = (fa, fb, bb, ba); mb.bm.faces.new(tuple(reversed(q)) if rev else q)
    mb._tag(n0, m, True)
    bmesh.ops.recalc_face_normals(mb.bm, faces=mb.new_faces(n0))

# ----------------------------------------------------------------------------- logo
def logo(mb, mtx, m, depth=0.004, size=0.045):
    """Brand emblem: ring + V chevron + horizon bar (shared emblem geometry, brand shown in wordmarks)."""
    Sm = Matrix.Scale(size, 4)
    N = 48
    for i in range(N):
        a0, a1 = 2*math.pi*i/N, 2*math.pi*(i+1)/N
        pts = [(math.cos(a0), math.sin(a0)), (math.cos(a1), math.sin(a1)),
               (0.86*math.cos(a1), 0.86*math.sin(a1)), (0.86*math.cos(a0), 0.86*math.sin(a0))]
        mb.prism(pts, depth/size, m, mtx @ Sm)
    if S["brand"] == "Veyra":
        mb.prism([(-0.62, 0.52), (0.0, -0.66), (0.0, -0.30), (-0.38, 0.52)], 1.3*depth/size, m, mtx @ Sm)
        mb.prism([(0.62, 0.52), (0.38, 0.52), (0.0, -0.30), (0.0, -0.66)], 1.3*depth/size, m, mtx @ Sm)
        mb.prism([(-0.84, 0.04), (0.84, 0.04), (0.84, 0.12), (-0.84, 0.12)], 1.15*depth/size, m, mtx @ Sm)
    elif S["brand"] == "Kestrel":   # bird wing: two swept blades
        mb.prism([(-0.75, 0.25), (0.0, -0.05), (0.75, 0.25), (0.0, 0.18)], 1.3*depth/size, m, mtx @ Sm)
        mb.prism([(-0.55, -0.15), (0.0, -0.45), (0.55, -0.15), (0.0, -0.25)], 1.3*depth/size, m, mtx @ Sm)
    elif S["brand"] == "Brannock":  # mountain peaks
        mb.prism([(-0.75, -0.45), (-0.25, 0.45), (0.05, -0.05), (0.30, 0.25), (0.75, -0.45)], 1.3*depth/size, m, mtx @ Sm)
    elif S["brand"] == "Corvan":    # C with arrow
        mb.prism([(-0.55, -0.12), (0.55, -0.12), (0.55, 0.12), (-0.55, 0.12)], 1.3*depth/size, m, mtx @ Sm)
        mb.prism([(0.25, 0.40), (0.70, 0.0), (0.25, -0.40)], 1.3*depth/size, m, mtx @ Sm)
    else:                            # Aurex: star / diamond
        mb.prism([(0.0, 0.72), (0.22, 0.0), (0.0, -0.72), (-0.22, 0.0)], 1.3*depth/size, m, mtx @ Sm)
        mb.prism([(0.72, 0.0), (0.0, 0.22), (-0.72, 0.0), (0.0, -0.22)], 1.2*depth/size, m, mtx @ Sm)

def on_surface(origin, direction, bvh=None, off=0.0):
    h = hit(origin, direction, bvh)
    if h is None: return None
    p, n = h
    return Matrix.Translation(p + n*off) @ frame(n).to_4x4()

# ----------------------------------------------------------------------------- exterior details
ext = MB()
FX = LEN + 1.5
hl_z, hl_y0, hl_y1 = S["head"]
V9 = S.get("head_style") in ("wrap", "quad", "split2", "cring", "retro")
if V9:   # one coherent face: lamp band tucked under the hood edge, grille filling the gap between the lamps
    hl_z = min(hl_z, zt(LEN - 0.18) - 0.125)
    hl_y0 = max(hl_y0, 0.30); hl_y1 = max(hl_y1, hl_y0 + 0.36)
for s in (1, -1):
    for x in S["doors"]:
        strip(ext, [(x, s*3, z) for z in np.linspace(S["sill_z"], zt(x) - 0.03, 24)], (0, -s, 0), 0.0022, 0.0008, M["gloss_black"], depth=0.006)
    strip(ext, [(x, s*3, S["sill_z"]) for x in np.linspace(min(S["doors"]), max(S["doors"]), 30)], (0, -s, 0), 0.0022, 0.0008, M["gloss_black"], depth=0.006)
    strip(ext, [(x, s*3, S["sill_z"] - 0.055) for x in np.linspace(AXLE_R + WHEEL_R + 0.08, AXLE_F - WHEEL_R - 0.07, 30)], (0, -s, 0), 0.035, 0.004, M["gloss_black"], depth=0.02)
    for xa, xb in S["handles"]:
        strip(ext, [(x, s*3, S["handle_z"]) for x in np.linspace(xa, xb, 8)], (0, -s, 0), 0.011, 0.003, M["chrome"])
    if S["trunk_x"] is not None:
        strip(ext, [(x, s*0.80*hw(-1.6)/0.95, 3) for x in np.linspace(S["trunk_x"], -LEN + 0.12, 16)], (0, 0, -1), 0.0022, 0.0008, M["gloss_black"], depth=0.006)
    strip(ext, [(FX, s*y, S["intake"]) for y in np.linspace(0.46, 0.84, 12) * hw(LEN - 0.2) / 0.95], (-1, 0, 0), 0.05, 0.004, M["grille"], depth=0.03)
    mx, my, mz = S["mirror"]; my *= s
    ext.sphere(1.0, loc=(mx, my, mz), scale=(0.075, 0.115, 0.062), m=M["paint"])
    ext.cyl(1.0, 0.004, m=M["chrome"], segs=32, matrix=loc_rot_scale((mx - 0.068, my, mz), (0, math.pi/2, 0), (0.055, 0.10, 1.0)))
    ext.box((0.05, abs(my) - S["gh_w"]*hw(mx) + 0.04, 0.025), loc=(mx + 0.02, s*(abs(my) + S["gh_w"]*hw(mx))/2 - s*0.03, mz - 0.04), m=M["gloss_black"])
    strip(ext, [(mx + 0.04, my + s*0.1*t, mz - 0.03) for t in np.linspace(-0.3, 1, 8)], (0, 0, 1), 0.004, 0.0, M["drl"])
if S["trunk_x"] is not None:
    strip(ext, [(S["trunk_x"], y, 3) for y in np.linspace(-0.80, 0.80, 24) * hw(-1.6)/0.95], (0, 0, -1), 0.0022, 0.0008, M["gloss_black"], depth=0.006)
if S["rear_line_z"]:
    strip(ext, [(-FX, y, S["rear_line_z"]) for y in np.linspace(-0.80, 0.80, 24) * hw(-LEN+0.1)/0.9], (1, 0, 0), 0.0022, 0.0008, M["gloss_black"], depth=0.006)
gz, gw = S["grille"]; gh = S["grille_h"]
if V9:   # v9 fronts: grille spans between the lamps at lamp height; full-width lower intake
    HS9 = S["head_style"]
    gw = hl_y0 - 0.05
    gz, gh = (hl_z - 0.06, 0.11) if HS9 == "split2" else (hl_z - 0.01, 0.095 if HS9 != "retro" else 0.075)
    iz = S["intake"]; iw = 0.72 * hw(LEN - 0.15)
    strip(ext, [(FX, y, iz) for y in np.linspace(-iw, iw, 30)], (-1, 0, 0), 0.06, 0.003, M["grille"], depth=0.025, outward=True)
    strip(ext, [(FX, y, iz + 0.068) for y in np.linspace(-iw, iw, 30)], (-1, 0, 0), 0.008, 0.005, M["chrome"], depth=0.01, outward=True)
    for s_ in (1, -1):   # air curtains at the bumper corners
        strip(ext, [(FX, s_*y, iz + 0.01) for y in np.linspace(iw + 0.03, min(iw + 0.17, 0.97 * hw(LEN - 0.12)), 6)], (-1, 0, 0), 0.045, 0.004, M["gloss_black"], depth=0.02, outward=True)
strip(ext, [(FX, y, gz) for y in np.linspace(-gw, gw, 20)], (-1, 0, 0), gh + 0.015, 0.004, M["chrome"], depth=0.03)
strip(ext, [(FX, y, gz) for y in np.linspace(-gw + 0.02, gw - 0.02, 20)], (-1, 0, 0), gh, 0.007, M["grille"], depth=0.03)
for z in np.linspace(gz - gh*0.8, gz + gh*0.8, max(3, int(gh / 0.017))):
    strip(ext, [(FX, y, z) for y in np.linspace(-gw + 0.03, gw - 0.03, 20)], (-1, 0, 0), 0.004, 0.011, M["dark_chrome"], depth=0.01)
dw = hw(-LEN + 0.15) * 0.82
strip(ext, [(-FX, y, S["diffuser"]) for y in np.linspace(-dw, dw, 24)], (1, 0, 0), 0.07, 0.004, M["carbon"] if S["lip"] else M["satin_black"], depth=0.04)
for y in S["exhaust"]:
    h_ = hit((-FX, y, S["exhaust_z"]), (1, 0, 0))
    if h_:
        ext.lathe([(0.042, -0.05), (0.046, -0.05), (0.046, 0.035), (0.040, 0.04), (0.036, 0.0), (0.036, -0.05)],
                  32, M["dark_chrome"], Matrix.Translation(h_[0]) @ Euler((0, -math.pi/2, 0)).to_matrix().to_4x4())
if S["lip"] and S["trunk_x"] is not None:
    strip(ext, [(-LEN + 0.14, y, 3) for y in np.linspace(-0.74, 0.74, 24) * hw(-2)/0.95], (0, 0, -1), 0.05, 0.008, M["carbon"], depth=0.015)
if S["spoiler_lip"]:  # hatch roof spoiler
    x0 = GH0 + 0.05; z0 = interp(ZTOP, GH0 + 0.35)
    ext.box((0.30, 2 * 0.72 * hw(x0), 0.03), loc=(GH0 + 0.12, 0, z0 - 0.02), rot=(0, 0.12, 0), m=M["gloss_black"])
if S["wing"]:
    wx = -LEN + 0.25; wz = zt(wx) + 0.22
    ext.box((0.30, 1.70, 0.025), loc=(wx, 0, wz), rot=(0, 0.10, 0), m=M["carbon"])
    for s in (1, -1):
        ext.box((0.20, 0.02, 0.18), loc=(wx, s*0.80, wz - 0.06), m=M["carbon"])
        ext.box((0.22, 0.02, 0.24), loc=(wx + 0.02, s*0.45, wz - 0.11), m=M["gloss_black"])
    for i in range(6):  # engine-cover louvres
        x = -0.95 - i*0.12
        strip(ext, [(x, y, 3) for y in np.linspace(-0.45, 0.45, 12)], (0, 0, -1), 0.02, 0.004, M["gloss_black"], depth=0.012)
if S["roof_rails"]:
    for s in (1, -1):
        pts = [(x, s*(0.62*hw(x)), interp(ZTOP, x) + 0.035) for x in np.linspace(GH0 + 0.25, GH1 - 0.55, 8)]
        ext.pipe(pts, 0.014, M["alu"])
        for x in (GH0 + 0.3, GH1 - 0.6):
            ext.box((0.08, 0.03, 0.05), loc=(x, s*0.62*hw(x), interp(ZTOP, x) + 0.01), m=M["satin_black"])
if S["taxi_sign"]:
    rx = -0.30; rz = interp(ZTOP, rx) + 0.005
    ext.box((0.22, 0.62, 0.15), loc=(rx, 0, rz + 0.075), m=M["taxi_sign"])
    ext.box((0.25, 0.66, 0.02), loc=(rx, 0, rz + 0.005), m=M["satin_black"])
    tm = text_mesh("TAXI", 0.10, 0.004, 1.1)
    for s in (1, -1):
        mtx = Matrix.Translation((rx, s*0.312, rz + 0.075)) @ Matrix.Rotation(math.pi/2 if s < 0 else -math.pi/2, 4, 'Z') @ Matrix.Rotation(math.pi/2, 4, 'X')
        ext.add_mesh(tm, mtx, M["satin_black"])
    # checker band
    for i in range(16):
        xx = AXLE_R + 0.2 + i * (AXLE_F - AXLE_R - 0.4) / 16
        if i % 2 == 0:
            for s in (1, -1):
                strip(ext, [(x, s*3, S["handle_z"] - 0.12) for x in np.linspace(xx, xx + (AXLE_F - AXLE_R - 0.4)/16, 3)], (0, -s, 0), 0.03, 0.0012, M["satin_black"], depth=0.004)
if S["bed"]:
    bx0, bx1, bz = S["bed"]
    for x in (bx0 + 0.02, bx1 - 0.02):
        pass
    for i in range(5):  # bed ribs
        ext.box((bx1 - bx0 - 0.1, 0.03, 0.02), loc=((bx0 + bx1)/2, -0.6 + i*0.3, bz + 0.01), m=M["satin_black"])
    strip(ext, [(-FX, y, 0.95) for y in np.linspace(-0.85, 0.85, 20)], (1, 0, 0), 0.0022, 0.0008, M["gloss_black"], depth=0.006)
lm = on_surface((FX, 0, gz), (-1, 0, 0), off=0.011)
if lm: logo(ext, lm, M["badge"], size=0.042 if gh < 0.12 else 0.06)
lm = on_surface((-FX, 0, S["rear_logo_z"]), (1, 0, 0), off=0.002)
if lm: logo(ext, lm, M["badge"], size=0.038)
wm = text_mesh(S["brand"].upper(), 0.055, 0.002, spacing=1.6)
lm = on_surface((-FX, 0, S["wordmark_z"]), (1, 0, 0), off=0.001)
if lm: ext.add_mesh(wm, lm, M["badge"])
wm2 = text_mesh(S["badge"], 0.028, 0.0015, spacing=1.3)
lm = on_surface((-FX, -0.58 * hw(-LEN + 0.2) / 0.9, S["wordmark_z"] - 0.02), (1, 0, 0), off=0.001)
if lm: ext.add_mesh(wm2, lm, M["badge"])
for s in (1, -1):
    sx, sz = S["side_script"]
    mtx = on_surface((sx, s*3, sz), (0, -s, 0), off=0.001)
    if mtx: ext.add_mesh(wm2, mtx @ Matrix.Scale(0.8, 4), M["badge"])
if S.get("lightbar"):
    lb = S["lightbar"]
    rx = -0.10 if S["id"] != "haul" else 1.0
    rz = interp(ZTOP, rx) + 0.004
    ext.box((0.26, 1.16, 0.03), loc=(rx, 0, rz + 0.015), m=M["satin_black"])
    cols = {"police": (M["bar_r"], M["bar_b"]), "dot": (M["bar_a"], M["bar_a"]), "medic": (M["bar_r"], M["bar_r"])}[lb]
    for i in range(6):
        for s_, mm in ((1, cols[0]), (-1, cols[1])):
            ext.box((0.21, 0.075, 0.07), loc=(rx, s_*(0.09 + i*0.082), rz + 0.065), m=mm if i % 3 != 2 or lb == "dot" else M["bar_w"])
    ext.box((0.22, 0.10, 0.07), loc=(rx, 0, rz + 0.065), m=M["bar_w"])
    ext.box((0.24, 1.14, 0.012), loc=(rx, 0, rz + 0.106), m=M["lens"])
if S.get("drone_rack"):   # roof carrier for the patrol drone: rails, tray, landing pad, four clamp handles
    x0, x1 = -1.78, -0.52; xc = (x0 + x1) / 2; rz = interp(ZTOP, xc) + 0.004
    for s_ in (1, -1):
        ext.box((x1 - x0, 0.05, 0.035), loc=(xc, s_ * 0.42, rz + 0.022), m=M["satin_black"])
        for x in (x0 + 0.08, x1 - 0.08): ext.box((0.08, 0.07, 0.05), loc=(x, s_ * 0.42, interp(ZTOP, x) + 0.012), m=M["alu"])
    ext.box((0.92, 0.78, 0.03), loc=(xc, 0, rz + 0.052), m=M["alu"])
    ext.box((0.66, 0.66, 0.012), loc=(xc, 0, rz + 0.072), m=M["satin_black"])
    for y in (-0.11, 0.11): ext.box((0.30, 0.045, 0.004), loc=(xc, y, rz + 0.079), m=M["yellow"])       # H marking
    ext.box((0.045, 0.22, 0.004), loc=(xc, 0, rz + 0.079), m=M["yellow"])
    for sx in (1, -1):
        for sy in (1, -1):
            cx, cy = xc + sx * 0.37, sy * 0.37
            ext.box((0.05, 0.05, 0.17), loc=(cx, cy, rz + 0.14), m=M["yellow"])                           # upright
            ext.box((0.15, 0.045, 0.04), loc=(cx - sx * 0.05, cy - sy * 0.05, rz + 0.225), rot=(0, 0, math.atan2(sy, sx)), m=M["satin_black"])   # hook
            ext.box((0.03, 0.03, 0.03), loc=(cx, cy, rz + 0.07), m=M["bar_a"])                            # status lamp
    dk = MB(); dk.box((0.02, 0.02, 0.02), loc=(0, 0, 0), m=M["satin_black"])
    ob = dk.obj(f"{P}_DroneDock", C_EXT); ob.location = (xc, 0, rz + 0.08)
if S.get("amb_box"):   # box-body patient module on the stretched truck chassis
    M["amb_white"] = mat("M_Amb_White", (0.90, 0.90, 0.88), rough=0.35, coat=0.6)
    M["amb_blue"] = mat("M_Amb_StarBlue", (0.04, 0.28, 0.95), rough=0.35)
    M["amb_roof"] = mat("M_Amb_Roof", (0.85, 0.86, 0.86), rough=0.6)
    bx0, bx1, bz = S["bed"]
    X0, X1 = -LEN + 0.06, bx1 + 0.02                     # rear face .. front face (just behind the cab)
    HWB, Z0, Z1 = 1.14, bz - 0.06, 2.88
    ax = S["axles"][1]; AR = S["wheel_r"] + 0.10           # rear wheel arch
    zb = max(1.12, bz + 0.38)                             # bottom of the main shell above the arch
    xm = (X0 + X1) / 2; L_ = X1 - X0
    ext.box((L_, 2 * HWB, Z1 - zb), loc=(xm, 0, (zb + Z1) / 2), m=M["paint"])
    for xa, xb in ((X0, ax - AR), (ax + AR, X1)):          # skirts either side of the arch (white band)
        ext.box((xb - xa, 2 * HWB, zb - Z0), loc=((xa + xb) / 2, 0, (Z0 + zb) / 2), m=M["amb_white"])
    ext.box((2 * AR, 2 * HWB - 0.3, 0.06), loc=(ax, 0, zb - 0.03), m=M["satin_black"])          # arch liner
    for s_ in (1, -1):
        ext.box((2 * AR + 0.08, 0.06, 0.07), loc=(ax, s_ * (HWB + 0.01), zb), m=M["satin_black"])   # arch trim
        ext.box((L_ - 0.02, 0.012, 0.10), loc=(xm, s_ * (HWB + 0.004), zb + 0.06), m=M["amb_white"])   # white pinstripe over the band
    ext.box((L_ + 0.02, 2 * HWB + 0.02, 0.07), loc=(xm, 0, Z1 + 0.03), m=M["amb_roof"])          # roof cap
    ext.box((0.9, 0.8, 0.22), loc=(xm - 0.4, 0, Z1 + 0.17), m=M["amb_roof"])                      # roof A/C pod
    for k in range(4): ext.box((0.82, 0.02, 0.01), loc=(xm - 0.4, -0.3 + k * 0.2, Z1 + 0.285), m=M["satin_black"])
    # compartment doors: outlines + chrome handles (both sides; kerb side gets the walk-in door instead of the front locker)
    def outline(x0, x1, z0, z1, s_, m=M["satin_black"]):
        y = s_ * (HWB + 0.006)
        for zz in (z0, z1): ext.box((x1 - x0, 0.012, 0.025), loc=((x0 + x1) / 2, y, zz), m=m)
        for xx in (x0, x1): ext.box((0.025, 0.012, z1 - z0), loc=(xx, y, (z0 + z1) / 2), m=m)
    for s_ in (1, -1):
        lockers = [(ax + AR + 0.08, ax + AR + 0.78), (X0 + 0.12, ax - AR - 0.08)]
        if s_ > 0: lockers.append((ax + AR + 0.86, X1 - 0.12))
        for a, b in lockers:
            outline(a, b, Z0 + 0.08, 2.05, s_); ext.box((0.14, 0.03, 0.04), loc=((a + b) / 2, s_ * (HWB + 0.02), 1.55), m=M["chrome"])
        for x in (X0 + 0.2, X1 - 0.2): ext.box((0.05, 0.05, 0.05), loc=(x, s_ * (HWB + 0.02), Z0 + 0.1), m=M["tail"] if x < xm else M["bar_a"])   # side markers
    dx0, dx1 = ax + AR + 0.86, X1 - 0.10                  # kerb-side (right) walk-in door with a window
    outline(dx0, dx1, Z0 + 0.05, 2.55, -1, M["gloss_black"])
    ext.box((dx1 - dx0 - 0.24, 0.02, 0.55), loc=((dx0 + dx1) / 2, -(HWB + 0.008), 2.08), m=M["glass"])
    ext.box((0.04, 0.04, 0.30), loc=(dx0 + 0.12, -(HWB + 0.03), 1.45), m=M["chrome"])
    ext.box((0.5, 0.35, 0.05), loc=((dx0 + dx1) / 2, -(HWB + 0.12), Z0 - 0.12), m=M["alu"])   # step
    ext.box((0.7, 0.02, 0.42), loc=(X1 - 0.55, HWB + 0.008, 2.25), m=M["glass"])             # small window, driver side
    # lettering: RESCUE AMBULANCE / MERIDIAN EMS / unit number (reads front-to-back on each side)
    def side_text(txt, size, x, z, s_, m, sp=1.05):
        me_ = text_mesh(txt, size, 0.004, sp)
        R_ = Matrix.Rotation(math.pi / 2, 4, 'X') if s_ < 0 else Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X')
        ext.add_mesh(me_, Matrix.Translation((x, s_ * (HWB + 0.008), z)) @ R_, m)
    for s_ in (1, -1):
        side_text("RESCUE AMBULANCE", 0.24, xm - 0.15, 2.42, s_, M["amb_white"])
        side_text("MERIDIAN EMERGENCY MEDICAL", 0.085, xm - 0.15, 2.22, s_, M["amb_white"], 1.1)
        side_text("M1", 0.42, ax - AR - 0.55 if s_ > 0 else ax - AR - 0.55, 1.35, s_, M["amb_white"])
    # blue six-armed medical star (generic, no staff) on both sides near the front and on the rear doors
    def star(mtx, r):
        ext.cyl(r * 1.08, 0.006, loc=(0, 0, 0), rot=(0, 0, 0), m=M["amb_white"], segs=24, matrix=mtx)
        for k in range(3): ext.box((r * 1.9, r * 0.52, 0.010), loc=(0, 0, 0.012), rot=(0, 0, k * math.pi / 3), m=M["amb_blue"], matrix=mtx)
    for s_ in (1, -1): star(Matrix.Translation((X1 - 0.45, s_ * (HWB + 0.006), 1.55)) @ Matrix.Rotation(-s_ * math.pi / 2, 4, 'X'), 0.20)
    # warning lights: round lenses at the box corners, white scene lights mid-side, red/white strip across the top rear
    for s_ in (1, -1):
        for x, m_ in ((X0 + 0.22, M["bar_r"]), (X1 - 0.22, M["bar_r"]), (xm - 0.2, M["bar_w"])):
            ext.cyl(0.11, 0.04, loc=(x, s_ * (HWB + 0.02), 2.70), rot=(math.pi / 2, 0, 0), m=m_, segs=20)
            ext.cyl(0.13, 0.03, loc=(x, s_ * (HWB + 0.005), 2.70), rot=(math.pi / 2, 0, 0), m=M["chrome"], segs=20)
        ext.cyl(0.10, 0.04, loc=(X1 + 0.02, s_ * 0.72, 2.72), rot=(0, math.pi / 2, 0), m=M["bar_r"], segs=20)   # front-facing pair over the cab
    ext.box((0.04, 0.5, 0.14), loc=(X1 + 0.02, 0, 2.72), m=M["bar_w"])
    for k in range(10): ext.box((0.04, 0.17, 0.10), loc=(X0 - 0.045, -0.9 + k * 0.2, 2.76), m=M["bar_r"] if k % 2 == 0 else M["bar_w"])
    for s_ in (1, -1):                                   # rear corner reds
        ext.cyl(0.10, 0.04, loc=(X0 - 0.05, s_ * 0.88, 2.50), rot=(0, math.pi / 2, 0), m=M["bar_r"], segs=20)
        ext.cyl(0.09, 0.04, loc=(X0 - 0.05, s_ * 0.88, 2.20), rot=(0, math.pi / 2, 0), m=M["bar_r"], segs=20)
        ext.box((0.05, 0.26, 0.86), loc=(X0 - 0.045, s_ * 0.93, 1.30), m=M["chrome"])                  # cluster housing
        for k, m_ in enumerate((M["bar_w"], M["bar_a"], M["tail"], M["brake_lamp"])):   # reverse, indicator, tail, brake (bottom -> top)
            ext.cyl(0.095, 0.03, loc=(X0 - 0.07, s_ * 0.93, 0.98 + k * 0.21), rot=(0, math.pi / 2, 0), m=m_, segs=20)
        ext.cyl(0.018, 1.0, loc=(X0 - 0.08, s_ * 0.76, 1.70), m=M["chrome"], segs=10)            # grab rails
    # rear doors: chevron panel (texture), split line, windows with stars, handles, step bumper
    def paint_chev(rgb, xx, yy):
        W_, H_ = rgb.shape[1], rgb.shape[0]
        u = np.abs(xx / W_ - 0.5) * W_; ph = ((u + (H_ - yy)) / 42.0) % 1.0
        rgb[:] = np.where((ph < 0.5)[..., None], np.array([0.62, 0.015, 0.01]), np.array([1.0, 1.0, 0.12]))
    yy_, xx_ = np.mgrid[0:256, 0:256].astype(np.float32); rgb_ = np.zeros((256, 256, 3), np.float32); paint_chev(rgb_, xx_, yy_)
    img = bpy.data.images.new(f"{P}_RearChevron", 256, 256); img.pixels.foreach_set(np.concatenate([rgb_, np.ones((256, 256, 1), np.float32)], axis=2).ravel())
    _pth = os.path.join(ROOT, "Exports", "Materials", "Textures", f"{P}_RearChevron.png"); os.makedirs(os.path.dirname(_pth), exist_ok=True)
    img.filepath_raw = _pth; img.file_format = 'PNG'; img.save(); img.pack()
    mc = bpy.data.materials.new("M_Amb_Chevron"); mc.use_nodes = True; nt = mc.node_tree; bs = nt.nodes["Principled BSDF"]
    tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = img; nt.links.new(tx.outputs["Color"], bs.inputs["Base Color"]); bs.inputs["Roughness"].default_value = 0.35
    nt.links.new(tx.outputs["Color"], bs.inputs["Emission Color"]); bs.inputs["Emission Strength"].default_value = 0.25   # reflective chevrons
    cm = bpy.data.meshes.new(f"{P}_RearChevrons"); w2 = HWB - 0.03
    cm.from_pydata([(X0 - 0.035, w2, Z0 + 0.02), (X0 - 0.035, -w2, Z0 + 0.02), (X0 - 0.035, -w2, 2.70), (X0 - 0.035, w2, 2.70)], [], [(0, 1, 2, 3)])
    uvl = cm.uv_layers.new()
    for lp in cm.loops: uvl.data[lp.index].uv = {0: (0, 0), 1: (1, 0), 2: (1, 1), 3: (0, 1)}[lp.vertex_index]
    cm.materials.append(mc); cob = bpy.data.objects.new(f"{P}_RearChevrons", cm); C_EXT.objects.link(cob)
    ext.box((0.03, 2 * HWB + 0.01, Z1 - Z0), loc=(X0 - 0.002, 0, (Z0 + Z1) / 2), m=M["paint"])   # rear wall behind the panel
    ext.box((0.02, 0.03, 2.62 - Z0), loc=(X0 - 0.045, 0, (Z0 + 2.62) / 2), m=M["gloss_black"])   # door split
    for s_ in (1, -1):
        ext.box((0.02, 0.62, 0.62), loc=(X0 - 0.045, s_ * 0.40, 2.05), m=M["glass"])
        star(Matrix.Translation((X0 - 0.06, s_ * 0.40, 2.05)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'), 0.15)
        ext.box((0.04, 0.16, 0.04), loc=(X0 - 0.065, s_ * 0.12, 1.45), m=M["chrome"])
    ext.box((0.30, 2 * HWB - 0.2, 0.10), loc=(X0 - 0.12, 0, Z0 - 0.08), m=M["satin_black"])        # step bumper
    ext.box((0.20, 0.9, 0.03), loc=(X0 - 0.14, 0, Z0 - 0.02), m=M["alu"])
if S.get("livery"):
    for s_ in (1, -1):
        for zz in (S["handle_z"] - 0.20, S["handle_z"] - 0.36):
            if S["livery"] == "traffic":   # two-row yellow/blue check
                xs = np.linspace(AXLE_R - 0.35, AXLE_F + 0.25, 11)
                row = 0 if zz > S["handle_z"] - 0.3 else 1
                for k in range(10):
                    strip(ext, [(x, s_*3, zz) for x in np.linspace(xs[k], xs[k + 1], 3)], (0, -s_, 0), 0.08, 0.0015,
                          M["livery"] if (k + row) % 2 == 0 else M["livery2"], depth=0.004)
            else:
                strip(ext, [(x, s_*3, zz) for x in np.linspace(AXLE_R + 0.15, AXLE_F - 0.15, 18)], (0, -s_, 0), 0.08, 0.0015, M["livery"], depth=0.004)
        if S["livery"] == "traffic": continue
        word = {"police": "POLICE", "dot": "HIGHWAY SERVICE", "medic": "AMBULANCE", "bus": "MERIDIAN TRANSIT", "sweeper": "CITY CLEANSING"}[S["livery"]]
        tm = text_mesh(word, 0.11 if len(word) < 10 else 0.075, 0.003, 1.1)
        mtx = on_surface(((AXLE_F + AXLE_R)/2 + 0.05, s_*3, S["handle_z"] - 0.28), (0, -s_, 0), off=0.004)
        if mtx: ext.add_mesh(tm, mtx, M["gloss_black"] if S["livery"] != "medic" else M["bar_w"])
if S.get("sweeper"):   # hopper body on the bed, two spinning gutter brushes, suction mouth
    bx0, bx1, bz = S["bed"]; bw = 2 * (hw(-1.5) - 0.05)
    ext.box((bx1 - bx0 - 0.04, bw, 1.05), loc=((bx0 + bx1) / 2, 0, bz + 0.55), m=M["paint"])
    ext.box((0.03, bw * 0.9, 0.9), loc=(bx0 - 0.01, 0, bz + 0.52), m=M["satin_black"])          # rear tipping door seam
    for s_ in (1, -1):
        ext.box((bx1 - bx0 - 0.1, 0.01, 0.16), loc=((bx0 + bx1) / 2, s_ * (bw / 2 + 0.003), bz + 0.62), m=M["livery"])
        ext.box((bx1 - bx0 - 0.1, 0.01, 0.05), loc=((bx0 + bx1) / 2, s_ * (bw / 2 + 0.003), bz + 0.45), m=M["satin_black"])
    ext.cyl(0.10, 0.9, loc=(bx1 - 0.25, -bw / 2 + 0.12, bz + 1.15), rot=(math.pi / 2, 0, 0), m=M["satin_black"])   # hose drum
    ext.box((0.7, 1.5, 0.10), loc=(-0.2, 0, 0.17), m=M["satin_black"])                                 # suction mouth
    M["bristle"] = mat("M_Bristle", (0.05, 0.035, 0.02), rough=0.95)
    bxp = AXLE_F + 0.60
    for s_, nm in ((1, "L"), (-1, "R")):
        b = MB()
        b.cyl(0.24, 0.06, loc=(0, 0, 0.13), m=M["satin_black"], segs=24)
        b.cyl(0.30, 0.07, loc=(0, 0, 0.06), m=M["bristle"], segs=32, r2=0.24)
        b.cyl(0.04, 0.22, loc=(0, 0, 0.25), m=M["chrome"], segs=12)
        for k in range(40):
            a = k / 40 * 2 * math.pi
            b.box((0.09, 0.010, 0.025), loc=(math.cos(a) * 0.33, math.sin(a) * 0.33, 0.02), rot=(0, 0.55, a), m=M["bristle"])
        ob = b.obj(f"{P}_Brush_{nm}", C_EXT)
        ob.location = (bxp, s_ * (hw(bxp) - 0.12), 0.0)
        ext.box((0.40, 0.06, 0.06), loc=(bxp - 0.18, s_ * (hw(bxp) - 0.3), 0.30), rot=(0, 0.3, -s_ * 0.6), m=M["satin_black"])   # brush arm
if S.get("livery") == "bus":   # window pillars, destination sign, entry doors
    M["bus_sign"] = mat("M_BusSign", (1.0, 0.55, 0.05), emission=(1.0, 0.55, 0.05), estr=6)
    for s_ in (1, -1):
        for x in np.arange(-3.3, 3.7, 1.15):
            ext.box((0.08, 0.03, 1.45), loc=(x, s_*(S["gh_w"]*hw(x) - 0.005), 1.92), m=M["gloss_black"])
    ext.box((0.05, 1.5, 0.22), loc=(4.33, 0, 2.58), rot=(0, -0.25, 0), m=M["gloss_black"])
    ext.box((0.03, 1.3, 0.15), loc=(4.36, 0, 2.58), rot=(0, -0.25, 0), m=M["bus_sign"])
    for x0 in (3.55, 0.15):   # double doors on the kerb side (right)
        for e in (x0 - 0.55, x0, x0 + 0.55):
            strip(ext, [(e, -3, z) for z in np.linspace(0.40, 2.60, 8)], (0, 1, 0), 0.04 if e != x0 else 0.025, 0.0015, M["gloss_black"], depth=0.006)
if S.get("push_bar"):
    fx = LEN + 0.10
    for y in (-0.28, 0.28):
        ext.box((0.05, 0.05, 0.40), loc=(fx, y, 0.50), m=M["satin_black"])
    ext.box((0.06, 0.70, 0.06), loc=(fx + 0.01, 0, 0.62), m=M["satin_black"])
    ext.box((0.04, 0.66, 0.10), loc=(fx + 0.03, 0, 0.45), m=M["rubber"])
exterior = ext.obj(P + "_ExteriorTrim", C_EXT)

# windscreen wipers: origin on the pivot, local Z = glass normal, arm along local +X (rotate about local Z to sweep)
zp1, zp0 = Vector((ZTOP[-1][0], 0, ZTOP[-1][1])), Vector((ZTOP[-2][0], 0, ZTOP[-2][1]))
wu = (zp0 - zp1).normalized(); wn = Vector((wu.z, 0, -wu.x)).normalized()
gw = 2 * 0.60 * hw(zp1.x) * S["gh_w"]
for i, (py, L) in enumerate(((-0.42 * gw, 0.46 * gw), (0.02 * gw, 0.40 * gw))):
    wm_ = MB()
    wm_.cyl(0.022, 0.03, loc=(0, 0, 0.0), m=M["wiper"], segs=16)
    wm_.box((L * 0.98, 0.014, 0.010), loc=(L * 0.49, 0, 0.022), m=M["wiper"])
    wm_.box((L * 0.80, 0.020, 0.016), loc=(L * 0.58, -0.015, 0.012), m=M["wiper"])
    wm_.box((L * 0.80, 0.004, 0.006), loc=(L * 0.58, -0.015, 0.002), m=M["rubber"])
    wo_ = wm_.obj(f"{P}_Wiper_{i + 1}", C_EXT)
    X_ = Vector((0, 1, 0)); Z_ = wn; Y_ = Z_.cross(X_)
    R_ = Matrix((X_, Y_, Z_)).transposed()
    base = zp1 + wu * 0.05 + wn * 0.02
    wo_.matrix_world = Matrix.Translation((base.x, py, base.z)) @ R_.to_4x4()

# ----------------------------------------------------------------------------- lights
lt = MB()
HS = S.get("head_style", "bar"); TS = S.get("tail_style", "bar")
def lamp_disc(x, y, z, nrm, r, ring=True, drl_ring=False, mat=None):
    h_ = hit((x, y, z), nrm)
    if not h_ or (h_[0] - Vector((x, y, z))).length > 3.2: return
    p, n = h_
    if V9 and n.dot(Vector(nrm)) > 0: n = -n
    mtx = Matrix.Translation(p + n*(0.0095 if V9 else 0.004)) @ frame(n).to_4x4()
    if ring: lt.cyl(r + 0.008, 0.004, m=M["chrome"], matrix=mtx, segs=24)
    _m = mat if mat is not None else (M["drl"] if V9 else M["head_lamp"])
    lt.cyl(r, 0.005, loc=(0, 0, 0.001), m=_m, matrix=mtx, segs=24)
    if drl_ring: lt.cyl(r * 0.55, 0.006, loc=(0, 0, 0.002), m=M["drl"], matrix=mtx, segs=24)
for s in (1, -1):
    y0, y1, z = hl_y0, hl_y1, hl_z
    if HS == "round":                       # classic twin round lamps
        rr = min(0.06, (y1 - y0) / 4.2)
        for y in (y0 + rr * 1.3, y1 - rr * 1.3):
            lamp_disc(FX, s*y, z, (-1, 0, 0), rr, drl_ring=True)
    elif HS == "square":                    # tall block lamp with three projectors
        strip(lt, [(FX, s*y, z) for y in np.linspace(y0, y1, 16)], (-1, 0, 0), 0.085, 0.003, M["lamp_housing"], depth=0.03)
        strip(lt, [(FX, s*y, z) for y in np.linspace(y0, y1, 16)], (-1, 0, 0), 0.088, 0.006, M["lens"], depth=0.004)
        for k in range(3): lamp_disc(FX, s*(y0 + (k + 0.5) * (y1 - y0) / 3), z - 0.01, (-1, 0, 0), 0.022, ring=False)
        strip(lt, [(FX, s*y, z + 0.032) for y in np.linspace(y0 + 0.02, y1 - 0.02, 16)], (-1, 0, 0), 0.008, 0.0065, M["drl"])
    elif HS in ("wrap", "quad", "split2", "cring", "retro"):   # v9 fronts: wide, bold clusters
        M.setdefault("amber_lens", mat("M_Lens_Amber", (0.95, 0.42, 0.02), rough=0.1, coat=1.0))
        y1w = min(y1 + 0.04, 0.90 * hw(LEN - 0.12)); W_ = y1w - y0
        band = lambda ya, yb, zz, hh, m_, off_, dp=0.03, n=22: strip(lt, [(FX, s*y, zz) for y in np.linspace(ya, yb, n)], (-1, 0, 0), hh, off_, m_, depth=dp, outward=True)
        if HS == "wrap":                    # wide wrap-around cluster: chrome bezel, twin projectors, LED brow, amber corner
            band(y0 - 0.01, y1w, z, 0.092, M["chrome"], 0.002)
            band(y0, y1w - 0.005, z, 0.082, M["lamp_housing"], 0.004)
            band(y0, y1w - 0.005, z, 0.084, M["lens"], 0.008, 0.004)
            for f_ in (0.26, 0.52): lamp_disc(FX, s*(y0 + W_ * f_), z - 0.008, (-1, 0, 0), 0.042, drl_ring=True)
            band(y0 + 0.01, y1w - 0.02, z + 0.064, 0.011, M["drl"], 0.0075, 0.006)
            band(y1w - 0.14, y1w - 0.01, z - 0.01, 0.055, M["amber_lens"], 0.0072, 0.004, 8)
        elif HS == "quad":                  # dark band with four LED blocks and a brow light
            band(y0 - 0.02, y1w, z, 0.078, M["gloss_black"], 0.004)
            for k in range(4):
                ya = y0 + 0.03 + k * (W_ - 0.06) / 4
                band(ya, ya + (W_ - 0.06) / 4 - 0.025, z - 0.01, 0.038, M["head_lamp"], 0.0075, 0.005, 5)
            band(y0, y1w - 0.02, z + 0.058, 0.009, M["drl"], 0.0075, 0.006)
            strip(lt, [(FX, s*(y1w - 0.03), zz) for zz in np.linspace(z + 0.058, z - 0.06, 8)], (-1, 0, 0), 0.009, 0.0075, M["drl"], depth=0.006, outward=True)
        elif HS == "split2":                # high LED blade + main lamps low in big black pockets
            band(y0 - 0.06, y1w, z + 0.05, 0.022, M["gloss_black"], 0.004)
            band(y0 - 0.05, y1w - 0.01, z + 0.05, 0.010, M["drl"], 0.0075, 0.006)
            zl = z - 0.15
            band(y0 + 0.06, y1w - 0.02, zl, 0.07, M["gloss_black"], 0.004)
            for f_ in (0.30, 0.52, 0.74): lamp_disc(FX, s*(y0 + 0.06 + (W_ - 0.08) * f_), zl, (-1, 0, 0), 0.03, ring=True)
            band(y1w - 0.12, y1w - 0.02, zl - 0.045, 0.012, M["amber_lens"], 0.0072, 0.004, 6)
        elif HS == "cring":                 # wide cluster ringed by a C-shaped LED signature
            band(y0 - 0.01, y1w, z, 0.09, M["chrome"], 0.002)
            band(y0, y1w - 0.005, z, 0.08, M["lamp_housing"], 0.004)
            for zz in (z + 0.058, z - 0.058): band(y0 + 0.05, y1w - 0.03, zz, 0.008, M["drl"], 0.0075, 0.006)
            strip(lt, [(FX, s*(y1w - 0.03), zz) for zz in np.linspace(z + 0.062, z - 0.062, 8)], (-1, 0, 0), 0.009, 0.0075, M["drl"], depth=0.006, outward=True)
            for f_ in (0.22, 0.48): lamp_disc(FX, s*(y0 + W_ * f_), z, (-1, 0, 0), 0.036, ring=False)
        else:                               # retro: big chrome round lamp + small inboard driving lamp
            yc = y0 + W_ * 0.62
            lamp_disc(FX, s*yc, z, (-1, 0, 0), min(0.088, W_ * 0.32), drl_ring=True)
            lamp_disc(FX, s*(y0 + W_ * 0.18), z - 0.02, (-1, 0, 0), 0.036, drl_ring=False)
            band(y1w - 0.06, y1w + 0.0, z - 0.11, 0.022, M["amber_lens"], 0.006, 0.004, 5)
    elif HS == "truck":                     # medium-duty truck face: wide rectangular clusters, twin projectors, LED underline, amber corner
        M.setdefault("amber_lens", mat("M_Lens_Amber", (0.95, 0.42, 0.02), rough=0.1, coat=1.0))
        h_ = hit((FX, s*(y0 + y1) / 2, z), (-1, 0, 0))
        if h_:
            fxs = h_[0].x + 0.012; w_ = y1 - y0; yc = s * (y0 + y1) / 2
            lt.box((0.07, w_ + 0.06, 0.27), loc=(fxs - 0.02, yc, z), m=M["chrome"])                    # bezel
            lt.box((0.07, w_, 0.23), loc=(fxs - 0.01, yc, z), m=M["lamp_housing"])                     # housing
            lt.box((0.012, w_ - 0.01, 0.22), loc=(fxs + 0.03, yc, z), m=M["lens"])                     # clear cover
            for k, yy in enumerate((y0 + w_ * 0.22, y0 + w_ * 0.52)):                                 # twin projectors (low / high)
                mt = Matrix.Translation((fxs + 0.026, s * yy, z + 0.015)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
                lt.cyl(0.062, 0.012, m=M["chrome"], matrix=mt, segs=28); lt.cyl(0.048, 0.016, m=M["drl"], matrix=mt, segs=28)
            lt.box((0.012, w_ * 0.72, 0.022), loc=(fxs + 0.028, s * (y0 + w_ * 0.38), z - 0.085), m=M["drl"])        # LED underline
            lt.box((0.012, 0.022, 0.15), loc=(fxs + 0.028, s * (y0 + w_ * 0.74), z - 0.02), m=M["drl"])              # LED upright
            lt.box((0.03, w_ * 0.20, 0.20), loc=(fxs + 0.012, s * (y1 - w_ * 0.10), z), m=M["amber_lens"])          # amber corner
            lt.box((0.10, 0.05, 0.20), loc=(fxs - 0.06, s * (y1 + 0.04), z), rot=(0, 0, s * 0.6), m=M["amber_lens"])  # wrap-around side marker
    elif HS in ("slim", "lightbar"):        # razor-thin LED line, lamps hidden low in a dark pocket
        strip(lt, [(FX, s*y, z + 0.02) for y in np.linspace(y0, y1, 20)], (-1, 0, 0), 0.012, 0.006, M["drl"], depth=0.01)
        strip(lt, [(FX, s*y, z - 0.07) for y in np.linspace(y0 + 0.05, y1 - 0.1, 12)], (-1, 0, 0), 0.045, 0.004, M["lamp_housing"], depth=0.03)
        for y in (y0 + 0.4 * (y1 - y0), y0 + 0.62 * (y1 - y0)): lamp_disc(FX, s*y, z - 0.07, (-1, 0, 0), 0.016, ring=False)
    else:                                   # "bar" / "hammer": swept lamp bar
        ys = np.linspace(y0, y1, 20)
        strip(lt, [(FX, s*y, z) for y in ys], (-1, 0, 0), 0.042, 0.003, M["lamp_housing"], depth=0.03)
        strip(lt, [(FX, s*y, z) for y in ys], (-1, 0, 0), 0.044, 0.006, M["lens"], depth=0.004)
        strip(lt, [(FX, s*y, z + 0.03) for y in np.linspace(y0 + 0.04, y1, 20)], (-1, 0, 0), 0.0055, 0.0055, M["drl"])
        for y in (y0 + 0.4*(y1 - y0), y0 + 0.65*(y1 - y0)): lamp_disc(FX, s*y, z - 0.007, (-1, 0, 0), 0.013, mat=M["head_lamp"])
        if HS == "hammer":                  # C-shaped fang dropping from the outer end into the bumper
            strip(lt, [(FX, s*(y1 - 0.02), zz) for zz in np.linspace(z + 0.03, z - 0.22, 14)], (-1, 0, 0), 0.008, 0.0065, M["drl"])
            strip(lt, [(FX, s*y, z - 0.22) for y in np.linspace(y1 - 0.02, y1 - 0.14, 8)], (-1, 0, 0), 0.008, 0.0065, M["drl"])
    # --- tail
    tz, ty = S["tail"]
    if TS == "round":
        for y in (ty * 0.62, ty * 0.88): lamp_disc(-FX, s*y, tz, (1, 0, 0), 0.045, mat=M["tail_lens"], drl_ring=False)
    elif TS == "vertical":                  # tall corner lamps (trucks, vans, crossovers)
        for zz in np.linspace(tz - 0.16, tz + 0.12, 3):
            strip(lt, [(-FX, s*y, zz) for y in np.linspace(ty * 0.82, ty, 6)], (1, 0, 0), 0.085, 0.004, M["tail_lens"], depth=0.03)
        strip(lt, [(-FX, s*ty * 0.9, zz) for zz in np.linspace(tz - 0.22, tz + 0.18, 10)], (1, 0, 0), 0.012, 0.0065, M["brake_lamp"])
    else:
        strip(lt, [(-FX, s*y, tz) for y in np.linspace(ty*0.45, ty, 16)], (1, 0, 0), 0.04, 0.004, M["tail_lens"], depth=0.03)
        strip(lt, [(-FX, s*y, tz - 0.02) for y in np.linspace(ty*0.6, ty*0.95, 8)], (1, 0, 0), 0.008, 0.0065, M["brake_lamp"])
tz, ty = S["tail"]
if TS in ("bar", "vertical"):
    strip(lt, [(-FX, y, tz) for y in np.linspace(-ty, ty, 48)], (1, 0, 0), 0.007, 0.0065, M["tail"])
if HS == "lightbar":                        # full-width light bar across the nose
    strip(lt, [(FX, y, hl_z + 0.02) for y in np.linspace(-hl_y0, hl_y0, 30)], (-1, 0, 0), 0.008, 0.006, M["drl"])
if HS == "truck":
    h_ = hit((FX, 0, 0.62), (-1, 0, 0))
    if h_:
        bxf = h_[0].x; bw_ = hw(LEN - 0.2) * 2 + 0.06
        lt.box((0.22, bw_, 0.24), loc=(bxf + 0.02, 0, 0.56), m=M["chrome"])                                 # heavy bumper
        lt.box((0.24, bw_ - 0.04, 0.05), loc=(bxf + 0.03, 0, 0.43), m=M["satin_black"])
        lt.box((0.18, 0.9, 0.06), loc=(bxf + 0.05, 0, 0.56), m=M["satin_black"])                              # plate recess
        for s_ in (1, -1):
            mt = Matrix.Translation((bxf + 0.135, s_ * (bw_ / 2 - 0.22), 0.56)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            lt.cyl(0.058, 0.02, m=M["satin_black"], matrix=mt, segs=24); lt.cyl(0.045, 0.025, m=M["head_lamp"], matrix=mt, segs=24)   # fog lamps
            lt.box((0.05, 0.04, 0.10), loc=(bxf + 0.13, s_ * (bw_ / 2 - 0.42), 0.56), m=M["bar_w"])           # white flashers in the bumper
        lt.box((0.03, 2 * S["grille"][1] + 0.12, 0.05), loc=(bxf + 0.02, 0, S["grille"][0] + S["grille_h"] + 0.06), m=M["chrome"])   # grille crown
lights = lt.obj(P + "_Lights", C_LIGHTS)

# ----------------------------------------------------------------------------- wheels (shared mesh = instancing)
SEG = 32 if GAME else 64
RIM = S.get("rim_style", "split5")
def build_wheel():
    w = MB()
    rot = Matrix.Rotation(-math.pi/2, 4, 'X')  # lathe Z -> Y (outboard = +Y)
    prof = [(0.252, -0.112), (0.272, -0.124), (0.33, -0.127), (0.346, -0.118), (0.355, -0.098)]
    for g in (-0.06, -0.02, 0.02, 0.06):  # circumferential tread grooves
        prof += [(0.357, g - 0.009), (0.348, g - 0.006), (0.348, g + 0.006), (0.357, g + 0.009)]
    prof += [(0.355, 0.098), (0.346, 0.118), (0.33, 0.127), (0.272, 0.124), (0.252, 0.112)]
    w.lathe(prof, SEG, M["rubber"], rot, closed=True)
    for k in range(40):  # lateral sipes / tread blocks
        a = 2*math.pi*k/40
        mtx = rot @ Matrix.Rotation(a, 4, 'Z')
        w.box((0.006, 0.03, 0.22), loc=(0.356, 0, 0), m=M["rubber"], matrix=mtx @ Matrix.Rotation(0.25 if k % 2 else -0.25, 4, 'X'))
    w.torus(0.30, 0.0035, M["tyre_letter"], rot @ Matrix.Translation((0, 0, 0.127)), 48, 4)   # sidewall ring
    for k in range(3):   # raised sidewall lettering blocks
        a = 2*math.pi*k/3
        for j in range(7):
            aa = a + (j - 3) * 0.05
            w.box((0.012, 0.008, 0.003), loc=(0.315*math.cos(aa), 0.315*math.sin(aa), 0.127), rot=(0, 0, aa), m=M["tyre_letter"], matrix=rot)
    barrel = [(0.236, -0.105), (0.256, -0.112), (0.258, -0.10), (0.254, 0.095), (0.262, 0.112), (0.258, 0.118),
              (0.236, 0.110), (0.232, 0.10), (0.226, -0.095)]
    w.lathe(barrel, SEG, M["rim_machined"], rot)
    w.lathe([(0.03, 0.06), (0.075, 0.06), (0.078, 0.09), (0.03, 0.098)], 32, M["rim"], rot)       # hub
    def spoke(a, r0, r1, wd, th=0.024, z=0.082, tilt=-0.10, skew=0.0, m=None, face=True):
        L = r1 - r0
        mtx = rot @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation(((r0 + r1)/2, 0, z)) @ Matrix.Rotation(skew, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'Y')
        w.box((L, wd, th), m=m or M["rim"], matrix=mtx)
        if face: w.box((L*0.9, wd*0.3, 0.003), loc=(0, 0, th/2 + 0.0015), m=M["rim_machined"], matrix=mtx)
    if RIM == "split5":
        for k in range(5):
            for d in (-0.075, 0.075): spoke(2*math.pi*k/5 + d, 0.07, 0.24, 0.026)
    elif RIM == "multi10":
        for k in range(10): spoke(2*math.pi*k/10, 0.07, 0.24, 0.017, face=k % 2 == 0)
    elif RIM == "y5":
        for k in range(5):
            a = 2*math.pi*k/5
            spoke(a, 0.07, 0.15, 0.03)
            for d in (-0.13, 0.13):
                spoke(a + d, 0.14, 0.24, 0.019, skew=-d*1.6)
    elif RIM == "mesh":
        for k in range(10):
            a = 2*math.pi*k/10
            for d in (-0.3, 0.3): spoke(a, 0.075, 0.24, 0.012, th=0.016, skew=d, face=False)
        w.lathe([(0.20, 0.08), (0.24, 0.07), (0.24, 0.085), (0.20, 0.093)], SEG, M["rim_machined"], rot)
    elif RIM == "turbine":
        w.lathe([(0.075, 0.09), (0.235, 0.07), (0.235, 0.08), (0.075, 0.10)], SEG, M["rim"], rot)
        for k in range(14):
            spoke(2*math.pi*k/14, 0.09, 0.23, 0.012, th=0.012, z=0.092, tilt=-0.08, skew=0.55, m=M["rim_machined"], face=False)
    elif RIM == "six":
        for k in range(6): spoke(2*math.pi*k/6, 0.07, 0.235, 0.05, th=0.034)
        w.torus(0.247, 0.008, M["rim"], rot @ Matrix.Translation((0, 0, 0.112)), SEG, 6)   # beadlock ring
        for k in range(18):
            a = 2*math.pi*k/18
            w.cyl(0.005, 0.012, loc=(0.247*math.cos(a), 0.247*math.sin(a), 0.12), m=M["chrome"], segs=6, matrix=rot)
    elif RIM == "steel":
        w.lathe([(0.075, 0.09), (0.13, 0.08), (0.17, 0.065), (0.235, 0.06), (0.235, 0.07), (0.17, 0.075), (0.13, 0.09), (0.075, 0.10)], SEG, M["rim"], rot)
        for k in range(8):
            a = 2*math.pi*(k + 0.5)/8
            w.sphere(1.0, loc=(0.152*math.cos(a), 0.152*math.sin(a), 0.075), scale=(0.018, 0.03, 0.006), rot=(0, 0, a), m=M["disc_dark"], segs=12, matrix=rot)
        w.cyl(0.07, 0.01, loc=(0, 0, 0.1), m=M["rim_machined"], segs=32, matrix=rot)    # hubcap
    w.lathe([(0.236, 0.105), (0.25, 0.11), (0.25, 0.116), (0.236, 0.112)], SEG, M["rim_machined"], rot)   # lip
    for k in range(5):  # lug nuts
        a = 2*math.pi*(k + 0.5)/5
        w.cyl(0.009, 0.016, loc=(0.045*math.cos(a), 0.045*math.sin(a), 0.098), m=M["chrome"], segs=6, matrix=rot)
    w.cyl(0.026, 0.006, loc=(0, 0, 0.102), m=M["gloss_black"], segs=32, matrix=rot)
    logo(w, rot @ Matrix.Translation((0, 0, 0.105)), M["badge"], depth=0.002, size=0.021)
    return w

def build_brake(side):
    b = MB()
    rot = Matrix.Rotation(-math.pi/2, 4, 'X')
    b.lathe([(0.10, -0.03), (0.19, -0.03), (0.19, 0.0), (0.10, 0.0)], 48, M["disc"], rot)          # rotor
    b.lathe([(0.1885, -0.019), (0.1915, -0.019), (0.1915, -0.011), (0.1885, -0.011)], 48, M["disc_dark"], rot)  # vent gap
    b.lathe([(0.05, -0.005), (0.102, -0.005), (0.102, 0.035), (0.05, 0.035)], 32, M["hat"], rot)    # hat
    for k in range(5):
        a = 2*math.pi*k/5
        b.cyl(0.006, 0.004, loc=(0.075*math.cos(a), 0.075*math.sin(a), 0.037), m=M["chrome"], segs=6, matrix=rot)
    for ring, r in enumerate((0.125, 0.147, 0.169)):   # cross-drilling
        for k in range(12):
            a = 2*math.pi*k/12 + ring*0.17
            b.cyl(0.0045, 0.002, loc=(r*math.cos(a), r*math.sin(a), 0.0008), m=M["disc_dark"], segs=8, matrix=rot)
    for k in range(6):   # slots
        a = 2*math.pi*(k + 0.5)/6
        b.box((0.07, 0.0035, 0.0016), loc=(0.15*math.cos(a), 0.15*math.sin(a), 0.0008), rot=(0, 0, a + 0.5), m=M["disc_dark"], matrix=rot)
    mtx = Matrix.Rotation(-0.6, 4, 'Y')  # caliper towards rear-top (radial = -X, tangential = Z)
    b.box((0.075, 0.032, 0.17), loc=(-0.172, 0.020, 0), m=M["caliper"], matrix=mtx)     # outer half
    b.box((0.075, 0.030, 0.16), loc=(-0.172, -0.048, 0), m=M["caliper"], matrix=mtx)    # inner half
    b.box((0.032, 0.10, 0.14), loc=(-0.212, -0.014, 0), m=M["caliper"], matrix=mtx)     # bridge
    for z in (-0.045, 0.045):
        b.cyl(0.024, 0.008, loc=(-0.168, 0.038, z), rot=(math.pi/2, 0, 0), m=M["caliper"], segs=20, matrix=mtx)  # piston bulges
    for y in (0.0035, -0.0335):
        b.box((0.05, 0.007, 0.13), loc=(-0.165, y, 0), m=M["pad"], matrix=mtx)
    b.box((0.03, 0.03, 0.2), loc=(-0.13, -0.05, 0), m=M["hat"], matrix=mtx)            # bracket
    txt = text_mesh(S["brand"].upper(), 0.02, 0.001)
    b.add_mesh(txt, mtx @ Matrix.Translation((-0.172, 0.0365, 0)) @ Matrix.Rotation(-math.pi/2, 4, 'X') @ Matrix.Rotation(math.pi/2, 4, 'Z'), M["badge"])
    bpy.data.meshes.remove(txt)
    return b

wheel_mesh = None
wheels = {}
for nm, x, y in (("FL", AXLE_F, TRACK_F), ("FR", AXLE_F, -TRACK_F), ("RL", AXLE_R, TRACK_R), ("RR", AXLE_R, -TRACK_R)):
    if wheel_mesh is None:
        wo = build_wheel().obj(f"{P}_Wheel_{nm}", C_WHEELS, loc=(x, y, WHEEL_R))
        wheel_mesh = wo.data; wheel_mesh.name = P + "_Wheel"
        wheel_mesh.transform(Matrix.Scale(WHEEL_R / 0.356, 4))
    else:
        wo = wheels["FL"].copy(); wo.name = f"{P}_Wheel_{nm}"; C_WHEELS.objects.link(wo)
        wo.location = (x, y, WHEEL_R)
    if y < 0:
        wo.rotation_euler = (0, 0, math.pi)
    wheels[nm] = wo
    br = build_brake(1).obj(f"{P}_Brake_{nm}", C_WHEELS, loc=(x, y, WHEEL_R))
    br.data.transform(Matrix.Scale(WHEEL_R / 0.356, 4))
    if y < 0:
        br.scale = (1, -1, 1)
for o in list(C_WHEELS.objects):
    if o.name.startswith(P + "_Brake") and o.scale.y < 0:  # make mirrored brakes real geometry
        o.data = o.data.copy(); o.data.transform(Matrix.Scale(-1, 4, (0, 1, 0))); o.data.flip_normals(); o.scale = (1, 1, 1)

# ----------------------------------------------------------------------------- interior
def screen(name, w, h, loc, tilt, img):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(0, -w/2, -h/2), (0, w/2, -h/2), (0, w/2, h/2), (0, -w/2, h/2)], [], [(0, 3, 2, 1)])
    uv = me.uv_layers.new()
    for li, (u, v) in zip(range(4), ((1, 0), (1, 1), (0, 1), (0, 0))):
        pass
    coords = {0: (1, 0), 1: (0, 0), 2: (0, 1), 3: (1, 1)}
    for loop in me.loops:
        uv.data[loop.index].uv = coords[loop.vertex_index]
    m = bpy.data.materials.new("M_Screen_" + name.split("_")[-1])
    m.use_nodes = True; nt = m.node_tree; bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"]); nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Emission Strength"].default_value = 2.0; bsdf.inputs["Roughness"].default_value = 0.05
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me); C_INT.objects.link(ob)
    ob.location = loc; ob.rotation_euler = (0, tilt, 0)
    return ob

def make_image(name, w, h, painter):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rgb = np.zeros((h, w, 3), np.float32) + np.array([0.01, 0.015, 0.025], np.float32)
    painter(rgb, xx, yy)
    img = bpy.data.images.new(name, w, h)
    rgba = np.concatenate([rgb, np.ones((h, w, 1), np.float32)], axis=2)
    img.pixels.foreach_set(rgba.ravel())
    path = os.path.join(ROOT, "Exports", "Materials", "Textures", name + ".png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.filepath_raw = path; img.file_format = 'PNG'; img.save(); img.pack()
    return img

def paint_cluster(rgb, xx, yy):
    cyan = np.array([0.1, 0.7, 1.0]); amber = np.array([1.0, 0.45, 0.1])
    for cx, frac, col in ((230, 0.45, cyan), (794, 0.30, amber)):
        r = np.hypot(xx - cx, yy - 160); ang = (np.arctan2(yy - 160, xx - cx) + np.pi * 1.25) % (2*np.pi)
        sweep = ang < 1.5*np.pi
        rgb[(abs(r - 125) < 3) & sweep] = 0.35
        rgb[(abs(r - 125) < 7) & sweep & (ang < 1.5*np.pi*frac)] = col
        ticks = (abs(r - 108) < 8) & sweep & ((ang / (1.5*np.pi) * 12) % 1 < 0.05)
        rgb[ticks] = 0.8
    road = (xx > 400) & (xx < 624) & (yy > 40) & (yy < 280)
    rgb[road] = [0.02, 0.05, 0.09]
    lane = road & (abs((xx - 512) - (yy - 160) * 0.25) < 4) & ((yy // 20) % 2 == 0)
    rgb[lane] = 0.7
def paint_info(rgb, xx, yy):
    rgb[:] = [0.03, 0.06, 0.1]
    rgb[(xx % 64 < 3) | (yy % 48 < 3)] = [0.08, 0.13, 0.2]
    rgb[(abs(yy - (300 - 0.35*xx)) < 6) & (xx > 160)] = [1.0, 0.55, 0.1]
    rgb[xx < 140] = [0.015, 0.02, 0.03]
    for i in range(6):
        rgb[(xx > 40) & (xx < 100) & (abs(yy - (45 + i*70)) < 22)] = [0.2, 0.5, 0.8]

img_cluster = make_image("T_Solenne_Cluster", 1024, 320, paint_cluster)
img_info = make_image("T_Solenne_Infotainment", 800, 450, paint_info)

it = MB()
it.box((2.17, 1.60, 0.04), loc=(-0.165, 0, 0.35), m=M["carpet"])
it.box((0.15, 1.58, 0.40), loc=(0.87, 0, 0.55), m=M["carpet"])                    # firewall / footwell
_rzd = lambda x: interp(ZTOP, x + DX) - DZ
DF = 0.56                                                                          # dash face (driver side of the instrument panel)
_tb = min(0.935, _rzd(DF) - 0.06); _tf = min(0.90, _rzd(0.93) - 0.035)              # pad top at the back / under the windscreen
it.box((0.36, 1.56, 0.20), loc=(DF + 0.18, 0, 0.78), m=M["leather_black"])         # dash body
_pa = math.atan2(_tb - _tf, 0.37)
it.box((0.39, 1.56, 0.07), loc=(DF + 0.185, 0, (_tb + _tf) / 2 - 0.035), rot=(0, _pa, 0), m=M["leather_black"])   # sloped top pad
it.box((0.012, 1.50, 0.035), loc=(DF - 0.004, 0, 0.75), m=M["satin_black"])          # dash trim
it.box((0.004, 1.46, 0.004), loc=(DF - 0.011, 0, 0.768), m=M["alu"])
it.box((0.006, 1.48, 0.006), loc=(DF - 0.012, 0, 0.725), m=M["ambient"])            # ambient strip
it.sphere(1.0, loc=(DF + 0.06, 0.38, _tb + 0.005), scale=(0.115, 0.23, 0.04), m=M["leather_black"], segs=32)  # cluster hood
for yc, ln in ((-0.47, 0.58), (0.70, 0.16)):                                                          # padded dash lip (clear of screens)
    it.cyl(0.04, ln, loc=(DF + 0.01, yc, _tb - 0.03), rot=(math.pi/2, 0, 0), m=M["leather_black"], segs=24)
    it.box((0.004, ln - 0.02, 0.003), loc=(DF - 0.03, yc, _tb - 0.03), m=M["stitch"])
it.box((0.16, 0.24, 0.24), loc=(DF + 0.06, 0, 0.66), m=M["gloss_black"])            # centre stack
it.box((0.95, 0.22, 0.20), loc=(0.10, 0, 0.47), m=M["leather_black"])              # console
it.box((0.36, 0.20, 0.05), loc=(-0.25, 0, 0.595), m=M["leather"])                  # armrest
it.box((0.60, 0.012, 0.012), loc=(0.15, 0.11, 0.575), m=M["alu"])                  # console trim
it.box((0.60, 0.012, 0.012), loc=(0.15, -0.11, 0.575), m=M["alu"])
it.cyl(0.028, 0.03, loc=(0.32, 0, 0.585), m=M["alu"], segs=32)                    # selector base
it.sphere(1.0, loc=(0.32, 0, 0.625), scale=(0.035, 0.026, 0.03), m=M["leather_black"])
it.box((0.012, 0.03, 0.012), loc=(0.355, 0, 0.64), m=M["chrome"])
it.cyl(0.024, 0.02, loc=(0.18, 0.05, 0.58), m=M["alu"], segs=32)                  # drive-mode dial
for i in range(4):
    it.box((0.025, 0.025, 0.006), loc=(0.22 - i*0.04, -0.05, 0.574), m=M["gloss_black"])
for s in (1, -1):                                                                   # door cards
    it.box((2.0, 0.03, 0.48), loc=(-0.15, s*0.785, 0.64), m=M["leather_black"])
    it.box((1.9, 0.05, 0.12), loc=(-0.15, s*0.765, 0.72), m=M["leather"])
    it.box((1.9, 0.006, 0.006), loc=(-0.15, s*0.738, 0.785), m=M["ambient"])
    it.box((1.9, 0.05, 0.03), loc=(-0.15, s*0.765, 0.80), m=M["leather_black"])
    for x in (0.35, -0.70):
        it.cyl(0.065, 0.01, loc=(x, s*0.768, 0.50), rot=(math.pi/2, 0, 0), m=M["alu"], segs=32)
        it.box((0.10, 0.02, 0.03), loc=(x + 0.12, s*0.76, 0.84), m=M["chrome"])
    it.box((0.025, 0.04, 0.10), loc=(DF - 0.01, s*0.70, _tb - 0.08), m=M["alu"])     # air vents
it.box((0.03, 0.08, 0.10), loc=(0.70, 0.33, 0.45), rot=(0, -0.5, 0), m=M["alu"])   # brake pedal
it.box((0.02, 0.05, 0.16), loc=(0.73, 0.46, 0.44), rot=(0, -0.45, 0), m=M["alu"])  # accelerator
_rz = lambda x: interp(ZTOP, x + DX) - DZ
_top = max(_rz(x) for x in np.linspace(-0.3, 0.9, 49))
_xm = next((x for x in np.linspace(0.9, -0.3, 49) if _rz(x) >= min(1.52, _top - 0.02)), 0.0)
_zm = _rz(_xm) - 0.085
it.sphere(1.0, loc=(_xm - 0.05, 0, _zm), scale=(0.025, 0.13, 0.038), m=M["gloss_black"], segs=24)   # rear-view mirror
it.box((0.004, 0.235, 0.058), loc=(_xm - 0.072, 0, _zm), m=M["mirror_glass"])
it.box((0.03, 0.03, max(0.02, _rz(_xm) - 0.03 - _zm)), loc=(_xm - 0.045, 0, (_zm + _rz(_xm) - 0.03) / 2), m=M["gloss_black"])
for x0, x1 in ((0.85, 0.5), (0.85, -0.6)):
    pass
DASH = S.get("dash_style", "binnacle")
def facing(loc, tilt):  # matrix for a disc/torus whose axis faces the driver (-X), tilted like the screens
    return Matrix.Translation(loc) @ Matrix.Rotation(tilt, 4, 'Y') @ Matrix.Rotation(math.pi/2, 4, 'Y')
if DASH in ("binnacle", "classic"):
    for dy in (-0.105, 0.105):
        c = Vector((DF - 0.022, 0.38 + dy, _tb - 0.045))
        it.torus(0.05, 0.004, M["chrome"], facing(c, -0.25), 40, 6)
        if DASH == "classic":
            it.torus(0.058, 0.012, M["leather_black"], facing(c + Vector((0.025, 0, 0.01)), -0.25), 40, 8)   # gauge tubes
else:  # wide: one glass panel holds both screens
    it.box((0.016, 0.80, 0.135), loc=(DF - 0.012, 0.17, _tb - 0.045), rot=(0, -0.25, 0), m=M["gloss_black"])
    it.box((0.006, 0.82, 0.006), loc=(DF - 0.016, 0.17, _tb - 0.115), rot=(0, -0.25, 0), m=M["alu"])
# centre vents + HVAC + hazard/start buttons
for y in (-0.09, 0.09):
    it.box((0.02, 0.09, 0.05), loc=(0.53, y, 0.745), m=M["satin_black"])
    for k in range(4):
        it.box((0.008, 0.085, 0.004), loc=(0.522, y, 0.728 + k*0.011), m=M["alu"])
it.box((0.02, 0.24, 0.075), loc=(0.535, 0, 0.66), m=M["gloss_black"])
for y in (-0.085, 0.085):
    it.cyl(0.022, 0.025, loc=(0.522, y, 0.66), rot=(0, math.pi/2, 0), m=M["alu"], segs=24)
    it.cyl(0.016, 0.004, loc=(0.508, y, 0.66), rot=(0, math.pi/2, 0), m=M["gloss_black"], segs=24)
for k in range(5):
    it.box((0.006, 0.022, 0.012), loc=(0.523, -0.044 + k*0.022, 0.638), m=M["button"])
it.box((0.008, 0.028, 0.02), loc=(0.523, 0, 0.69), m=M["hazard"])
it.cyl(0.017, 0.012, loc=(DF - 0.006, 0.20, 0.80), rot=(0, math.pi/2, 0), m=M["alu"], segs=24)          # start button
it.torus(0.017, 0.002, M["hazard"], facing(Vector((DF - 0.013, 0.20, 0.80)), 0), 24, 4)
it.box((0.004, 0.42, 0.004), loc=(DF - 0.002, -0.40, 0.72), m=M["gloss_black"])                         # glovebox seam
it.box((0.012, 0.08, 0.016), loc=(DF - 0.006, -0.40, 0.76), m=M["chrome"])
for y in (-0.055, 0.055):                                                                       # cupholders
    it.cyl(0.035, 0.012, loc=(0.03, y, 0.574), m=M["gloss_black"], segs=24)
    it.cyl(0.03, 0.013, loc=(0.03, y, 0.575), m=M["carpet"], segs=24)
it.box((0.16, 0.11, 0.006), loc=(0.44, 0, 0.575), m=M["satin_black"])                             # wireless pad
for s_ in (1, -1):
    for k in range(4 if s_ > 0 else 1):                                                            # window switches
        it.box((0.03, 0.02, 0.008), loc=(0.20 - k*0.035, s_*0.74, 0.785), m=M["gloss_black"])
    it.box((0.09, 0.02, 0.03), loc=(0.42, s_*0.745, 0.74), m=M["chrome"])                         # door pull
    it.cyl(0.07, 0.008, loc=(0.35, s_*0.763, 0.50), rot=(math.pi/2, 0, 0), m=M["satin_black"], segs=32)   # speaker grille
    for k in range(5):
        it.box((0.11, 0.004, 0.006), loc=(0.35, s_*0.758, 0.47 + k*0.015), m=M["alu"])
# headliner, visors, dome light, seat belts (follow this car's roof line)
rz = lambda x: interp(ZTOP, x + DX) - DZ
xs = np.linspace(-0.75, 0.30, 6)
hz = min(rz(x) for x in xs) - 0.05
it.box((1.05, 1.30, 0.02), loc=(-0.22, 0, hz), m=M["headliner"])
it.box((0.08, 0.18, 0.015), loc=(0.0, 0, hz - 0.015), m=M["dome"])
for s_ in (1, -1):
    vz = rz(0.30) - 0.07
    it.box((0.16, 0.36, 0.02), loc=(0.33, s_*0.36, vz), rot=(0, 0.35, 0), m=M["headliner"])
    it.box((0.04, 0.08, 0.004), loc=(0.33, s_*0.36, vz - 0.012), rot=(0, 0.35, 0), m=M["gloss_black"])
    it.pipe([(-0.42, s_*0.72, min(1.12, hz - 0.05)), (-0.25, s_*0.60, 0.95), (-0.12, s_*0.45, 0.75), (-0.02, s_*0.20, 0.56)], 0.007, M["belt"])
    it.box((0.03, 0.04, 0.06), loc=(-0.42, s_*0.72, min(1.12, hz - 0.05)), m=M["satin_black"])
interior = it.obj(P + "_Interior", C_INT, mods=soft(0.006, 2))

def seat(mb, x, y, w=0.50, rear=False):
    mb.box((0.50, w, 0.12), loc=(x, y, 0.47 if not rear else 0.46), m=M["leather"])
    for s in (1, -1):
        mb.box((0.48, 0.07, 0.16), loc=(x, y + s*(w/2 - 0.02), 0.50), m=M["leather_black"])
    back = Matrix.Translation((x - 0.27, y, 0.50)) @ Matrix.Rotation(-0.26, 4, 'Y')
    mb.box((0.12, w, 0.62 if not rear else 0.46), loc=(0, 0, 0.31), m=M["leather"], matrix=back)
    for s in (1, -1):
        mb.box((0.16, 0.07, 0.52), loc=(0.01, s*(w/2 - 0.02), 0.28), m=M["leather_black"], matrix=back)
    mb.box((0.40, w*0.5, 0.012), loc=(x, y, 0.535), m=M["perf"])
    mb.box((0.012, w*0.5, 0.40 if not rear else 0.30), loc=(0.065, 0, 0.30), m=M["perf"], matrix=back)
    if not rear:
        for s in (1, -1):
            mb.cyl(0.006, 0.08, loc=(-0.01, s*0.07, 0.62), m=M["chrome"], segs=8, matrix=back)
        mb.box((0.10, 0.27, 0.18), loc=(-0.02, 0, 0.72), m=M["leather_black"], matrix=back)
        mb.box((0.004, 0.012, 0.012), loc=(0.055, 0, 0.72), m=M["chrome"], matrix=back)
    else:
        mb.box((0.09, 0.22, 0.11), loc=(-0.01, 0, 0.52), m=M["leather_black"], matrix=back)

sm = MB()
seat(sm, -0.08, 0.38); seat(sm, -0.08, -0.38)
if S["rear_seats"]:
    seat(sm, -0.70, 0.36, 0.52, rear=True); seat(sm, -0.70, -0.36, 0.52, rear=True)
sm.box((0.30, 0.20, 0.35), loc=(-0.76, 0, 0.55), m=M["leather_black"])
seats = sm.obj(P + "_Seats", C_INT, mods=soft(0.02, 1) if GAME else soft(0.025, 3, 1))

SWS = S.get("sw_style", "modern")
sw = MB()
if SWS == "sport":   # flat-bottom rim
    pts = []
    for k in range(40):
        a = 2*math.pi*k/40
        x, y = 0.185*math.cos(a), 0.185*math.sin(a)
        pts.append((max(x, -0.155), y * (0.93 if x < -0.15 else 1.0), 0))
    sw.pipe(pts, 0.021, M["leather_black"], cyclic=True, res=6)
    sw.box((0.03, 0.012, 0.044), loc=(0.185, 0, 0), m=M["eng_red"])           # 12 o'clock marker
else:
    sw.torus(0.185, 0.020, M["leather_black"], segs=64, rsegs=12)
for s_ in (1, -1):                                                              # thumb grips
    sw.sphere(1.0, loc=(0.03, s_*0.178, 0.006), scale=(0.035, 0.016, 0.024), m=M["leather_black"], segs=12)
# airbag hub (pillow) + bezel
sw.cyl(0.06, 0.04, loc=(0, 0, 0.01), m=M["leather_black"], segs=32)
sw.sphere(1.0, loc=(0.0, 0, 0.03), scale=(0.075 if SWS != "truck" else 0.085, 0.088 if SWS != "truck" else 0.10, 0.016), m=M["satin_black"], segs=40)
sw.pipe([(0.074*math.cos(t), 0.088*math.sin(t), 0.03) for t in np.linspace(0, 2*math.pi, 24, endpoint=False)], 0.003, M["alu"], cyclic=True, res=4)
side_spokes = (math.pi/2, -math.pi/2) if SWS != "truck" else (math.pi/2 - 0.35, math.pi/2 + 0.35, -math.pi/2 + 0.35, -math.pi/2 - 0.35)
for a in side_spokes:
    mtx = Matrix.Rotation(a, 4, 'Z')
    sw.box((0.11, 0.07 if SWS != "truck" else 0.045, 0.02), loc=(0.13, 0, 0.012), m=M["leather_black"], matrix=mtx)   # spokes out to 3 / 9 o'clock
if SWS != "truck":   # button pads on the horizontal spokes (left: audio/phone, right: cruise/cluster)
    for s_ in (1, -1):
        c = Vector((0.0, s_*0.122, 0.024))
        sw.box((0.064, 0.062, 0.006), loc=c, m=M["gloss_black"])
        sw.box((0.004, 0.07, 0.004), loc=c + Vector((-0.036, 0, 0)), m=M["alu"])
        sw.torus(0.019, 0.0018, M["alu"], Matrix.Translation(c + Vector((0, 0, 0.0045))), 24, 4)
        sw.cyl(0.017, 0.004, loc=c + Vector((0, 0, 0.004)), m=M["satin_black"], segs=20)
        sw.cyl(0.007, 0.005, loc=c + Vector((0, 0, 0.005)), m=M["button"], segs=12)
        for dx in (0.024, -0.024):
            sw.box((0.012, 0.016, 0.003), loc=c + Vector((dx, s_*0.026, 0.0035)), m=M["button"])
# lower V spoke with metal insert
for s_ in (1, -1):
    sw.box((0.12, 0.024, 0.016), loc=(-0.12, s_*0.035, 0.008), rot=(0, 0, -s_*0.30), m=M["leather_black"])
    sw.box((0.10, 0.008, 0.004), loc=(-0.12, s_*0.035, 0.018), rot=(0, 0, -s_*0.30), m=M["alu"])
if SWS == "sport":
    for s_ in (1, -1):
        sw.box((0.03, 0.07, 0.004), loc=(0.05, s_*0.19, -0.03), m=M["alu"])  # paddles
sw.cyl(0.022, 0.12, loc=(-0.035, 0, -0.08), m=M["gloss_black"], segs=24)  # column (short, below the hub line)
sw.box((0.065, 0.11, 0.10), loc=(-0.075, 0, -0.14), m=M["satin_black"])     # column shroud, tucked low
for s_ in (1, -1):
    sw.box((0.012, 0.10, 0.012), loc=(-0.05, s_*0.10, -0.12), rot=(0, 0, s_*0.15), m=M["satin_black"])  # stalks
logo(sw, Matrix.Translation((0, 0, 0.061)) @ Matrix.Rotation(-math.pi/2, 4, 'Z'), M["badge"], 0.002, 0.024)
steering = sw.obj(P + "_SteeringWheel", C_INT, loc=(0.35, 0.38, 0.905))
steering.rotation_euler = (0, -1.22, 0)

screen(P + "_Screen_Cluster", 0.34, 0.106, (DF - 0.03, 0.38, _tb - 0.045), -0.25, img_cluster)
iw, ih, idz, itilt = S.get("info", (0.30, 0.17, 0.0, -0.30))
screen(P + "_Screen_Infotainment", iw, ih, (DF - 0.07 - idz * 0.25, 0, _tb - 0.06 + idz), itilt, img_info)
if S.get("wood"):  # wood / trim sweep across the dash and console (spec option)
    wd = MB(); wcol = S["wood"]
    M["wood"] = mat("M_Trim_Wood", wcol, rough=0.35, coat=0.6, coat_rough=0.08)
    wd.box((0.05, 1.20, 0.035), loc=(0.42, -0.08, 0.72), m=M["wood"])
    wd.box((0.62, 0.035, 0.03), loc=(0.10, -0.17, 0.56), m=M["wood"], matrix=Matrix.Rotation(0.18, 4, 'Y'))
    wd.obj(P + "_Interior_Wood", C_INT)

# ----------------------------------------------------------------------------- engine: VX8 4.0 twin-turbo V8
def build_engine():
    parts = {}
    e = MB()  # block
    e.box((0.62, 0.36, 0.26), loc=(0, 0, 0.18), m=M["eng_alu"])
    e.box((0.58, 0.30, 0.08), loc=(0, 0, 0.04), m=M["eng_alu"])                 # oil pan
    for i in range(6):
        e.box((0.02, 0.32, 0.06), loc=(-0.25 + i*0.1, 0, 0.04), m=M["eng_alu"])   # pan ribs
    for s in (1, -1):
        bank = Matrix.Translation((0, s*0.17, 0.33)) @ Matrix.Rotation(s*0.785, 4, 'X')
        e.box((0.60, 0.17, 0.10), m=M["eng_alu"], matrix=bank)                          # cylinder head
        e.box((0.58, 0.15, 0.05), loc=(0, 0, 0.07), m=M["eng_cover"], matrix=bank)       # cam cover
        for i in range(4):
            e.cyl(0.022, 0.06, loc=(-0.21 + i*0.14, 0, 0.10), m=M["eng_red"], segs=12, matrix=bank)  # coil packs
        e.box((0.58, 0.02, 0.015), loc=(0, s*0.06, 0.10), m=M["alu"], matrix=bank)
    parts["ENG_VX8_Block"] = (e, soft(0.008, 2))

    i_ = MB()  # intake
    i_.box((0.48, 0.20, 0.08), loc=(0, 0, 0.47), m=M["eng_alu"])
    i_.cyl(0.045, 0.10, loc=(0.29, 0, 0.47), rot=(0, math.pi/2, 0), m=M["eng_alu"], segs=24)   # throttle body
    for s in (1, -1):
        for k in range(4):
            x = -0.21 + k*0.14
            i_.pipe([(x, s*0.08, 0.46), (x, s*0.14, 0.44), (x, s*0.18, 0.40)], 0.018, M["eng_alu"])
    i_.box((0.40, 0.16, 0.02), loc=(0, 0, 0.52), m=M["carbon"])                  # cover
    t = text_mesh("VX8  4.0 BITURBO", 0.025, 0.001, 1.2)
    i_.add_mesh(t, Matrix.Translation((0, 0, 0.531)) @ Matrix.Rotation(math.pi/2, 4, 'Z'), M["badge"])
    parts["ENG_VX8_Intake"] = (i_, soft(0.006, 2))

    x_ = MB()  # exhaust + turbos
    for s in (1, -1):
        for k in range(4):
            x = -0.21 + k*0.14
            x_.pipe([(x, s*0.25, 0.26), (x, s*0.31, 0.22), (x - 0.04*(k+1), s*0.34, 0.18), (-0.36, s*0.34, 0.20)], 0.018, M["exhaust"])
        tb = Matrix.Translation((-0.40, s*0.34, 0.25))
        x_.torus(0.055, 0.03, M["eng_alu"], tb @ Matrix.Rotation(math.pi/2, 4, 'Y') @ Matrix.Translation((0, 0, 0.05)), 32, 10)   # compressor
        x_.cyl(0.05, 0.06, loc=(0, 0, 0), rot=(0, math.pi/2, 0), m=M["eng_alu"], segs=24, matrix=tb)
        x_.torus(0.05, 0.028, M["exhaust"], tb @ Matrix.Rotation(math.pi/2, 4, 'Y') @ Matrix.Translation((0, 0, -0.05)), 32, 10)  # turbine
        x_.cyl(0.035, 0.08, loc=(0.06, 0, 0.0), rot=(0, math.pi/2, 0), m=M["eng_alu"], segs=20, matrix=tb)
        x_.pipe([(-0.36, s*0.34, 0.30), (-0.30, s*0.40, 0.40), (0.0, s*0.42, 0.45), (0.45, s*0.40, 0.40)], 0.03, M["hose"])  # charge pipe
        x_.pipe([(-0.45, s*0.34, 0.22), (-0.55, s*0.30, 0.10), (-0.70, s*0.25, 0.02)], 0.035, M["exhaust"])  # downpipe
    parts["ENG_VX8_ExhaustTurbo"] = (x_, ())

    a = MB()  # front accessory drive
    pul = [((0.0, 0.0, 0.10), 0.075), ((0.0, 0.10, 0.27), 0.045), ((0.0, -0.18, 0.32), 0.05),
           ((0.0, 0.20, 0.10), 0.06), ((0.0, -0.06, 0.40), 0.03)]
    rot = Matrix.Rotation(math.pi/2, 4, 'Y')
    for (px, py, pz), r in pul:
        a.cyl(r, 0.03, loc=(0.33, py, pz), rot=(0, math.pi/2, 0), m=M["eng_alu"], segs=32)
        a.cyl(r*0.4, 0.04, loc=(0.335, py, pz), rot=(0, math.pi/2, 0), m=M["chrome"], segs=16)
    belt = [(0.33, 0.0, 0.10 - 0.078), (0.33, 0.20, 0.10 - 0.063), (0.33, 0.263, 0.10), (0.33, 0.14, 0.29),
            (0.33, 0.0, 0.43), (0.33, -0.23, 0.33), (0.33, -0.077, 0.10)]
    a.pipe(belt, 0.007, M["hose"], cyclic=True, res=24)
    a.cyl(0.055, 0.14, loc=(0.25, 0.20, 0.10), rot=(0, math.pi/2, 0), m=M["eng_alu"], segs=24)     # A/C compressor
    a.cyl(0.05, 0.12, loc=(0.26, -0.18, 0.32), rot=(0, math.pi/2, 0), m=M["alu"], segs=24)         # alternator
    parts["ENG_VX8_Accessories"] = (a, ())
    return parts

def build_engine_alt(kind):
    parts = {}
    e = MB()
    if kind == "ev":   # electric drive unit + inverter
        e.box((0.50, 0.70, 0.24), loc=(0, 0, 0.16), m=M["eng_alu"])
        e.cyl(0.16, 0.30, loc=(0, 0.15, 0.20), rot=(math.pi/2, 0, 0), m=M["eng_alu"], segs=32)
        e.box((0.40, 0.50, 0.10), loc=(0, 0, 0.36), m=M["eng_cover"])
        t = text_mesh("HIGH VOLTAGE", 0.03, 0.001, 1.2)
        e.add_mesh(t, Matrix.Translation((0, 0, 0.412)) @ Matrix.Rotation(math.pi/2, 4, 'Z'), M["yellow"])
        for y in (-0.15, 0.0, 0.15):
            e.pipe([(0.20, y, 0.36), (0.32, y, 0.30), (0.35, y * 1.4, 0.10)], 0.018, M["hv"])
        parts["ENG_EDrive"] = (e, ())
        return parts
    # transverse inline-4 (FWD style): crank along Y
    e.box((0.30, 0.50, 0.26), loc=(0, 0, 0.18), m=M["eng_alu"])
    e.box((0.28, 0.46, 0.07), loc=(0, 0, 0.04), m=M["eng_alu"])
    hd = Matrix.Translation((0.0, 0, 0.35)) @ Matrix.Rotation(0.15, 4, 'Y')
    e.box((0.26, 0.48, 0.09), m=M["eng_alu"], matrix=hd)
    e.box((0.22, 0.46, 0.05), loc=(0, 0, 0.065), m=M["eng_cover"], matrix=hd)
    for k in range(4):
        y = -0.165 + k*0.11
        e.cyl(0.022, 0.06, loc=(0.0, y, 0.10), m=M["eng_red"] if kind != "diesel" else M["satin_black"], segs=12, matrix=hd)
        e.pipe([(-0.13, y, 0.33), (-0.20, y, 0.30), (-0.24, y * 0.5, 0.22)], 0.02, M["exhaust"])           # exhaust manifold
        e.pipe([(0.13, y, 0.36), (0.22, y, 0.38), (0.26, y * 0.7, 0.30)], 0.02, M["eng_alu"])             # intake runners
    e.box((0.08, 0.40, 0.10), loc=(0.27, 0, 0.30), m=M["eng_alu"])                                      # plenum
    e.box((0.04, 0.44, 0.20), loc=(-0.25, 0, 0.24), m=M["exhaust"])                                     # heat shield
    e.box((0.18, 0.36, 0.03), loc=(0, 0, 0.475), m=M["eng_cover"])                                      # cover
    t = text_mesh(S["brand"].upper() + (" 2.0T" if kind == "i4t" else " 2.5"), 0.028, 0.001, 1.2)
    e.add_mesh(t, Matrix.Translation((0, 0, 0.492)) @ Matrix.Rotation(math.pi/2, 4, 'Z'), M["badge"])
    for (px, pz), r in (((0.0, 0.10), 0.07), ((0.12, 0.30), 0.045), ((-0.10, 0.28), 0.045)):        # belt end
        e.cyl(r, 0.03, loc=(px, 0.27, pz), rot=(math.pi/2, 0, 0), m=M["eng_alu"], segs=24)
    e.cyl(0.05, 0.12, loc=(0.12, 0.22, 0.30), rot=(math.pi/2, 0, 0), m=M["alu"], segs=20)              # alternator
    e.cyl(0.04, 0.05, loc=(0.18, -0.20, 0.42), m=M["yellow"], segs=16)                                  # oil cap
    if kind == "i4t":
        e.torus(0.05, 0.025, M["exhaust"], Matrix.Translation((-0.28, 0.0, 0.22)) @ Matrix.Rotation(math.pi/2, 4, 'X'), 24, 8)
        e.pipe([(-0.28, 0.06, 0.26), (-0.1, 0.30, 0.45), (0.25, 0.30, 0.40), (0.30, 0.18, 0.32)], 0.03, M["hose"])
    parts["ENG_I4_Block"] = (e, ())
    return parts

if HOOD:
    eng_root = bpy.data.objects.new("ENG_VX8_Root", None)
    C_ENG.objects.link(eng_root); eng_root.empty_display_size = 0.3
    if HERO: eng_root.location = (1.52, 0, 0.30)
    else:
        ez = FLOOR - 0.05; room = min(HOOD_Z0, HOOD_Z1) - 0.05 - ez
        es = max(0.45, min(1.0, room / 0.5, (BAY_L - 0.1) / 0.72, (BAY_W - 0.1) / 0.8))
        eng_root.location = (BAY_X - 0.04, 0, ez); eng_root.scale = (es, es, es)
    ETYPE = S.get("engine", "v8")
    for nm, (mb, mods) in (build_engine() if ETYPE == "v8" or HERO else build_engine_alt(ETYPE)).items():
        o = mb.obj(nm, C_ENG, mods=mods if HERO else ()); o.parent = eng_root
    if not HERO:
        bpy.context.view_layer.update()
        bay = MB(); top = min(HOOD_Z0, HOOD_Z1) - 0.07; ez = FLOOR - 0.05
        x0, x1 = HOOD_X0 + 0.06, HOOD_X1 - 0.06; yw = BAY_W / 2 - 0.05
        rh = max(0.18, top - ez - 0.12)
        bay.box((0.05, BAY_W - 0.12, rh), loc=(x1 - 0.02, 0, ez + 0.12 + rh/2), m=M["radiator"])            # radiator
        bay.box((0.03, BAY_W - 0.06, 0.04), loc=(x1 - 0.03, 0, ez + 0.12 + rh + 0.02), m=M["satin_black"])  # core support
        bay.cyl(min(0.16, rh*0.45), 0.04, loc=(x1 - 0.07, 0, ez + 0.12 + rh/2), rot=(0, math.pi/2, 0), m=M["satin_black"], segs=32)  # fan
        for s_ in (1, -1):
            sy_ = s_ * (yw - 0.05)
            bay.cyl(0.075, top - ez - 0.12, loc=(AXLE_F, sy_, (top + ez + 0.12)/2 - 0.02), m=M["bay"], segs=24)   # strut tower
            bay.cyl(0.05, 0.02, loc=(AXLE_F, sy_, top - 0.02), m=M["eng_red"], segs=16)
            for k in range(3):
                a = 2*math.pi*k/3
                bay.cyl(0.008, 0.015, loc=(AXLE_F + 0.06*math.cos(a), sy_ + 0.06*math.sin(a), top - 0.03), m=M["chrome"], segs=6)
            bay.pipe([(x0 + 0.05, sy_ * 0.92, top - 0.06), (AXLE_F, sy_ * 0.80, top - 0.08), (x1 - 0.12, sy_ * 0.85, top - 0.10)], 0.012, M["hose"])  # loom
        bx, by, bz = x0 + 0.16, -(yw - 0.16), top - 0.12                                                    # battery
        bay.box((0.24, 0.17, 0.18), loc=(bx, by, bz), m=M["satin_black"])
        bay.box((0.25, 0.175, 0.02), loc=(bx, by, bz + 0.09), m=M["cabin_cut"])
        bay.cyl(0.014, 0.03, loc=(bx + 0.07, by + 0.05, bz + 0.11), m=M["red_plastic"], segs=12)
        bay.cyl(0.014, 0.03, loc=(bx - 0.07, by + 0.05, bz + 0.11), m=M["satin_black"], segs=12)
        bay.pipe([(bx + 0.07, by + 0.05, bz + 0.12), (bx + 0.18, by + 0.1, bz + 0.10), (bx + 0.3, by + 0.2, ez + 0.2)], 0.01, M["red_plastic"])
        bay.box((0.20, 0.14, 0.10), loc=(x0 + 0.14, yw - 0.14, top - 0.08), m=M["satin_black"])           # fuse box
        bay.box((0.18, 0.004, 0.06), loc=(x0 + 0.14, yw - 0.21, top - 0.07), m=M["gloss_black"])
        bay.cyl(0.11, 0.08, loc=(x0 + 0.02, 0.36, top - 0.18), rot=(0, math.pi/2, 0), m=M["satin_black"], segs=32)  # brake booster
        bay.cyl(0.025, 0.14, loc=(x0 + 0.12, 0.36, top - 0.16), rot=(0, math.pi/2, 0), m=M["eng_alu"], segs=16)     # master cylinder
        bay.box((0.08, 0.06, 0.06), loc=(x0 + 0.12, 0.36, top - 0.10), m=M["coolant"])                    # brake fluid
        bay.cyl(0.018, 0.02, loc=(x0 + 0.12, 0.36, top - 0.06), m=M["yellow"], segs=12)
        bay.cyl(0.06, 0.13, loc=(x1 - 0.22, yw - 0.12, top - 0.10), m=M["coolant"], segs=24)              # coolant
        bay.cyl(0.03, 0.03, loc=(x1 - 0.22, yw - 0.12, top - 0.02), m=M["yellow"], segs=16)
        bay.box((0.16, 0.10, 0.14), loc=(x1 - 0.20, -(yw - 0.08), top - 0.10), m=M["washer"])            # washer fluid
        bay.cyl(0.025, 0.02, loc=(x1 - 0.20, -(yw - 0.08), top - 0.02), m=M["washer"], segs=12)
        bay.box((0.26, 0.20, 0.12), loc=(x1 - 0.42, -(yw - 0.24), top - 0.10), m=M["satin_black"])       # airbox
        bay.pipe([(x1 - 0.55, -(yw - 0.24), top - 0.10), (BAY_X, -0.15, top - 0.08), (BAY_X - 0.05, 0.0, top - 0.12)], 0.04, M["hose"])
        bay.torus(0.016, 0.004, M["yellow"], Matrix.Translation((BAY_X - 0.12, 0.10, top - 0.04)) @ Matrix.Rotation(math.pi/2, 4, 'X'), 16, 4)  # dipstick
        bay.box((0.08, 2*yw + 0.08, 0.06), loc=(HOOD_X0 + 0.02, 0, top), m=M["bay"])                     # cowl
        bo = bay.obj("ENG_Bay_Ancillaries", C_ENG)
        bo.parent = eng_root; bo.matrix_parent_inverse = eng_root.matrix_world.inverted()

    if HERO:
        bay = MB()  # bay ancillaries, in car space
        bay.box((0.06, 1.10, 0.42), loc=(2.12, 0, 0.52), m=M["radiator"])
        for y in (-0.25, 0.25):
            bay.cyl(0.19, 0.04, loc=(2.07, y, 0.52), rot=(0, math.pi/2, 0), m=M["satin_black"], segs=32)
        for s in (1, -1):
            bay.cyl(0.07, 0.30, loc=(AXLE_F, s*0.56, 0.60), m=M["bay"], segs=24)          # strut towers
            bay.cyl(0.03, 0.02, loc=(AXLE_F, s*0.56, 0.755), m=M["eng_red"], segs=16)
            bay.box((0.04, 0.04, 0.05), loc=(AXLE_F + 0.07, s*0.56, 0.75), m=M["eng_alu"])
        bay.cyl(0.06, 0.13, loc=(1.95, 0.42, 0.62), m=M["coolant"], segs=24)            # coolant reservoir
        bay.cyl(0.035, 0.03, loc=(1.95, 0.42, 0.70), m=M["satin_black"], segs=24)
        bay.box((0.18, 0.13, 0.12), loc=(1.15, -0.45, 0.60), m=M["satin_black"])         # battery
        bay.box((0.25, 0.22, 0.12), loc=(1.92, -0.38, 0.66), m=M["satin_black"])         # airbox
        bay.pipe([(1.85, -0.38, 0.66), (1.95, -0.30, 0.64), (1.92, -0.20, 0.72)], 0.04, M["hose"])
        bay.box((0.08, 1.4, 0.06), loc=(1.04, 0, 0.82), m=M["bay"])                     # cowl panel
        bay.obj("ENG_Bay_Ancillaries", C_ENG, mods=soft(0.006, 2))

    # ----------------------------------------------------------------------------- hood hinge + sockets
    hinge_pt = Vector((HOOD_X0, 0, HOOD_Z0 + 0.04))
    hood.data.transform(Matrix.Translation(-hinge_pt)); hood.location = hinge_pt
    hood_hinge = hood  # rotate Y negative to open


IT = Matrix.Translation((DX, 0, DZ)) @ Matrix.Diagonal((1, SY, 1, 1))
for o in C_INT.objects:
    if o.name in (P + "_Interior", P + "_Seats"):
        o.data.transform(IT)
    else:
        o.location = (o.location.x + DX, o.location.y * SY, o.location.z + DZ)
if CAR != "solenne":  # only the Solenne has its own cabin design; others get the shared one re-fitted
    pass

def socket(name, loc):
    o = bpy.data.objects.new(name, None); o.location = loc; o.empty_display_size = 0.1
    C_SOCK.objects.link(o); return o
socket("SOCKET_Camera_FirstPerson", (-0.14 + DX, 0.38 * SY, 1.17 + DZ))
socket("SOCKET_Camera_Chase", (-LEN - 4.0, 0, 2.2))
socket("SOCKET_Exhaust", (-LEN, S["exhaust"][0], S["exhaust_z"] or 0.3))
socket("SOCKET_Door_Driver", (0.1 + DX, hw(0) + 0.3, 0.5))

for o in list(C_TMP.objects):
    bpy.data.objects.remove(o)
bpy.data.collections.remove(C_TMP)

# ----------------------------------------------------------------------------- report geometry
dg = bpy.context.evaluated_depsgraph_get()
tri_total, report = 0, []
for o in C_ROOT.all_objects:
    if o.type != 'MESH': continue
    me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles()
    n = len(me.loop_triangles); tri_total += n; report.append((o.name, n))
    o.evaluated_get(dg).to_mesh_clear()
report.sort(key=lambda r: -r[1])
pc = os.path.join(ROOT, "Documentation", "Solenne_polycount.txt") if HERO else os.path.join(ROOT, "Documentation", "Polycount", CAR + ".txt")
os.makedirs(os.path.dirname(pc), exist_ok=True)
with open(pc, "w") as f:
    f.write(f"{S['brand']} {S['model']} ({'showcase' if HERO else 'game'} build) triangles: {tri_total:,}\n")
    for nm, n in report: f.write(f"{n:>9,}  {nm}\n")
print("TRIS", tri_total)

# ----------------------------------------------------------------------------- save + export
os.makedirs(os.path.join(ROOT, "Blender", "Vehicles"), exist_ok=True)
blend_path = os.path.join(ROOT, "Blender", "Vehicles", f"VEH_{S['brand']}_{S['model']}.blend")

# studio (not exported)
def studio():
    w = bpy.data.worlds.new("WLD_Studio"); scene.world = w; w.use_nodes = True
    nt = w.node_tree; bg = nt.nodes["Background"]
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.45; ramp.color_ramp.elements[0].color = (0.08, 0.085, 0.09, 1)
    ramp.color_ramp.elements[1].position = 0.75; ramp.color_ramp.elements[1].color = (0.28, 0.34, 0.45, 1)
    e = ramp.color_ramp.elements.new(0.52); e.color = (0.85, 0.86, 0.88, 1)
    mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["From Min"].default_value = -1; mr.inputs["From Max"].default_value = 1
    nt.links.new(tc.outputs["Generated"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 0.9
    gm = mat("M_Studio_Floor", (0.18, 0.185, 0.19), rough=0.35)
    gme = bpy.data.meshes.new("Floor"); gme.from_pydata([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [], [(0, 1, 2, 3)])
    gme.materials.append(gm); g = bpy.data.objects.new("Studio_Floor", gme); C_STUDIO.objects.link(g)
    for nm, loc, size, energy in (("Softbox_Top", (0, 0, 5.0), (7, 3), 1600), ("Softbox_Side", (0, 6, 2.5), (6, 2), 500),
                                  ("Softbox_Front", (6, -2, 2.0), (3, 2), 400)):
        ld = bpy.data.lights.new(nm, 'AREA'); ld.shape = 'RECTANGLE'; ld.size, ld.size_y = size; ld.energy = energy
        lo = bpy.data.objects.new(nm, ld); lo.location = loc; C_STUDIO.objects.link(lo)
        lo.rotation_euler = (Vector((0, 0, 0.6)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sd = bpy.data.lights.new("Sun", 'SUN'); sd.energy = 2.0; sd.angle = 0.1
    so = bpy.data.objects.new("Sun", sd); so.rotation_euler = (0.7, 0.3, 2.2); C_STUDIO.objects.link(so)
    cd = bpy.data.cameras.new("CAM"); cam = bpy.data.objects.new("CAM_Inspect", cd); C_STUDIO.objects.link(cam)
    scene.camera = cam
    return cam
cam = studio()

if HERO or CAR != "solenne":
    bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)
print("SAVED", blend_path)

def set_active_collection(c):
    def find(lc):
        if lc.collection == c: return lc
        for ch in lc.children:
            r = find(ch)
            if r: return r
    bpy.context.view_layer.active_layer_collection = find(bpy.context.view_layer.layer_collection)

exp_dir = os.path.join(ROOT, "Exports", "Vehicles", *(["Game"] if GAME else [])); os.makedirs(exp_dir, exist_ok=True)
EXP = f"{CAR}" if GAME else "VEH_Veyra_Solenne"
set_active_collection(C_ROOT)
try:
    bpy.ops.export_scene.gltf(filepath=os.path.join(exp_dir, EXP + ".glb"), export_format='GLB',
                              use_active_collection=True, use_active_collection_with_nested=True,
                              export_apply=True, export_cameras=False, export_lights=False)
    print("EXPORTED GLB")
except Exception as ex:
    print("GLB EXPORT FAILED", ex)
for o in (C_WHEELS.objects if not GAME else []):  # FBX exporter needs single-user meshes
    if o.data.users > 1: o.data = o.data.copy()
if not GAME:
  try:
    bpy.ops.export_scene.fbx(filepath=os.path.join(exp_dir, "VEH_Veyra_Solenne.fbx"), use_active_collection=True,
                             use_mesh_modifiers=True, object_types={'MESH', 'EMPTY'}, apply_scale_options='FBX_SCALE_UNITS',
                             axis_forward='X', axis_up='Z', mesh_smooth_type='FACE', bake_space_transform=False)
    print("EXPORTED FBX")
  except Exception as ex:
    print("FBX EXPORT FAILED", ex)

# ----------------------------------------------------------------------------- renders
if DO_RENDER:
    r = scene.render; r.engine = 'CYCLES'; scene.cycles.device = 'CPU'
    scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
    r.resolution_x, r.resolution_y = 1280, 720
    rdir = os.path.join(ROOT, "Documentation", "Renders"); os.makedirs(rdir, exist_ok=True)
    only = os.environ.get("SIM_VIEWS", "")
    views = [
        ("01_front34", (5.4, 4.0, 1.55), (0.2, 0, 0.62), 50, {}),
        ("02_rear34", (-5.4, -3.9, 1.7), (-0.2, 0, 0.62), 50, {}),
        ("03_side", (0, 8.6, 0.85), (0, 0, 0.66), 45, {}),
        ("04_front", (7.5, 0, 0.85), (0, 0, 0.62), 55, {}),
        ("05_interior_top", (-1.7, -1.0, 2.5), (0.40, 0.15, 0.70), 26, {"hide": [greenhouse, glass]}),
        ("06_cockpit", (-0.14, 0.38, 1.17), (1.5, 0.25, 0.92), 22, {}),
        ("07_engine_bay", (3.7, 2.1, 2.3), (1.55, 0, 0.55), 38, {"hood": -1.0}),
        ("08_wheel", (2.2, 2.5, 0.55), (1.45, 0.85, 0.36), 60, {}),
    ]
    if not HERO:
        k = LEN / 2.5
        tall = max(0.0, interp(ZTOP, 0) - 1.7)
        views = [(CAR, (5.4*k + 0.6, 4.0*k + 0.6, 1.55 + tall), (0.15, 0, 0.62 + tall * 0.6), 50, {"out": "Cars"})]
        scene.cycles.samples = min(SAMPLES, 24)
    for name, loc, tgt, lens, opt in views:
        if only and name not in only.split(","): continue
        cam.location = loc; cam.data.lens = lens
        cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        hidden = opt.get("hide", [])
        for o in hidden: o.hide_render = True
        if HERO: hood.rotation_euler = (0, opt.get("hood", 0.0), 0)
        r.filepath = os.path.join(rdir, f"Solenne_{name}.png") if HERO else os.path.join(rdir, "Cars", f"{name}.png")
        bpy.ops.render.render(write_still=True)
        for o in hidden: o.hide_render = False
        if HERO: hood.rotation_euler = (0, 0, 0)
        print("RENDERED", name)
