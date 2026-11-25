---
name: how-things-work
description: Build interactive 3D "how it works" lessons for physical hardware and mechanisms (keyboard switches, mice, SSDs, GPUs, pumps, locks, engines, appliances, medical devices). Produces one self-contained HTML file with three tabs - a narrated Video the 3D model performs itself (ElevenLabs voice, word-timed highlights, cutaways, music), Explore (orbit, explode slider, click parts, functional animations) and a find-the-part Quiz. Models are built by scripting Blender (or by importing a supplied model). Use this skill whenever someone wants an interactive teardown, exploded view, 3D parts explorer, "how does X work" interactive or video, Branch-Education-style hardware lesson, or a 3D model learners can rotate and take apart, even if they don't say "teardown" or "3D". (For flat isometric SVG illustrations, the anatomy skill fits better.)
---

# How Things Work: 3D teardown lessons

You build a single HTML file that teaches how a physical thing works: the learner **watches** a narrated walkthrough performed by the 3D model, then **explores** it by taking it apart, then takes a **quiz**. The pipeline is split so each piece can be checked on its own:

```
model.py (Blender script) ──► build/model.glb + build/model.json (part manifest) + QA posters
teardown.json (parts, actions, quiz, video storyboard) ──┐
narration/ (narration.mp3 + word timings, music, click) ─┼─► scripts/build_html.py ──► devices/<device>/<device>.html
build/ ──────────────────────────────────────────────────┘
```

