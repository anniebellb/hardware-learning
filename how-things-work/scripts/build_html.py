#!/usr/bin/env python3
"""Build one self-contained teardown HTML file.

    python3 build_html.py devices/<device>/teardown.json --model devices/<device>/build [--out <path>] [--template standalone] [--theme minimal]

The HTML is written to the device's own folder as <device id>.html (next to teardown.json) unless --out says otherwise.
        [--narration narration/] [--zip]

--narration adds the Video tab: a narrated walkthrough the 3D model performs itself, cued to the words.
The folder holds narration.mp3 (the whole script, one recording), narration.words.json (word timings from
align_narration.py) and optionally music.(m4a|mp3) and click.(m4a|mp3), trimmed so the sound starts at its first sample. The build matches each scene's `say` text
to the timed words, gives each scene its slice of the recording, and turns every `"at": "phrase"` (beats,
action sync points, taps) into seconds. Everything is inlined, so the output stays one self-contained file.
Without --narration the explorer builds without the Video tab. --zip also writes <out>.zip (index.html) for a Mindsmith
custom code tile.

The theme is --theme, else teardown.json "theme", else DEFAULT_THEME (assets/themes/<name>.css).
Merges the Blender manifest (build/model.json: part -> nodes + explode vectors) into the
authored teardown.json, validates the result, and inlines styles, engine, config and the
GLB (base64) into the template. Exits non-zero on validation errors.
"""
import argparse
import base64
import difflib
import json
import pathlib
import re
import sys
import zipfile

ASSETS = pathlib.Path(__file__).resolve().parent.parent / "assets"
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
SIZE_WARN_MB = 4.0  # narration adds about 0.2 MB per 10 s of speech; a music bed about 0.5 MB per minute
DEFAULT_THEME = "minimal"  # "studio" is the original warm, editorial look


def merge(cfg, manifest):
    mparts = manifest.get("parts", {})
    for p in cfg["parts"]:
        m = mparts.get(p["id"], {})
        p.setdefault("nodes", m.get("nodes", []))
        p.setdefault("explode", m.get("explode", [0, 0, 0]))
        if "nodeExplode" in m:
            p.setdefault("nodeExplode", m["nodeExplode"])
    unused = sorted(set(mparts) - {p["id"] for p in cfg["parts"]})
    return unused


