"""
City kit: modular, game-ready environment pieces (original designs, fictional businesses).

Grid: road 14 m wide (2 lanes each way, 3.5 m), block 50 x 50 m incl. 4 m sidewalks -> 64 m pitch.
Every piece: origin at its centre, ground at z=0, +X / +Y as laid out on the grid.
Exports Exports/Environment/city_kit.glb and Blender/Environment/ENV_CityKit.blend.
"""
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Vector, Matrix, Euler

ROOT = os.environ.get("SIM_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
DO_RENDER = os.environ.get("SIM_RENDER", "1") == "1"
rng = np.random.default_rng(7)
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
KIT = bpy.data.collections.new("ENV_CityKit"); scene.collection.children.link(KIT)
TEX_DIR = os.path.join(ROOT, "Exports", "Environment", "Textures"); os.makedirs(TEX_DIR, exist_ok=True)

# ----------------------------------------------------------------------------- textures
def save_img(name, rgb):
    h, w, _ = rgb.shape
    img = bpy.data.images.new(name, w, h)
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((h, w, 1), np.float32)], axis=2).astype(np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(TEX_DIR, name + ".png"); img.file_format = 'PNG'; img.save(); img.pack()
    return img

def noise(h, w, scale=1.0, octaves=3):
    out = np.zeros((h, w), np.float32)
    for o in range(octaves):
        s = 2 ** o
        n = rng.random((h // (8 // min(s, 8)) + 1, w // (8 // min(s, 8)) + 1)).astype(np.float32)
        rep = np.kron(n, np.ones((8 // min(s, 8), 8 // min(s, 8)), np.float32))[:h, :w]
        out += rep / s
    return out / out.max()

def tex_asphalt():
    n = 512
    base = 0.07 + 0.03 * noise(n, n) + 0.025 * rng.random((n, n))
    rgb = np.stack([base, base, base * 1.04], -1)
    return save_img("T_Asphalt", rgb)

def tex_paving():
    n = 512; yy, xx = np.mgrid[0:n, 0:n]
    base = 0.50 + 0.05 * noise(n, n) + 0.03 * rng.random((n, n))
    joints = ((xx % 64) < 3) | ((yy % 64) < 3)
    base[joints] *= 0.62
    return save_img("T_Paving", np.stack([base, base * 0.98, base * 0.94], -1))

def tex_grass():
    n = 512
    v = noise(n, n) * 0.5 + rng.random((n, n)) * 0.5
    return save_img("T_Grass", np.stack([0.07 + 0.06 * v, 0.17 + 0.10 * v, 0.04 + 0.03 * v], -1))

def tex_roof():
    n = 256
    v = 0.25 + 0.08 * rng.random((n, n)) + 0.05 * noise(n, n)
    return save_img("T_Roof", np.stack([v, v, v * 1.02], -1))

def tex_facade(name, wall, glass, style, size=512, bays=4, floors=4, lit=0.0):
    """size px covers bays*3 m x floors*3 m (style: punched / ribbon / curtain / siding)."""
    rgb = np.zeros((size, size, 3), np.float32) + np.array(wall, np.float32)
    rgb *= (0.92 + 0.08 * noise(size, size))[..., None]
    bw, fh = size // bays, size // floors
    for f in range(floors):
        for b in range(bays):
            x0, y0 = b * bw, f * fh
            g = np.array(glass, np.float32) * (0.75 + 0.5 * rng.random())
            if rng.random() < lit: g = np.array([0.9, 0.8, 0.55], np.float32)
            if style == "punched":
                rgb[y0 + int(fh*.25):y0 + int(fh*.85), x0 + int(bw*.22):x0 + int(bw*.78)] = np.array(wall) * 0.55
                rgb[y0 + int(fh*.28):y0 + int(fh*.82), x0 + int(bw*.25):x0 + int(bw*.75)] = g
                rgb[y0 + int(fh*.53):y0 + int(fh*.56), x0 + int(bw*.25):x0 + int(bw*.75)] = np.array(wall) * 0.7
                rgb[y0 + int(fh*.22):y0 + int(fh*.26), x0 + int(bw*.18):x0 + int(bw*.82)] = np.array(wall) * 1.15
            elif style == "ribbon":
                rgb[y0 + int(fh*.35):y0 + int(fh*.85), x0:x0 + bw] = g
                rgb[y0 + int(fh*.35):y0 + int(fh*.85), x0:x0 + 4] = np.array(wall) * 0.6
            elif style == "curtain":
                rgb[y0 + 3:y0 + fh - 3, x0 + 3:x0 + bw - 3] = g
                rgb[y0 + int(fh*.88):y0 + fh - 3, x0 + 3:x0 + bw - 3] = g * 0.6
            elif style == "siding":
                for k in range(0, fh, 12): rgb[y0 + k:y0 + k + 2, x0:x0 + bw] *= 0.8
                if b % 2 == 0:
                    rgb[y0 + int(fh*.30):y0 + int(fh*.80), x0 + int(bw*.25):x0 + int(bw*.75)] = 0.95
                    rgb[y0 + int(fh*.33):y0 + int(fh*.77), x0 + int(bw*.28):x0 + int(bw*.72)] = g
    return save_img(name, rgb[::-1])

def tex_shopfront(name, wall, accent):
    w, h = 512, 256
    rgb = np.zeros((h, w, 3), np.float32) + np.array(wall, np.float32)
    rgb[int(h*.10):int(h*.70), 10:w-10] = [0.06, 0.09, 0.11]
    for x in range(10, w - 10, 125): rgb[int(h*.10):int(h*.70), x:x+5] = 0.2
    rgb[int(h*.72):int(h*.92), 0:w] = accent
    for x in range(30, w - 30, 30): rgb[int(h*.78):int(h*.86), x:x+16] = 0.95
    return save_img(name, rgb[::-1])

T = dict(asphalt=tex_asphalt(), paving=tex_paving(), grass=tex_grass(), roof=tex_roof())
T["brick"] = tex_facade("T_Facade_Brick", (0.42, 0.20, 0.13), (0.10, 0.14, 0.18), "punched")
T["plaster"] = tex_facade("T_Facade_Plaster", (0.78, 0.70, 0.58), (0.12, 0.15, 0.19), "punched")
T["concrete"] = tex_facade("T_Facade_Concrete", (0.60, 0.60, 0.58), (0.10, 0.16, 0.22), "ribbon")
T["glass"] = tex_facade("T_Facade_Glass", (0.25, 0.28, 0.30), (0.20, 0.34, 0.45), "curtain")
T["glass2"] = tex_facade("T_Facade_GlassGreen", (0.20, 0.22, 0.22), (0.18, 0.32, 0.30), "curtain")
T["siding"] = tex_facade("T_Facade_Siding", (0.70, 0.74, 0.76), (0.12, 0.15, 0.19), "siding")
T["shop_a"] = tex_shopfront("T_Shopfront_Red", (0.55, 0.52, 0.48), (0.55, 0.08, 0.06))
T["shop_b"] = tex_shopfront("T_Shopfront_Blue", (0.80, 0.78, 0.72), (0.06, 0.22, 0.45))

# ----------------------------------------------------------------------------- materials
MATS = {}
def mat(name, color=(0.5, 0.5, 0.5), rough=0.6, metallic=0.0, img=None, emission=None, estr=0.0, alpha=1.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metallic
    if img:
        t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = img
        m.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
    if emission:
        b.inputs["Emission Color"].default_value = (*emission, 1); b.inputs["Emission Strength"].default_value = estr
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
    MATS[name] = m
    return m

M = dict(
    asphalt=mat("M_Asphalt", img=T["asphalt"], rough=0.9), paving=mat("M_Paving", img=T["paving"], rough=0.85),
    curb=mat("M_Curb", (0.62, 0.62, 0.60), 0.8), grass=mat("M_Grass", img=T["grass"], rough=0.95),
    white=mat("M_RoadPaint_White", (0.85, 0.85, 0.82), 0.6), yellow=mat("M_RoadPaint_Yellow", (0.85, 0.62, 0.08), 0.6),
    roof=mat("M_Roof", img=T["roof"], rough=0.95), parapet=mat("M_Parapet", (0.45, 0.45, 0.44), 0.8),
    brick=mat("M_Facade_Brick", img=T["brick"], rough=0.8), plaster=mat("M_Facade_Plaster", img=T["plaster"], rough=0.8),
    concrete=mat("M_Facade_Concrete", img=T["concrete"], rough=0.7), glassf=mat("M_Facade_Glass", img=T["glass"], rough=0.15, metallic=0.4),
    glassf2=mat("M_Facade_GlassGreen", img=T["glass2"], rough=0.15, metallic=0.4), siding=mat("M_Facade_Siding", img=T["siding"], rough=0.8),
    shop_a=mat("M_Shopfront_Red", img=T["shop_a"], rough=0.4), shop_b=mat("M_Shopfront_Blue", img=T["shop_b"], rough=0.4),
    metal=mat("M_Metal_Grey", (0.35, 0.36, 0.38), 0.4, 0.8), dark=mat("M_Metal_Dark", (0.05, 0.05, 0.055), 0.5, 0.5),
    pole=mat("M_Pole_Green", (0.08, 0.14, 0.12), 0.5, 0.6), lamp=mat("M_Lamp_Emissive", (1, 0.95, 0.8), emission=(1, 0.9, 0.7), estr=4),
    red=mat("M_Signal_Red", (0.25, 0.02, 0.02), 0.3), amber=mat("M_Signal_Amber", (0.25, 0.15, 0.01), 0.3),
    green=mat("M_Signal_Green", (0.02, 0.2, 0.08), 0.3), bark=mat("M_Bark", (0.20, 0.13, 0.08), 0.9),
    leaf=mat("M_Leaves", (0.10, 0.26, 0.07), 0.8), leaf2=mat("M_Leaves_Dark", (0.06, 0.18, 0.06), 0.8),
    wood=mat("M_Wood_Bench", (0.40, 0.24, 0.12), 0.7), glass=mat("M_Glass_Shop", (0.15, 0.22, 0.26), 0.05, 0.6),
    canopy=mat("M_Canopy_White", (0.90, 0.90, 0.88), 0.5), brand_red=mat("M_Brand_Red", (0.70, 0.06, 0.04), 0.4),
    brand_blue=mat("M_Brand_Blue", (0.04, 0.16, 0.45), 0.4), brand_yellow=mat("M_Brand_Yellow", (0.90, 0.62, 0.03), 0.4),
    sign_white=mat("M_Sign_White", (0.95, 0.95, 0.95), emission=(1, 1, 1), estr=1.2),
    water=mat("M_Water", (0.10, 0.25, 0.32), 0.05, 0.2), skin=mat("M_Person_Skin", (0.55, 0.38, 0.28), 0.6),
    shirt=mat("M_Person_Shirt", (0.15, 0.35, 0.65), 0.8), trousers=mat("M_Person_Trousers", (0.08, 0.08, 0.10), 0.8),
    signbg=mat("M_Sign_Board", (0.035, 0.04, 0.05), 0.6),
    stone=mat("M_Stone_Trim", (0.70, 0.68, 0.63), 0.75), plinth=mat("M_Stone_Plinth", (0.30, 0.30, 0.31), 0.85),
    solar=mat("M_Solar", (0.03, 0.06, 0.16), 0.15, 0.6), fin=mat("M_Fin_Dark", (0.12, 0.13, 0.15), 0.35, 0.8),
    door=mat("M_Door_Dark", (0.08, 0.06, 0.05), 0.5), brand_green=mat("M_Brand_Green", (0.05, 0.38, 0.20), 0.4),
    lift=mat("M_Lift_Yellow", (0.85, 0.62, 0.05), 0.45, 0.3), tile=mat("M_Floor_Tile", (0.55, 0.56, 0.57), 0.6),
    rubber=mat("M_Tyre_Stack", (0.03, 0.03, 0.03), 0.9), roller=mat("M_RollerDoor", (0.55, 0.57, 0.6), 0.5, 0.7),
)

# ----------------------------------------------------------------------------- mesh builder with world-space box UVs
class MB:
    def __init__(self):
        self.bm = bmesh.new(); self.uv = self.bm.loops.layers.uv.new("UVMap"); self.mats = []
    def _n(self):
        self.bm.faces.ensure_lookup_table(); return len(self.bm.faces)
    def _tag(self, n0, m, uvs=1.0, smooth=False):
        if m not in self.mats: self.mats.append(m)
        idx = self.mats.index(m); self.bm.faces.ensure_lookup_table()
        for f in self.bm.faces[n0:]:
            f.material_index = idx; f.smooth = smooth
            n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
            for l in f.loops:
                c = l.vert.co
                if ax == 2: u, v = c.x, c.y
                elif ax == 0: u, v = c.y * (1 if n.x > 0 else -1), c.z
                else: u, v = -c.x * (1 if n.y > 0 else -1), c.z
                l[self.uv].uv = (u / uvs, v / uvs)
    def box(self, size, loc=(0, 0, 0), m=None, rot=(0, 0, 0), uvs=1.0, base=False):
        """base=True: loc z is the bottom of the box."""
        n0 = self._n(); l = Vector(loc)
        if base: l.z += size[2] / 2
        bmesh.ops.create_cube(self.bm, size=1, matrix=Matrix.LocRotScale(l, Euler(rot).to_quaternion(), Vector(size)))
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[n0:]); self._tag(n0, m, uvs)
    def cyl(self, r, h, loc=(0, 0, 0), m=None, segs=12, r2=None, rot=(0, 0, 0), base=True):
        n0 = self._n(); l = Vector(loc)
        if base: l = l + (Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[1], 3, 'Y')) @ Vector((0, 0, h / 2)) if rot != (0, 0, 0) else l + Vector((0, 0, h / 2))
        bmesh.ops.create_cone(self.bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h,
                              matrix=Matrix.LocRotScale(l, Euler(rot).to_quaternion(), Vector((1, 1, 1))))
        self._tag(n0, m, 1.0, smooth=True)
    def ico(self, r, loc, m, scale=(1, 1, 1), sub=1):
        n0 = self._n()
        bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=r, matrix=Matrix.LocRotScale(Vector(loc), None, Vector(scale)))
        self._tag(n0, m, 2.0)
    def quad(self, pts, m, uvs=1.0):
        n0 = self._n(); self.bm.faces.new([self.bm.verts.new(p) for p in pts]); self._tag(n0, m, uvs)
    def text(self, txt, size, loc, rot, m, depth=0.05):
        cu = bpy.data.curves.new("t", 'FONT'); cu.body = txt; cu.size = size; cu.extrude = depth
        cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
        ob = bpy.data.objects.new("t", cu); scene.collection.objects.link(ob)
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
        me.transform(Matrix.LocRotScale(Vector(loc), Euler(rot).to_quaternion(), Vector((1, 1, 1))))
        n0 = self._n(); self.bm.from_mesh(me); bpy.data.meshes.remove(me); self._tag(n0, m)
    def obj(self, name, loc=(0, 0, 0)):
        me = bpy.data.meshes.new(name); self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(m)
        ob = bpy.data.objects.new(name, me); KIT.objects.link(ob); ob.location = loc
        return ob

# ----------------------------------------------------------------------------- roads
RW, BL = 14.0, 50.0
def road_straight():
    b = MB()
    b.box((BL, RW, 0.1), (0, 0, -0.1), M["asphalt"], uvs=8, base=True)
    z = 0.004
    for s in (1, -1):  # double yellow centre, edge lines, dashed lane lines
        b.quad([(-BL/2, s*0.12, z), (BL/2, s*0.12, z), (BL/2, s*0.24, z), (-BL/2, s*0.24, z)][::s], M["yellow"])
        b.quad([(-BL/2 + 4, s*6.55, z), (BL/2 - 4, s*6.55, z), (BL/2 - 4, s*6.7, z), (-BL/2 + 4, s*6.7, z)][::s], M["white"])
        for x in np.arange(-BL/2 + 6, BL/2 - 6, 6.0):
            b.quad([(x, s*3.43, z), (x + 3, s*3.43, z), (x + 3, s*3.57, z), (x, s*3.57, z)][::s], M["white"])
    for e in (1, -1):  # crosswalks and stop lines
        for y in np.arange(-6.0, 6.01, 1.0):
            x0 = e * (BL/2 - 3.2); x1 = e * (BL/2 - 0.6)
            b.quad([(min(x0, x1), y - 0.25, z), (max(x0, x1), y - 0.25, z), (max(x0, x1), y + 0.25, z), (min(x0, x1), y + 0.25, z)], M["white"])
        xs = e * (BL/2 - 4.0)
        ys = (-6.6, -0.3) if e > 0 else (0.3, 6.6)   # right-hand traffic: stop line on approaching lanes
        b.quad([(xs - 0.25, ys[0], z), (xs + 0.25, ys[0], z), (xs + 0.25, ys[1], z), (xs - 0.25, ys[1], z)], M["white"])
    return b.obj("ROAD_Straight")

def road_cross():
    b = MB(); b.box((RW, RW, 0.1), (0, 0, -0.1), M["asphalt"], uvs=8, base=True); return b.obj("ROAD_Cross")

def block_base():
    b = MB()
    b.box((BL, BL, 0.15), (0, 0, 0), M["paving"], uvs=4, base=True)
    for s in (1, -1):
        b.box((BL, 0.3, 0.16), (0, s*(BL/2 - 0.15), 0), M["curb"], base=True)
        b.box((0.3, BL, 0.16), (s*(BL/2 - 0.15), 0, 0), M["curb"], base=True)
    return b.obj("BLOCK_Base")

def lot_grass():
    b = MB(); b.box((42, 42, 0.05), (0, 0, 0.15), M["grass"], uvs=6, base=True); return b.obj("LOT_Grass")

# ----------------------------------------------------------------------------- buildings
def rooftop(b, w, d, h, kind, tank=False, solar=False, at=(0, 0)):
    ox, oy = at; bb = b
    class _O:   # offsets every part by `at`
        def box(self, size, loc, m, rot=(0, 0, 0), uvs=1.0, base=False): bb.box(size, (loc[0] + ox, loc[1] + oy, loc[2]), m, rot=rot, uvs=uvs, base=base)
        def cyl(self, r, h_, loc, m, segs=12, r2=None, rot=(0, 0, 0), base=True): bb.cyl(r, h_, (loc[0] + ox, loc[1] + oy, loc[2]), m, segs, r2=r2, rot=rot, base=base)
    b = _O()
    b.box((w, d, 0.05), (0, 0, h), M["roof"], uvs=4, base=True)
    for s_ in (1, -1):                                         # parapet with a lighter coping
        b.box((w, 0.3, 1.0), (0, s_*(d/2 - 0.15), h), M["parapet"], base=True)
        b.box((0.3, d, 1.0), (s_*(w/2 - 0.15), 0, h), M["parapet"], base=True)
        b.box((w + 0.1, 0.42, 0.1), (0, s_*(d/2 - 0.15), h + 1.0), M["stone"], base=True)
        b.box((0.42, d + 0.1, 0.1), (s_*(w/2 - 0.15), 0, h + 1.0), M["stone"], base=True)
    for i in range(kind):                                      # AC units with a fan on top
        x, y = rng.uniform(-w/3, w/3), rng.uniform(-d/3, d/3)
        b.box((2.2, 1.6, 1.3), (x, y, h), M["metal"], base=True); b.cyl(0.55, 0.08, (x, y, h + 1.3), M["dark"], 12)
    if w > 10:                                                 # stair / lift core with a door
        cx, cy = -w/4, d/4
        b.box((3.6, 3.0, 2.8), (cx, cy, h), M["concrete"], uvs=12, base=True)
        b.box((1.0, 0.08, 2.1), (cx + 0.6, cy - 1.52, h), M["door"], base=True)
        b.box((3.9, 3.3, 0.15), (cx, cy, h + 2.8), M["parapet"], base=True)
    if tank:                                                   # water tank on legs
        tx, ty = w/4, -d/4
        for lx in (-0.9, 0.9):
            for ly in (-0.9, 0.9): b.box((0.15, 0.15, 1.6), (tx + lx, ty + ly, h), M["dark"], base=True)
        b.cyl(1.4, 2.6, (tx, ty, h + 1.6), M["wood"], 14); b.cyl(1.5, 0.6, (tx, ty, h + 4.2), M["dark"], 14, r2=0.1)
    if solar and w > 14:                                       # rows of tilted solar panels
        for k in range(3):
            b.box((w * 0.45, 1.4, 0.06), (w/8, -d/2 + 3 + k * 2.4, h + 0.6), M["solar"], rot=(0.35, 0, 0), base=True)
    b.cyl(0.05, 4.5, (w/2 - 1.5, d/2 - 1.5, h), M["metal"], 6)  # antenna

# facade detail lined up with the painted windows (UVs are world-space: one tile = 4 bays x 4 floors = 12 x 12 m)
def bays(span):
    """window centres (3 m bays at 3b + 1.5) that sit fully on a face of this width"""
    return [c for c in np.arange(-60, 60, 3.0) + 1.5 if abs(c) + 0.85 < span / 2]

def facade_detail(b, w, d, z0, z1, style):
    floors = [k for k in range(0, 60) if z0 + 0.3 < 3 * k + 0.5 and 3 * k + 2.2 < z1 - 0.2]
    faces = [((0, -1), w), ((0, 1), w), ((1, 0), d), ((-1, 0), d)]
    for (nx, ny), span in faces:
        off = (d / 2 if ny else w / 2)
        for k in floors:
            if style == "punched":                                 # sills under every window
                for c in bays(span):
                    x, y = (c, ny * (off + 0.08)) if ny else (nx * (off + 0.08), c)
                    sz = (1.7, 0.2, 0.09) if ny else (0.2, 1.7, 0.09)
                    b.box(sz, (x, y, 3 * k + 0.44), M["stone"], base=True)
            elif style == "ribbon":                                # continuous ledge under each window band
                sz = (span + 0.1, 0.22, 0.14) if ny else (0.22, span + 0.1, 0.14)
                b.box(sz, (0, ny * (off + 0.09), 3 * k + 0.32) if ny else (nx * (off + 0.09), 0, 3 * k + 0.32), M["stone"], base=True)
            elif style == "curtain":                               # spandrel line at each floor
                sz = (span + 0.06, 0.12, 0.16) if ny else (0.12, span + 0.06, 0.16)
                b.box(sz, (0, ny * (off + 0.04), 3 * k) if ny else (nx * (off + 0.04), 0, 3 * k), M["fin"], base=True)
        if style == "curtain":                                     # vertical fins on the bay lines
            for c in np.arange(-60, 61, 3.0):
                if abs(c) >= span / 2 - 0.2: continue
                sz = (0.12, 0.35, z1 - z0) if ny else (0.35, 0.12, z1 - z0)
                b.box(sz, (c, ny * (off + 0.17), z0) if ny else (nx * (off + 0.17), c, z0), M["fin"], base=True)

STYLE = dict(brick="punched", plaster="punched", concrete="ribbon", glassf="curtain", glassf2="curtain", siding="punched")

def entrance(b, w, d, z0, wide=False):
    """front door (-Y) with a canopy, wall lamps and steps"""
    dw = 3.2 if wide else 2.0
    b.box((dw + 0.6, 0.35, 3.0), (0, -d/2 - 0.1, z0), M["stone"], base=True)
    b.box((dw, 0.4, 2.6), (0, -d/2 - 0.15, z0), M["glass" if wide else "door"], base=True)
    b.box((dw + 1.6, 1.6, 0.18), (0, -d/2 - 0.8, z0 + 3.0), M["dark"], base=True)
    for sx in (-1, 1): b.box((0.18, 0.12, 0.3), (sx * (dw / 2 + 0.6), -d/2 - 0.08, z0 + 2.2), M["lamp"], base=True)
    b.box((dw + 1.2, 1.2, 0.15), (0, -d/2 - 0.6, 0.0), M["concrete"], base=True)

def building(name, w, d, floors, mat_k, shop=None, fh=3.0, balconies=False, setback=False, crown=False, label=None):
    b = MB(); g = 0.0; style = STYLE.get(mat_k, "punched")
    if shop:
        b.box((w, d, 4.5), (0, 0, 0.15), M[shop], uvs=4.5 * 1.0, base=True)
        g = 4.5
        brand = "brand_red" if shop == "shop_a" else "brand_blue"
        for k, x in enumerate(np.arange(-w/2 - 0.8, w/2 + 0.8, 1.0)):   # striped awning, sloped
            b.box((1.0, 2.0, 0.12), (x + 0.5, -d/2 - 0.8, 3.55), M[brand if k % 2 == 0 else "canopy"], rot=(-0.22, 0, 0), base=True)
        b.box((w * 0.6, 0.25, 0.9), (0, -d/2 - 0.12, 4.0), M["signbg"], base=True)     # sign board
        if label: b.text(label, 0.62, (0, -d/2 - 0.27, 4.45), (math.pi/2, 0, 0), M["sign_white"], 0.04)
        for x in (-w/2 + 0.9, w/2 - 0.9): b.box((0.9, 0.9, 0.6), (x, -d/2 - 0.5, 0.15), M["concrete"], base=True)  # planters
        b.box((w + 0.3, d + 0.3, 0.35), (0, 0, 4.5), M["stone"], base=True)          # band over the shop floor
    else:
        b.box((w + 0.14, d + 0.14, 0.9), (0, 0, 0.15), M["plinth"], base=True)      # plinth
    h1 = floors * fh if not setback else int(floors * 0.65) * fh
    b.box((w, d, h1), (0, 0, 0.15 + g), M[mat_k], uvs=12, base=True)
    facade_detail(b, w, d, 0.15 + g + (0 if shop else 0.9), 0.15 + g + h1, style)
    if not shop: entrance(b, w, d, 0.15, wide=style != "punched")
    top = 0.15 + g + h1
    b.box((w + 0.45, d + 0.45, 0.35), (0, 0, top - 0.35), M["stone" if style != "curtain" else "fin"], base=True)  # cornice
    if setback:
        w2, d2 = w * 0.7, d * 0.7; h2 = (floors - int(floors * 0.65)) * fh
        b.box((w, d, 0.6), (0, 0, top), M["parapet"], base=True)
        for s_ in (1, -1):                                                         # terrace railing
            b.box((w, 0.06, 1.0), (0, s_ * (d/2 - 0.1), top + 0.6), M["glass"], base=True)
            b.box((0.06, d, 1.0), (s_ * (w/2 - 0.1), 0, top + 0.6), M["glass"], base=True)
        b.box((w2, d2, h2), (0, 0, top), M[mat_k], uvs=12, base=True)
        facade_detail(b, w2, d2, top, top + h2, style)
        top += h2; w, d = w2, d2
        b.box((w + 0.45, d + 0.45, 0.35), (0, 0, top - 0.35), M["fin"], base=True)
    if balconies:
        for f in range(1, floors):
            for x in np.arange(-w/2 + 3, w/2 - 1, 6):
                b.box((3.6, 1.2, 0.15), (x + 1.5, -d/2 - 0.6, 0.15 + g + f * fh), M["concrete"], base=True)
                b.box((3.6, 0.05, 0.9), (x + 1.5, -d/2 - 1.18, 0.30 + g + f * fh), M["glass"], base=True)
                b.box((3.6, 0.08, 0.06), (x + 1.5, -d/2 - 1.18, 1.2 + g + f * fh), M["metal"], base=True)
    rooftop(b, w, d, top, 2 if w > 12 else 1, tank=style == "punched" and not shop, solar=style == "ribbon")
    if crown:
        b.box((w * 0.5, d * 0.5, 6), (0, 0, top + 1), M["glassf"], uvs=12, base=True)
        b.box((w * 0.5 + 0.3, d * 0.5 + 0.3, 0.4), (0, 0, top + 4.4), M["lamp"], base=True)   # lit crown band
        b.cyl(0.25, 8, (0, 0, top + 7), M["metal"], 8)
        b.cyl(0.35, 0.35, (0, 0, top + 15), M["red"], 8)
    return b.obj(name)

def house(name, wall="siding", roof_col=(0.35, 0.12, 0.08)):
    b = MB(); w, d, h = 11, 9, 6
    b.box((w, d, h), (0, 0, 0.15), M[wall], uvs=12, base=True)
    rm = mat("M_RoofTiles_%d" % int(roof_col[0] * 100), roof_col, 0.7)
    z0 = h + 0.15
    for s in (1, -1):
        b.quad([(-w/2 - 0.5, s*(d/2 + 0.5), z0 - 0.3), (w/2 + 0.5, s*(d/2 + 0.5), z0 - 0.3), (w/2 + 0.5, 0, z0 + 3.2), (-w/2 - 0.5, 0, z0 + 3.2)][::(1 if s < 0 else -1)], rm)
    for s in (1, -1):
        bm = b.bm; n0 = b._n()
        v = [bm.verts.new(p) for p in ((s*w/2, -d/2, z0), (s*w/2, d/2, z0), (s*w/2, 0, z0 + 3.0))]
        bm.faces.new(v if s > 0 else v[::-1]); b._tag(n0, M[wall], 12)
    b.box((1.2, 0.2, 2.3), (0, -d/2 - 0.05, 0.15), M["wood"], base=True)
    b.box((3, 2, 0.2), (0, -d/2 - 1.0, 0.15), M["concrete"], base=True)
    b.box((1.6, 0.25, 2.6), (0, -d/2 - 0.02, 0.15), M["stone"], base=True)                 # door surround
    for sx in (-1.3, 1.3): b.box((0.18, 0.18, 2.7), (sx, -d/2 - 1.7, 0.35), M["canopy"], base=True)   # porch posts
    b.box((3.4, 2.2, 0.15), (0, -d/2 - 1.0, 3.05), M["dark"], rot=(0.12, 0, 0), base=True)            # porch roof
    b.box((0.9, 0.9, 3.0), (w/2 - 2, d/4, z0 + 0.6), M["brick"], uvs=12, base=True)                  # chimney
    b.box((1.1, 1.1, 0.15), (w/2 - 2, d/4, z0 + 3.6), M["parapet"], base=True)
    for s_ in (1, -1): b.box((w + 1.0, 0.16, 0.14), (0, s_ * (d/2 + 0.45), z0 - 0.45), M["metal"], base=True)   # gutters
    for x in (-3.5, 3.5): b.box((1.8, 0.35, 0.35), (x, -d/2 - 0.2, 3.3), M["wood"], base=True)                 # window boxes
    b.cyl(0.08, 1.1, (2.6, -d/2 - 3.5, 0.0), M["dark"], 6); b.box((0.5, 0.3, 0.3), (2.6, -d/2 - 3.5, 1.1), M["brand_red"], base=True)   # mailbox
    return b.obj(name)

# ----------------------------------------------------------------------------- props
def prop_streetlight():
    b = MB()
    b.cyl(0.14, 0.3, (0, 0, 0), M["pole"], 10)
    b.cyl(0.08, 8.0, (0, 0, 0), M["pole"], 10, r2=0.06)
    b.cyl(0.05, 2.0, (0, 0.95, 7.9), M["pole"], 8, rot=(math.pi/2, 0, 0), base=False)
    b.box((0.5, 0.9, 0.18), (0, 1.9, 7.85), M["dark"])
    b.box((0.4, 0.75, 0.04), (0, 1.9, 7.74), M["lamp"])
    return b.obj("PROP_StreetLight")

def prop_trafficlight():
    b = MB()
    b.cyl(0.13, 6.0, (0, 0, 0), M["dark"], 10)
    b.box((0.16, 6.0, 0.16), (0, 3.0, 5.8), M["dark"])        # arm over the road (+Y)
    for y in (3.4, 6.0 - 0.6):
        b.box((0.35, 0.4, 1.15), (0.1, y, 5.0), M["dark"])
    b.box((0.25, 0.3, 0.7), (0.0, 0, 2.6), M["dark"])           # pedestrian head
    o = b.obj("PROP_TrafficLight")
    for nm, z, m in (("PROP_Signal_Red", 5.38, "red"), ("PROP_Signal_Amber", 5.0, "amber"), ("PROP_Signal_Green", 4.62, "green")):
        s = MB()
        for y in (3.4, 5.4):
            s.cyl(0.13, 0.05, (-0.1, y, z), M[m], 12, rot=(0, -math.pi/2, 0), base=False)
        s.obj(nm)
    return o

def prop_tree(name, kind):
    b = MB()
    if kind == 0:
        b.cyl(0.18, 3.2, (0, 0, 0.15), M["bark"], 7, r2=0.12)
        for (x, y, z, r) in ((0, 0, 4.6, 2.2), (0.9, 0.4, 3.9, 1.5), (-0.8, -0.5, 4.0, 1.6), (0.2, -0.6, 5.6, 1.4)):
            b.ico(r, (x, y, z), M["leaf"], sub=1)
    else:
        b.cyl(0.15, 2.0, (0, 0, 0.15), M["bark"], 7)
        for i, z in enumerate((2.6, 4.0, 5.3)):
            b.cyl(2.0 - i * 0.55, 1.9, (0, 0, z - 0.6), M["leaf2"], 8, r2=0.1)
    return b.obj(name)

def prop_bench():
    b = MB()
    b.box((1.8, 0.45, 0.06), (0, 0, 0.6), M["wood"], base=True)
    b.box((1.8, 0.06, 0.45), (0, 0.22, 0.75), M["wood"], base=True)
    for x in (-0.75, 0.75): b.box((0.06, 0.45, 0.45), (x, 0, 0.15), M["metal"], base=True)
    return b.obj("PROP_Bench")

def prop_misc():
    b = MB(); b.cyl(0.18, 0.7, (0, 0, 0.15), M["brand_red"], 10); b.cyl(0.22, 0.1, (0, 0, 0.75), M["brand_red"], 10); b.obj("PROP_Hydrant")
    b = MB(); b.cyl(0.3, 1.0, (0, 0, 0.15), M["pole"], 10); b.obj("PROP_Bin")
    b = MB()  # bus / taxi shelter
    b.box((4, 1.6, 0.1), (0, 0, 2.6), M["metal"], base=True)
    for x in (-1.9, 1.9): b.box((0.1, 0.1, 2.45), (x, 0.7, 0.15), M["metal"], base=True)
    b.box((4, 0.05, 2.0), (0, 0.78, 0.5), M["glass"], base=True)
    b.box((2.5, 0.4, 0.05), (0, 0.5, 0.6), M["wood"], base=True)
    b.obj("PROP_Shelter")

def prop_person():
    b = MB()
    for x in (-0.11, 0.11): b.cyl(0.08, 0.85, (0, x, 0), M["trousers"], 8)
    b.cyl(0.19, 0.65, (0, 0, 0.85), M["shirt"], 10, r2=0.17)
    b.ico(0.12, (0, 0, 1.65), M["skin"], sub=2)
    for s in (1, -1): b.cyl(0.055, 0.6, (0, s*0.24, 0.92), M["shirt"], 6)
    return b.obj("PROP_Person")

# ----------------------------------------------------------------------------- special lots (on a 42 x 42 lot, z0 = 0.15)
Z0 = 0.15
def asphalt_pad(b, w, d, loc=(0, 0)):
    b.box((w, d, 0.03), (loc[0], loc[1], Z0), M["asphalt"], uvs=8, base=True)

def sign(b, txt, w, loc, rot_z, bg, fg="sign_white", h=1.4, size=0.9):
    x, y, z = loc
    b.box((w, 0.35, h), (x, y, z), M[bg], rot=(0, 0, rot_z), base=True)
    off = Matrix.Rotation(rot_z, 3, 'Z') @ Vector((0, -0.2, 0))
    b.text(txt, size, (x + off.x, y + off.y, z + h / 2), (math.pi/2, 0, rot_z), M[fg], 0.04)

def lot_gas():
    b = MB(); asphalt_pad(b, 42, 42)
    b.box((20, 12, 0.6), (0, -6, 6.0), M["canopy"], base=True)
    b.box((20.2, 12.2, 0.25), (0, -6, 5.85), M["brand_red"], base=True)
    for x in (-7, 7):
        for y in (-10, -2): b.cyl(0.25, 5.85, (x, y, Z0), M["canopy"], 10)
    for x in (-4.5, 4.5):
        b.box((1.2, 6, 0.25), (x, -6, Z0), M["concrete"], base=True)
        for y in (-8, -4):
            b.box((0.8, 0.5, 1.8), (x, y, Z0 + 0.25), M["canopy"], base=True)
            b.box((0.82, 0.52, 0.5), (x, y, Z0 + 1.45), M["brand_red"], base=True)
    b.box((14, 9, 4.2), (0, 13, Z0), M["plaster"], uvs=12, base=True)
    b.box((10, 0.2, 2.6), (0, 8.45, Z0 + 0.3), M["glass"], base=True)
    rooftop(b, 14, 9, Z0 + 4.2, 1, at=(0, 13))
    b.text("PETRONA", 1.3, (0, -12.35, 6.2), (math.pi/2, 0, 0), M["sign_white"], 0.05)
    for x in (-7, 0, 7):
        for y in (-10, -6, -2): b.box((1.2, 1.2, 0.05), (x, y, 5.8), M["lamp"], base=True)   # canopy downlights
    for x in (-4.5, 4.5):
        for y in (-8, -4):
            b.box((0.5, 0.52, 0.35), (x, y, Z0 + 1.0), M["sign_white"], base=True)          # pump screens
            for sx in (-1, 1): b.cyl(0.03, 1.1, (x + sx * 0.42, y, Z0 + 0.45), M["dark"], 6)  # hoses
    b.box((14.2, 0.3, 0.6), (0, 8.45, Z0 + 3.4), M["brand_red"], base=True)                 # shop fascia
    b.text("SHOP  .  COFFEE", 0.5, (0, 8.25, Z0 + 3.72), (math.pi/2, 0, 0), M["sign_white"], 0.03)
    b.box((1.2, 0.9, 1.4), (-12, 8.0, Z0), M["brand_blue"], base=True); b.text("AIR", 0.35, (-12, 7.53, Z0 + 1.05), (math.pi/2, 0, 0), M["sign_white"], 0.02)
    for x in (-5.5, 5.5): b.cyl(0.3, 0.9, (x, 7.6, Z0), M["dark"], 10)
    b.cyl(0.25, 7, (17, -17, Z0), M["metal"], 8)
    sign(b, "PETRONA  1.79", 5.0, (17, -17, 7.0), 0, "brand_red", size=0.75, h=1.6)
    return b.obj("LOT_GasStation")

def lot_taxi():
    b = MB(); asphalt_pad(b, 42, 42)
    b.box((26, 14, 7), (0, 12, Z0), M["concrete"], uvs=12, base=True)
    for x in (-8, 0, 8):
        b.box((6, 0.2, 5), (x, 4.95, Z0), M["roller"], base=True)
    rooftop(b, 26, 14, Z0 + 7, 2, at=(0, 12))
    sign(b, "MERIDIAN CABS", 14, (0, 4.6, Z0 + 5.4), 0, "brand_yellow", "dark", h=1.5, size=1.0)
    for i in range(7):
        x = -15 + i * 5
        b.box((0.15, 5.5, 0.01), (x, -6, Z0 + 0.03), M["white"], base=True)
    b.box((30, 0.15, 0.01), (0, -8.75, Z0 + 0.03), M["white"], base=True)
    b.box((5, 0.15, 0.01), (0, -17, Z0 + 0.03), M["yellow"], base=True)
    b.cyl(0.1, 3.0, (-18, -19, Z0), M["metal"], 8); sign(b, "TAXI", 2.0, (-18, -19, Z0 + 3.0), 0, "brand_yellow", "dark", h=0.8, size=0.6)
    return b.obj("LOT_TaxiDepot")

def lot_dealer():
    b = MB(); asphalt_pad(b, 42, 42)
    b.box((30, 18, 0.2), (0, 9, Z0), M["paving"], uvs=4, base=True)
    b.box((30, 18, 0.6), (0, 9, Z0 + 5.4), M["canopy"], base=True)
    for s in (1, -1):
        b.box((0.15, 18, 5.2), (s*14.9, 9, Z0 + 0.2), M["glass"], base=True)
    b.box((30, 0.15, 5.2), (0, 0.08, Z0 + 0.2), M["glass"], base=True)
    b.box((30, 0.3, 5.2), (0, 17.85, Z0 + 0.2), M["concrete"], uvs=12, base=True)
    for x in np.arange(-14, 15, 4): b.box((0.15, 0.2, 5.2), (x, 0.1, Z0 + 0.2), M["dark"], base=True)
    b.text("VEYRA MOTORS", 1.4, (0, -0.25, Z0 + 5.7), (math.pi/2, 0, 0), M["sign_white"], 0.05)
    b.cyl(3.0, 0.3, (0, -9, Z0), M["dark"], 32)
    for x in (-18, -15, 15, 18):
        b.cyl(0.06, 7, (x, -19, Z0), M["metal"], 6)
        b.box((0.05, 1.4, 2.2), (x, -18.3, Z0 + 4.6), M["brand_blue"], base=True)
    return b.obj("LOT_Dealership")

def lot_garage():
    b = MB(); asphalt_pad(b, 42, 42)
    # shell: brick workshop with an open middle bay (interior, car lift, tool wall)
    b.box((28, 16, 0.9), (0, 11, Z0), M["plinth"], base=True)
    b.box((10.75, 16, 8), (-8.625, 11, Z0), M["brick"], uvs=12, base=True)
    b.box((10.75, 16, 8), (8.625, 11, Z0), M["brick"], uvs=12, base=True)
    b.box((6.5, 16, 2.4), (0, 11, Z0 + 5.6), M["brick"], uvs=12, base=True)              # lintel over the open bay
    b.box((6.5, 0.3, 5.6), (0, 18.85, Z0), M["brick"], uvs=12, base=True)                 # back wall of the bay
    b.box((6.5, 15.6, 0.05), (0, 11, Z0 + 0.01), M["tile"], base=True)                    # workshop floor
    for x in (-8.5, 8.5): b.box((6.5, 0.2, 5.5), (x, 2.95, Z0), M["roller"], base=True)   # closed doors either side
    b.box((6.5, 0.4, 0.5), (0, 3.0, Z0 + 5.1), M["roller"], base=True)                    # rolled-up door
    for sx in (-1.9, 1.9):                                                                 # two-post lift with arms
        b.box((0.45, 0.45, 4.2), (sx, 10, Z0), M["lift"], base=True)
        for ay in (-1.2, 1.2): b.box((1.6, 0.18, 0.12), (sx * 0.62, 10 + ay, Z0 + 1.6), M["lift"], base=True)
    b.box((4.3, 0.3, 0.3), (0, 10, Z0 + 4.2), M["lift"], base=True)
    b.box((6.0, 0.25, 2.2), (0, 18.6, Z0 + 1.0), M["metal"], base=True)                   # tool wall
    for k in range(10): b.box((0.12, 0.05, 0.5), (-2.6 + k * 0.58, 18.45, Z0 + 2.0 + (k % 3) * 0.3), M["brand_red"], base=True)
    b.box((1.0, 0.6, 1.0), (2.4, 16.5, Z0), M["brand_red"], base=True)                    # tool chest
    for k in range(3): b.box((1.6, 0.3, 0.12), (0, 4.5 + k * 3.5, Z0 + 5.5), M["lamp"], base=True)   # strip lights
    rooftop(b, 28, 16, Z0 + 8, 2, at=(0, 11))
    sign(b, "TORQUE & TINT", 15, (0, 2.6, Z0 + 6.2), 0, "signbg", "sign_white", h=1.6, size=1.1)
    b.cyl(0.25, 7, (-17, -17, Z0), M["metal"], 8)                                          # roadside pylon
    sign(b, "REPAIR . TUNE . PAINT", 7.5, (-17, -17, 7.0), 0, "brand_red", "sign_white", h=1.4, size=0.6)
    for i in range(5):
        for k in range(3 + i % 2):
            b.cyl(0.35, 0.25, (-18 + i * 1.0, 4, Z0 + k * 0.25), M["rubber"], 12)
    b.box((0.6, 0.5, 1.3), (16, 3.6, Z0), M["brand_red"], base=True); b.cyl(0.25, 0.1, (16, 3.3, Z0 + 1.0), M["dark"], 10, rot=(math.pi/2, 0, 0))   # air compressor
    for x in (-14, -9, 9, 14): b.box((0.15, 5.5, 0.01), (x, -5, Z0 + 0.03), M["white"], base=True)   # customer bays
    return b.obj("LOT_Garage")

def lot_park():
    b = MB()
    b.box((42, 42, 0.05), (0, 0, Z0), M["grass"], uvs=6, base=True)
    b.box((42, 3, 0.06), (0, 0, Z0), M["paving"], uvs=4, base=True)
    b.box((3, 42, 0.06), (0, 0, Z0), M["paving"], uvs=4, base=True)
    b.cyl(5.5, 0.6, (0, 0, Z0), M["concrete"], 32); b.cyl(5.0, 0.62, (0, 0, Z0), M["water"], 32)
    b.cyl(0.6, 2.5, (0, 0, Z0), M["concrete"], 16); b.cyl(1.4, 0.3, (0, 0, Z0 + 2.5), M["concrete"], 16)
    return b.obj("LOT_Park")

def lot_parking():
    b = MB(); asphalt_pad(b, 42, 42)
    for row in (-12, 12):
        for i in range(9):
            b.box((0.12, 5.0, 0.01), (-18 + i * 4.5, row, Z0 + 0.03), M["white"], base=True)
    return b.obj("LOT_Parking")

# ----------------------------------------------------------------------------- build all
road_straight(); road_cross(); block_base(); lot_grass()
building("BLD_Apartment_Brick", 18, 18, 6, "brick")
building("BLD_Apartment_Plaster", 16, 18, 9, "plaster", balconies=True)
building("BLD_Shop_Red", 18, 18, 2, "brick", shop="shop_a", label="CORNER MARKET")
building("BLD_Shop_Blue", 18, 16, 3, "plaster", shop="shop_b", label="HARBOR CAFE")
building("BLD_Office_Concrete", 18, 18, 12, "concrete", shop="shop_b", label="PHARMACY")
building("BLD_Office_Glass", 18, 18, 18, "glassf", setback=True)
building("BLD_Tower_Glass", 36, 36, 34, "glassf2", setback=True, crown=True)
building("BLD_Office_Wide", 38, 18, 8, "concrete", shop="shop_a", label="MERIDIAN BAKERY")
house("BLD_House_A"); house("BLD_House_B", "plaster", (0.15, 0.17, 0.2))
prop_streetlight(); prop_trafficlight(); prop_tree("PROP_Tree_Round", 0); prop_tree("PROP_Tree_Conifer", 1)
prop_bench(); prop_misc(); prop_person()
lot_gas(); lot_taxi(); lot_dealer(); lot_garage(); lot_park(); lot_parking()

# lay pieces out for the preview / blend (game places them itself)
objs = sorted(KIT.objects, key=lambda o: o.name)
for i, o in enumerate(objs):
    o.location = ((i % 8) * 60, (i // 8) * 60, 0)

dg = bpy.context.evaluated_depsgraph_get()
tris = 0
for o in objs:
    me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); tris += len(me.loop_triangles); o.evaluated_get(dg).to_mesh_clear()
print("KIT PIECES", len(objs), "TRIS", tris)

os.makedirs(os.path.join(ROOT, "Blender", "Environment"), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "Blender", "Environment", "ENV_CityKit.blend"), compress=True)
for o in objs: o.location = (0, 0, 0)
out = os.path.join(ROOT, "Exports", "Environment", "city_kit.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=82,
                          export_cameras=False, export_lights=False, export_apply=True)
print("EXPORTED", out)
