# Skill Plan: "How Things Work" 3D Teardown Interactives

One skill, two modes:
- **Standalone**: a 3D exploded-view explorer (Branch-style, improved)
- **Video-paired**: the same explorer synced to an AI-generated narrated video

Output: **one self-contained HTML file** per interactive. Models come through **Blender** (built by script, or imported and cleaned).

Working name: `how-things-work` (installed to `~/.claude/skills/` so every Claude Code session can use it; it can also be uploaded to the Mindsmith org on claude.ai later).

---

## 1. The single source of truth: `teardown.json`

Everything is generated from one file per device. Blender writes the part names into it, the engine reads it, and the video script reads it.

```jsonc
{
  "id": "mech-switch",
  "title": "Mechanical Keyboard Switch",
  "category": "Input Devices",
  "overview": "2–3 sentences: what it is and why it matters.",
  "model": { "glb": "embedded", "fit": 1.4, "rotation": [0, 0.35, 0] },
  "camera": { "home": [0, 0.3, 3], "target": [0, 0, 0] },      // per-device home view (Branch lacks this)
  "explode": { "axis": "y" },                                   // default axis
  "parts": [
    {
      "id": "spring", "name": "Coil Spring", "color": "#FF2D55",
      "stat": "45 gf",
      "desc": "What it is + what it does + one concrete number.",
      "nodes": ["Spring"],                                      // Blender object names
      "explode": [0, 0.35, 0],                                  // offset at 100%
      "camera": "auto",                                         // frame its bounding box (Branch uses a fixed distance)
      "animations": [ { "type": "translate", "axis": "y", "amount": -0.08, "loop": "press" } ]
    }
  ],
  "pivots":  [ { "node": "Lid", "axis": "x", "from": -115, "to": 0, "drivenBy": "explode" } ],  // generic version of Branch's laptop hinge hack
  "tour":    [ { "part": "stem", "explode": 0.4, "caption": "…" } ],                            // optional guided steps
  "checks":  [ { "prompt": "Click the part that returns the key upward", "answer": "spring" } ], // optional knowledge checks
  "video":   { "src": "…", "cues": [ /* video mode only, see §5 */ ] }
}
```

---

## 2. Skill folder structure

```
how-things-work/
├── SKILL.md                     workflow, mode choice, step-by-step
├── references/
│   ├── content-design.md        picking parts, description formula, colors, explode order, tours, checks
│   ├── blender-pipeline.md      scripted modeling conventions, naming, pivots, materials, export, size budgets
│   ├── importing-models.md      bringing in artist/CAD/downloaded files: inspect → map → clean → shrink
│   ├── engine.md                teardown.json schema, engine features, extension hooks
│   ├── video-pairing.md         script-first narration, cue format, video generation, sync behavior
│   └── qa-checklist.md          visual + interaction + performance checks before delivering
├── scripts/
│   ├── blender/
│   │   ├── kit.py               modeling helpers: part(), rounded box, cylinder, array, bevel, PCB, screws, materials
│   │   ├── export.py            apply transforms, name check, compressed GLB export, write part names to teardown.json
│   │   ├── inspect.py           dump an unknown model's object tree, triangle counts, sizes → JSON
│   │   ├── optimize.py          join/decimate/compress imported models to hit size budgets
│   │   └── render.py            poster image (loading placeholder); optional video shots (see §5)
│   ├── validate.py              every node in teardown.json exists in the GLB; colors unique; offsets sane
│   └── build_html.py            inline engine + CSS + teardown.json + GLB (base64) → one HTML file
└── assets/
    ├── engine.js                the 3D engine (current Three.js, ES modules)
    ├── styles.css               studio stage, panel, glass dock, light/dark tokens
    ├── template-standalone.html
    └── template-video.html
```

---

## 3. The engine (shared by both modes)

**Kept from Branch:** config-driven devices, explode slider, hover preview / click isolate, per-part color glow + halo, X-ray, hide toggle, recenter, auto-rotate, studio env-map trick, CSS halo/floor/grain stage, model caching, context-loss handling, reduced-motion support.

