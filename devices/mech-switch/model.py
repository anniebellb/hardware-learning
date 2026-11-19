"""Mechanical keyboard switch (MX-style, linear) for the teardown pilot.

Blender --background --factory-startup --python model.py -- --kit ../../how-things-work/scripts/blender --out build

Millimetres, Z up, top of the PCB at z = 0. Real MX geometry, simplified:
pin layout from the MX footprint, 4 mm total travel, 2 mm actuation.
"""
import math
import sys

a = {k.lstrip("-"): v for k, v in zip(sys.argv[sys.argv.index("--") + 1::2], sys.argv[sys.argv.index("--") + 2::2])}
sys.path.insert(0, a["kit"])
import kit  # noqa: E402
from kit import cut, cyl, helix, join, material, part, set_origin, text, tube, zbox  # noqa: E402

kit.reset()

M = {
    "pcb": material("PCB", "#1E6B3C", roughness=0.55),
    "copper": material("Copper", "#D9A94E", metallic=1, roughness=0.3),
    "nylon": material("Nylon", "#2A2C31", roughness=0.65),
    "clear": material("Polycarbonate", "#E6EDF5", roughness=0.08, alpha=0.35),
    "stem": material("POM_Red", "#D3263B", roughness=0.4),
    "steel": material("Steel", "#C8CDD5", metallic=1, roughness=0.25),
    "gold": material("Gold", "#E7B846", metallic=1, roughness=0.22),
    "cap": material("PBT", "#EFEBE3", roughness=0.6),
    "legend": material("Legend", "#2A2C31", roughness=0.5),
}

# ── PCB: board, through-holes for post/pegs/pins, copper pads and traces ──
pins = [(-3.81, 2.54), (2.54, 5.08)]
pcb = zbox("tmp_pcb", 24, 24, -1.6, 0, mat=M["pcb"], bevel=0.3)
cut(pcb, cyl("tmp_h0", 2.0, -3, 1), cyl("tmp_h1", 0.85, -3, 1, x=-5.08), cyl("tmp_h2", 0.85, -3, 1, x=5.08),
    *[cyl(f"tmp_hp{i}", 0.6, -3, 1, x=x, y=y) for i, (x, y) in enumerate(pins)])
pads = []
for i, (x, y) in enumerate(pins):
    pad = cyl(f"tmp_pad{i}", 1.25, 0, 0.06, x=x, y=y, mat=M["copper"])
    pads.append(cut(pad, cyl(f"tmp_padh{i}", 0.6, -1, 1, x=x, y=y)))
traces = [zbox("tmp_tr0", 0.5, 12 - 1.2 + 2.54, 0, 0.04, x=-3.81, y=(2.54 - 1.2 - 12) / 2, mat=M["copper"]),
          zbox("tmp_tr1", 0.5, 12 - 5.08 - 1.2, 0, 0.04, x=2.54, y=(5.08 + 1.2 + 12) / 2, mat=M["copper"])]
part(join("PCB", pcb, *pads, *traces), "pcb", (0, 0, -10))

# ── Lower housing: hollow nylon base, centre post and locating pegs below ──
lh = zbox("tmp_lh", 15.4, 15.4, 0, 5.0, mat=M["nylon"], bevel=0.4)
cut(lh, zbox("tmp_lhc", 13.2, 13.2, 1.0, 5.5))
post = cyl("tmp_post", 1.9, -3.2, 1.0, mat=M["nylon"])
guide = cyl("tmp_guide", 1.1, 1.0, 3.2, mat=M["nylon"])
pegs = [cyl(f"tmp_peg{i}", 0.85, -3.0, 0.2, x=x, mat=M["nylon"]) for i, x in enumerate((-5.08, 5.08))]
part(join("Lower_Housing", lh, post, guide, *pegs), "lower_housing", (0, 0, -4))

# ── Leaf contacts: fixed leaf + moving leaf (pivots at its base), pins through the PCB ──
fixed = join("Leaf_Fixed",
             zbox("tmp_fl", 4.6, 0.25, 0.6, 5.0, x=2.3, y=5.0, mat=M["gold"], smooth_angle=0),
             zbox("tmp_fp", 0.5, 0.5, -3.4, 0.7, x=2.54, y=5.08, mat=M["gold"], smooth_angle=0))