def validate(cfg, manifest):
    errors, warnings = [], []
    known_nodes = set(manifest.get("nodes", {}))
    ids = [p.get("id") for p in cfg.get("parts", [])]
    for field in ("title", "overview", "parts"):
        if not cfg.get(field):
            errors.append(f"missing top-level '{field}'")
    if len(ids) != len(set(ids)):
        errors.append("duplicate part ids")
    colors = {}
    for p in cfg.get("parts", []):
        pid = p.get("id")
        for field in ("id", "name", "color", "desc"):
            if not p.get(field):
                errors.append(f"part {pid}: missing '{field}'")
        if p.get("color") and not HEX.match(p["color"]):
            errors.append(f"part {pid}: color must be #RRGGBB")
        if p.get("color") in colors:
            warnings.append(f"parts {colors[p['color']]} and {pid} share color {p['color']}")
        colors[p.get("color")] = pid
        if not p.get("nodes"):
            errors.append(f"part {pid}: no model nodes (not in model.json and none given)")
        for n in p.get("nodes", []):
            if known_nodes and n not in known_nodes:
                errors.append(f"part {pid}: node '{n}' is not in the model")
        if len(p.get("desc", "")) > 320:
            warnings.append(f"part {pid}: description is {len(p['desc'])} chars; aim for under 300")

    def check_tracks(where, tracks):
        for t in tracks or []:
            if t.get("prop") not in ("position", "rotation", "scale"):
                errors.append(f"{where}: track prop must be position|rotation|scale")
            for pid in t.get("parts", []):
                if pid not in ids:
                    errors.append(f"{where}: unknown part '{pid}'")
            for n in t.get("nodes", []):
                if known_nodes and n not in known_nodes:
                    errors.append(f"{where}: unknown node '{n}'")
            keys = t.get("keys", [])
            if len(keys) < 2 or any(keys[i][0] > keys[i + 1][0] for i in range(len(keys) - 1)):
                errors.append(f"{where}: keys need 2+ [t, value] pairs in time order")

    check_tracks("explodeTracks", cfg.get("explodeTracks"))
    action_ids = []
    for a in cfg.get("actions", []):
        action_ids.append(a.get("id"))
        if not a.get("label") or not a.get("duration"):
            errors.append(f"action {a.get('id')}: needs label and duration")
        check_tracks(f"action {a.get('id')}", a.get("tracks"))
    for i, st in enumerate(cfg.get("tour", [])):
        if st.get("part") and st["part"] not in ids:
            errors.append(f"tour step {i + 1}: unknown part '{st['part']}'")
        if st.get("action") and st["action"] not in action_ids:
            errors.append(f"tour step {i + 1}: unknown action '{st['action']}'")
        if not st.get("title") or not st.get("text"):
            errors.append(f"tour step {i + 1}: needs title and text")
    for i, q in enumerate(cfg.get("checks", [])):
        if q.get("answer") not in ids:
            errors.append(f"check {i + 1}: answer '{q.get('answer')}' is not a part id")
    for i, c in enumerate(cfg.get("challenges", [])):
        d = c.get("done", {})
        if not c.get("text") or len(d) != 1:
            errors.append(f"challenge {i + 1}: needs text and one done condition (select, action or explode)")
        if d.get("select") and d["select"] not in ids:
            errors.append(f"challenge {i + 1}: unknown part '{d['select']}'")
        if d.get("action") and d["action"] not in action_ids:
            errors.append(f"challenge {i + 1}: unknown action '{d['action']}'")
    tutor = cfg.get("tutor")
    if tutor is not None:
        piece_ids = set()
        for pc in tutor.get("pieces", []):
            if not pc.get("id") or not pc.get("label") or not (pc.get("node") or pc.get("part")):
                errors.append(f"tutor piece {pc.get('id')}: needs id, label and node (or part)")
            if pc.get("node") and known_nodes and pc["node"] not in known_nodes:
                errors.append(f"tutor piece {pc.get('id')}: node '{pc['node']}' is not in the model")
            if pc.get("id") in ids or pc.get("id") in piece_ids:
                errors.append(f"tutor piece {pc.get('id')}: id clashes with a part or another piece")
            piece_ids.add(pc.get("id"))
        for pid in tutor.get("inside", []):
            if pid not in ids:
                errors.append(f"tutor: unknown part '{pid}' in inside")
        if tutor.get("action") and tutor["action"] not in action_ids:
            errors.append(f"tutor: unknown action '{tutor['action']}'")
        if not tutor.get("agentId"):
            warnings.append("tutor: no agentId yet; run scripts/tutor_agent.py to create the agent, then rebuild")
    scene_ids = [sc.get("id") for sc in cfg.get("video", {}).get("scenes", [])]
    if len(scene_ids) != len(set(scene_ids)):
        errors.append("video: duplicate scene ids")
    def check_cue(where, cue):
        for it in cue.get("focus", []) + cue.get("frame", []):
            it = {"part": it} if isinstance(it, str) else it
            if it.get("part") and it["part"] not in ids:
                errors.append(f"{where}: unknown part '{it['part']}'")
            if it.get("node") and known_nodes and it["node"] not in known_nodes:
                errors.append(f"{where}: unknown node '{it['node']}'")
        for key in ("keep", "dim"):
            for pid in cue.get(key, []):
                if pid not in ids:
                    errors.append(f"{where}: unknown part '{pid}' in {key}")
        for key in ("action", "taps"):
            act = cue.get(key)
            if isinstance(act, dict) and act.get("id") not in action_ids:
                errors.append(f"{where}: unknown action '{act.get('id')}'")

    for sc in cfg.get("video", {}).get("scenes", []):
        where = f"video scene {sc.get('id')}"
        if not sc.get("id") or not sc.get("title") or not sc.get("say"):
            errors.append(f"{where}: needs id, title and say")
        check_cue(where, sc.get("cue", {}))
        for b in sc.get("beats", []):
            if not b.get("at"):
                errors.append(f"{where}: every beat needs 'at' (a phrase from the scene's say)")
            check_cue(f"{where} beat '{b.get('at')}'", b.get("cue", {}))
    return errors, warnings


def norm(word):
    return re.sub(r"[^a-z0-9]", "", word.lower())


def data_uri(path):
    mime = {".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav"}[path.suffix]
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


