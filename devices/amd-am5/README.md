# AMD Ryzen 7 7800X3D on AM5

Built with the how-things-work skill, in the same layout as the keyboard switch: **Video → Explore → Quiz**, in one self-contained file, `amd-am5.html`.

- **Video** (1:52): opens with what the chip is for and how big it is, then Quentin's narration takes the processor apart from the cooler down to the pins. Each part is highlighted on the word that names it: cooler, fan, fins, fan cable and CPU fan header, thermal paste, heat spreader and capacitors, the compute die with its 3D V-Cache, the I/O die, substrate, gold pads, the socket's spring pins, and the two alignment triangles. Then the model installs itself: lever up, plate open, chip lowered straight down, plate closed, lever locked, cooler clipped back on.
- **Explore**: 12 parts, an explode slider, and two actions: "Install the CPU" and "Spin the fan".
- **Quiz**: 5 find-the-part questions (cores, pads, load plate, thermal paste, I/O die).

## Files

| File | What it is |
|---|---|
| `model.py` → `build/` | The Blender model: 24 objects, 34K triangles, 1.2 MB GLB. |
| `teardown.json` | Parts, actions, quiz and the video storyboard. |
| `narration/` | `script.txt` (tagged for the voice), `narration.mp3` (64 kbps mono with 0.6 s of padding), `narration.words.json`, and the music and click reused from the switch. `source/` keeps the original take and its ElevenLabs alignment. |
| `amd-am5.html` | The lesson. Rebuild with `python3 ~/.claude/skills/how-things-work/scripts/build_html.py teardown.json --model build --narration narration`. |
| `activity.tsx`, `amd-am5-assemble.html`, `dev/` | The earlier drag-and-drop **Assemble** activity built to Jon's brief (a Mindsmith Code Activity). It's kept as a possible extra tile. |
| `mindsmith-upload/` | Every version handed to Mindsmith, never overwritten. |

## Narration

Recorded via the ElevenLabs API with the project's `.env` key: voice Quentin (`Aa6nEBJJMKJwJkCx8VU2`), `eleven_v4`, English, stability 0.8, using `/with-timestamps`. That route needs no Whisper step. The MP3 was re-encoded to 64 kbps mono to keep the file near 4 MB. Leave the silence padding in: an MP3 that ends before the last word's timestamp stalls the video one second before its end.

## Sources and accuracy

- Specs: AMD's 7800X3D product page, checked 2026-11-25. That covers 8 cores and 16 threads, 96 MB L3, Zen 4, the TSMC 5 nm CCD and 6 nm IOD (71 and 122 mm²), AM5, no cooler in the box, and the liquid-cooler recommendation.
- Install order: the ASUS AM5 guide (lever, plate, triangle at the top left, lower straight down) and Tom's Hardware (1,718 pins in the socket, AM4 coolers still fit).
- For AMD's team to confirm: the 64 MB V-Cache die stacked on top of the CCD (from general knowledge), and the clip-on cooler. Real coolers vary.
- The lid carries plain text only, with no AMD or Ryzen logo artwork.
- Mindsmith lesson: https://app.mindsmith.ai/lesson/cmwwd9lsx00e802jz2kasao6d. It already has the Assemble code activity. This HTML goes in as a custom code tile, uploaded in the editor.
