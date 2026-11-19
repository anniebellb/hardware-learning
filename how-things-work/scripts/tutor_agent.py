#!/usr/bin/env python3
"""Create or update the ElevenLabs voice agent behind a lesson's tutor (the Quiz tab of a --tutor build).

    python3 tutor_agent.py devices/<device>/teardown.json devices/<device>/tutor.json [--dry-run]

Writes the generated system prompt to devices/<device>/tutor-prompt.md (read it; it's what the tutor knows),
then creates the agent (first run) or updates it (agentId already in tutor.json) with that prompt, the voice,
the LLM, the first message and the page's client tools. The new agent's ID is written back into tutor.json;
rebuild the HTML with --tutor afterwards so the page knows it.

The ElevenLabs API key comes from the ELEVENLABS_API_KEY environment variable or a .env file in the project
(ELEVENLABS_API_KEY=...). It is only sent to api.elevenlabs.io and never printed.
--dry-run writes the prompt and prints the agent settings without calling the API.
"""
import argparse
import json
import os
import pathlib
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

ASSETS = pathlib.Path(__file__).resolve().parent.parent / "assets"
API = "https://api.elevenlabs.io"

# The page's client tools (assets/engine.js, tutorTools). Names and parameters must match the engine.
# "names" is filled in per device: the part ids and piece ids the model knows. Every tool but record_answer takes
# `at`: words from the reply that the move is timed to (the page waits until the voice reaches them).
AT = ("string", "Two to five words copied exactly from what you are about to say in this reply; the move happens as you say them. "
      "Use it on every call so the model moves in step with your words.", False)
VIEW_DESC = "Optional camera angle: front, back, left, right, side, top or below. Leave out to keep the current angle (or a good one for that part)."
TOOLS = [
    {
        "name": "show_parts",
        "description": "Highlight and label parts on the 3D model and point the camera at them. Use it every time you mention a part.",
        "parameters": {
            "parts": ("names", "The parts to show, from the list in your instructions, e.g. ['spring', 'stem_leg'].", True),
            "view": ("string", VIEW_DESC, False),
            "explode": ("number", "Optional. How far apart all the parts are: 0 assembled, 1 fully apart. Leave out to keep the current amount.", False),
            "cutaway": ("boolean", "Optional. true slices the housing open on the assembled switch to show parts inside. Leave out to have it chosen for you.", False),
            "at": AT,
        },
    },
    {
        "name": "pull_out",
        "description": "Pull one or more parts out of the assembled model on their own, so the learner sees each piece separately while the rest stays together. Parts in the way lift with them. Pulling out something new puts back what was pulled out before; amount 0 puts it back.",
        "parameters": {
            "parts": ("names", "The parts to pull out, e.g. ['spring'].", True),
            "amount": ("number", "Optional. How far: 0.4 a little, 0.8 well clear (the default), 1 all the way. 0 puts it back.", False),
            "at": AT,
        },
    },
    {
        "name": "take_apart",
        "description": "Separate all the parts of the model (an exploded view), keeping whatever is highlighted.",
        "parameters": {"amount": ("number", "0 is assembled, 1 is fully apart. 0.7 is a good default.", True), "at": AT},
    },
    {
        "name": "press_key",
        "description": "Press the key on the model, slowly with a travel and force gauge, or at real speed with a click. It puts the switch back together first. "
                       "With stop_at it presses down to that many millimetres and holds there (for a prediction question); the next press_key carries on from there.",
        "parameters": {
            "speed": ("string", "'slow' or 'real'.", False),
            "times": ("integer", "Optional. How many presses, 1 to 5.", False),
            "stop_at": ("number", "Optional. Press down to this travel in millimetres and hold, e.g. 1.9 just before the contacts close.", False),
            "at": AT,
        },
    },
    {
        "name": "draw_arrow",
        "description": "Draw an arrow on the model to show motion, force or flow: from a part in a direction (the spring pushing up), or from one part to another (current flowing from the contacts into the circuit board). Arrows clear when you show something else.",
        "parameters": {
            "part": ("string", "The part or piece the arrow starts from.", True),
            "direction": ("string", "Optional: up, down, left, right, forward or back. Leave out when using 'to'.", False),
            "to": ("string", "Optional. A part or piece the arrow points to.", False),
            "label": ("string", "Optional. Two or three handwritten words beside it, e.g. 'pushes back' or 'current'.", False),
            "moving": ("boolean", "Optional. true for a flowing, animated arrow (current, airflow).", False),
            "at": AT,
        },
    },
    {
        "name": "show_graph",
        "description": "Show (or hide) a small graph of force against key travel; a dot follows the key as it moves, with marks where the contacts close and where it bottoms out. Pair it with press_key.",
        "parameters": {"show": ("boolean", "true to show (the default), false to hide.", False), "at": AT},
    },
    {
        "name": "show_card",
        "description": "Put a question card on screen with two to four answers the learner can tap (or say). Use it for quick checks, true/false, and 'predict what happens next' (hold the press with press_key stop_at first). Read the card's question out loud in the same reply, word for word, as your last sentence: the card appears as you say it. You will receive a message with their choice.",
        "parameters": {
            "question": ("string", "The question, one short sentence.", True),
            "options": ("array_string", "Two to four short answers.", True),
            "answer": ("string", "Optional. The correct option's text, so the card marks it right or wrong when tapped.", False),
            "kind": ("string", "Optional: 'check' (default), 'predict' or 'true_false'.", False),
            "at": AT,
        },
    },
    {
        "name": "start_challenge",
        "description": "Hand the model to the learner for a hands-on task. 'press': they drag the key down with a slider and stop where they think the keyboard registers the press (you'll be told the travel). 'assemble': the switch comes apart and they click the parts back in order from the bottom (you'll be told when they finish and how many wrong clicks). Don't move the model until you hear back.",
        "parameters": {
            "kind": ("string", "'press' or 'assemble'.", True),
            "prompt": ("string", "Optional. One sentence telling them what to do.", False),
            "at": AT,
        },
    },
    {
        "name": "show_keyboard",
        "description": "Zoom out to show this switch in a keyboard among its neighbours, to make the point that every key has its own switch.",
        "parameters": {"at": AT},
    },
    {
        "name": "write_note",
        "description": "Write a short handwritten note on the screen, like a teacher writing on the board: a number, a term or the key idea. With a part, it's written under that part's label (and the part is highlighted).",
        "parameters": {
            "text": ("string", "The note, at most about six words, e.g. '45 grams of force' or 'contacts close at 2 mm'.", True),
            "part": ("string", "Optional. The part or piece name to write it beside, from the list in your instructions.", False),
            "at": AT,
        },
    },
    {
        "name": "reset_view",
        "description": "Show the whole model, assembled, with nothing highlighted and no notes.",
        "parameters": {"at": AT},
    },
    {
        "name": "record_answer",
        "description": "Record whether the learner's FIRST answer to a quiz question was right, so the screen shows their score. Call it once per question.",
        "parameters": {
            "question_number": ("integer", "The question's number, starting at 1.", True),
            "correct": ("boolean", "true if their first answer was right.", True),
        },
    },
]