def time_script(scenes, heard):
    """Start/end seconds for every word of every scene's `say`, matched against the timed transcript.
    Words the transcript spelled differently ("keypress" / "key press") are interpolated from neighbours."""
    toks = []  # (scene index, display word, normalized pieces)
    for i, sc in enumerate(scenes):
        for word in sc["say"].split():
            toks.append([i, word, [norm(x) for x in re.split(r"[-–]", word) if norm(x)]])
    flat = [(ti, piece) for ti, t in enumerate(toks) for piece in t[2]]
    hw = [norm(w["w"]) for w in heard]
    times = [None] * len(flat)
    for a, b, size in difflib.SequenceMatcher(None, [f[1] for f in flat], hw, autojunk=False).get_matching_blocks():
        for k in range(size):
            times[a + k] = (heard[b + k]["start"], heard[b + k]["end"])
    known = [i for i, t in enumerate(times) if t]
    if len(known) < len(times) * 0.7:
        sys.exit(f"error: only {len(known)} of {len(times)} script words found in the recording; is it the right take?")
    for i, t in enumerate(times):
        if t:
            continue
        lo = max((k for k in known if k < i), default=None)
        hi = min((k for k in known if k > i), default=None)
        a = times[lo][1] if lo is not None else 0.0
        b = times[hi][0] if hi is not None else a + 0.4
        span = (hi if hi is not None else i + 1) - (lo if lo is not None else i - 1)
        u = (i - (lo if lo is not None else i - 1)) / span
        times[i] = (a + (b - a) * u, a + (b - a) * u + 0.2)
    for ti, t in enumerate(toks):
        own = [times[fi] for fi, (tj, _) in enumerate(flat) if tj == ti]
        t.append(own[0][0] if own else None)
        t.append(own[-1][1] if own else None)
    return toks


def find_phrase(scene_toks, phrase, where):
    """Start time of `phrase` ("leg", "back up", "stem#2" for the second match) among a scene's words."""
    phrase, nth = (phrase.rsplit("#", 1) + ["1"])[:2] if "#" in phrase else (phrase, "1")
    want = [norm(w) for w in phrase.split() if norm(w)]
    have = ["".join(t[2]) for t in scene_toks]
    hits = [i for i in range(len(have) - len(want) + 1) if have[i:i + len(want)] == want]
    if len(hits) < int(nth):
        sys.exit(f"error: {where}: '{phrase}' is not in the scene's narration")
    return scene_toks[hits[int(nth) - 1]][3]


