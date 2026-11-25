# The narrated video

The Video tab is a narrated walkthrough that the 3D model performs itself: no MP4. One narration recording drives everything; each beat of the storyboard lands on the word that names it. The learner watches it first, then explores, then takes the quiz. Every rule below came out of review with the skill's owner; follow them unless the owner asks otherwise.

## Contents
- Storyboard rules (what must be true on screen)
- Writing the script
- Recording the narration (ElevenLabs connector, or the browser)
- Word timing
- Sound: click and music bed
- Building and the scene format
- Design decisions for the player

## Storyboard rules

1. **Whatever the narrator names is shown and highlighted at that word.** If the narration says "a small leg on its side", the leg is in `focus` (glowing in its part color, with a callout label) the moment "leg" is spoken. Pieces of a part that the narration names (the stem's leg, the keycap's socket) must be separate objects in model.py so they can be highlighted alone (same part id, same explode; see blender-pipeline.md).
2. **Whatever the narrator says moves, moves.** "Slides down", "resists your press", "springs across and touches" each need motion: an `action` whose `sync` points are pinned to those words.
3. **Show motion from the angle where it reads.** Thin parts that touch (leaf contacts) need an edge-on side view so the gap closing is visible; the back of a leaf shows nothing. Parts hidden inside others need the `cut` cutaway or `dim` on what's in front.
4. **Nothing on screen the narration isn't about.** Ghost everything else (the default when `focus` is set), keep pop-up toasts off (the engine does this in the video), show the gauge only in the scene that talks about travel and force.
5. **Start on context, then go in.** Open on the device where the learner meets it (a keyboard of keys, a laptop, a car) and dive into the one being explained while the rest fades. The engine's `context` does this for keyboards; the poster frame before play already shows it, slowly turning.
6. **End by sending the learner on:** the last line names Explore, then the Quiz; the matching tab pulses (three times) when each is named; the end card offers Explore (left, primary) and Take the quiz.
7. **Open with the big picture.** Before the teardown, say what the device is for and how big it is (one or two plain facts, e.g. "a desktop processor built for gaming... only 40 millimeters across"), with the whole device on screen.
8. **Side-on camera.** Frame from the side (view y ≈ 0.35–0.6), not from above: a top-down view puts the biggest top part (a cooler, a keycap) in front of everything else. Keep one framing per scene; beats use `"camera": "stay"` unless the subject moves out of frame.
9. **Make every part easy to see.** Open the stack wider (explode 0.8–1) for inner parts, and slide a small or buried part out to the right and a little toward the camera (`slide`) when it's named. Let the cooler or another big part step aside and stay in view rather than flying off screen.
10. **Calm labels.** Named items should land at least ~2 s apart. ElevenLabs often shortens `[short pause]`, so check the beat gaps after recording (`teardown.video.scenes[].beats`). When two names come close together, let labels accumulate (keep the earlier label, add the new one) instead of swapping them, and use the same label text for a piece throughout a scene (a changed text is a new label: it fades out and back in).
11. **Smooth, never jumpy.** Every change eases: camera flies, ghosting fades, labels fade and glide, captions fade in, the keyboard fades as solid keys. Never add anything that snaps.

## Writing the script

- 6–9 scenes, 60–90 s total: context and intro → one scene per key part in the order the mechanism acts → all together (the full press with the gauge) → real speed → your turn.
- Each scene's `say` is what the captions show. Write it so every part or piece you'll highlight is named in it, and every motion is said as a verb.
- American spelling and phrasing ("millimeters"). British spellings pull the voice toward a British accent.
- Keep a separate tagged version for the voice in `<device>/narration/script.txt`: the scenes' `say` text joined in order, with Eleven v3/v4 tags: `[short pause]` between sentences, `[long pause]` between scenes, ellipses for a beat before the key word, CAPS on the one word per sentence that carries the stress (TINY, STRAIGHT, APART, REAL, TWO, FOUR). SSML `<break>` only works on the older models.
- The "real speed" scene ends on a short line ("In real life, all of that happens in about a twentieth of a second.") followed by the taps and clicks in its `hold`.

## Recording the narration

**Record the whole script as one take.** Separate clips per scene drift in tone and accent between clips. One recording keeps the voice consistent; the build slices it per scene.

Settings that were approved: voice **Quentin – Narrator and Educator** (American, educational), model **Eleven v4**, **Language: English** (not Auto), **Stability ≈ 80%** (toward Robust), MP3 44.1 kHz 128 kbps. Ask the owner before changing the voice.

### Route 1: the ElevenLabs connector (use it when it's available)

