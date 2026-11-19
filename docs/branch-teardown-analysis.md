# Branch Education "How Things Work": Teardown Analysis

Source: https://www.branch.education/how (analyzed 2026-10-23 by reading the page source and using the live page)

---

## 1. What it is

A single-page "exploded-view explorer". Seven devices sit in a tab rail: GPU, CPU, SSD, HDD, Mouse, Keyboard, Laptop. Each device gets:

- a **3D model** you can orbit, pan and zoom
- an **explode slider** (Assembled → Exploded, 0–100%)
- a **component list** where hover previews a part and click isolates it
- a **description dock** showing an overview, or the selected part's explanation
- **view tools**: auto-rotate, X-ray, recenter
- a **"Watch the video"** link to the matching YouTube explainer

**The video is not embedded or synced.** "Watch the video" calls `window.open(youtubeUrl)`. The Videos page also has no iframes; every card opens YouTube. The 3D explorer and the video are siblings joined by one link. Tighter pairing is the biggest opening for your version (see §8).

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| 3D engine | **Three.js r128** (classic global `THREE` build from cdnjs) |
| Loaders | `GLTFLoader` + `DRACOLoader` (Draco-compressed `.glb`) |
| Camera control | `OrbitControls` (damping 0.08, distance 0.4–7, screen-space pan, auto-rotate 0.5) |
| Framework | None. Vanilla JS, one ~60 KB inline script, DOM built from config arrays |
| Hosting | Models on Cloudflare R2 (`pub-…r2.dev/3dmodels/*.glb`) |
| Authoring | Blender (object names like `Cube030`, `Plane023`, `Platter001`) |

No React, no react-three-fiber, no GSAP. Every animation is a hand-rolled `requestAnimationFrame` lerp with cubic ease-out.

### Model weights (real numbers)
| Device | GLB size | Meshes | Triangles |
|---|---|---|---|
| GPU (3090) | 20.5 MB | 95 | 1.24 M |
| CPU | 5.1 MB | 28 | 234 K |
| SSD | 8.3 MB | — | — |
| HDD | 15.9 MB | — | — |
| Mouse | 9.9 MB | — | — |
| Keyboard | 20.1 MB | (87 keys × 7 parts each) | — |
| Laptop | 25.9 MB | 311 | 2.80 M |

These are heavy. The site lazy-inits Three.js only when the How page is shown, and caches each loaded model so switching tabs back is instant.

---

## 3. The core architecture: **config-driven teardown**

The engine is generic. Each device is **one config object**, so adding a device is mostly data entry. This is the main thing to copy.

```js
{
  id: 'gpu', label: 'GPU', sub: 'Graphics Card', icon: '<svg paths>',
  cat: 'Computing Hardware', title: 'Graphics Processing Unit',
  desc: 'Overview paragraph…',
  badge: 'High-End Graphics Card · 8 Components',
  watchUrl: 'https://youtu.be/…',
  glb: 'https://…/gpu_3090.glb',
  rotX, rotY, rotZ,      // orientation correction for the model
  fit: 1.55,             // normalize: largest dimension → this many world units
  components: [...],     // learner-facing parts
  objects: {...},        // component id → Blender object names
  offsets: {...},        // object name → explode vector
}
```

### Three layers of data

**a) `components`**: what the learner sees (the teaching layer)
```js
{ id:'fans', color:'#38BDF8', stat:'2,000 RPM', name:'Cooling Fans',
  desc:'Dual axial fans running up to 2,000 RPM. Stop-spin idle mode engages below 50°C…' }
```
Each has a unique accent color. It drives the list dot, the highlight glow, the halo behind the model, and the left border of the description card.

**b) `objects`**: map a teaching component to one or more mesh names in the GLB
```js
fans: ['Fan1','Fan1_cover','Fan1_motor','Fan1_screws','Fan2', …]
```
Several meshes form one "component". A mesh can belong to more than one component (CPU: `P-Cores` is inside both `die` and `pcores`), which allows nested drill-down.

**c) `offsets`**: explode vector per mesh, in the model's local space
```js
'Fan1_screws':{z:-0.50}, 'Fan1_motor':{z:-0.75}, 'Fan1_cover':{z:-1.00}, 'Fan1':{z:-1.30}
```
- **Explosion is linear interpolation:** `pos = originalPos + offset × explodeAmount (0..1)`.
- Offsets are **hand-authored** and usually lie on **one axis** (GPU on Z, SSD/Mouse/Laptop on Y). Parts get **staggered distances** so the layers fan out in stacking order: screws → motor → cover → blade.
- Parts that belong together share an offset so they move as a unit (all mouse top-shell parts use `y:2.8`).
- For repeated parts, a helper assigns offsets to a whole family (`setKbOff(KEYBOARD_OBJECTS.keys, {y:0.18})` covers all 87 keycaps).
- The code comments explain the reasoning ("opposite faces of the PCB, so opposite signs, not a typo").