def tool_config(tool, names):
    props, required = {}, []
    for name, (typ, desc, req) in tool["parameters"].items():
        if typ == "names":
            props[name] = {"type": "array", "description": desc,
                           "items": {"type": "string", "description": "A part or piece name.", "enum": names}}
        elif typ == "array_string":
            props[name] = {"type": "array", "description": desc, "items": {"type": "string", "description": "One answer."}}
        else:
            props[name] = {"type": typ, "description": desc}
        if req:
            required.append(name)
    # Every tool runs on the page instantly and the agent keeps talking (no waiting for a result), so the
    # model moves while the sentence about it is being spoken.
    return {"type": "client", "name": tool["name"], "description": tool["description"],
            "expects_response": False, "execution_mode": "immediate",
            "parameters": {"type": "object", "properties": props, "required": required}}


def build_prompt(cfg, tutor):
    title = cfg["title"]
    names = [f"- `{p['id']}`: {p['name']}" for p in cfg["parts"]]
    for pc in tutor.get("pieces", []):
        owner = next((p["name"] for p in cfg["parts"] if pc.get("node") in (p.get("nodes") or [])), None) or pc.get("part", "")
        names.append(f"- `{pc['id']}`: {pc['label']}" + (f" (part of the {owner})" if owner else ""))

    facts = [cfg["overview"], ""]
    for p in cfg["parts"]:
        facts.append(f"- **{p['name']}** (`{p['id']}`{', ' + p['stat'] if p.get('stat') else ''}): {p['desc']}")
    for a in cfg.get("actions", []):
        steps = "; ".join(e["text"] for e in a.get("events", []))
        if steps:
            facts += ["", f"What happens when you {a['label'].lower()}: {steps}."]
    notes = tutor.get("agent", {}).get("notes", [])
    if notes:
        facts += [""] + [f"- {n}" for n in notes]

    quiz = []
    by_id = {p["id"]: p for p in cfg["parts"]}
    for i, q in enumerate(cfg.get("checks", []), 1):
        quiz.append(f"{i}. {q['prompt']} Answer: the {by_id[q['answer']]['name']} (`{q['answer']}`)."
                    + (f" Hint: {q['hint']}" if q.get("hint") else ""))

    plan = "\n".join(f"- {s}" for s in tutor.get("agent", {}).get("plan", [])) or "(none: choose demonstrations that fit each part)"
    script = " ".join(sc["say"] for sc in cfg.get("video", {}).get("scenes", [])) or "(no video)"
    text = (ASSETS / "tutor-prompt.md").read_text()
    for key, value in (("NAME", tutor.get("name") or "the tutor"), ("TITLE_LOWER", title.lower()),
                       ("TITLE", title), ("QUESTION_COUNT", str(len(cfg.get("checks", [])))),
                       ("NAMES", "\n".join(names)), ("FACTS", "\n".join(facts)),
                       ("QUIZ", "\n".join(quiz) or "(no quiz questions: just answer questions)"), ("PLAN", plan), ("SCRIPT", script)):
        text = text.replace("{{" + key + "}}", value)
    return text


