# Mechanical keyboard switch

Linear MX-style switch: 7 parts, a press action with a travel/force gauge, a 4-question quiz, and an 8-scene, 1:22 narrated video (ElevenLabs, voice Quentin – Narrator and Educator).

| Path | What it is |
|---|---|
| `mech-switch.html` | **The finished lesson** (Video, Explore, Quiz in one self-contained file) |
| `model.py` | Blender model script (leg, cross mount and socket are separate pieces for the video) |
| `teardown.json` | Parts, press action, quiz, and the video storyboard |
| `build/` | Model output from `model.py` (GLB, part manifest, QA posters) |
| `narration/` | Final audio: `narration.mp3` (one take), `narration.words.json` (word timings), `script.txt` (tagged script sent to ElevenLabs), `music.m4a`, `click.m4a` |
| `narration/source/` | Original ElevenLabs downloads behind the final audio |
| `mindsmith-upload/` | Every version uploaded to the Mindsmith test lesson: `switch-explorer.html` (first explorer), `switch-narrated-video.html` (v1 video), `switch-narrated-video-v2.html` (current) |

Rebuild (from the project root):

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python devices/mech-switch/model.py -- --kit how-things-work/scripts/blender --out devices/mech-switch/build
python3 how-things-work/scripts/build_html.py devices/mech-switch/teardown.json --model devices/mech-switch/build \
  --narration devices/mech-switch/narration        # writes devices/mech-switch/mech-switch.html
```

Mindsmith test lesson: https://app.mindsmith.ai/lesson/cmvljsmsh001602p7ahh9j9qa (new versions go in a new tile at the bottom).
