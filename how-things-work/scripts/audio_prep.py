#!/usr/bin/env python3
"""Prepare the video's sound effect and music bed for inlining.

    python3 audio_prep.py click  <downloaded.mp3> --out <device>/narration/click.m4a
    python3 audio_prep.py music  <downloaded.mp3> --out <device>/narration/music.m4a

click: trims the silence before the sound (ElevenLabs effects start ~0.1-0.15 s late, which would make
       the click land after the key bottoms out) and raises its peak to about -6 dBFS so it reads over
       the music. Encodes AAC 96 kbps.
music: re-encodes to AAC 64 kbps (a 2-minute bed drops from ~2.9 MB to ~1 MB). The engine sets the
       volume, fades it in, and fades it out after the narration, so no level changes are baked in.

Uses macOS afconvert, or ffmpeg when afconvert isn't there.
"""
import argparse
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import wave


def convert(src, dst, args_afconvert, args_ffmpeg):
    if shutil.which("afconvert"):
        subprocess.run(["afconvert", *args_afconvert, src, dst], check=True)
    elif shutil.which("ffmpeg"):
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", src, *args_ffmpeg, dst], check=True)
    else:
        sys.exit("error: needs afconvert (macOS) or ffmpeg")


def to_wav(src, dst):
    convert(src, dst, ["-f", "WAVE", "-d", "LEI16"], ["-acodec", "pcm_s16le"])


def to_aac(src, dst, kbps):
    convert(src, dst, ["-f", "m4af", "-d", "aac", "-b", str(kbps * 1000)], ["-c:a", "aac", "-b:a", f"{kbps}k"])


def prep_click(src, out, lead=0.012, peak=0.5):
    with tempfile.TemporaryDirectory() as tmp:
        raw, loud = os.path.join(tmp, "raw.wav"), os.path.join(tmp, "loud.wav")
        to_wav(src, raw)
        w = wave.open(raw)
        ch, sw, sr, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        d = list(struct.unpack(f"<{n * ch}h", w.readframes(n)))
        top = max(abs(x) for x in d) or 1
        onset = next(i for i in range(0, len(d), ch) if abs(d[i]) > top * 0.2)
        start = max(0, onset - int(lead * sr) * ch)
        d = d[start:]
        g = peak * 32767 / top
        d = [max(-32767, min(32767, int(x * g))) for x in d]
        o = wave.open(loud, "wb")
        o.setnchannels(ch); o.setsampwidth(sw); o.setframerate(sr)
        o.writeframes(struct.pack(f"<{len(d)}h", *d)); o.close()
        to_aac(loud, out, 96)
    print(f"click: trimmed {start // ch / sr * 1000:.0f} ms of lead-in, gain {g:.1f}x -> {out}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", choices=["click", "music"])
    ap.add_argument("src")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    if a.kind == "click":
        prep_click(a.src, a.out)
    else:
        to_aac(a.src, a.out, 64)
        print(f"music: {os.path.getsize(a.src) / 1e6:.1f} MB -> {os.path.getsize(a.out) / 1e6:.1f} MB ({a.out})")


if __name__ == "__main__":
    main()