def api_key(start):
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    for folder in [start, *start.parents]:
        env = folder / ".env"
        if env.exists():
            for line in env.read_text().splitlines():
                k, _, v = line.partition("=")
                if k.strip() == "ELEVENLABS_API_KEY" and v.strip():
                    return v.strip().strip('"').strip("'")
    sys.exit("error: no ElevenLabs API key. Put ELEVENLABS_API_KEY=... in a .env file in the project folder "
             "(or set the environment variable), then run this again.")


def tls_context():
    """Python.org installs on macOS ship without CA certificates; fall back to certifi or the system bundle."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        pass
    for bundle in ("/etc/ssl/cert.pem", "/opt/homebrew/etc/ca-certificates/cert.pem", "/usr/local/etc/ca-certificates/cert.pem"):
        if pathlib.Path(bundle).exists():
            return ssl.create_default_context(cafile=bundle)
    return ssl.create_default_context()


TLS = tls_context()


def call(method, path, key, body=None, query=None):
    url = API + path + ("?" + urllib.parse.urlencode(query) if query else "")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60, context=TLS) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:1500]
        sys.exit(f"error: {method} {path} -> HTTP {e.code}: {detail}")


def find_voice(key, name):
    """A voice ID by name: the account's own voices first, then the public Voice Library."""
    want = name.lower()
    mine = call("GET", "/v2/voices", key, query={"search": name, "page_size": 50}).get("voices", [])
    shared = [] if any(v["name"].lower().startswith(want) for v in mine) else \
        call("GET", "/v1/shared-voices", key, query={"search": name, "page_size": 30}).get("voices", [])
    for pool in (mine, shared):
        hits = [v for v in pool if v.get("name", "").lower().startswith(want)]
        hits.sort(key=lambda v: "narrator" not in v["name"].lower())  # prefer the narrator voice the video uses
        if not hits:
            continue
        v = hits[0]
        if pool is mine:
            print(f"voice: {v['name']} ({v['voice_id']}, your voices)")
            return v["voice_id"]
        # Agents can only use voices in "My Voices": add the library voice there (it takes no custom voice slot).
        added = call("POST", f"/v1/voices/add/{v['public_owner_id']}/{v['voice_id']}", key, {"new_name": v["name"]})
        print(f"voice: {v['name']} added to your voices from the Voice Library ({added['voice_id']})")
        return added["voice_id"]
    sys.exit(f"error: no voice named '{name}' in your voices or the Voice Library; set agent.voiceId in tutor.json")


def existing_tools(key):
    """The workspace's client tools by name (newest first), to adopt ones a failed run already created."""
    found = {}
    for t in call("GET", "/v1/convai/tools", key).get("tools", []):
        cfg = t.get("tool_config", {})
        if cfg.get("type") == "client":
            found.setdefault(cfg.get("name"), []).append(t)
    for v in found.values():
        v.sort(key=lambda t: t.get("access_info", {}).get("created_at_unix_secs", 0), reverse=True)
    return found


