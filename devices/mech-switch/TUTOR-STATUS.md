# Voice tutor (Doug): where it stands

Last worked on: 19 November 2026. How it works is in `how-things-work/references/tutor.md`; this file is the state of the prototype and what Annie asked for.

## What exists

- `mech-switch-tutor.html`: the switch lesson with Doug, an ElevenLabs voice agent, in place of the click quiz. He asks the four quiz questions out loud, takes questions at any time, and moves the model while he talks: he takes the switch apart, pulls out parts, labels and pulses what he names, writes notes, draws arrows, shows the force graph, presses the key, puts up prediction cards, runs the press and rebuild challenges, and zooms out to a keyboard.
- ElevenLabs agent `agent_8501m7tqjgtjekh9v2zqs3f7fnj0`, with 12 client tools. Its IDs, voice (Quentin), model (claude-haiku-5-5, no reasoning) and settings are in `tutor.json`. `tutor_agent.py` pushes any change to the agent.
- `mech-switch.html` (the original, without the tutor) is unchanged.
- The asset files from before the tutor work are kept in `docs/pre-tutor-backup/` (local copy; the `main` branch has it).

## Code on GitHub

Private repo: https://github.com/anniebellb/hardware-learning. This project folder is that repo, checked out on `voice-tutor`, the branch where tutor work continues. `main` holds the lessons and the skill without the tutor; https://github.com/anniebellb/hardware-learning/compare/main...voice-tutor shows everything the tutor added. Commit and push from this folder as the work goes on. Large pushes from this Mac sometimes arrive corrupted ("index-pack failed"); retrying works, and so does pushing big files in smaller pieces. Git leaves out `.env`, `.venv-align/`, `.claude/`, `docs/pre-tutor-backup/` and the DaVita concept page.

## Annie's feedback so far (all done)

1. Show the questions and progress in the left panel, not the transcript.
2. Doug moves the model a lot: he pulls pieces apart, writes on the screen and explains each part.
3. His voice is calm, not excited. He checks in ("Any questions about the spring before we go on?").
4. The part he's talking about pulses.
5. Faster replies (Haiku with no reasoning). The switch starts closed. Parts are solid, not see-through, while a question is open.
6. The bar under the model stays on screen all the time. Before a conversation there's only a floating "Start conversation" button and "Type instead" as plain words.
7. Added question cards, the force graph, arrows and hands-on challenges.
8. A question doesn't appear until its number lights up. The conversation box sits at the bottom of the left panel.
9. The tutor is named Doug.
10. **Everything on screen is in sync with his words.** Nothing appears until he says it. A question opens when he says "Question N". While a question is open, nothing is labelled or pulsed, and he gives no hints when asking. The final audit measured every screen change within −0.1 to +0.35 s of its word.
11. The mute button is hidden until the conversation starts.

## To pick up next time

1. Start the local server from the project folder, then open http://127.0.0.1:8765/mech-switch-tutor.html in Chrome:
   `cd devices/mech-switch && python3 -m http.server 8765 --bind 127.0.0.1`
2. **Annie hasn't tried it with her own voice yet.** All testing so far used a stand-in microphone with typed replies.
3. **Not done yet:**
   - Embed it in Mindsmith: microphone permission inside a custom code tile, and adding Mindsmith's host to `agent.allowHosts`.
   - Cost: billed per conversation minute, capped at 10 minutes.
   - The agent ID is public, so the host allowlist is the only gate.
4. Doug asks "Are you still there?" after about 15 seconds of silence. That timeout can be lengthened if it feels pushy.
5. Any change: edit `tutor.json` or `how-things-work/assets/tutor-prompt.md`, run `tutor_agent.py`, then rebuild with `build_html.py --tutor` (commands are in `how-things-work/references/tutor.md`).

## Where it could go

Annie asked how this could serve DaVita's RISE onboarding (19 Nov). The strongest fit is the DDS / Machine Fundamentals course (RISE 5200, week two): a 3D dialysis machine with a voice preceptor who walks the blood side and responds to alarms. A concept sketch for the 23 Nov Complex Builds call is in `docs/davita-dds-preceptor-concept.html`, published at https://claude.ai/artifact/LRoXFFWZtUGkRuVADxjuYc. It's a flat, playable mockup with captions. The 3D model and voice version isn't built.