The owner set up an ElevenLabs connector for Claude. Look for its tools first (search the tool list for "elevenlabs" / text to speech). When it's there:

1. Text to speech with the voice and settings above, sending `script.txt`'s text. Use the endpoint/tool that returns **character or word timestamps** ("with timestamps" / alignment) if the connector offers one, and save the audio to `<device>/narration/narration.mp3`.
2. Convert the returned alignment into `narration.words.json` in the format below (group characters into words; `start` = first character's start, `end` = last character's end). Then skip the Whisper step.
3. Sound effect and music through the connector too (prompts below), if it exposes them; otherwise use the browser for those.

### Route 1b: the ElevenLabs API with the project's key

When there's no connector but the project's `.env` has `ELEVENLABS_API_KEY` (the tutor scripts use it), POST the tagged script to `https://api.elevenlabs.io/v1/text-to-speech/<voice_id>/with-timestamps?output_format=mp3_44100_128` with `{"text", "model_id": "eleven_v4", "language_code": "en", "voice_settings": {"stability": 0.8}}` (use curl; Python's bundled certificates may fail). Quentin's id is `Aa6nEBJJMKJwJkCx8VU2`. Save `audio_base64` to `narration/source/`, group `alignment` characters into words (skip `[...]` tags) for `narration.words.json`. To keep the HTML near budget, re-encode to 64 kbps mono (afconvert to WAV, then `lameenc`) and **append ~0.6 s of silence**: an MP3 that ends before the last word's timestamp stalls the video just before its end card. Never print the key.

### Route 2: the ElevenLabs website in the built-in browser

When there's no connector, drive elevenlabs.io in the built-in browser (the owner signs in; never enter credentials):

1. Text to Speech page → Settings: pick the voice, model Eleven v4, Stability ~80%, Language English. Turn nothing on in Auto-tag (it rewrites the text).
2. Click into the editor, select all, delete, wait a second, then type the tagged script. The editor lags: check the character count matches before generating (⌘↩).
3. Download: the browser pane's downloads land in `~/Downloads`, slowly (up to a minute or two). Download from the generation panel's download icon, or from History (hover the row → download → the "MP3 44.1kHz" item at the top of the menu). History search helps find a row.
4. Copy the file to `<device>/narration/narration.mp3`.

## Word timing

Skip this when the connector returned timestamps. Otherwise time every word locally with Whisper:

```bash
/usr/bin/python3 -m venv .venv-align && .venv-align/bin/pip install faster-whisper   # once; needs Python 3.9–3.12
.venv-align/bin/python <skill-dir>/scripts/align_narration.py <device>/narration/narration.mp3 \
  --out <device>/narration/narration.words.json
```

`narration.words.json` is `{"duration": s, "words": [{"w": "keycap,", "start": 10.8, "end": 11.2}, ...]}`. The build matches the script against it word by word, so transcription slips ("altogether", "20th", "key press") don't shift anything.

## Sound: click and music bed

- **Click** (Sound Effects): "Single keypress on a linear mechanical keyboard switch, close-up, crisp soft plastic clack as the key bottoms out, no background noise". Download one of the four, then `python3 <skill-dir>/scripts/audio_prep.py click <file> --out <device>/narration/click.m4a` (trims the late start so it lands on bottom-out, raises the level).
- **Music** (Music, v2.5, duration about the video length rounded up, e.g. 2 min): "Calm, curious instrumental background bed for a science explainer video about how <device> works. Soft minimal electronic: warm pads, gentle plucked synth arpeggio, light ticking percussion, steady 90 BPM. Unobtrusive, sits under a narrator, no vocals, no big drops, consistent energy." Download (⋮ → Download → MP3), then `audio_prep.py music <file> --out <device>/narration/music.m4a`.
- The engine plays music at `musicVolume` 0.12, fades it in over 1.5 s, lets it run `musicHold` (1.5 s) past the end, then fades it out over `musicFade` (4 s). Pausing, Watch again, or leaving the tab stops it.

## Building and the scene format

```bash
python3 <skill-dir>/scripts/build_html.py <device>/teardown.json --model <device>/build \
  --narration <device>/narration        # writes <device>/<device>.html
```

The folder holds `narration.mp3`, `narration.words.json`, `music.m4a`, `click.m4a`. The build resolves every `"at"` phrase to seconds and fails if a phrase isn't in that scene's `say`.

See `examples/mech-switch/teardown.json` "video" for the complete approved storyboard. The shape:

```jsonc
"video": {
  "musicVolume": 0.12, "musicHold": 1.5, "musicFade": 4,
  "cutParts": ["upper_housing", "lower_housing", "keycap"],
  "terms": { "stem": ["stem", "stem's", "leg"], "contacts": ["contacts", "gold leaves", "leaf"] },
  "scenes": [
    { "id": "stem", "title": "The stem",
      "say": "The stem slides straight down inside the clear housing. On its side, a small leg holds two metal contacts apart.",
      "cue": { "explode": 0, "cut": true, "focus": ["stem"], "view": [0.35, 0.3, 1],
               "action": { "id": "press", "sync": [[0, "slides"], [0.35, "down"], [0.62, "clear housing"]] } },
      "beats": [
        { "at": "clear housing", "cue": { "focus": ["stem", { "part": "upper_housing", "label": "Clear housing" }], "camera": "stay" } },
        { "at": "on its side", "cue": { "focus": [{ "node": "Stem_Leg", "label": "Leg" }], "frame": [{ "node": "Stem_Leg" }, "contacts"], "view": [-1, 0.3, -0.12], "action": null } },
        { "at": "two metal contacts", "cue": { "focus": [{ "node": "Stem_Leg", "label": "Leg" }, { "part": "contacts", "label": "Contacts" }], "camera": "stay" } }
      ] }
  ] }
```

- A scene applies `cue`; each beat merges its `cue` in when its `at` phrase is spoken (`"stem#2"` = the second "stem"; `offset` adds seconds). Beats inherit everything earlier in the scene, so set `camera` explicitly on a beat when the scene's camera (e.g. `"wide"`) shouldn't carry over.
- Cue fields: `focus` (part id, `{part, label}`, `{node, label}`), `keep` (shown, not ghosted), `dim` (see-through, for a part in front of the one being shown), `ghost: false` (highlight without ghosting the rest), `explode`, `slide` (`{ partId: [x, y, z] }` in model units, glTF axes: slides those parts out sideways, eased, so a piece buried in the stack can be seen; parts not named slide back; Explore and the Quiz never show slides), `camera` (`home`, `wide`, `stay`, `focus`; default frames `frame` or the focus), `cameraMs`, `view` (camera direction, glTF axes), `frame`, `cut`, `context`, `spin`, `nudge` (mode id to pulse), `gauge`, `current` (fast glow flicker: current flowing), `action: { id, sync: [[actionT, phrase], ...] }` (the action's progress follows the words; `null` stops it, and it coasts to rest), `taps: { id, count, every, duration, at, after }` (real-speed presses, one click each).
- `lead` / `hold` add seconds of silence before / after a scene's narration (hold the real-speed scene ~2.4 s for the taps).
- Sync points: actuation and touch moments (`0.17`/`0.2` of the press for the leaf, `0.18` contacts close, `0.35` bottom out, `0.62` release) pin to the words that say them. Pin release to the scene's last motion word so the press finishes before the scene ends.
- `context` (keyboard) settings live in `video.keyboard` (`rows`, `home`, `legend`) when a device isn't on the default QWERTY block; `contextFade` sets the fade time (1.2 s).

## Design decisions for the player

- Tabs are **Video → Explore → Quiz**. No Tour, no "Try it" (the video replaces the tour; challenges duplicated the quiz).
- **Start screen**: the opening shot (the keyboard), turning slowly; one play button at the bottom with the prompt "Press play to watch the 1:22 walkthrough" above it; the play button pulses until clicked. No play button in the middle of the stage.
- **Captions** sit in a bar above the play bar and fill in word by word; part names turn the part's color as they're spoken (colored text, not underlines). The side panel shows chapter titles only (no narration text, no "Watch: …" links).
- **Framing**: the camera fits the named part into the free space between the gauge (when up) and the caption bar. If pulling back up to 35% shows the whole build, it does; otherwise it slides into the free space so overlays never cover the build when there's room.
- **Callouts**: a label with a leader line on each highlighted piece, in the part's color, stacked in a fixed order on one side, gliding as parts move; new ones fade in, dropped ones fade out.
- **Colors**: parts keep their realistic materials. The highlight glow, callout, chapter dot and caption word all use the part's `color`, the same color as in Explore's list and the Quiz.
- **Gauge** (travel bar with the 2 mm mark, force in gf) appears only where the scene sets `gauge`; no dark pop-up toasts in the video (Explore keeps them).
- **Grabbing the model pauses** the video and shows "Resume video"; Resume re-applies the current beat.
- **End card**: "Your turn", Explore (left, primary), Take the quiz, Watch again. The music fades out after the narration.
- **Leaving the video** (before, during or after it) for Explore opens straight on the single device, assembled, big and centred, slowly turning: never on the keyboard or the video's last camera angle. Audio stops.