CLIENT_EVENTS = ["audio", "interruption", "user_transcript", "agent_response", "agent_response_correction",
                 "client_tool_call", "agent_chat_response_part"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("teardown")
    ap.add_argument("tutor")
    ap.add_argument("--model", help="build folder with model.json (default: build/ next to teardown.json)")
    ap.add_argument("--dry-run", action="store_true", help="write the prompt and print the settings; don't call the API")
    a = ap.parse_args()

    teardown_path, tutor_path = pathlib.Path(a.teardown).resolve(), pathlib.Path(a.tutor).resolve()
    cfg, tutor = json.loads(teardown_path.read_text()), json.loads(tutor_path.read_text())
    manifest_path = pathlib.Path(a.model or teardown_path.parent / "build") / "model.json"
    if manifest_path.exists():  # part -> nodes, so pieces can say which part they belong to
        mparts = json.loads(manifest_path.read_text()).get("parts", {})
        for p in cfg["parts"]:
            p.setdefault("nodes", mparts.get(p["id"], {}).get("nodes", []))

    prompt = build_prompt(cfg, tutor)
    prompt_path = tutor_path.parent / "tutor-prompt.md"
    prompt_path.write_text(prompt)
    print(f"prompt: {prompt_path} ({len(prompt.split())} words)")

    agent = tutor.setdefault("agent", {})
    names = [p["id"] for p in cfg["parts"]] + [pc["id"] for pc in tutor.get("pieces", [])]
    tools = {t["name"]: tool_config(t, names) for t in TOOLS}
    conversation_config = {
        "agent": {
            "first_message": agent.get("firstMessage", ""),
            "language": agent.get("language", "en"),
            "prompt": {"prompt": prompt, "llm": agent.get("llm") or "claude-sonnet-5-5",
                       "temperature": agent.get("temperature", 0.4),
                       # Thinking before each reply makes the tutor slow to answer; "none" for a quick voice.
                       **({"reasoning_effort": agent["reasoningEffort"]} if agent.get("reasoningEffort") else {})},
        },
        # Delivery: tutor.json agent.tts (stability, speed, similarity_boost); high stability keeps the voice even.
        "tts": {"model_id": agent.get("ttsModel") or "eleven_v4_turbo", **agent.get("tts", {})},
        # The learner may take a while to find a part on the model; don't jump in after a few seconds of quiet.
        "turn": {"turn_timeout": agent.get("turnTimeout", 15)},
        "conversation": {"max_duration_seconds": int(agent.get("maxMinutes", 10) * 60), "client_events": CLIENT_EVENTS},
    }
    platform_settings = {
        "auth": {"enable_auth": False, "allowlist": [{"hostname": h} for h in agent.get("allowHosts", [])][:10]},
        # "Type instead" starts a text-only conversation, which the page asks for as an override.
        "overrides": {"conversation_config_override": {"conversation": {"text_only": True}}},
    }
    if a.dry_run:
        shown = json.loads(json.dumps(conversation_config))
        shown["agent"]["prompt"]["prompt"] = f"<{prompt_path.name}>"
        print(json.dumps({"name": agent.get("name"), "conversation_config": shown, "platform_settings": platform_settings,
                          "tools": list(tools.values())}, indent=2))
        return

    key = api_key(tutor_path.parent)
    save = lambda: tutor_path.write_text(json.dumps(tutor, indent=2) + "\n")  # after each step, so a rerun resumes
    if not agent.get("voiceId"):
        agent["voiceId"] = find_voice(key, agent.get("voice", "Quentin"))
        save()
    conversation_config["tts"]["voice_id"] = agent["voiceId"]

    tool_ids = agent.setdefault("toolIds", {})
    adopt = existing_tools(key) if not tutor.get("agentId") and len(tool_ids) < len(tools) else {}
    for name, config in tools.items():
        if not tool_ids.get(name) and adopt.get(name):
            tool_ids[name] = adopt[name][0]["id"]
            print(f"tool {name}: reusing {tool_ids[name]}")
        if tool_ids.get(name):
            call("PATCH", f"/v1/convai/tools/{tool_ids[name]}", key, {"tool_config": config})
        else:
            tool_ids[name] = call("POST", "/v1/convai/tools", key, {"tool_config": config})["id"]
        save()
    conversation_config["agent"]["prompt"]["tool_ids"] = [tool_ids[n] for n in tools]

    body = {"name": agent.get("name") or f"Tutor: {cfg['title']}", "conversation_config": conversation_config,
            "platform_settings": platform_settings}
    if tutor.get("agentId"):
        call("PATCH", f"/v1/convai/agents/{tutor['agentId']}", key, body)
        print(f"updated agent {tutor['agentId']}")
    else:
        tutor["agentId"] = call("POST", "/v1/convai/agents/create", key, body)["agent_id"]
        print(f"created agent {tutor['agentId']}")
    save()
    print(f"saved the agent ID, voice and tool IDs in {tutor_path}; rebuild the HTML with --tutor to use them")


if __name__ == "__main__":
    main()