### Special-case motion
The Laptop has a **hinge pivot**. The display is re-parented into a `Group` placed at the hinge axis. As explode goes 0→1, the lid rotates from −115° (closed) to 0° (flat) while it also translates up. This is the only non-linear motion. It's a hard-coded per-device branch, so a reusable engine would need an "animation hooks" concept.

---

## 4. Rendering setup (why it looks premium)

- `PerspectiveCamera(40°)` at `(0, 0.15, 2.9)`. Tight FOV gives a product-shot look.
- `ACESFilmicToneMapping`, exposure 1.15, sRGB output, `physicallyCorrectLights`.
- **Procedural environment map:** a 512×256 canvas with a slate gradient plus three white rectangles ("softboxes": key, fill, rim) used as an equirect reflection map. This gives metal clean studio reflections without loading an HDR file. A clever, cheap trick.
- Lights: hemisphere 0.75, ambient 0.45, key directional 0.9, cool fill 0.45, warm back 0.35.
- Transparent canvas (`alpha:true`). The "studio" is **CSS layered behind the canvas**:
  - radial-gradient stage background with an inset vignette shadow
  - `.hx-grain`: dot-grid texture at 4% opacity
  - `.hx-halo`: blurred radial glow behind the model, **tinted to the selected component's color**
  - `.hx-floor`: blurred ellipse acting as a fake contact shadow (no real shadows rendered)
- Pixel ratio capped at 2 (1.5 on mobile).
- Model auto-normalization: bounding box → center at origin → scale so the max dimension equals `fit`.

---

## 5. Interaction model (as observed live)

| Input | Behavior |
|---|---|
| **Drag** in stage | Orbit (damped). Stops auto-rotate's visual dominance, dismisses hint |
| **Right-drag** | Pan |
| **Scroll** | Zoom (0.4–7) |
| **Explode slider** | Live explode 0–100%, filled track, % readout. Dismisses hint |
| **Hover** list item | *Preview*: that component gets an emissive glow in its color, everything else drops to **11% opacity**. Reverts on mouseleave (only when nothing is selected) |
| **Click** list item | *Select*: same isolation, plus the **camera flies** to the part's centroid (cubic ease-out, ~17 frames), the halo tints to the part color, and the description dock shows the part's name and explanation. Click again to deselect |
| **Eye icon** per item | Hide/show that component (`mesh.visible=false`). Row shows strikethrough and a red eye |
| **X-ray button** | Everything to 25% opacity, depthWrite off |
| **Recenter button** | Camera eases back to home |
| **Auto-rotate button** | Toggle (on by default unless `prefers-reduced-motion`) |
| **Esc** | Clear selection |
| **Tab rail** | Switch device. Resets selection, explode, X-ray and hidden parts. Uses cached model if loaded |

### Highlight technique
On load, **every mesh's material is cloned** (GLBs share materials, so dimming one part would otherwise dim others). The original opacity, transparency and emissive values are saved in `material.userData`. Isolation then sets:
- selected: `opacity 1`, `depthWrite true`, `emissive = color × 0.20`
- others: `transparent`, `opacity 0.11`, `depthWrite false`
- `polygonOffset` on overlays to prevent z-fighting (CPU die regions sit flush on the silicon)

The CPU has its own branch: the die substrate stays solid, the selected region draws on top (`depthTest false`, 0.75 opacity), and other regions fade to 0.11. That's how the die-shot drill-down works (P-cores, caches, iGPU, memory controller…).

### What it does NOT do
- **No click-to-select in 3D.** There's no Raycaster, so selection only happens from the list. Clicking a part on the model does nothing.
- **No hover labels or leader lines** on the model.
- **No guided steps or narrative.** It's free exploration only.
- **No video sync**, and no in-page video.
- **No quiz or check for understanding.**
- **No per-device camera framing.** Switching devices keeps your last orbit (I landed under the laptop after leaving the CPU at an odd angle).
- Focus distance is a fixed 2.4 units, so tiny parts like the GPU die stay tiny after "focusing".
- Stale copy: the CPU badge says "3 Components" while 20 are listed.

