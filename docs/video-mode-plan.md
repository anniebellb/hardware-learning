> **Superseded (2026-10-27).** The MP4-paired video below was replaced by a narrated video the 3D model performs itself, with one ElevenLabs narration take and word-timed beats. The final pipeline and rules are in `how-things-work/SKILL.md` and `how-things-work/references/video.md`. The old draft-video script and the pilot files for this approach were removed.

# Video-Paired Mode: Plan (v2)

**Direction (from Annie):** the interactive is built in Claude (our HTML engine). The video is a **Mindsmith AI video**. Mindsmith's React code activity is not used.

## What I verified in Mindsmith

- **Custom code tile:** accepts an uploaded `.html` file or a `.zip` of web assets and runs it in the lesson, with a fullscreen option. It's supported in SCORM exports (the CDN for Three.js still needs network access). Uploading is done in the Mindsmith editor; the API can't upload it for us.
- **Embed tile:** also loads any embeddable URL in an iframe, if we ever host the HTML elsewhere.
- **AI video (HyperFrames):** narrated scenes with Mindsmith voices. Each scene's narration can carry **cue marks** that resolve to exact seconds once the audio is generated. Rendered videos **download as MP4** from the video editor (a manual step in the editor).
- **Images in AI video scenes:** can be uploaded, so scenes can show **Blender renders of our exact model** (the same angle, explode state and highlighted part as the 3D cue). Video clips can be added to a scene in the editor too.

## The pipeline

```
teardown.json  ──  "video" script: one entry per scene = narration + 3D cue
     │
     ├─► Blender renders a still (or clip) of the model for each cue  ──► uploaded into the Mindsmith AI video scenes
     ├─► Mindsmith AI video: one scene per script entry, Mindsmith voice  ──► author presses Play / renders ──► MP4
     └─► scene timings read back from Mindsmith  ──► cue times written into teardown.json
                                                         │
     our build ──► video-paired HTML (+ the MP4) ──► uploaded to a Mindsmith custom code tile
```

One script drives everything, so the video's visuals, its narration and the explorer's 3D cues always match.

## Two ways to put it in the lesson

| | A. Video inside our player (tight sync) | B. Separate tiles (loose pairing) |
|---|---|---|
| Lesson layout | One custom code tile: video and 3D side by side | Mindsmith video tile, then our explorer tile below |
| Sync | Live: the 3D follows the video, clicking a part jumps the video, grabbing the model pauses it | None live; the explorer's tour steps mirror the video's scenes one to one |
| Upload | A `.zip` (HTML + MP4) | The plain `.html`; the video stays a native Mindsmith tile |
| Mindsmith video tracking | Not as a native video tile | Native (completion, captions, speed control) |
| Effort | Higher | Lower |

Both use the same script and the same Blender visuals. I'd build A as the main experience and support B automatically: the same HTML works without a video, using tour-style chapters.

## Test plan

1. **Player prototype (local):** video-paired template with a stand-in video (Blender shots + the Mac's draft voice) to get the sync and the pause/explore/resume experience right.
2. **Mindsmith video test:** in the private test lesson, build a short AI video for the switch from the same script, with Blender stills of the model in each scene. You press Play to generate the audio, then render and download.
3. **Swap in the real video:** read the scene timings, rebuild the player with the Mindsmith MP4, and upload the `.zip` to a custom code tile in the test lesson.
4. Review together, then fold the final workflow into the skill.

Test lesson: "[TEST] How Things Work – 3D Code Activity Probe" (private, unpublished): https://app.mindsmith.ai/lesson/cmvljsmsh001602p7ahh9j9qa