**Added:**
| Feature | Why |
|---|---|
| Click and hover parts **in 3D** (raycasting) + floating label | Branch only selects from the list |
| Camera frames each part's **bounding box** | Small parts stay visible when focused |
| Per-device **home camera**, reset on switch | Fixes the "landed under the laptop" issue |
| Generic **pivots** and **functional animations** (spin, press, sweep) | Shows *how it works*, not just what's inside |
| **Tour mode** (Next/Back steps) beside free explore | Guided path for novices |
| **Find-the-part checks** | Learning check using the same click-to-select |
| Mobile layout (stacked panel, bottom-sheet details) | Branch is desktop-first |
| Keyboard access + ARIA on list, slider, tools | Accessibility |
| Poster image while loading, size budget warnings | Faster first paint |

**Single-file approach:** Three.js loads from a pinned CDN version by default. An `--offline` flag inlines Three.js too (~700 KB) for environments that block CDNs, such as LMS or Mindsmith embeds.

---

## 4. Blender pipeline

**Path A: build from scratch (default)**
1. Claude writes a device-specific script using `kit.py`: one Blender object per teachable piece, named to match `teardown.json`, origins set to sensible pivots, simple PBR materials.
2. `export.py` runs headless (`Blender --background --python`), exports a compressed GLB and writes node names back into `teardown.json`.
3. `render.py` makes a poster image. Claude looks at it to sanity-check the model before building the HTML.

**Path B: bring a file (artist / CAD / download)**
1. `inspect.py` lists every object.
2. Claude proposes the mapping (these 8 objects = "Cooling Fans") and the user confirms.
3. `optimize.py` renames, applies transforms, decimates, and compresses.

**Budgets:** aim for under 3 MB and under 300K triangles per device (Branch ships up to 26 MB and 2.8M triangles).

---

## 5. Video-paired mode

**Script-first:** one lesson script drives both the video and the 3D.

```jsonc
"script": [
  { "id": "s1", "say": "Every keystroke starts with the keycap…", "cue": { "part": "keycap", "explode": 0.0, "camera": "home" } },
  { "id": "s2", "say": "Underneath, a stem slides down a guide…", "cue": { "part": "stem", "explode": 0.5, "animate": "press" } }
]
```
After the video is generated, each segment's start time is written into `video.cues`.

**Player layout:** video and 3D side by side (stacked on mobile). The video timeline shows chapter markers in part colors, and there's a transcript where part names can be clicked.

**Sync behavior:**
- **Follow mode** (default while playing): the 3D eases to each cue's state as the video reaches it.
- **Explore mode**: when the learner grabs the model or clicks a part, the video pauses and a **"Back to video"** pill appears. Resuming restores the cue state.
- **Chapter jump**: clicking a part in the list or transcript seeks the video to where that part is explained.

**Video generation: one decision still open (see §7).**

---

## 6. Build order

1. **Pilot device, standalone.** Write `kit.py` + `export.py`, script one pilot model, build the engine and standalone template, test in the browser.
2. **Blender import path.** `inspect.py` + `optimize.py`, tested on one downloaded model.
3. **Video mode.** Pilot script → generated video → cue sync → video template, tested in the browser.
4. **Write the skill.** SKILL.md + references, using the `skill-creator` skill. Install to `~/.claude/skills/how-things-work`.
5. **Prove it.** Fresh session: "make a how-it-works interactive for an X" with only the skill, then fix whatever it trips on.

Each step ends with something you can open and react to.

---

## 7. Open decisions

1. **Pilot device.** Suggested: a **mechanical keyboard switch**. It has about 7 parts and a clean vertical stack, and it shows motion well (press, spring compresses, contacts close). It's small enough to model well by script. Alternatives: a bike pump, a ballpoint pen, an SSD.
2. **How the narrated video gets made:**
   - **a) Rendered in Blender from the same model** (Branch's own method): camera moves and explodes rendered as shots, then a voiceover added. Gives the best visual match with the 3D. Needs a text-to-speech source (for example an ElevenLabs API key; macOS `say` works for drafts).
   - **b) Mindsmith editable video**: scene-based video built and rendered in a Mindsmith lesson. Fits your platform, but its visuals won't match the 3D model.
   - **c) In-engine "cinematic"**: no video file at all. The 3D plays the cues itself with narration audio. Sync is perfect and files stay small, but it's less like a traditional video.

   Recommendation: **(a)**, with **(c)** as a cheap fallback that uses the same script.
3. **Where the work lives.** The skill goes in `~/.claude/skills/`. Pilot builds and test files need a project folder.
