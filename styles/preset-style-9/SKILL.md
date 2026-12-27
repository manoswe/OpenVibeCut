---
name: field-notes
description: The built-in "Field Notes" editing style for vertical talking-head video. The take is split into layers with real depth, a virtual camera moves through them, and huge wide type, objects and measuring marks pass behind and around the speaker. Holds the method, a scene kit and a hook for graphics drawn for one video. Read when a video is to be edited in Field Notes.
---

# Field Notes

The speaker stays in the middle of the picture for the whole video, and the lesson is built **around their body**. Their
room is one layer, they are another, and the camera moves between the two. A word stands behind their head. The thing they
name swings round from behind their shoulder and stops in front of their chest. When they talk about time, a dial lights
up around their face.

If a graphic would look the same with the speaker removed, it belongs to another style.

Read with it: `skills/pro-editor/SKILL.md` (cutting, framing) and the taste skill's `references/motion.md`.

## The order of work

The slow steps are the cut-out (about 25 s for each second of video) and the final export. Decide the cut before the first,
and look at stills instead of rendering.

1. Understand (section 1). 2. `setup.mjs` once. 3. `beats.md`, then ask the person. 4. `field.js` and `captions.txt`.
5. One sheet of stills, fix, look again only at what changed.

**Where this guide and the job file differ, this guide wins** on three points: one word per idea may stand behind the speaker as
a `word`, `wall` or `window` and is then left out of the captions; a video in this style is built in `field.js`, not in
`cut.html` and `motion.html`; and moves come from the kit's camera, not from the `effects` and `focus` commands.

## 1. Understand the video, then plan

1. `brain <project> build`. Read every sentence next to its still. Write down, in `production/beats.md`: who is talking to whom,
   the one line that matters most, retakes and slips to drop, and what is **really in the frame** (props, desk, microphone, hands).
2. Choose the parts to keep, in seconds of the source, on word edges. This is the cut: pauses, fillers and retakes go.
3. Run setup (section 2). It prints every word on the clock of the cut. Take all times from there and never estimate one.
4. In `beats.md`, one row per line:

| Time | Said | What the line does | Camera | Around the speaker | Needs from the person | Light |
|---|---|---|---|---|---|---|

5. Choose from what the line does:

| The line… | Shot |
|---|---|
| asks, or names the subject | `wall`: the word fills the room behind them |
| turns on one short word (3 to 7 letters) | `word`: that word, huge, behind the head |
| names things that can be held | `orbit`: the real things travel round them |
| is about a place, a size, a limit | `window`: the room closes to a measured frame and the head breaks out of it |
| is about time, a count, a deadline | `dial`: marks light up round the face |
| explains how something works | draw it for this video (section 5) |
| is personal, or connects two points | the face alone, close, with captions |

6. Read down the column. Fix it when the same thing is used twice for different ideas, when two neighbours have the same
   camera size, or when more than 4 s pass with nothing around the speaker. Two or three quiet close-ups are needed too:
   they are what makes the large moments large.
7. Name what you need ("a photo of the jars you use, on a plain background") and ask before building. If they have nothing,
   use words, the dial and the window, which need no pictures. Never put a stand-in product in their video without saying so.

## 2. Make the layers

```bash
node <this folder>/setup.mjs <project> --source assets/talk.mp4 --spans "11.76-17.40, 18.02-27.46" --page
```

This cuts the take, cuts out the speaker, paints the room without them, writes `index.html` and `field.js`, and prints the words
with their times, the `head` line for `field.js` and the best height for a word. It warns when the footage does not suit the
style: a moving camera, no room above the head, or a face that fills the frame. Tell the person, and follow what the warning says.

Then open `production/layers.jpg`. Usually the desk and the microphone are missing, because they are not a person. Read their
outline off a still of the take (1080x1920) and run it again. The cut-out is not repeated:

```bash
node <this folder>/setup.mjs <project> --keep "0,1690 1080,1690 1080,1920 0,1920 / 660,880 740,870 1040,1200 950,1300" --fill down
```

`--fill down` suits slats, panels and curtains; leave it out for other rooms. `--focus 0.3` follows a speaker who stands to
one side of a landscape picture. Fix holes in the hair, a missing hand or a ghost on the room before you build on them.

## 3. Build

Everything is in `field.js`:

