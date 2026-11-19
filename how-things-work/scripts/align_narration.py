#!/usr/bin/env python3
"""Time every word of a narration recording, so the video's cues can land on the words that name them.

    .venv-align/bin/python align_narration.py narration.mp3 --out narration.words.json [--model base.en]

Runs Whisper locally (faster-whisper; install: python3.9+ -m venv .venv-align && .venv-align/bin/pip install
faster-whisper). Writes {"duration": s, "words": [{"w": "keycap", "start": 12.34, "end": 12.71}, ...]}.
build_html.py matches these words to the script's `say` text, so a transcription slip on one word
doesn't shift the rest. ElevenLabs' API returns the same timings directly; this is the route when
the audio came from the website.
"""
import argparse
import json
import pathlib

from faster_whisper import WhisperModel


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="base.en")
    ap.add_argument("--prompt", help="script text, to steer spelling of uncommon words")
    a = ap.parse_args()

    model = WhisperModel(a.model, device="cpu", compute_type="int8")
    segments, info = model.transcribe(a.audio, word_timestamps=True, beam_size=5, vad_filter=False,
                                      initial_prompt=a.prompt)
    words = [{"w": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)}
             for seg in segments for w in seg.words]
    pathlib.Path(a.out).write_text(json.dumps({"duration": round(info.duration, 3), "words": words}, indent=1))
    print(f"{len(words)} words, {info.duration:.1f} s -> {a.out}")


if __name__ == "__main__":
    main()
