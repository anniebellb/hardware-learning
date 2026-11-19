# The voice tutor (prototype)

A `--tutor` build turns the Quiz tab into a conversation: a voice agent asks the quiz questions out loud, the learner answers by clicking a part or by speaking, and the learner can interrupt with questions at any time. While it talks, the agent drives the 3D model through the page's client tools, so it highlights, labels, takes apart, cuts open and presses whatever it's talking about.

```
tutor.json ──────────────┐
teardown.json ───────────┼─► scripts/tutor_agent.py ──► ElevenLabs agent (prompt, voice, LLM, tools) ─► agentId → tutor.json
assets/tutor-prompt.md ──┘
teardown.json + tutor.json ─► scripts/build_html.py --tutor ──► devices/<device>/<device>-tutor.html
```

- **The agent** lives on ElevenLabs Agents (speech in and out, turn-taking, interruptions, the LLM). Its system prompt is generated from teardown.json (overview, parts, the press, quiz answers and hints, the video's script) plus `tutor.json` `agent.notes`, using `assets/tutor-prompt.md`. Change how the tutor behaves there and re-run `tutor_agent.py`; the page doesn't need rebuilding.
- **The page** connects with the agent's ID (a public agent; no key in the HTML) through the `@elevenlabs/client` SDK loaded from jsDelivr, and answers the agent's tool calls. The tools reuse the video's cue machinery (`applyCue`): focus and callouts, explode, cutaway, camera, the press action and the gauge.
- The plain build (no `--tutor`) is unchanged: Video, Explore and the click-the-part Quiz.

## tutor.json

| Field | What it does |
|---|---|
| `agentId` | Written by `tutor_agent.py`. Empty means the Start button explains the tutor isn't set up. |
| `name` | The tutor's name (Doug): in its instructions, the panel title, the box with its words and the type box. |
| `tab`, `intro` | Tab label (kept as "Quiz" so the video's narration still matches) and the panel's intro line. |
| `action`, `slow` | The action `press_key` runs (default: the first action) and how much slower its "slow" press is (1.5). |
| `inside` | Parts that sit inside a housing; showing them on the assembled model cuts the housing open automatically. |
| `pieces` | Named sub-pieces the agent can point at (`id`, `node`, `label`, `aliases`, `view`, `cut`, `frame`), like the stem's leg. `frame` lists names to keep in the shot with it (the leg with the contacts). |
| `minFrame` | The smallest share of the whole build the camera frames (0.3), so a small piece is shown in its surroundings. |
| `agent` | `name`, `voice` (searched by name) or `voiceId`, `llm` (claude-haiku-5-5: about 1.5 s quicker to answer than Sonnet 5.5, with the same quality here), `reasoningEffort` ("none"), `ttsModel`, `tts` (stability 0.8 and speed 0.94 keep the voice calm and even), `firstMessage`, `maxMinutes`, `allowHosts`, `notes` (extra facts for the prompt). |

## Client tools (engine.js `tutorTools`)

`show_parts(parts, view?, explode?, cutaway?)`, `pull_out(parts, amount?)` (one part out on its own; parts stacked further out the same way lift with it), `take_apart(amount)`, `press_key(speed?, times?, stop_at?)` (`stop_at` mm holds the press part-way; the next press carries on), `write_note(text, part?)` (handwritten, under a part's label or on the stage), `draw_arrow(part, direction? | to?, label?, moving?)`, `show_graph(show?)` (force against travel, from the action's gauge data, with a dot that follows the key), `show_card(question, options, answer?, kind?)` (check, predict or true/false; a tap is sent to the agent), `start_challenge(kind)` (`press`: a slider to press the key and Done; `assemble`: click the parts back in `tutor.json` `assembly` order, seen from `assemblyView`), `show_keyboard()` (the video's keyboard of switches), `reset_view()`, `ask_learner_to_find(question_number, question)`, `record_answer(question_number, correct)`. Every tool but `record_answer` takes `at`: words from the reply the move is timed to. Names are matched loosely (part ids and names, piece ids, labels and aliases, the video's caption terms; case, "the" and plurals ignored). An unknown name returns the list of valid ones.

The page also talks to the agent: a click while a question is open is sent as the learner's message ("I clicked the Stem."); any other click is sent as background context so "what's this one?" works.

## Setup

1. Put an ElevenLabs API key in a `.env` file in the project folder: `ELEVENLABS_API_KEY=...` (key permissions: ElevenLabs Agents write, Voices read).
2. `python3 how-things-work/scripts/tutor_agent.py devices/<device>/teardown.json devices/<device>/tutor.json`
3. `python3 how-things-work/scripts/build_html.py devices/<device>/teardown.json --model devices/<device>/build --narration devices/<device>/narration --tutor devices/<device>/tutor.json`

## Testing

Serve over http and open the `-tutor.html`. `teardown.tutor.tools.show_parts({ parts: 'spring' })` and the other tools can be called from the console without a conversation. Microphone access needs a secure page (https or localhost).

## Behaviour worth knowing

- **Timing.** Voice runs on the WebSocket connection, which reports each chunk of audio as it starts playing with the time of every character in it (`onAudioAlignmentPlayback`). What the agent wrote says *what* will be heard and in what order; the audio says *when*. Each move finds its key word in the text (the part's name, a note's own words, "graph", "apart", "held"…, preferring its exact `at` words) and fires the moment that word is heard, or straight away if the agent sent it after the word had already played. A move never announced goes right after the move before it, in the order sent, or at the end of the reply; one carried over from a reply the agent cut short is dropped instead. Tidying up (hiding the graph, putting a part back) runs at once. Every part named is labelled and pulses as its first word is heard, except while a question is open. Typed chats have no audio and are paced at reading speed.
- **Questions open when they're heard.** Saying "Question two" (or "the second question") opens question 2 with the lesson's own wording; the agent has no tool for it (a move sent after the question's words arrived late, and the agent filled the gap by reading out "(waiting for the learner's answer)"). Only the next unanswered question or a later one opens. A question closes on a correct answer, or when the tutor reveals the answer on its own (not when the answer is one of many parts shown).
- **Sync log.** `teardown.tutor.state.sync` records every screen change: what it was, why it happened (`word`, `heard "question"`, `tidy`, `not announced…`, `leftover…`, `dropped…`), the words heard at that moment and when. In a full voice audit every word-timed change landed within −0.1 to +0.35 s of its word.
- **Pulses.** Whatever the tutor names (part names, piece labels and aliases, the video's caption terms) pulses in its colour as the word is spoken, coming forward even if it's ghosted; parts it shows or pulls out pulse too.
- **Trace.** `teardown.tutor.state.trace` lists the conversation's events with times (tool calls, runs, response parts, mode changes) for checking timing.
- **Questions stay readable.** While a question is open nothing is ghosted (highlights glow over solid parts), and when a reply ends with the question still open (a hint), the model opens back up with nothing highlighted for the next try. The answer shows in the panel only once the question is closed.
- **Labels follow the words.** Every part the tutor names is added to the highlighted, labelled set as the word is spoken (on top of its own `show_parts`), up to six; naming three or more on the closed switch opens it up. In the tutor, callout dots sit on a visible point of the piece's surface (the video keeps its box-centre anchors). `autoLabel: false` in tutor.json turns the automatic labels off.
- **Replies in pieces.** The agent often answers in several responses in one turn (words, then more moves and words). They share one reply and one timeline; a move that arrives after the text so far is complete is matched only against text that follows it.
- **Marks** (stage notes, arrows) clear when the tutor shows something else; a card clears once the reply that put it up is over; a challenge ends when it's done or the tutor moves the model.
- **The bar under the model**: before a conversation only the floating Start conversation button (and Type instead); the caption box and controls appear with the conversation. The switch starts assembled.
- The panel shows only the questions asked so far, each appearing as its number lights up (the open one highlighted, answered ones ✓/✗ with the answer); the conversation itself is only captioned on the stage.
- A question stays open after a wrong click (the learner tries again) and closes when the right part is clicked, `record_answer` says correct, or the tutor shows the answer.
- `tutor_agent.py` saves after every step (voice, each tool, the agent), so a run that fails half-way resumes without duplicates. It needs a key with ElevenAgents write and Voices read; a library voice is added to "My Voices" because agents can't use it otherwise.

## Open questions (prototype)

- Microphone access inside a Mindsmith custom code tile: depends on how Mindsmith embeds the tile; test it there.
- Cost: ElevenLabs Agents bills by conversation minute; `agent.maxMinutes` caps each conversation.
- The agent is public (anyone with its ID can talk to it). `tutor_agent.py` limits it to the hosts in `agent.allowHosts`.