---

## 6. Layout & visual design

```
┌──────────────────────────────────────────────────────────────┐
│ Hero: eyebrow · H1 "How Things Work" · one-line instruction  │
├──────────────────────────────────────────────────────────────┤
│ [icon GPU/Graphics Card] [CPU] [SSD] [HDD] [Mouse] …  tab rail│
├──────────────┬───────────────────────────────────────────────┤
│ SIDE (342px) │ STAGE (fills, 84vh, radius 22)                │
│ category     │  [badge: "High-End Graphics Card · 8 Comp."]  │
│ Title        │                              [⟳][▦][⊕] tools  │
│ ▶ Watch video│            3D model + halo + floor            │
│ COMPONENTS   │                                               │
│ ● Part   👁  │   hint: Drag rotate · Right-drag pan · Esc    │
│ ● Part   👁  │  ┌ glass dock: ASSEMBLED ━━●━━ EXPLODED 40% ┐ │
│ …scroll…     │  └──────────────────────────────────────────┘ │
│ ┌──────────┐ │                                               │
│ │OVERVIEW  │ │                                               │
│ │Name      │ │                                               │
│ │desc…     │ │                                               │
│ └──────────┘ │                                               │
└──────────────┴───────────────────────────────────────────────┘
```

- Warm cream light theme (`#faf8f5` → `#efece6`) with a dark theme via `html.theme-dark` and scoped `--hx-*` tokens.
- Teal brand accent for the slider fill and the default detail border.
- Glassmorphism dock (`backdrop-filter: blur(16px)`).
- Small uppercase letter-spaced kickers ("COMPUTING HARDWARE", "COMPONENTS", "OVERVIEW").
- The loader has a spinner, a real progress bar from XHR progress, and a retry button on failure.
- Robustness: handles WebGL context loss and restore, pauses rendering when the tab is hidden, uses a ResizeObserver, guards against a model finishing loading after the user switched tabs, and respects `prefers-reduced-motion`.

---

## 7. Content pattern (instructional design)

Per device:
1. **Category + title**, plus a **2–3 sentence overview** of what it is and why it matters.
2. **8–20 components**, each with:
   - a plain name, sometimes with a spec in parentheses ("VRAM (GDDR6X)")
   - a `stat` chip value ("2,000 RPM", "24GB", "450W"), defined in data but currently hidden in the UI
   - a 1–2 sentence description: what it is, what it does, plus one concrete number
3. Explosion order follows **physical assembly order**, which teaches the stack-up without words.
4. The video carries the "how it works" narrative. The 3D carries the "what's inside and where" spatial understanding.

---

## 8. Gaps = opportunities for your version

1. **Embed and sync the video.** Chapter timestamps drive 3D state: when the narration reaches "the heatsink", auto-select the heatsink, explode to 60% and frame the camera. "Explore this moment" buttons pause the video and hand control to the learner.
2. **Click and hover parts directly in 3D** (raycasting), with floating labels or leader lines.
3. **Guided tour mode**: a sequence of steps (camera + explode + selection + caption), with free explore as the alternative.
4. **Per-part camera framing**: fit the part's bounding box instead of using a fixed distance.
5. **Functional animation**, not just exploding: fans spin, HDD platters rotate and the arm sweeps, keys depress. The laptop hinge proves the hook pattern.
6. **Knowledge checks**: "Click the part that converts 12V to sub-1V" uses the same raycast plus component map.
7. **Lighter assets**: decimate meshes, compress textures to KTX2, consider meshopt, show a poster image while loading. Their 20 MB+ models are a real mobile cost.
8. **Generic hooks** instead of `if (id==='laptop')` and `if (id==='cpu')` branches.

---

## 9. What a skill would need to encode

- **The schema** (device → components → objects → offsets, plus optional pivots, animations, tour steps, video chapters)
- **The engine template** (Three.js scene, studio env-map trick, normalize, clone materials, explode lerp, isolate/x-ray/hide, camera fly, loader/cache)
- **The UI shell** (tab rail, side panel, stage with halo/floor/grain, glass slider dock, view tools, hint, description dock)
- **Model prep guidance** (Blender naming conventions, one object per teachable part, apply transforms, Draco/KTX2 export, size budgets)
- **How to author offsets** (pick an explode axis, order by assembly stack, stagger distances, group-move rule)
- **Content guidelines** (overview length, part description formula, one number per part, color assignment)
- **The video-pairing layer** (embedding, chapter → 3D state map), which goes beyond the original
