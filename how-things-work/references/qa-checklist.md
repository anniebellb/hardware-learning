# QA checklist

Run these before calling a build done. Most can be scripted through `window.teardown` in the browser; look at screenshots for anything visual.

## Serving and testing gotchas

- **Serve over http** (`python3 -m http.server <port> --directory <project>`). ES modules and the import map don't load reliably from `file://`.
- **Caching**: after a rebuild, load with a new query string (`?v=2`) or the browser may show the previous build.
- **Stale servers**: if a page doesn't change after a rebuild, check which folder the server on that port is serving (`lsof -iTCP:<port> -sTCP:LISTEN`); an old server from another folder may still hold the port.
- **Screenshots lag** a moment behind the live page. Wait ~1 s after an action, and verify state through `window.teardown` rather than trusting a single screenshot.
- The model loads Three.js from a CDN: the first load can take a couple of seconds.

## Model

- [ ] `poster.png` and `poster_exploded.png` look right: parts in place, clean stack, no shading streaks, no part passing through another.
- [ ] Build output: no errors; warnings understood; size under 3 MB.

## Explore

- [ ] On load the model is framed, centred above the bottom controls, and slowly auto-rotating.
- [ ] Pressing/dragging/scrolling on the model stops auto-rotate for good.
- [ ] Explode slider 0→100%: parts separate in a readable order, nothing intersects, the camera reframes so nothing leaves the frame.
- [ ] Clicking **each part on the model** selects it (camera fits the part, details card shows name, description, stat tag). Pay attention to thin/open parts (need `pickBox`) and parts behind others (need `view`).
- [ ] Hovering a part shows its name label; hovering a list row previews the isolation.
- [ ] Eye toggles hide/show parts; X-ray ghosts everything; Recenter returns home; Esc clears selection.
- [ ] Every action plays fully: motion is in the right direction, events fire at the right moments, the readout counts correctly, the model returns to rest.

## Video

Jump around with `teardown.seek(seconds)` and screenshot at each beat; watch it once end to end with sound before calling it done. A hidden or background browser pane throttles animation, so judge smoothness only with the pane visible.

- [ ] Start screen: opening shot (keyboard) turning slowly, one play button at the bottom, the prompt above it, play button pulsing. Pressing play glides to the opening angle with no pop.
- [ ] Every beat: the thing named is highlighted with its labelled callout at that word; nothing else is lit; the motion that's described happens while it's said; thin moving parts are seen from the side.
- [ ] The build is never under the caption bar or gauge when there's empty space for it; callout labels stay inside the free space and don't overlap.
- [ ] Transitions: keyboard keys fade as solid shapes (no see-through insides), labels fade and glide (no jumping when one is added), ghosting fades, presses finish instead of snapping, no stall at the first cutaway.
- [ ] Opens with what the device is for and how big it is; camera is side-on, so a big top part never hides what's named.
- [ ] Every named part is easy to see: wider explode or a `slide` where it was buried; big parts step aside but stay on screen.
- [ ] Labels: none overlap at any moment, named items land ~2 s apart, labels build up rather than swap, each dot sits on its piece (an L-shaped or hollow piece needs its own node for the label), stacks match the parts' order with no crossing leader lines.
- [ ] Gauge only in the "all together" scene; no dark pop-up toasts anywhere in the video.
- [ ] Real speed: three quick presses, each with one click.
- [ ] Ending: Explore then Quiz pulse when named (three pulses each, then rest); the video reaches its end; end card shows Explore (left), Take the quiz, Watch again; music plays on briefly and fades out.
- [ ] Dragging the model pauses with "Resume video"; Resume re-applies the beat; chapters jump; switching to Explore/Quiz stops all audio and shows the plain model (no cutaway, no keyboard). Click Explore before play and after the end: it opens on the single switch, assembled, big and centred.
- [ ] Voice: one consistent American voice throughout; listen for words the alignment may have mistimed.

## Quiz

- [ ] Parts list and hover labels are hidden.
- [ ] Every question's answer part is visible and clickable at `checkExplode` from the overview.
- [ ] First click right → green ✓; wrong → red ✗, "That's the X. Try again."; second wrong adds the hint; third wrong reveals the answer and shows Next.
- [ ] Next question zooms back out to the overview with nothing highlighted.
- [ ] Results: score ring, "N of M", headline, Try again beside the ring, review rows highlight their answers; Try again restarts at question 1.

## Layout and accessibility

- [ ] Phone width (375 px): stage on top, panel below, no horizontal scroll.
- [ ] Dark mode (OS setting) renders legibly.
- [ ] No console errors.
- [ ] Tab key reaches the mode switcher, list rows, eye toggles, slider, tools, video controls and quiz buttons; Space plays/pauses the video.

## Known bugs fixed before (regression watch)

- Video stalled a second before the end: a re-encoded narration MP3 ended before the last word's timestamp. Pad it with ~0.6 s of silence.
- Labels appeared ~50 px off and slid in: CSS `scale` on a transformed label scales its position too. Labels use `scale(var(--tw-pop))` at the end of their transform.
- All labels jumped across the screen when one was added (the side was re-chosen every frame): labels keep their first side.
- A part's object given `set_origin` without being joined first ended up at the scene origin and swung with its animation (kit `set_origin` reads a stale matrix on a fresh primitive): join first, or check the poster.

- Model rendered tiny: framing measured before the fit scale propagated.
- Camera framed a stale spot when a part was selected mid-explode-tween.
- Auto-rotate ran twice as fast on 120 Hz displays (now timed in real seconds).
- ✓/✗ stepper colors lost to the "done" blue because of rule order (now `.tw-step.done.ok/.no`).
- Video never ended (end card missing, tab pulsing forever): the narration file ends a hair before the timeline; the clock now keeps running when the audio stops.
- Copies of the PCB overlapping in the keyboard shot flickered (z-fighting): the keyboard uses one shared board.
- Keyboard keys turned see-through all at once while fading (looked like a flash): each copy fades as a solid object behind a depth pre-pass.
- A beat inherited the scene's `camera: "wide"` and framed the whole keyboard instead of the A key: set `camera` on the beat.
- After a seek, `camera: "stay"` kept the previous scene's view: jumps frame normally.
- Labels jumped between stacked spots as parts moved and blinked when one was added: labels persist, glide and fade.
- An action stopped mid-press snapped back at a scene change: it coasts to rest.
- Narration recorded as separate clips drifted toward a British accent: record one take, Language English, American spelling.
- Explore opened on the fading keyboard at the video's wide angle (the key looked tiny): leaving the video drops the keyboard instantly and frames the single switch.
