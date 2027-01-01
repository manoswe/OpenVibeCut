---
name: clipper
description: Turn a long video link (podcast, interview, talk, stream) into short vertical clips. Reads the captions and replay curve instead of downloading the video, you choose the moments, and only those seconds are fetched. Use when given a long-form URL to cut into Shorts, Reels or TikToks.
---

# Clipper

Long video in, finished shorts out, in minutes. The speed comes from not doing the slow things other tools do: no full download, no full transcription, no render per candidate.

| Other tools | This skill |
| --- | --- |
| Download the whole video | Read the page's captions and replay curve (a few KB) |
| Transcribe all the audio | Use the published captions; hear audio only when there are none |
| A hidden score picks the clips | **You** read and choose; an open score, with its evidence, ranks your choices |
| Download, then cut | Cut only the chosen seconds straight from the stream |
| Transcribe again to caption | Recognise the 60 s clip only, for exact word times |

## Steps

0. **Where the person is.** A job from the home page comes with a `CLIP.md`: the person is on the home page, not in an editor, so never tell them to open one, and speak and ask only with `say` on the long video's folder; they see it there, with your questions as buttons. Asked from inside one video's chat instead (no `CLIP.md`), work in a new folder next to that video, ask and report with `say` on that video, and leave out `--into` and `--prefix`.
1. **Ask once, all optional.** Offer these in one message and accept "you decide" for any: how many clips, how long each (a range, e.g. 30 to 60 s), who watches or where it is posted, and any topic to focus on or avoid. Unanswered means: no fixed count, 25 to 75 s, whatever is best. Do not ask more.
2. **Scan.** From the home page the app has usually read the video already while the person chose the look; `scan` then returns at once. `openvibecut clip <work> scan <url> [--clips N] [--min S] [--max S]` writes `transcript.md` (a time on every sentence, replay heat per minute, chapters), `candidates.md` and `source.json`. `candidates.md` ends with a **Fit** section: how many non-overlapping stretches of the wanted length exist. No captions? `openvibecut clip <work> listen` (audio only, slower).
3. **Read all of `transcript.md`.** Never choose from the candidates table alone: it only measures where viewers replay and how dense the speech is.
4. **Choose.** A clip is one complete thought a stranger understands cold:
   - It opens on the strongest line, or a start you can move to it (a question, a claim, a surprise). Never "so", "um", a greeting or a setup that needs the previous minute.
   - It ends when the point lands, with the payoff, not mid-sentence and not on a trailing remark.
   - 25 to 60 s is the sweet spot; up to 90 s only if every second earns it.
   - Start and end on sentence edges. Never splice words to change what was said.
   - Prefer high replay heat, but a flat stretch with a great self-contained story beats a hot stretch that needs context.
   - Different clips cover different ideas. No two from the same minute.
5. **Tell the person how the video matches what they asked, before fetching.** After reading it all, say plainly: what the video is about, how many *good* clips you found (not how many fit), how that compares with their count and length, and what you suggest if it differs. Examples: "You asked for 8; this 12-minute interview has 5 strong moments, the other three are filler. I suggest 5." or "Your 30 s limit cuts the best story in half; allow 50 s?". Never pad to reach a number, and never stretch or squeeze a moment to fit a length. If it is more than they asked, offer the extras.
6. **Score, then show the picks.** Grade your draft and run `openvibecut clip <work> score` as `virality.md` next to this file says: it shows which moments are weak and why, so you can fix or drop them before the person sees them. Then, from the home page: write them to `picks.txt` in the long video's folder (one per line: `01 12:30-13:20 | opening words | why | hook line`; the hook line is the strongest line said in the moment, copied from the transcript, never written: read `hooks.md` next to this file before choosing starts and hooks); the page lists them as cards. Then ask with `say <folder> "ask: Make these N clips? | Yes, make them | Change something"` and wait for the answer. This is the only checkpoint. Do not write `picks.txt` before you have decided, and rewrite it if the person asks for changes. The person can also drop moments, choose another hook line and move starts and ends on the cards themselves: a yes then says so, and `picks.txt` already holds their version. Fetch it as it is.
7. **Fetch.** `openvibecut clip <work> fetch --spans "01 12:30-13:20 | opening words | why | hook line\n..."` (one pick per line, or `@file`). Each pick becomes its own 9:16 video, several at once; a few seconds either side are fetched so the cut can land on word edges, then trimmed away. Ids must be unique and picks must not overlap: fetch refuses the list otherwise. When some clips fail, fetch names them and why; run the same command again and only the failed ones are retried (a refused or expired link is read again automatically). When a job came from the home page, its `CLIP.md` gives the exact command: add `--into <videos folder> --prefix <folder name>` so the clips appear inside that long video's folder on the home page.
8. **Edit each clip.** `fetch` makes a first cut in the person's style (word edges, framing, captions, the hook line playing first if they wanted one). The edit is still yours, one clip at a time: do what the clip's `production/EDIT.md` says, with the section below. It never asks the person anything.
9. **Report** each clip: file, length, opening line, why it was picked.

