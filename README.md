# Hardware Learning

Interactive 3D lessons that teach how a piece of hardware works. Each lesson is one self-contained HTML file with three tabs:

- **Video**: a narrated walkthrough that the 3D model performs itself. Each part is highlighted on the word that names it.
- **Explore**: the learner rotates the model, takes it apart with a slider, clicks parts, and plays its animations.
- **Quiz**: find-the-part questions answered by clicking the model.

The lessons are made with the `how-things-work` skill in this repo and are uploaded to Mindsmith as custom code tiles.

## What's in the repo

| Piece | Where | What it is |
|---|---|---|
| Keyboard key | `devices/mech-switch/` | The first lesson: a mechanical keyboard switch. 7 parts, a key press with a travel and force gauge, a 1:22 narrated video, 4 quiz questions. Open `mech-switch.html`. |
| AMD Ryzen | `devices/amd-am5/` | An AMD Ryzen 7 7800X3D processor in its AM5 socket under a cooler. 12 parts, an install animation, a 1:52 narrated video, 5 quiz questions. Open `amd-am5.html`. Also holds an earlier drag-and-drop Assemble activity (`activity.tsx`). |
| Voice tutor | the `voice-tutor` branch | The keyboard key lesson with an AI voice tutor ("Doug") in place of the click quiz. See Branches below. |
| The skill | `how-things-work/` | The pipeline that builds a lesson: a Blender modeling kit, the 3D engine, the build script, and the guides for content, video, narration and QA. Start with `how-things-work/SKILL.md`. |
| Planning notes | `docs/` | Notes from designing the skill and the video mode. |

Each device folder has its own README with its files, sources and rebuild command.

## Branches

- `main`: the keyboard key lesson, the AMD Ryzen lesson, and the skill. New lessons go here.
- `voice-tutor`: everything on `main`, plus the voice tutor: the tutor build of the keyboard key lesson, its settings and status notes, and the script and prompt that set up the ElevenLabs agent. [Compare the two](../../compare/main...voice-tutor) to see exactly what the tutor adds.

The engine, page template and build script are shared by both branches and already contain the tutor's code. It only switches on in a build made with `--tutor`, which needs the files on `voice-tutor`.

## Try a lesson

Serve the devices folder over http and open a lesson in Chrome:

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory devices
```

Then open http://127.0.0.1:8765/mech-switch/mech-switch.html or http://127.0.0.1:8765/amd-am5/amd-am5.html.

## Build a lesson

```bash
# 1. the model: writes build/model.glb, model.json and two check renders
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python devices/<device>/model.py -- --kit how-things-work/scripts/blender --out devices/<device>/build

# 2. the lesson: writes devices/<device>/<device>.html
python3 how-things-work/scripts/build_html.py devices/<device>/teardown.json \
  --model devices/<device>/build --narration devices/<device>/narration
```

Narration is recorded with ElevenLabs as one take; `how-things-work/references/video.md` has the settings. An ElevenLabs key, if used, goes in a `.env` file at the repo root, which is never committed.