```js
const tl = gsap.timeline({ paused: true });
FIELD.build(document.getElementById('field'), tl, {
  duration: 15.7, accent: '#ff5a24',
  head: [555, 620, 300],           // middle of the face, and half the height of the head
  camera: [
    { t: 0, zoom: 1.3, x: 555, y: 720, yaw: -3 },
    { t: 1.9, zoom: 1.5, yaw: 2, by: 'push' },
    { t: 2.0, zoom: 1.02, y: 940, yaw: 5, by: 'whip' },
  ],
  light: [{ t: 0, room: 0.85, blur: 3 }, { t: 2.0, room: 0.2, blur: 8, colour: 0.6 }],
  things: [{ use: 'word', text: 'COSTS', from: 2.0, to: 4.4, y: 285, wdth: 76 }],
});
window.__timelines.main = tl;
```

| Thing | For | Settings |
|---|---|---|
| `word` | the word the line turns on | `text, y, width, wdth` (62 condensed to 125 wide), `colour: 'accent'` |
| `wall` | the subject or the question | `text, lit` (which row is lit: the one above the head), `rows, y, gap` |
| `orbit` | things that are named | `y, r, items: [{ image or svg, size, at, angle, lift }]`. Angle 90 is in front, 270 behind |
| `window` | a place, a size, a limit | `word, across, down, top, bottom`, with the camera at a zoom of about 0.8 |
| `dial` | time, a count | `fill: [start, end], r` |
| `piece` | a graphic for this video | `html, x, y, z, move(t, node, k)`, `behind: true` |

Every time is the moment the word is said.

**Set the size of a word by its length.** The head covers the middle letter or two. Keep `y` high enough that every
letter can still be told apart, and use words of 3 to 7 letters. For a longer one use `wall`.

## 4. Camera and light

- `push`: the slow move that runs through every shot. It fills the time up to its own `t`. Turn the other way each time.
- `whip`: 0.4 s, smeared, on the word where the idea changes. This is the main cut of the style.
- `cut`: a hard cut to a close-up, for a line said to the viewer. Change the zoom by at least 0.4.
- `yaw` of 3 to 7 degrees shows the depth between the speaker and what is behind them. `roll` stays under 2.
- Three sizes: wide (1.0 to 1.1) when something stands around them, middle (1.3), close (1.5 to 1.75) for the face.
- `light` takes the room down when a word stands in it (`room` 0.2) and brings it back up behind dark objects. The speaker
  keeps their own light all the time.
- Upscaled or 720p footage goes soft above 1.6.

## 5. Draw what nothing here can say

Ask what physically happens in the sentence, and animate that. A processing fee is a slice cut off a payment. A queue gets
shorter. A price splits in two. Use `piece`, give it real material (paper, card, metal, wood) with light and a shadow, and
let it move in depth. One such piece per video is the moment people remember.

Use the speaker's own product and tool photos, cut out, before anything drawn. Never invent prices, results, quotes, logos
or an interface. No icons in circles, no badges, no floating labels, no emoji.

## 6. Captions

`field-wide`, three parts `small | KEY | small`: quiet close-set words, and the one word that matters very wide and heavy. Write
`production/captions.txt`, one caption per line, with every word that is said, in order:

```
think about what it | actually |
- costs
you to | perform it. |
your time. {colour=#ff5a24 size=150 top=1270 keep=true}
```

`node <this folder>/captions.mjs <project>` times each word from what was heard, and prints any that do not match. A line that starts
with `-` stands behind the speaker and is not captioned. The captions stay editable in the Captions panel afterwards.

- On the chest (`top` near 1330). Lower it when a `piece` needs that place. Never on the face.
- A word that stands behind the speaker is not written in the caption as well.
- The accent colours one key word in the whole video: the payoff. Everything else is warm white.

## 7. Sound

Voice first. A whoosh that starts 0.15 s before each whip, a low hit where a word lands behind them, a click when something
is cut or measured. All at 0.2 to 0.35. Hard cuts and captions are silent.

## 8. Look before you deliver

`stills <project> --at <the middle of every shot, and 0.3 s after every whip>`: nine to twelve on one sheet. Check each one: the word behind can be read, the
edge of the hair is clean, objects clear the face, the caption is on nothing busy, the arms never end inside the picture,
and with the sound off you can tell what the line is about.

The usual faults, and what fixes them:

| You see | Do |
|---|---|
| the head hides the word | raise `y`, or a longer word in a `wall` with its lit row at the top |
| an object cut off by the frame | move its `angle` towards 90, lower `r`, or lower `spin` |
| a caption on top of an object | `top=1450` for that caption, or raise the object with `lift` |
| a bright gap between the arms and the desk | extend `--keep` and run setup again |
| a hard edge where an arm ends | the zoom is under 1.0 outside a `window` |
| everything looks equally loud | take away the weakest thing, and hold on the face |