def attach_narration(cfg, folder):
    """Inline the narration, music and click, and resolve every word cue to seconds."""
    video = cfg.get("video", {})
    scenes = video.get("scenes", [])
    if not scenes:
        sys.exit("error: --narration given but teardown.json has no video.scenes")
    words = json.loads((folder / "narration.words.json").read_text())
    toks = time_script(scenes, words["words"])
    by_scene = [[t for t in toks if t[0] == i] for i in range(len(scenes))]
    starts = [s[0][3] for s in by_scene]
    ends = [s[-1][4] for s in by_scene]
    terms = video.get("terms", {})  # part id -> phrases underlined in that part's color in captions
    for i, sc in enumerate(scenes):
        a0 = max(0.0, starts[0] - 0.1) if i == 0 else (ends[i - 1] + starts[i]) / 2
        a1 = (ends[i] + starts[i + 1]) / 2 if i + 1 < len(scenes) else words["duration"]
        sc["a0"], sc["a1"] = round(a0, 3), round(a1, 3)
        local = lambda t: round(t - a0, 3)
        marks = {}
        for part, phrases in terms.items():
            for ph in phrases:
                want = [norm(w) for w in ph.split()]
                have = ["".join(t[2]) for t in by_scene[i]]
                for k in range(len(have) - len(want) + 1):
                    if have[k:k + len(want)] == want:
                        marks.update({k + j: part for j in range(len(want))})
        sc["words"] = [[t[1], local(t[3])] + ([marks[k]] if k in marks else []) for k, t in enumerate(by_scene[i])]

        def resolve(cue, where):
            act = cue.get("action")
            if isinstance(act, dict) and act.get("sync"):
                act["sync"] = [[at, x if isinstance(x, (int, float)) else local(find_phrase(by_scene[i], x, where))]
                               for at, x in act["sync"]]
            taps = cue.get("taps")
            if taps and isinstance(taps.get("at"), str):
                taps["at"] = local(find_phrase(by_scene[i], taps["at"], where)) + taps.pop("after", 0)

        resolve(sc.get("cue", {}), f"scene {sc['id']}")
        for b in sc.get("beats", []):
            where = f"scene {sc['id']} beat '{b['at']}'"
            b["t"] = local(find_phrase(by_scene[i], b["at"], where)) + b.get("offset", 0)
            resolve(b.get("cue", {}), where)
    video["audio"] = data_uri(folder / "narration.mp3")
    size = (folder / "narration.mp3").stat().st_size
    for name in ("music.m4a", "music.mp3"):
        if (folder / name).exists():
            video["music"] = data_uri(folder / name)
            size += (folder / name).stat().st_size
            break
    for name in ("click.m4a", "click.mp3"):
        if (folder / name).exists():
            video.setdefault("sfx", {})["click"] = data_uri(folder / name)
            size += (folder / name).stat().st_size
            break
    video["duration"] = words["duration"]
    return size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("teardown")
    ap.add_argument("--model", required=True, help="directory with model.glb and model.json")
    ap.add_argument("--out", help="output HTML (default: <id>.html in the teardown.json folder)")
    ap.add_argument("--template", default="standalone")
    ap.add_argument("--theme", help="theme name in assets/themes (overrides teardown.json)")
    ap.add_argument("--narration", help="folder with narration.mp3 + narration.words.json (+ music, click); adds the Video tab")
    ap.add_argument("--zip", action="store_true", help="also write <out>.zip for a Mindsmith custom code tile")
    ap.add_argument("--tutor", help="tutor.json (agent ID, pieces); the Quiz tab becomes a voice tutor. Default output <id>-tutor.html")
    a = ap.parse_args()

    cfg = json.loads(pathlib.Path(a.teardown).read_text())
    if a.tutor:
        tutor = json.loads(pathlib.Path(a.tutor).read_text())
        # Only what the page needs; the prompt and voice live on the agent (scripts/tutor_agent.py).
        cfg["tutor"] = {k: v for k, v in tutor.items() if k in ("agentId", "name", "tab", "intro", "pieces", "inside", "action", "slow", "minFrame", "assembly", "assemblyView", "autoLabel", "sdk", "connection")}
    model_dir = pathlib.Path(a.model)
    manifest_path = model_dir / "model.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    glb = (model_dir / "model.glb").read_bytes()

    unused = merge(cfg, manifest)
    errors, warnings = validate(cfg, manifest)
    if unused:
        warnings.append(f"model parts with no teardown entry (they will not be selectable): {unused}")
    for w in warnings:
        print(f"warning: {w}")
    if errors:
        for e in errors:
            print(f"error: {e}")
        sys.exit(1)

    theme = a.theme or cfg.get("theme") or DEFAULT_THEME
    theme_css = ASSETS / "themes" / f"{theme}.css"
    if not theme_css.exists():
        names = sorted(p.stem for p in (ASSETS / "themes").glob("*.css"))
        print(f"error: unknown theme '{theme}' (available: {', '.join(names)})")
        sys.exit(1)
    styles = (ASSETS / "styles.css").read_text() + "\n" + theme_css.read_text()

    name = f"{cfg['id']}-tutor.html" if a.tutor else f"{cfg['id']}.html"
    out = pathlib.Path(a.out) if a.out else pathlib.Path(a.teardown).resolve().parent / name
    audio_bytes = attach_narration(cfg, pathlib.Path(a.narration)) if a.narration else 0

    data = json.dumps(cfg, separators=(",", ":")).replace("</", "<\\/")
    html = (ASSETS / f"template-{a.template}.html").read_text()
    for key, value in (("TITLE", cfg["title"]), ("STYLES", styles),
                       ("DATA", data), ("MODEL", base64.b64encode(glb).decode()),
                       ("ENGINE", (ASSETS / "engine.js").read_text())):
        html = html.replace("{{" + key + "}}", value)

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html)
    mb = out.stat().st_size / 1e6
    print(f"built {out} ({mb:.2f} MB, {theme} theme, {len(cfg['parts'])} parts, {manifest.get('triangles', '?')} triangles)")
    if audio_bytes:
        scenes = cfg["video"]["scenes"]
        print(f"narration: {len(scenes)} scenes, {cfg['video']['duration']:.1f} s of speech, {audio_bytes / 1e6:.2f} MB of audio inlined")
    if a.zip:
        z = out.with_suffix(".zip")
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.write(out, "index.html")
        print(f"zip {z} ({z.stat().st_size / 1e6:.2f} MB) for a Mindsmith custom code tile")
    if mb > SIZE_WARN_MB:
        print(f"warning: over the {SIZE_WARN_MB} MB budget; see references/blender-pipeline.md")


if __name__ == "__main__":
    main()
