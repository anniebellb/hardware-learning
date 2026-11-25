# Voice tutor for 3D lessons

An AI voice tutor inside an interactive 3D lesson. It asks the lesson's questions out loud and answers the learner's questions. It also moves the model while it talks:

- takes the device apart, and pulls out parts
- labels each part and makes it pulse as the tutor names it
- writes short notes and draws arrows on the screen
- shows a force graph and presses the key
- puts up prediction cards and runs hands-on challenges

Every screen change is timed to the word that announces it. A full voice test measured them within about a third of a second.

The prototype teaches a mechanical keyboard switch. The tutor is "Doug", an [ElevenLabs Agents](https://elevenlabs.io/docs/agents-platform/overview) voice agent driving the page through client tools.

## Branches

- `main`: the lesson before the tutor, with Video, Explore and a click quiz.
- `voice-tutor`: the tutor work. [Compare the two](../../compare/main...voice-tutor) to see everything the tutor added.

## Where the tutor lives

| File | What it does |
|---|---|
| `how-things-work/assets/engine.js` | The tutor section, from `── tutor:` (around line 1272) onward. Smaller hooks sit earlier in the file. It holds the client tools the agent calls, and the timing that fires each move on its word. The reply text says what will be heard, and the audio alignment says when. It also runs the questions, cards, graph, arrows and challenges. |
| `how-things-work/scripts/tutor_agent.py` | Creates or updates the ElevenLabs agent and its 12 tools from `teardown.json` and `tutor.json`. |
| `how-things-work/assets/tutor-prompt.md` | The prompt template. It sets the tutor's voice, the rule that the screen must match the words, how it runs the quiz, and its tools. |
| `how-things-work/references/tutor.md` | How it works: timing, questions, the sync log, testing and open questions. |
| `devices/mech-switch/tutor.json` | This device's tutor settings: agent, voice, the pieces it can point at, facts and lesson plan. |
| `devices/mech-switch/mech-switch-tutor.html` | The built lesson: one self-contained file. |
| `devices/mech-switch/TUTOR-STATUS.md` | Where the prototype stands, the feedback it has been through, and what's next. |

## Try it

Serve the device folder over http, then open http://127.0.0.1:8765/mech-switch-tutor.html in Chrome and press **Start conversation**:

```bash
cd devices/mech-switch && python3 -m http.server 8765 --bind 127.0.0.1
```

The agent named in `tutor.json` belongs to Annie's ElevenLabs account and only accepts pages served from localhost. To run your own agent:

1. Put `ELEVENLABS_API_KEY=...` in a `.env` file at the repo root. The `.env` file is never committed.
2. Remove `agentId` and `agent.toolIds` from `tutor.json`.
3. Run `python3 how-things-work/scripts/tutor_agent.py devices/mech-switch/teardown.json devices/mech-switch/tutor.json`.
4. Rebuild with `build_html.py --tutor`. The commands are in `how-things-work/references/tutor.md`.

## The rest of the project

Interactive 3D "how it works" lessons: a narrated video the 3D model performs, an Explore tab and a Quiz, built as one HTML file per device.

- `how-things-work/`: the skill, with its engine, build scripts and references, plus the approved worked example. Start with `SKILL.md`.
- `devices/`: one folder per device. `devices/mech-switch/` is the mechanical keyboard switch; `devices/amd-am5/` is the AMD Ryzen 7 7800X3D processor in its AM5 socket (no tutor).
- `docs/`: planning notes. They cover the Branch Education teardown analysis, the original skill plan and the superseded MP4 video plan.
- `.venv-align/`: a local-only Python environment with Whisper, for timing narration words when ElevenLabs didn't return timings. It isn't in the repo.
