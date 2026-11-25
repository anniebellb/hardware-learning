"""AMD Ryzen 7 7800X3D in an AM5 socket, with a top-down cooler, for the how-things-work lesson.

Blender --background --factory-startup --python model.py -- --kit <skill>/scripts/blender --out build

Millimetres, Z up, top of the motherboard at z = 0, the socket centred on the origin.
Front of the board is -Y (toward the default camera); the load lever sits on the right (+X),
the alignment triangles at the top-left (-X, +Y), matching the reference photo and ASUS's AM5 guide.
Real sizes where they matter: 40 x 40 mm package, 1,718-contact LGA (drawn as a 42 x 42 grid),
CCD ~71 mm², IOD ~122 mm² (AMD spec page), 64 MB V-Cache die stacked on the CCD.
"""
import math
import sys

a = {k.lstrip("-"): v for k, v in zip(sys.argv[sys.argv.index("--") + 1::2], sys.argv[sys.argv.index("--") + 2::2])}
sys.path.insert(0, a["kit"])
import bmesh  # noqa: E402
import kit  # noqa: E402
from kit import _obj, cut, cyl, join, material, part, set_origin, text, tube, zbox  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

kit.reset()

M = {
    "pcb": material("Board", "#2B2421", roughness=0.6),
    "silk": material("Silkscreen", "#B8AEA8", roughness=0.6),
    "sink": material("Heatsink", "#3E3D41", metallic=0.7, roughness=0.42),
    "plastic": material("Socket_Plastic", "#2A2A2E", roughness=0.7),
    "black": material("Black_Plastic", "#18181A", roughness=0.55),
    "steel": material("Steel", "#CDCED2", metallic=1, roughness=0.26),
    "nickel": material("Nickel_Lid", "#D6D7DA", metallic=1, roughness=0.24),
    "etch": material("Lid_Etching", "#8C5C34", metallic=0.4, roughness=0.45),
    "substrate": material("Substrate", "#2F5E3F", roughness=0.42),
    "gold": material("Gold", "#E2B653", metallic=1, roughness=0.25),
    "die": material("Silicon", "#363B4F", metallic=0.5, roughness=0.2),
    "vcache": material("VCache_Silicon", "#5A4D78", metallic=0.5, roughness=0.2),
    "struct": material("Structural_Silicon", "#9AA2B4", metallic=0.3, roughness=0.25),
    "cap": material("Capacitor", "#7D6243", roughness=0.5),
    "paste": material("Thermal_Paste", "#A3A7AD", roughness=0.55),
    "copper": material("Copper", "#C47B4B", metallic=1, roughness=0.28),
    "alu": material("Aluminium", "#BFC3C9", metallic=0.9, roughness=0.4),
    "fan": material("Fan_Plastic", "#222226", roughness=0.5),
    "white": material("Plug_White", "#EFEFEF", roughness=0.5),
    "cable": material("Cable", "#161618", roughness=0.6),
}


# ── helpers ──────────────────────────────────────────────────────────────
def xform(obj, mat4):
    """Bake the object's transform into its mesh, then apply mat4 (rotate/move in world space)."""
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)
    obj.data.transform(mat4)
    return obj


