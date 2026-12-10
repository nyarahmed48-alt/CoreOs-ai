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
M["ambient"] = mat("M_Light_Ambient", (0.1, 0.2, 0.3), emission=(0.25, 0.6, 1.0), estr=6)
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
        self.bm.faces.ensure_lookup_table()
        idx = self._mi(m)
        for f in self.bm.faces[n0:]:
            f.material_index = idx
            f.smooth = smooth

    def _n(self):
        self.bm.faces.ensure_lookup_table()
        return len(self.bm.faces)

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
    xs = np.linspace(GH0, GH1, 40)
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

def strip(mb, origins, direction, half_w, off, m, depth=0.01, bvh=None):
    """Conforming slab along the surface: lights, trims, shut lines."""
    hits = [h for h in (hit(o, direction, bvh) for o in origins) if h]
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
    bmesh.ops.recalc_face_normals(mb.bm, faces=mb.bm.faces[n0:])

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
exterior = ext.obj(P + "_ExteriorTrim", C_EXT)

# ----------------------------------------------------------------------------- lights
lt = MB()
HS = S.get("head_style", "bar"); TS = S.get("tail_style", "bar")
def lamp_disc(x, y, z, nrm, r, ring=True, drl_ring=False, mat=None):
    h_ = hit((x, y, z), nrm)
    if not h_: return
    p, n = h_
    mtx = Matrix.Translation(p + n*0.004) @ frame(n).to_4x4()
    if ring: lt.cyl(r + 0.008, 0.004, m=M["chrome"], matrix=mtx, segs=24)
    lt.cyl(r, 0.005, loc=(0, 0, 0.001), m=mat or M["head_lamp"], matrix=mtx, segs=24)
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
lights = lt.obj(P + "_Lights", C_LIGHTS)

# ----------------------------------------------------------------------------- wheels (shared mesh = instancing)
SEG = 32 if GAME else 64
def build_wheel():
    w = MB()
    rot = Matrix.Rotation(-math.pi/2, 4, 'X')  # lathe Z -> Y (outboard = +Y)
    tyre = [(0.252, -0.112), (0.272, -0.124), (0.33, -0.127), (0.350, -0.115), (0.356, -0.085), (0.357, 0.0),
            (0.356, 0.085), (0.350, 0.115), (0.33, 0.127), (0.272, 0.124), (0.252, 0.112)]
    w.lathe(tyre, SEG, M["rubber"], rot, closed=True)
    barrel = [(0.236, -0.105), (0.256, -0.112), (0.258, -0.10), (0.254, 0.095), (0.262, 0.112), (0.258, 0.118),
              (0.236, 0.110), (0.232, 0.10), (0.226, -0.095)]
    w.lathe(barrel, SEG, M["rim_machined"], rot)
    w.lathe([(0.03, 0.06), (0.075, 0.06), (0.078, 0.09), (0.03, 0.098)], 32, M["rim"], rot)       # hub
    for k in range(5):  # 5 split spokes
        for d in (-0.075, 0.075):
            a = 2*math.pi*k/5 + d
            mtx = rot @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0.155, 0, 0.082))
            w.box((0.17, 0.026, 0.026), m=M["rim"], matrix=mtx @ Matrix.Rotation(-0.10, 4, 'Y'))
            w.box((0.15, 0.006, 0.003), loc=(0, 0, 0.0135), m=M["rim_machined"], matrix=mtx @ Matrix.Rotation(-0.10, 4, 'Y'))
    for k in range(5):  # lug nuts
        a = 2*math.pi*(k + 0.5)/5
        w.cyl(0.009, 0.016, loc=(0.045*math.cos(a), 0.045*math.sin(a), 0.098), m=M["chrome"], segs=6, matrix=rot)
    w.cyl(0.026, 0.006, loc=(0, 0, 0.102), m=M["gloss_black"], segs=32, matrix=rot)
    logo(w, rot @ Matrix.Translation((0, 0, 0.105)), M["badge"], depth=0.002, size=0.021)
    return w

def build_brake(side):
    b = MB()
    rot = Matrix.Rotation(-math.pi/2, 4, 'X')
    b.lathe([(0.07, -0.03), (0.19, -0.03), (0.19, 0.0), (0.07, 0.0)], 48, M["disc"], rot)
    b.lathe([(0.05, 0.0), (0.09, 0.0), (0.09, 0.04), (0.05, 0.04)], 32, M["disc"], rot)
    mtx = Matrix.Rotation(-0.6, 4, 'Y')  # caliper towards rear-top
    b.box((0.17, 0.07, 0.07), loc=(-0.185, -0.012, 0), m=M["caliper"], matrix=mtx)
    txt = text_mesh(S["brand"].upper(), 0.022, 0.001)
    b.add_mesh(txt, mtx @ Matrix.Translation((-0.185, 0.0235, 0)) @ Matrix.Rotation(-math.pi/2, 4, 'X'), M["badge"])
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
it.box((0.40, 1.56, 0.17), loc=(0.71, 0, 0.785), m=M["leather_black"])             # dash
it.box((0.08, 1.50, 0.05), loc=(0.53, 0, 0.745), m=M["carbon"])                    # dash trim
it.box((0.01, 1.48, 0.006), loc=(0.488, 0, 0.718), m=M["ambient"])                  # ambient strip
it.box((0.16, 0.42, 0.06), loc=(0.60, 0.38, 0.885), m=M["leather_black"])          # cluster hood
it.box((0.16, 0.24, 0.24), loc=(0.55, 0, 0.66), m=M["gloss_black"])                # centre stack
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
    it.box((1.9, 0.02, 0.02), loc=(-0.15, s*0.765, 0.80), m=M["alu"])
    for x in (0.35, -0.70):
        it.cyl(0.065, 0.01, loc=(x, s*0.768, 0.50), rot=(math.pi/2, 0, 0), m=M["alu"], segs=32)
        it.box((0.10, 0.02, 0.03), loc=(x + 0.12, s*0.76, 0.84), m=M["chrome"])
    it.box((0.025, 0.04, 0.10), loc=(0.62, s*0.70, 0.80), m=M["alu"])               # air vents
