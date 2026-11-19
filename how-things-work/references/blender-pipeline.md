# Blender pipeline

Models are built by a Python script run headless in Blender, using `scripts/blender/kit.py`. Tested on Blender 5.2.

## Contents
- Running a model script
- Conventions
- Kit API
- Recipes
- Explode vectors and pivots
- Budgets
- Pitfalls (things that went wrong before)

## Running a model script

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python <device>/model.py -- --kit <skill-dir>/scripts/blender --out <device>/build
```

Script skeleton (see `examples/mech-switch/model.py`):

```python
import sys
a = {k.lstrip("-"): v for k, v in zip(sys.argv[sys.argv.index("--") + 1::2], sys.argv[sys.argv.index("--") + 2::2])}
sys.path.insert(0, a["kit"])
import kit
from kit import cut, cyl, helix, join, material, part, set_origin, text, tube, zbox

kit.reset()
M = {"steel": material("Steel", "#C8CDD5", metallic=1, roughness=0.25)}
...
part(join("Spring", ...), "spring", (0, 0, 6))
kit.finish(a["out"])
```

`finish()` refuses to export if any mesh object was not registered with `part()`. That is deliberate: an unregistered piece would be unselectable and would not explode.

## Conventions

- **Millimetres, Z up.** Put the device's natural base on z = 0. Real dimensions make tour text and readouts honest ("4 mm travel").
- **One top-level object per teachable piece.** No parenting; the engine explodes objects in model space, and nested objects would move relative to their parent instead.
- **Names**: letters, digits, `_`, `-` only (`Leaf_Moving`, `Upper_Housing`). The kit raises on anything else. Names with `.` (Blender's `.001` duplicates) get mangled by the web loader. Give helper pieces temporary names (`tmp_*`) and name the joined result.
- **A part can have several objects** (both leaf contacts are part `contacts`) so they can animate independently.
- **Materials should look like the real thing** (steel, nylon, PCB green, clear polycarbonate). Use `alpha < 1` sparingly; for see-through shells set `"material": {"opacity": 0.35}` on the part in teardown.json too, because the engine owns transparency.
- **Cutters have no material**; boolean faces then take the target's first material.

## Kit API

| Function | Use |
|---|---|
| `reset()` | Clear the scene. Call first. |
| `material(name, hex, metallic=0, roughness=0.5, alpha=1)` | Principled material from an sRGB hex. |
| `zbox(name, w, d, z0, z1, x=0, y=0, mat, bevel=0, segments=3, taper=(sx, sy), smooth_angle=40)` | Box spanning z0..z1. `taper` scales the top face (keycaps, housings). `smooth_angle=0` for flat sheet metal. |
| `cyl(name, r, z0, z1, x=0, y=0, mat, r_top=None, segments=48, axis='Z')` | Cylinder or cone. `axis='X'/'Y'` lays it down; then z0..z1 runs along that axis and (x, y) are the other two coordinates. |
| `helix(r, z0, z1, coils, wire, end_turns=1)` | Points for a compression spring with closed ends. |
| `tube(name, points, radius, ring=12, mat)` | Sweep a circle along points: springs, wires, pipes, cables. |
| `text(name, body, size, depth, loc, mat, rot)` | Extruded text as mesh: legends, labels, logos. |
| `cut(obj, *cutters, op='DIFFERENCE')` | Exact boolean; deletes cutters. Use for holes, hollows, dishes, slots. |
| `join(name, *objs)` | Merge objects into one, keeping each one's material. |
| `set_origin(obj, point)` | Move the pivot to a world point (for rotation/scale animation). |
| `bake(obj)` | Apply modifiers into the mesh (rarely needed directly). |
| `part(obj, part_id, explode=(x, y, z))` | Register a top-level object as a node of a part; explode is in Blender axes. |
| `finish(out_dir, posters=True)` | Export GLB + manifest, apply weighted normals, render assembled and exploded posters. |
| `render_poster(path, explode, direction)` | Extra QA render from another angle. |

## Recipes

- **Hollow shell**: `zbox` outer, then `cut` a slightly smaller `zbox` starting below the bottom face.
- **Hole through a board**: `cut(board, cyl("tmp_h", r, z_below, z_above, x=..., y=...))`.
- **Tapered cap with a dish**: `zbox(..., taper=(top_w/w, top_d/d))`, hollow it, then cut a large `cyl(..., axis="X")` positioned above to make a cylindrical dish.
- **Cross/plus mount**: two thin `zbox`es joined.
- **Copper pads and traces**: very thin `zbox`/`cyl` (0.04–0.06 mm) on the board's top, joined into the board part.
- **Spring**: `tube(name, helix(r, z0, z1, coils, wire), wire)`, then `set_origin(spring, (0, 0, z0))` so scaling Y compresses it from the base.
- **Legend or logo**: `text(...)` placed just above the surface, joined into the part.
- **A piece the narration names** (the stem's leg, the keycap's socket, a latch): keep it its own object with the **same part id and explode vector** as its part, e.g. `leg.name = "Stem_Leg"; part(leg, "stem", (0, 0, 12))`. Explore and the Quiz still treat the part as one; the video can highlight the piece alone (`{"node": "Stem_Leg"}`).

## Explode vectors and pivots

- Pick one main axis (usually up, Blender +Z). Assign vectors by **stack order**: the bottom part moves down a little, parts above move up progressively further, the outermost shell or cap travels furthest. Nothing should pass through another part at 100%.
- An enclosing shell must clear what it encloses: its bottom at full explode must sit above the top of the parts inside it.
- Parts that sit beside the stack (contacts on one side) can move sideways as well, e.g. `(0, 10, -4)`.
- The manifest converts vectors to glTF axes: Blender `(x, y, z)` → `(x, z, -y)`. Animation tracks in teardown.json use glTF axes.
- **Pivots**: anything that rotates (lid, lever, leaf contact) or scales (spring) needs its origin at the hinge or base. Set it with `set_origin` before `part()`.

## Budgets

- Aim for **under 3 MB HTML and under 300K triangles**. The switch pilot is 13K triangles / 0.43 MB.
- Use `segments` of 32–64 for visible cylinders and 128 only for large smooth surfaces (dish cutters). Springs dominate triangle counts; `ring=10–12` is plenty.

## Pitfalls (things that went wrong before)

- **Shading streaks on flat faces** next to bevels and boolean holes. `finish()` adds face-area weighted normals to every object to fix this; don't remove it.
- **Thin or open parts are hard to click** (the ray passes between spring coils). Set `"pickBox": true` on those parts in teardown.json.
- **A part hidden behind others when focused** (contacts at the back of a switch). Set a part `view` direction in teardown.json, or explode the part toward the default camera.
- **Name collisions** silently add `.001`. Use unique `tmp_` names for helpers and name only the final joined object.
- **Posters are the cheapest QA you have.** If the exploded poster doesn't read as a clean stack, the web version won't either.
