# Engine and teardown.json schema

`assets/engine.js` (Three.js r170 from a pinned CDN, ES modules) reads `teardown.json` (inlined by the build) and the base64 GLB, and drives `assets/template-standalone.html`. You normally change only teardown.json; change the shared assets only for improvements every device should get.

## Contents
- Top-level fields
- Parts
- Actions and tracks
- Tour and quiz questions
- Narrated video (Video tab)
- Coordinates and units
- Behaviour summary
- Themes
- Debug handle

## Top-level fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Short slug (`mech-switch`). |
| `title` | yes | Device name, shown as the panel title and page title. |
| `category` | | Small label above the title ("Input Devices"). |
| `badge` | | Stage badge text; the engine appends "· N parts" automatically (never hand-write the count). |
| `overview` | yes | 2–3 sentence overview shown when nothing is selected. |
| `theme` | | `minimal` (default) or `studio`; `--theme` on the build overrides it. |
| `model.fit` | | Largest assembled dimension in scene units after normalising (default 1.5). |
| `model.rotation` | | `[x, y, z]` radians to orient a model that wasn't authored upright. |
| `camera.direction` | | Home view direction `[x, y, z]` from the model (default `[1, 0.8, 1.6]`: front-right, above). |
| `camera.fov` | | Vertical field of view in degrees (default 35). |
| `camera.padding` | | Framing margin multiplier (default 1.35). |
| `camera.lift` | | Fraction of stage height the view is nudged up to clear the bottom controls in Explore and Quiz (default 0.05). The video frames into the free space between its overlays instead. |
| `camera.autoRotate` | | `false` disables the first-view spin. |
| `camera.autoRotateSpeed` | | Default 1.5 ≈ one turn per 40 s. |
| `render.exposure`, `render.environment` | | Tone-mapping exposure (1.0) and environment light strength (0.85). |
| `parts` | yes | See below. |
| `actions` | | Functional animations, shown as buttons above the slider. |
| `explodeTracks` | | Tracks driven by the explode amount (0..1) instead of time, e.g. a lid that swings open as it lifts. |
| `tour` | | Guided steps; enables a Tour tab. Not used when the device has a video (the video replaces it). |
| `checks` | | Find-the-part questions; enables the Quiz tab. |
| `checkExplode` | | Explode amount during the Quiz (default 0.6). |
| `checkRevealAfter` | | Wrong clicks before the answer is revealed (default 3). |

## Parts

```jsonc
{
  "id": "spring",            // matches part() in model.py
  "name": "Spring",
  "color": "#A78BFA",
  "stat": "45 gf",           // tag under the description
  "desc": "...",
  "nodes": ["Spring"],       // usually omitted: merged from build/model.json
  "explode": [0, 6, 0],      // usually omitted: merged from model.json (glTF axes, model units)
  "nodeExplode": {},         // per-node overrides, also merged automatically
  "material": { "opacity": 0.38, "color": "#...", "metalness": 0, "roughness": 0.1 },
  "view": [0.9, 0.7, -1.4],  // camera direction used when this part is focused
  "pickBox": true,           // clickable anywhere inside its bounding box (springs, wires, meshes)
  "pickThrough": true        // clicks pass through it to parts behind when possible (rarely needed)
}
```

## Actions and tracks

```jsonc
{
  "id": "press", "label": "Press the key", "duration": 2.6,
  "tracks": [
    { "parts": ["keycap", "stem"], "prop": "position", "axis": "y", "keys": [[0, 0], [0.35, -4], [0.62, -4], [0.95, 0]] },
    { "nodes": ["Spring"], "prop": "scale", "axis": "y", "keys": [[0, 1], [0.35, 0.43], [0.62, 0.43], [0.95, 1]] },
    { "nodes": ["Leaf_Moving"], "prop": "rotation", "axis": "x", "keys": [[0, 0], [0.16, 0], [0.2, -11], [0.77, -11], [0.81, 0]] }
  ],
  "events": [{ "t": 0.18, "text": "2.0 mm: the contacts touch and the keypress is sent" }],
  "readout": { "label": "Travel", "unit": "mm", "decimals": 1, "keys": [[0, 0], [0.35, 4], [0.62, 4], [0.95, 0]] },
  "gauge": { "max": 4, "mark": 2, "markLabel": "Contacts close at 2 mm", "force": [[0, 30], [2, 45], [4, 62]], "forceUnit": "gf" }
}
```

