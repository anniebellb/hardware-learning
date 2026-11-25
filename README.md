# Hardware Learning

Interactive 3D lessons that teach how a piece of hardware works. Each lesson is one self-contained HTML file with three tabs:

- **Video**: a narrated walkthrough that the 3D model performs itself. Each part is highlighted on the word that names it.
- **Explore**: the learner rotates the model, takes it apart with a slider, clicks parts, and plays its animations.
- **Quiz**: find-the-part questions answered by clicking the model.

The lessons are made with the `how-things-work` skill in this repo and are uploaded to Mindsmith as custom code tiles.

> You are on the `voice-tutor` branch: everything on `main`, plus the voice tutor described below.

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

## The voice tutor (this branch)

An AI voice tutor inside an interactive 3D lesson. It asks the lesson's questions out loud and answers the learner's questions. It also moves the model while it talks:

- takes the device apart, and pulls out parts
- labels each part and makes it pulse as the tutor names it
- writes short notes and draws arrows on the screen
- shows a force graph and presses the key
- puts up prediction cards and runs hands-on challenges

Every screen change is timed to the word that announces it. A full voice test measured them within about a third of a second.

The prototype teaches a mechanical keyboard switch. The tutor is "Doug", an [ElevenLabs Agents](https://elevenlabs.io/docs/agents-platform/overview) voice agent driving the page through client tools.

### Where the tutor lives

| File | What it does |
|---|---|
| `how-things-work/assets/engine.js` | The tutor section, from `── tutor:` (around line 1272) onward. Smaller hooks sit earlier in the file. It holds the client tools the agent calls, and the timing that fires each move on its word. The reply text says what will be heard, and the audio alignment says when. It also runs the questions, cards, graph, arrows and challenges. |
| `how-things-work/scripts/tutor_agent.py` | Creates or updates the ElevenLabs agent and its 12 tools from `teardown.json` and `tutor.json`. |
| `how-things-work/assets/tutor-prompt.md` | The prompt template. It sets the tutor's voice, the rule that the screen must match the words, how it runs the quiz, and its tools. |
| `how-things-work/references/tutor.md` | How it works: timing, questions, the sync log, testing and open questions. |
| `devices/mech-switch/tutor.json` | This device's tutor settings: agent, voice, the pieces it can point at, facts and lesson plan. |
| `devices/mech-switch/mech-switch-tutor.html` | The built lesson: one self-contained file. |
| `devices/mech-switch/TUTOR-STATUS.md` | Where the prototype stands, the feedback it has been through, and what's next. |

### Try the tutor

Serve the device folder over http, then open http://127.0.0.1:8765/mech-switch-tutor.html in Chrome and press **Start conversation**:

```bash
cd devices/mech-switch && python3 -m http.server 8765 --bind 127.0.0.1
```

The agent named in `tutor.json` belongs to Annie's ElevenLabs account and only accepts pages served from localhost. To run your own agent:

1. Put `ELEVENLABS_API_KEY=...` in a `.env` file at the repo root. The `.env` file is never committed.
2. Remove `agentId` and `agent.toolIds` from `tutor.json`.
3. Run `python3 how-things-work/scripts/tutor_agent.py devices/mech-switch/teardown.json devices/mech-switch/tutor.json`.
4. Rebuild with `build_html.py --tutor`. The commands are in `how-things-work/references/tutor.md`.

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
