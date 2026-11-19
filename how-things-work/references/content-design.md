# Content design

How to turn a device into something a learner can understand by taking it apart. Good content is what separates a teardown lesson from a 3D toy.

## Start from one sentence

Write the single idea the learner should leave with before choosing parts:

- Keyboard switch: "Pressing the key moves a stem that lets two metal contacts touch at 2 mm, and a spring pushes it back."
- Hard drive: "A spinning platter passes under a head on a swinging arm that reads magnetic patterns."
- Bike pump: "Pulling the handle opens a valve to fill the cylinder; pushing closes it and forces air into the tyre."

Every part, video scene and quiz question should serve that sentence. If a part doesn't, merge it into another part or leave it out.

## Choosing parts (5–12)

- **Group by function, not by physical piece.** Four screws, two clips and a gasket can be one part ("Fasteners & Seal"). The CPU example on Branch's site lists 20 parts; that is past what a learner holds in mind.
- **Every part must be clickable and findable.** If it is tiny or hidden, either give it `view` / `pickBox` options (see engine.md) or fold it into a neighbour.
- **Order the list outside-in or in assembly order.** The list order is the reading order and usually the order the video meets the parts.
- **Name parts the way an expert would say them out loud**, with plain words: "Leaf Contacts", "Spring", "Circuit Board". Put jargon in the description, not the name.

## Description formula

1–3 sentences, under ~300 characters (the build warns above 320):

1. **What it is** in plain words.
2. **What it does** in the mechanism (the verb matters most).
3. **One concrete number** where one exists: a size, force, speed, count, temperature.

> "A steel coil spring that resists your press and pushes the stem back up when you let go. Its stiffness sets how heavy the key feels: about 45 grams of force for a light linear switch."

The `stat` tag repeats the memorable number in 1–3 words ("45 gf", "4 mm travel", "Gold-plated"). Keep it short: it renders as a small tag under the description.

The device `overview` follows the same idea for the whole thing: what it is, how big, and the key event of the mechanism, in 2–3 sentences.

## Colors

Each part gets a distinct hex color (`#RRGGBB`). It drives the list dot, the highlight glow, the halo, the details card dot, and in the video the callout labels, chapter dots and colored part names in the captions, so a part reads as the same color everywhere. The build warns on duplicates.

- Prefer saturated mid-tones that read on both white and dark: `#F59E0B` amber, `#38BDF8` sky, `#EF4444` red, `#A78BFA` violet, `#EAB308` yellow, `#22C55E` green, `#94A3B8` slate, `#FB7185` rose, `#2DD4BF` teal, `#F97316` orange.
- Where a part has a natural color (green PCB, gold contacts), lean the UI color toward it so the dot and the model agree.

The model's own materials (in model.py) should look like the real thing; the part color is the UI's color-code for it, never paint on the model. Don't recolor parts to match their UI color.

## Functional animations (actions)

The explode slider shows *what's inside*; an action shows *how it works*. Give every device at least one, named as an instruction ("Press the key", "Spin the platter", "Pull the trigger").

- Animate the mechanism's key motion with 2–4 tracks (translate the moving parts, scale a spring, rotate a lever or contact).
- Add **events** at the moments that matter, worded as what is happening and why: "2.0 mm: the contacts touch and the keypress is sent".
- Add a **readout** when there is a meaningful quantity (travel in mm, angle in degrees, RPM).
- Durations of 2–3 s feel right: slow enough to watch, short enough to replay. (The video slows the same action down to match the narration; you don't need a separate slow version.)
- Give press-type actions a `gauge` (travel with the actuation mark, and force) when the numbers are part of the story.

## The video (6–9 scenes)

The video replaces a guided tour: context → one scene per key part in the order the mechanism acts → all together → real speed → your turn. Its rules are strict because they came from review: **whatever the narration names is highlighted at that word, and whatever it says moves, moves.** Plan the script and the parts together; a piece the narration names (a leg, a socket, a latch) has to be its own object in the model. Read `references/video.md` before writing any narration.

## Quiz questions (3–5)

Each question is answered by clicking one part on the model (the parts list is hidden during the Quiz). In teardown.json they are `checks`. Write questions about **function, not names**, so they test understanding:

- Good: "Which part pushes the key back up after you let go?"
- Weak: "Click the spring."

Rules:
- Each `answer` is a part id. Prefer different answers across questions.
- Give every question a `hint` that points at appearance or location ("It's made of coiled steel", "Look for the gold metal pieces"). The hint appears after the second wrong click; the third wrong click reveals the answer.
- `checkExplode` (default 0.6) sets how far apart the model is during the quiz: far enough that every answer is visible and clickable, close enough to still read as one device.
- Avoid questions whose answer is hidden behind other parts at `checkExplode`; if unavoidable, give that part a `view` direction (engine.md).