- **model.py** builds the model piece by piece in Blender, names every piece, and registers which teachable part it belongs to and which way it flies when exploded.
- **teardown.json** holds everything a learner reads or does: part names, descriptions, colors, functional animations, the quiz, and the video's scenes and word-timed beats.
- **narration/** is the ElevenLabs recording (one take of the whole script), its word timings, a music bed and a click.
- **build_html.py** merges it all, validates every reference (including every narration phrase a beat is pinned to), and inlines engine, styles, content, model and audio into one file.

A second finished device, with an opening overview, side-on camera, `slide` cues and an install animation, is `devices/amd-am5/` in the project repo (AMD Ryzen 7 7800X3D).

The finished, approved example is `examples/mech-switch/` (a mechanical keyboard switch: 7 parts, a press action with a travel/force gauge, 4 quiz questions, an 8-scene 1:22 video with its narration, music and click). **Read its `model.py`, `teardown.json` and `narration/script.txt` first; match its structure and quality bar.** Rebuild it to see the target:

```bash
python3 <skill-dir>/scripts/build_html.py <skill-dir>/examples/mech-switch/teardown.json \
  --model <build-of-model.py> --narration <skill-dir>/examples/mech-switch/narration --out mech-switch.html
```

## Project layout

Each device gets its own folder; everything for it lives there:

```
devices/<device>/
  <device>.html          the finished lesson (one self-contained file); every build writes it here
  model.py  teardown.json  README.md
  build/                 model.glb, model.json, posters (from model.py)
  narration/             narration.mp3, narration.words.json, script.txt, music.m4a, click.m4a
    source/              the original ElevenLabs downloads (narration take, music, click), renamed
  mindsmith-upload/      every version uploaded to Mindsmith, one file per version (never overwrite)
docs/                    planning notes shared across devices
```

Move ElevenLabs files out of ~/Downloads into `narration/source/` as soon as they're downloaded (renamed to say what they are), and move superseded takes and old builds to the Trash, so Downloads and the project only hold what the current build uses.

## Workflow

### 1. Plan the teaching, the parts and the script together

Decide the one idea the learner should leave with ("pressing a key moves a stem whose leg lets two contacts touch at 2 mm; a spring pushes it back"). Then pick **5–12 teachable parts**, one **functional animation**, **3–5 quiz questions**, and draft the **video script** (6–9 scenes, 60–90 s). Plan them together: every piece the narration will name (a leg, a socket) must be modeled as its own object, and every motion it describes needs an action. Read `references/content-design.md` and `references/video.md`.

### 2. Script the model in Blender

Create `<device>/model.py` with the kit (`scripts/blender/kit.py`): real millimetres, Z up, one top-level object per teachable piece, `part(obj, part_id, explode=(x, y, z))`, origins at pivots. Named sub-pieces keep their part's id and explode vector. Run it headless:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python <device>/model.py -- --kit <skill-dir>/scripts/blender --out <device>/build
```

**Look at both posters** (`poster.png`, `poster_exploded.png`) before going further. Read `references/blender-pipeline.md`. If the user supplies a model instead, open it in Blender, list its objects, propose a part mapping for the user to confirm, then rename, register and export with the kit's conventions.

### 3. Write teardown.json

Start from the example. Part `id`s match model.py; node names and explode vectors merge in from `model.json`. Schema: `references/engine.md`; video scenes, beats and cues: `references/video.md`.

### 4. Record the narration, music and click (ElevenLabs)

Record the **whole script as one take** (voice Quentin – Narrator and Educator, Eleven v4, Language English, Stability ~80%, American spelling, `[short pause]`/`[long pause]` tags and one CAPS stress word per sentence).

- **Use the ElevenLabs connector whenever its tools are available** (search the tool list for ElevenLabs). Generate with timestamps so you get word timings directly; generate the click and music through it too if it offers them.
- Without the connector, drive elevenlabs.io in the built-in browser (the owner signs in), download from History, then time the words locally with `scripts/align_narration.py` (Whisper).
- Prepare the click and music with `scripts/audio_prep.py`.

Exact settings, prompts and steps: `references/video.md`.

### 5. Build

```bash
python3 <skill-dir>/scripts/build_html.py <device>/teardown.json --model <device>/build \
  --narration <device>/narration        # writes <device>/<device>.html
```

Fix every error it reports (unknown parts or nodes, phrases not in a scene's narration). Expect ~3.5 MB with narration and music.

### 6. Test it in a browser

Serve over http (`python3 -m http.server 8766 --directory <project>`), open the HTML, and work through `references/qa-checklist.md`: every video beat (use `teardown.seek(s)`), Explore, the Quiz, phone width, no console errors. Then watch the video once end to end with sound. Smoothness is a hard requirement: nothing may snap, flash or jump.

### 7. Deliver

The output is one HTML file. For Mindsmith, it goes into a **custom code tile** (uploaded in the Mindsmith editor; the API can't upload). When iterating in an existing lesson, **add a new tile at the bottom; never change or delete earlier tiles or earlier files**. Save each version under a new file name.

## Design decisions (approved; keep them)

These came out of review with the skill's owner. Don't restyle them per device; change the shared assets only when the owner asks, so every build stays consistent.

- **Tabs: Video → Explore → Quiz.** No Tour and no "Try it" tab.
- **Minimal theme** (`assets/themes/minimal.css`): system SF Pro type, white panels on `#f5f5f7`, one blue accent `#0071e3`, square corners on boxes and stage controls, a white-to-gray studio gradient behind the model, solid white controls on the stage. Round things stay round.
- **Realistic materials.** Parts are never recolored; each part's UI `color` is used for its glow, callouts, chapter dot, caption word, list dot and quiz highlight, the same everywhere.
- **Video**: everything in `references/video.md` "Storyboard rules" and "Design decisions for the player": named = highlighted at the word, described motion = real motion, side views for thin moving parts, cutaways, start on the keyboard (slowly turning before play) and dive into the A key, one play button with a prompt, word-by-word captions with colored part names, chapter titles only in the sidebar, framing in the free space around overlays, gauge only where force and travel are discussed, no pop-up toasts, real-speed taps with clicks, end card with Explore on the left, music that fades out after the narration, every transition eased.
- **Explore**: hint "Drag to rotate · Scroll to zoom · Click a part" at top centre; action buttons and the explode slider at the bottom; auto-rotate (one turn per ~40 s) until the first interaction; details card with color dot, "Part", name, description, stat tag. No "Watch: …" links.
- **Quiz**: the parts list is hidden; a non-clickable stepper marks each question ✓/✗ by the first click; a wrong click names what was clicked, the second adds the hint, the third reveals the answer; next question zooms back out. Results: score ring, "3 of 4", a headline, Try again, a review list that highlights each answer.

## Voice tutor (prototype)

`--tutor devices/<device>/tutor.json` builds `<device>-tutor.html`, where the Quiz tab is a conversation with an ElevenLabs voice agent that asks the questions, takes questions, and drives the model while it talks. `scripts/tutor_agent.py` creates and updates the agent from teardown.json. The plain build is unchanged. Read `references/tutor.md`.

## Reference files

- `references/content-design.md`: choosing parts, descriptions, colors, actions, quiz questions. Read before writing teardown.json.
- `references/video.md`: storyboard rules, script writing, ElevenLabs (connector or browser), word timing, sound, the scene/beat/cue format, player design. Read before writing the video.
- `references/blender-pipeline.md`: kit API, recipes (including named sub-pieces), explode and pivots, budgets, pitfalls. Read before writing model.py.
- `references/engine.md`: teardown.json schema, every option, engine behaviour, themes, the debug handle.
- `references/qa-checklist.md`: test procedure and the bugs that have bitten before. Read before calling a build done.

## Scripts

- `scripts/blender/kit.py`: modeling kit (run inside Blender).
- `scripts/build_html.py`: validate and build the single HTML file.
- `scripts/align_narration.py`: word timings for a recording when ElevenLabs didn't provide them (Whisper, local).
- `scripts/audio_prep.py`: trim and level the click; compress the music bed.