def triangle(name, size, z, x, y, mat, flip=(1, 1), thick=0.05):
    """A flat right-angle triangle with its corner at (x, y), legs running along +x*flip[0] and +y*flip[1]."""
    bm = bmesh.new()
    pts = [(0, 0), (size * flip[0], 0), (0, size * flip[1])]
    top = [bm.verts.new((px, py, thick)) for px, py in pts]
    bot = [bm.verts.new((px, py, 0)) for px, py in pts]
    f = bm.faces.new(top)
    if f.normal.z < 0:
        f.normal_flip()
    g = bm.faces.new(bot)
    if g.normal.z > 0:
        g.normal_flip()
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new((top[i], top[j], bot[j], bot[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(name, bm, (x, y, z), mat, 0)


def smooth(points, per=12):
    """Catmull-Rom through the control points, as Vectors for tube()."""
    P = [Vector(p) for p in points]
    P = [P[0]] + P + [P[-1]]
    out = []
    for k in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[k - 1], P[k], P[k + 1], P[k + 2]
        for t in [i / per for i in range(per)]:
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2])
    return out


def grid(name, n, pitch, size, z0, z1, mat, skip=None):
    """n x n tiny boxes in one mesh (socket pins, package pads)."""
    bm = bmesh.new()
    off = (n - 1) * pitch / 2
    for i in range(n):
        for j in range(n):
            if skip and skip(i, j):
                continue
            cx, cy, h = i * pitch - off, j * pitch - off, size / 2
            vs = [bm.verts.new((cx + dx * h, cy + dy * h, z1)) for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            bm.faces.new(vs)  # top face only: the sides are never seen at this size
    return _obj(name, bm, (0, 0, 0), mat, 0)


# ── motherboard: board, VRM heatsinks, capacitors, fan header, silkscreen ──
board = zbox("tmp_board", 150, 130, -1.6, 0, x=5, mat=M["pcb"], bevel=0.4)
vrm_l = zbox("tmp_vrm_l", 16, 100, 0, 18, x=-58, y=-3, mat=M["sink"], bevel=0.6)
vrm_t = zbox("tmp_vrm_t", 60, 15, 0, 18, x=-20, y=56, mat=M["sink"], bevel=0.6)
for i in range(6):  # fin grooves on the top of the left heatsink
    cut(vrm_l, zbox(f"tmp_groove{i}", 18, 2.2, 15.5, 19, x=-58, y=-38 + i * 14))
caps = []
for i in range(5):
    caps.append(cyl(f"tmp_cap{i}", 3.2, 0, 9, x=-68 + 0.0, y=-55 + i * 8.5, mat=M["black"], segments=24))
    caps.append(cyl(f"tmp_capt{i}", 2.9, 9, 9.25, x=-68, y=-55 + i * 8.5, mat=M["steel"], segments=24))
silk = [text("tmp_s1", "SOCKET AM5", 4.2, 0.03, (-12, 36.5, 0.0), M["silk"]),
        text("tmp_s2", "CPU_FAN", 3.0, 0.03, (45, 47.5, 0.0), M["silk"])]
outline = [zbox(f"tmp_o{i}", w, d, 0, 0.03, x=x, y=y, mat=M["silk"], smooth_angle=0)
           for i, (w, d, x, y) in enumerate([(64, 0.5, 0, 33), (64, 0.5, 0, -33), (0.5, 66, -32, 0), (0.5, 66, 32, 0)])]
part(join("Motherboard", board, vrm_l, vrm_t, *caps, *silk, *outline), "motherboard")
header = zbox("tmp_hdr", 10.5, 3.6, 0, 5.5, x=45, y=54, mat=M["black"], bevel=0.2)
hpins = [zbox(f"tmp_hp{i}", 0.64, 0.64, 1, 4.5, x=45 - 3.81 + i * 2.54, y=54, mat=M["gold"]) for i in range(4)]
part(join("Fan_Header", header, *hpins), "motherboard")

# ── AM5 socket: plastic body, 1,718 pins, steel frame with screws, lever hook ──
body = zbox("tmp_sock", 44, 44, 0, 2.5, mat=M["plastic"], bevel=0.3)
rim = [zbox(f"tmp_rim{i}", w, d, 2.5, 3.9, x=x, y=y, mat=M["plastic"])
       for i, (w, d, x, y) in enumerate([(2, 44, -21, 0), (2, 44, 21, 0), (40, 2, 0, -21), (40, 2, 0, 21)])]
keys = [zbox(f"tmp_key{i}", 1.3, 2.8, 2.5, 3.6, x=x, y=6, mat=M["plastic"]) for i, x in enumerate((-19.4, 19.4))]
frame = [zbox(f"tmp_fr{i}", w, d, 0, 1.2, x=x, y=y, mat=M["steel"])
         for i, (w, d, x, y) in enumerate([(58, 4, 0, -29), (58, 4, 0, 29), (4, 54, -27, 0), (4, 54, 27, 0)])]
screws = [cyl(f"tmp_scr{i}", 2.6, 1.2, 2.4, x=x, y=y, mat=M["steel"], segments=24)
          for i, (x, y) in enumerate([(-27, -29), (27, -29), (-27, 29), (27, 29)])]
hook = [zbox("tmp_hookb", 1.4, 4, 0, 7.4, x=32.7, y=20, mat=M["steel"]),
        zbox("tmp_hookl", 5, 4, 6.45, 7.35, x=30.9, y=20, mat=M["steel"])]
part(join("Socket", body, *rim, *keys, *frame, *screws, *hook), "socket")
part(grid("Socket_Pins", 42, 0.95, 0.42, 2.5, 2.9, M["gold"]), "socket")
part(triangle("Socket_Triangle", 3.0, 3.9, -21.9, 21.9, M["silk"], flip=(1, -1)), "socket")

# ── load plate (hinged at the back edge) ──
pz0, pz1 = 3.7, 4.5
bars = [zbox("tmp_pl0", 6.3, 52, pz0, pz1, x=-21.85, y=1, mat=M["steel"], smooth_angle=0),
        zbox("tmp_pl1", 6.3, 52, pz0, pz1, x=21.85, y=1, mat=M["steel"], smooth_angle=0),
        zbox("tmp_pl2", 50, 8.3, pz0, pz1, x=0, y=22.85, mat=M["steel"], smooth_angle=0),
        zbox("tmp_pl3", 50, 6.3, pz0, pz1, x=0, y=-21.85, mat=M["steel"], smooth_angle=0),
        zbox("tmp_tongue", 16, 7, pz0, pz1, x=0, y=-28.5, mat=M["steel"], smooth_angle=0),
        zbox("tmp_sk0", 0.7, 44, pz0 - 2.6, pz1, x=-25, y=0, mat=M["steel"], smooth_angle=0),
        zbox("tmp_sk1", 0.7, 44, pz0 - 2.6, pz1, x=25, y=0, mat=M["steel"], smooth_angle=0),
        text("tmp_am5", "AM5", 3.6, 0.06, (0, -21.9, pz1), M["sink"])]
plate = join("Load_Plate", *bars)
set_origin(plate, (0, 27, (pz0 + pz1) / 2))
part(plate, "load_plate", (0, 0, 12))

# ── load lever: the handle up the right side, pivoting at the front edge ──
ly, lz = -31.5, 5.4
handle = cyl("tmp_handle", 0.85, ly, ly + 54, x=30, y=lz, mat=M["steel"], axis="Y", segments=16)
elbow = cyl("tmp_elbow", 1.0, ly - 1, ly + 1, x=30, y=lz, mat=M["steel"], axis="Y", segments=16)
tip = cyl("tmp_tip", 0.85, lz, lz + 6, x=30, y=ly + 54, mat=M["steel"], segments=16)
# Only the side handle is modeled: the shaft along the front edge added nothing and read as a stray bar.
lever_handle = join("Load_Lever_Handle", handle, elbow, tip)
set_origin(lever_handle, (0, ly, lz))
part(lever_handle, "lever", (0, -4, 12))

# ── cooler brackets ──
br = []
for s in (-1, 1):
    br.append(zbox(f"tmp_br{s}", 66, 9, 0, 7, y=s * 43, mat=M["black"], bevel=0.4))
    br.append(zbox(f"tmp_lug{s}", 11, 2.4, 2.9, 6.3, y=s * 48.6, mat=M["black"], bevel=0.2))
    br += [cyl(f"tmp_bs{s}{i}", 2.4, 7, 7.8, x=x, y=s * 43, mat=M["steel"], segments=24) for i, x in enumerate((-29, 29))]
part(join("Cooler_Brackets", *br), "brackets", (0, 0, 6))

# ── the processor package ──
# contact pads on the bottom
padbase = zbox("tmp_padbase", 39.6, 39.6, 2.5, 2.58, mat=M["substrate"], smooth_angle=0)
pads = grid("tmp_pads", 42, 0.95, 0.5, 2.58, 2.62, M["gold"])
part(join("Contact_Pads", padbase, pads), "pads", (0, 0, 26))

# substrate with the two orientation notches, capacitors in the lid's notches, the gold triangle
sub = zbox("tmp_sub", 40, 40, 2.62, 3.72, mat=M["substrate"], bevel=0.1)
cut(sub, zbox("tmp_n0", 3.2, 3.2, 2.0, 4.5, x=-20, y=6), zbox("tmp_n1", 3.2, 3.2, 2.0, 4.5, x=20, y=6))
part(sub, "substrate", (0, 0, 38))
caps = []
for c in (-9, 9):
    for (cx, cy, along_x) in ((c, -15.9, True), (c, 15.9, True), (-15.9, c, False), (15.9, c, False)):
        for i in (-1, 0, 1):
            x, y = (cx + i * 2.1, cy) if along_x else (cx, cy + i * 2.1)
            w, d = (1.1, 0.55) if along_x else (0.55, 1.1)
            caps.append(zbox(f"tmp_c{c}{cx}{cy}{i}", w, d, 3.72, 4.3, x=x, y=y, mat=M["cap"], smooth_angle=0))
part(join("Capacitors", *caps), "substrate", (0, 0, 38))
part(triangle("CPU_Triangle", 2.6, 3.72, -19.8, 19.8, M["gold"], flip=(1, -1)), "substrate", (0, 0, 38))

# dies: compute die with the stacked V-Cache, and the I/O die
part(zbox("CCD_Die", 10.7, 6.6, 3.72, 4.47, x=-3.5, y=8, mat=M["die"], bevel=0.05), "ccd", (0, 0, 54))
part(zbox("VCache_Die", 6.0, 6.0, 4.47, 4.87, x=-3.5, y=8, mat=M["vcache"], bevel=0.05), "ccd", (0, 0, 54))
part(join("Structural_Silicon",
          zbox("tmp_ss0", 2.2, 6.6, 4.47, 4.87, x=-3.5 - 4.25, y=8, mat=M["struct"]),
          zbox("tmp_ss1", 2.2, 6.6, 4.47, 4.87, x=-3.5 + 4.25, y=8, mat=M["struct"])), "ccd", (0, 0, 54))
part(zbox("IO_Die", 12.4, 9.8, 3.72, 4.47, x=1, y=-6.5, mat=M["die"], bevel=0.05), "iod", (0, 0, 54))

# integrated heat spreader: 36 mm notched lid, hollow underneath, plain-text etching (no logo artwork)
lid = zbox("tmp_lid", 36, 36, 3.72, 6.72, mat=M["nickel"], bevel=0.3)
notch = []
for c in (-9, 9):
    notch += [zbox(f"tmp_ln{c}a", 7, 8.4, 3, 8, x=c, y=-18), zbox(f"tmp_ln{c}b", 7, 8.4, 3, 8, x=c, y=18),
              zbox(f"tmp_ln{c}c", 8.4, 7, 3, 8, x=-18, y=c), zbox(f"tmp_ln{c}d", 8.4, 7, 3, 8, x=18, y=c)]
cut(lid, *notch, zbox("tmp_cav", 27, 27, 3.0, 5.9))
etch = [text("tmp_e1", "AMD Ryzen 7", 3.2, 0.04, (-1.5, 6.5, 6.72), M["etch"]),
        text("tmp_e2", "7800X3D", 4.2, 0.04, (-3.0, 1.6, 6.72), M["etch"]),
        text("tmp_e3", "100-000000910", 1.5, 0.04, (5.0, -4.5, 6.72), M["etch"]),
        text("tmp_e4", "MADE IN MALAYSIA", 1.5, 0.04, (5.0, -6.6, 6.72), M["etch"])]
code = grid("tmp_code", 10, 0.62, 0.55, 6.72, 6.76, M["etch"], skip=lambda i, j: (i * 7 + j * 13) % 5 in (1, 3))
xform(code, Matrix.Translation((-8.5, -6.0, 0)))
part(join("Heat_Spreader", lid, *etch, code), "ihs", (0, 0, 74))

# thermal paste: the thin layer the cooler's pressure spreads from a pea-sized dot
part(cyl("Thermal_Paste", 12.5, 6.72, 6.84, mat=M["paste"], segments=48), "paste", (0, 0, 96))

# ── cooler: copper base, heat pipes, aluminium fins, fan, clips and the fan cable ──
base = zbox("tmp_cbase", 38, 38, 6.85, 10.85, mat=M["copper"], bevel=0.3)
pipes = [tube(f"tmp_pipe{i}", smooth([(-36, z, 38), (-30, z, 22), (-16, z, 9.6), (16, z, 9.6), (30, z, 22), (36, z, 38)]), 2.6,
              ring=12, mat=M["copper"]) for i, z in enumerate((-11, 0, 11))]
part(join("Cooler_Base", base, *pipes), "cooler", (0, 0, 120))
fins = [zbox(f"tmp_fin{i}", 84, 0.5, 14, 38, y=-39 + i * 3, mat=M["alu"], smooth_angle=0) for i in range(27)]
part(join("Cooler_Fins", *fins), "cooler", (0, 0, 120))
fanframe = zbox("tmp_ff", 84, 84, 38, 58, mat=M["fan"], bevel=0.6)
cut(fanframe, cyl("tmp_ffh", 39.5, 36, 60, segments=64))
fanframe.name = "Cooler_Fan_Frame"
part(fanframe, "cooler", (0, 0, 120))
hub = cyl("tmp_hub", 14, 39, 57, mat=M["fan"], segments=40)
blades = []
for i in range(7):
    b = zbox(f"tmp_blade{i}", 25, 13, -0.6, 0.6, mat=M["fan"], bevel=0.2)
    ang = i / 7 * math.tau
    xform(b, Matrix.Translation((0, 0, 48)) @ Matrix.Rotation(ang, 4, "Z") @ Matrix.Translation((26, 0, 0)) @ Matrix.Rotation(0.5, 4, "X"))
    blades.append(b)
fan = join("Cooler_Fan", hub, *blades)
set_origin(fan, (0, 0, 48))
part(fan, "cooler", (0, 0, 120))
clips = []
for s in (-1, 1):
    clips += [zbox(f"tmp_clip{s}", 14, 1, 3, 33, y=s * 47.6, mat=M["steel"], smooth_angle=0),
              zbox(f"tmp_clipb{s}", 14, 3, 2.6, 4.2, y=s * 48.4, mat=M["steel"], smooth_angle=0)]
clips.append(zbox("tmp_cam", 5, 3, 13, 31, x=9, y=-50, mat=M["black"]))
part(join("Cooler_Clips", *clips), "cooler", (0, 0, 120))
cable = tube("tmp_cable", smooth([(40, 40, 46), (46, 42, 40), (50, 48, 24), (47, 53, 14), (45, 54, 10), (45, 54, 7.6)]), 1.0,
             ring=10, mat=M["cable"])
plug = zbox("tmp_plug", 10.8, 4.4, 3.6, 8.2, x=45, y=54, mat=M["white"], bevel=0.2)
part(join("Fan_Cable", cable, plug), "cooler", (0, 0, 120))

kit.finish(a["out"])