it.box((0.03, 0.08, 0.10), loc=(0.70, 0.33, 0.45), rot=(0, -0.5, 0), m=M["alu"])   # brake pedal
it.box((0.02, 0.05, 0.16), loc=(0.73, 0.46, 0.44), rot=(0, -0.45, 0), m=M["alu"])  # accelerator
it.box((0.06, 0.24, 0.07), loc=(0.47, 0, 1.17), m=M["gloss_black"])               # rear-view mirror
it.box((0.04, 0.03, 0.08), loc=(0.49, 0, 1.23), m=M["gloss_black"])
for x0, x1 in ((0.85, 0.5), (0.85, -0.6)):
    pass
interior = it.obj(P + "_Interior", C_INT, mods=soft(0.006, 2))

def seat(mb, x, y, w=0.50, rear=False):
    mb.box((0.50, w, 0.12), loc=(x, y, 0.47 if not rear else 0.46), m=M["leather"])
    for s in (1, -1):
        mb.box((0.48, 0.07, 0.16), loc=(x, y + s*(w/2 - 0.02), 0.50), m=M["leather_black"])
    back = Matrix.Translation((x - 0.27, y, 0.50)) @ Matrix.Rotation(-0.26, 4, 'Y')
    mb.box((0.12, w, 0.62 if not rear else 0.46), loc=(0, 0, 0.31), m=M["leather"], matrix=back)
    for s in (1, -1):
        mb.box((0.16, 0.07, 0.52), loc=(0.01, s*(w/2 - 0.02), 0.28), m=M["leather_black"], matrix=back)
    if not rear:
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

sw = MB()
sw.torus(0.180, 0.018, M["leather_black"], segs=64, rsegs=12)
sw.cyl(0.062, 0.05, loc=(0, 0, 0.02), m=M["leather_black"], segs=32)
for a in (math.pi/2, -math.pi/2, math.pi):
    mtx = Matrix.Rotation(a, 4, 'Z')
    sw.box((0.12, 0.045, 0.018), loc=(0.12, 0, 0.012), m=M["leather_black"], matrix=mtx)
    sw.box((0.10, 0.01, 0.004), loc=(0.12, 0, 0.023), m=M["alu"], matrix=mtx)
for s in (1, -1):
    sw.box((0.03, 0.06, 0.004), loc=(0.05, s*0.19, -0.03), m=M["alu"])  # paddles
sw.cyl(0.022, 0.25, loc=(0, 0, -0.14), m=M["gloss_black"], segs=24)      # column
logo(sw, Matrix.Translation((0, 0, 0.046)) @ Matrix.Rotation(-math.pi/2, 4, 'Z'), M["badge"], 0.002, 0.024)
steering = sw.obj(P + "_SteeringWheel", C_INT, loc=(0.36, 0.38, 0.86))
steering.rotation_euler = (0, -1.22, 0)

screen(P + "_Screen_Cluster", 0.34, 0.106, (0.525, 0.38, 0.85), -0.25, img_cluster)
iw, ih, idz, itilt = S.get("info", (0.30, 0.17, 0.0, -0.30))
screen(P + "_Screen_Infotainment", iw, ih, (0.47 - idz * 0.25, 0, 0.80 + idz), itilt, img_info)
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

if HOOD:
    eng_root = bpy.data.objects.new("ENG_VX8_Root", None)
    C_ENG.objects.link(eng_root); eng_root.empty_display_size = 0.3
    if HERO: eng_root.location = (1.52, 0, 0.30)
    else:
        ez = FLOOR - 0.05; room = min(HOOD_Z0, HOOD_Z1) - 0.05 - ez
        es = max(0.45, min(1.0, room / 0.5, (BAY_L - 0.1) / 0.72, (BAY_W - 0.1) / 0.8))
        eng_root.location = (BAY_X - 0.04, 0, ez); eng_root.scale = (es, es, es)
    for nm, (mb, mods) in build_engine().items():
        o = mb.obj(nm, C_ENG, mods=mods if HERO else ()); o.parent = eng_root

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
        views = [(CAR, (5.4*k + 0.6, 4.0*k + 0.6, 1.55), (0.15, 0, 0.62), 50, {"out": "Cars"})]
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