moving = join("Leaf_Moving",
              zbox("tmp_ml", 5.4, 0.25, 0.6, 4.6, x=-1.9, y=4.2, mat=M["gold"], smooth_angle=0),
              zbox("tmp_mt", 0.5, 1.9, 0.4, 0.75, x=-3.81, y=3.37, mat=M["gold"], smooth_angle=0),
              zbox("tmp_mp", 0.5, 0.5, -3.4, 0.75, x=-3.81, y=2.54, mat=M["gold"], smooth_angle=0))
set_origin(moving, (-1.9, 4.2, 0.6))
part(fixed, "contacts", (0, 10, -4))
part(moving, "contacts", (0, 10, -4))

# ── Spring: 6 active coils + closed ends, origin at its base so it can compress ──
spring = tube("Spring", helix(2.4, 1.0, 8.0, coils=6, wire=0.18), 0.18, mat=M["steel"])
set_origin(spring, (0, 0, 1.0))
part(spring, "spring", (0, 0, 6))

# ── Stem: slider body with spring seat, rails, actuation leg, shaft and + mount ──
body = zbox("tmp_sb", 5.6, 5.6, 5.5, 10.6, mat=M["stem"], bevel=0.3)
cut(body, cyl("tmp_seat", 2.75, 5.3, 8.0))
rails = [zbox(f"tmp_rail{i}", 0.9, 3.0, 5.5, 10.0, x=x, mat=M["stem"], bevel=0.15) for i, x in enumerate((-3.25, 3.25))]
leg = zbox("tmp_leg", 1.2, 1.2, 4.0, 6.5, x=-2.2, y=3.3, mat=M["stem"], bevel=0.15)
shaft = cyl("tmp_shaft", 2.6, 10.6, 15.6, mat=M["stem"])
cross = [zbox("tmp_x1", 4.1, 1.17, 15.6, 19.2, mat=M["stem"], bevel=0.1),
         zbox("tmp_x2", 1.17, 4.1, 15.6, 19.2, mat=M["stem"], bevel=0.1)]
# The leg and the + mount are their own objects so the video can point at them; same part, same explode.
part(join("Stem", body, *rails, shaft), "stem", (0, 0, 12))
leg.name = "Stem_Leg"
part(leg, "stem", (0, 0, 12))
part(join("Stem_Cross", *cross), "stem", (0, 0, 12))

# ── Upper housing: clear polycarbonate shell with a square opening for the stem ──
flange = zbox("tmp_uf", 15.6, 15.6, 5.0, 6.0, mat=M["clear"], bevel=0.3)
cut(flange, zbox("tmp_ufc", 12.8, 12.8, 4.9, 6.1))
shell = zbox("tmp_ub", 14.6, 14.6, 6.0, 11.6, taper=(11.5 / 14.6, 11.5 / 14.6), mat=M["clear"], bevel=0.4)
cut(shell, zbox("tmp_ubc", 12.8, 12.8, 5.9, 10.8, taper=(9.8 / 12.8, 9.8 / 12.8)),
    zbox("tmp_hole", 6.0, 6.0, 10.0, 12.5))
part(join("Upper_Housing", flange, shell), "upper_housing", (0, 0, 30))

# ── Keycap: tapered, hollow, cylindrical dish, + socket, legend ──
cap = zbox("tmp_cap", 18, 18, 15.0, 24.0, taper=(12.5 / 18, 13.5 / 18), mat=M["cap"], bevel=0.8)
cut(cap, zbox("tmp_capi", 15.6, 15.6, 14.0, 22.6, taper=(10.6 / 15.6, 11.6 / 15.6)),
    cyl("tmp_dish", 40, -15, 15, x=0, y=24 - 0.6 + 40, axis="X", segments=128))
socket = cyl("tmp_sock", 2.8, 15.6, 22.7, mat=M["cap"])
cut(socket, zbox("tmp_sx1", 4.2, 1.3, 15.0, 19.4), zbox("tmp_sx2", 1.3, 4.2, 15.0, 19.4))
legend = text("tmp_legend", "A", size=5.0, depth=0.05, loc=(0, 0.3, 23.45), mat=M["legend"])
part(join("Keycap", cap, legend), "keycap", (0, 0, 33))
socket.name = "Keycap_Socket"
part(socket, "keycap", (0, 0, 33))

kit.finish(a["out"])