- `keys` are `[t, value]` pairs with t from 0 to 1 over `duration` seconds, eased with smoothstep between keys.
- `position` values are model units (mm) added to the node's position; `rotation` values are degrees added around the axis; `scale` values multiply.
- Tracks target `nodes` (Blender object names) and/or `parts` (all nodes of those parts).
- Animations play on top of the current explode amount, so they also work exploded.
- `gauge` turns the readout into a travel bar (0–`max`, with a mark and label at `mark`) plus a force value read off `force` ([travel, force] points). Shown whenever the action plays in Explore, and in the video only in scenes with `gauge: true`.

## Tour and quiz questions

```jsonc
"tour": [
  { "title": "One key, one switch", "text": "...", "explode": 0, "camera": "home" },
  { "title": "The stem", "text": "...", "part": "stem", "explode": 0.6 },
  { "title": "Put it together", "text": "...", "explode": 0, "camera": "home", "action": "press" }
],
"checks": [
  { "prompt": "Which part pushes the key back up after you let go?", "answer": "spring", "hint": "It's made of coiled steel." }
]
```

A tour step with `part` selects it and frames it (using the part's `view` if set); without `part`, or with `"camera": "home"`, it frames the whole model at that explode amount.

## Narrated video (Video tab)

Built with `--narration <folder>`; the scene, beat and cue format, the storyboard rules and the narration pipeline are in `references/video.md`. In short: `video.scenes[]` each have `say`, a `cue` and word-timed `beats`; the engine drives the camera, focus, callouts, cutaway, gauge and actions from one narration recording.

## Coordinates and units

glTF is Y-up. Blender `(x, y, z)` becomes glTF `(x, z, -y)`: Blender up (+Z) is +Y, and Blender front (−Y) is +Z, toward the default camera. Explode vectors and track values are in model units (mm with the kit). The engine scales the whole model to `model.fit`, so units never need converting.

## Behaviour summary

- Materials are cloned per mesh so isolating one part never dims another. Focus = the selected part keeps its look plus a faint glow in its color; everything else ghosts to 9% opacity. X-ray ghosts everything to 22%.
- Camera framing fits a bounding sphere at the explode amount the model is *heading to* (so framing during an explode tween isn't stale).
- The explode slider reframes the whole model while nothing is selected.
- Picking: ray hits plus `pickBox` boxes, sorted by distance; while a part is focused, ghosted parts are skipped when something solid is behind them.
- The Quiz hides the parts list and hover labels; results score first-click answers.
- Pressing an action button in Explore while a part is selected clears the selection and returns to the home view, so the whole device shows solid while it moves.
- Video cues can `slide` parts sideways (`{ partId: [x, y, z] }`, model units, glTF axes); slides ease in and out and are dropped on leaving the video. See video.md.
- Callout labels never overlap: they grow in place, keep the side they first appeared on, stack in the order of their parts on screen, and steer around a label that is still fading out.
- Ghosting and highlights fade (~0.35 s) instead of switching, in every mode.
- Rendering pauses while the tab is hidden; auto-rotate is timed in real seconds, so it runs at the same speed on 60 and 120 Hz screens.

## Themes

`assets/styles.css` is the layout plus the original "studio" look; `assets/themes/<name>.css` is appended after it and overrides tokens and selectors. `minimal.css` is the approved default. To add a theme (e.g. a client brand), copy `minimal.css`, change tokens, and build with `--theme <name>`. Keep layout changes in `styles.css` so all themes get them.

## Debug handle

`window.teardown` exposes `cfg, S, camera, controls, select, deselect, play, setExplode, tweenExplode, home, framePart, setMode, goTour, answer, video, ctx, boxAt, focusItems, seek`. Useful for scripted browser checks, e.g. `teardown.setMode('check'); teardown.answer('spring')` (the Quiz's mode id is `check`), or `teardown.seek(42.5)` to jump the video and play from there.