## Editing a clip

Clipping finds the moment. The edit makes it a short worth finishing. The whole edit is one file, `production/edit.json`, tied to spoken words: `clip <clip> words` prints what you write it from, `clip <clip> edit` lays it. It is laid again when the person changes the style, so nothing you decide is lost.

- **Hook.** The strongest spoken line plays first with its words large, then a break, then the clip from its beginning. No written headline, ever. Put `*stars*` around the one or two words that carry it; those are set large, the rest stays small. The same goes for highlights.
- **Taste first.** Read the taste skill (`skills/taste/SKILL.md`), section 2 of the talking-head B-roll skill (`skills/motion/talking-head-b-roll/SKILL.md`) and the guide of the clip's style before the first clip. One strong moment beats five busy ones.
- **Go through the sentences one by one** and ask what a viewer without sound, or without the background, would miss. Then choose the least that gives it to them:

| The sentence | What it gets |
| --- | --- |
| Carries the story | Only the speaker |
| Has a figure, a name, a word it turns on | `marks`: those words lit in the captions |
| Is the point of the clip | `highlights`: the line set large, once or twice a clip |
| One figure everything rests on | `clip-number` |
| Figures of one kind side by side | `clip-compare` |
| Something rose, fell or stood still | `clip-trend` |
| Reasons, steps, a list | `clip-steps` |
| A term viewers may not know, explained | `clip-term` |
| A thing, place or person that can be seen | A real picture: `broll` over the speaker, or `clip-picture` beside them |
| Points at a chart or a screen in the recording | `frames`: aim at it |

- **The speaker stays.** Graphics sit beside them, never over the face. After two graphics, give the viewer the face again. `"full": "yes"` gives a graphic the whole frame: once or twice a clip, for the figure everything rests on.
- **Depth.** Any "/" effect can stand in `graphics`. One word or number behind the speaker's head (`behind-text`, `big-number`), inside a single shot, once a clip, looks better than another card. Cut-outs are slow to prepare, so choose the moment well.
- **Real pictures first.** The picture shows the very thing the line means: homes in Mumbai, not "a city". Use what is in the library; without one, a graphic made from their words, and tell the person exactly which picture would be better and for which line.
- **Said only.** Every figure in a graphic is said in this clip. If the speaker's own chart says otherwise, trust the words and mention it in your report.
- **Look.** Check a still of every graphic, highlight and picture before you report.

## Rules

- Never claim a clip says something it does not. Keep questions with their answers.
- Platform captions are auto-generated: names and numbers can be wrong. The `cut` step recognises the clip again; check names against it.
- Clip only what the person may use. Their own videos, or content they have rights to.
- If there is no replay curve (small channels), say so; choose by the words alone.
- Speed: one `scan` per video, one `fetch` for all clips. Launching the downloader can itself take 20 to 40 s on some computers; the tool launches it once and cuts clips straight from the stream.
