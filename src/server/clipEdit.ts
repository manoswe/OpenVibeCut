// The edit of one short clip, written by the agent as one file and laid on the clip by the app.
// Everything in it is tied to words that are said, never to seconds: the app finds the moment. So it can be laid again
// after another cut, another style or another hook, and still lands on the same words. The agent decides, the app applies.
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { FFPROBE } from './exec.ts';
import { readRoot, removeSound, parse, setAttributes, setStyle } from './composition.ts';
import { CLIP_STYLES, cleanSettings, clipStyle, coldEnd, keyed, pictureBox, resolve as resolveStyle, setLarge, setTop, topFor, type ClipStyle } from './clipStyles.ts';
import { dress, findLine } from './clipper.ts';
import * as effects from './effects.ts';
import { effect as effectOf, EFFECTS } from '../effects/catalogue.ts';
import { correct, dressSome, FILE as CAPTIONS, said as wordsOf, type Said } from './subtitles.ts';

export interface Insert { from: string; to?: string; why?: string; /** Said in the hook that opens the clip, not in the clip after it. */ hook?: boolean }
export interface ClipEdit {
  /** The parts of assets/clip.mp4 to keep, in order: "clip.mp4 5.1-20.4; clip.mp4 24-41". Left out, the approved moment. */
  spans?: string;
  /** The line that opens the clip, as spoken in it. */
  hook?: string;
  /** Words lit up in the running captions. */
  marks: string[];
  /** Whole lines set large while they are said. */
  highlights: string[];
  /** Graphics from the effects list. A second written as words ("US is 3.4") is when those words are said. */
  graphics: (Insert & { effect: string; content: Record<string, unknown> })[];
  /** Where the picture looks while something is said, in place of the framing found from the face: a wide shot, a screen, a chart in the recording.
   *  `at` is the point of the recording in the middle, 0 to 1; `zoom` 1 shows its whole width, about 3.2 fills a tall frame. */
  frames: (Insert & { at: [number, number]; zoom: number })[];
  /** Words heard wrong, and what was said. */
  fixes: { heard: string; said: string }[];
  /** A picture or a video over the speaker while the voice carries on. `start` is where in a video file it begins; `at` and `zoom` bring one part of it closer, as in frames. */
  broll: (Insert & { file: string; start?: number; at?: [number, number]; zoom?: number })[];
}
export const EDIT_FILE = 'production/edit.json';

const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export function cleanEdit(raw: unknown): ClipEdit {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const insert = (v: unknown, name: string, i: number) => {
    const x = (v ?? {}) as Record<string, unknown>, from = text(x.from);
    if (!from) throw new Error(`${name} ${i + 1}: "from" is missing: the words it starts on`);
    return { x, base: { from, ...(text(x.to) && { to: text(x.to) }), ...(text(x.why) && { why: text(x.why) }), ...(x.hook === true && { hook: true }) } };
  };
  return {
    ...(text(r.spans, 2000) && { spans: text(r.spans, 2000) }), ...(text(r.hook) && { hook: text(r.hook) }),
    marks: array(r.marks).map((v) => text(v)).filter(Boolean).slice(0, 40), highlights: array(r.highlights).map((v) => text(v)).filter(Boolean).slice(0, 8),
    fixes: array(r.fixes).slice(0, 40).flatMap((v) => { const x = (v ?? {}) as Record<string, unknown>; return text(x.heard) && text(x.said) ? [{ heard: text(x.heard), said: text(x.said) }] : []; }),
    frames: array(r.frames).slice(0, 20).map((v, i) => {
      const { x, base } = insert(v, 'frame', i), at = array(x.at).map(Number), zoom = Number(x.zoom);
      if (at.length !== 2 || !at.every((n) => n >= 0 && n <= 1) || !(zoom >= 1 && zoom <= 8)) throw new Error(`frame ${i + 1}: give "at": [x, y] from 0 to 1 and "zoom" from 1 (the whole width) to 8`);
      return { ...base, at: at as [number, number], zoom };
    }),
    graphics: array(r.graphics).slice(0, 12).map((v, i) => { const { x, base } = insert(v, 'graphic', i); return { ...base, effect: effectOf(text(x.effect)).id, content: (x.content && typeof x.content === 'object' ? x.content : {}) as Record<string, unknown> }; }),
    broll: array(r.broll).slice(0, 12).map((v, i) => {
      const { x, base } = insert(v, 'b-roll', i), file = text(x.file);
      if (!/^[\w.\- ]+\.(mp4|mov|webm|m4v|png|jpe?g|webp)$/i.test(basename(file)) || file.includes('..')) throw new Error(`b-roll ${i + 1}: "file" is a picture or video in assets/ or in the B-roll library`);
      return { ...base, file, ...(Number(x.start) > 0 && { start: Number(x.start) }), ...(array(x.at).length === 2 && array(x.at).every((n) => Number(n) >= 0 && Number(n) <= 1) && { at: array(x.at).map(Number) as [number, number], zoom: Math.min(8, Math.max(1, Number(x.zoom) || 1)) }) };
    }),
  };
}

async function shapeOf(file: string) {
  const out = await new Promise<string>((ok) => execFile(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], (e, text) => ok(e ? '' : String(text))));
  const [w, h] = out.trim().split(',').map(Number);
  return w > 0 && h > 0 ? w / h : 16 / 9;
}
/** One shot's footage sized and placed by hand inside the picture's box. */
export function aim(tag: string, [x, y]: [number, number], zoom: number, box: { left: number; top: number; width: number; height: number }, shape: number) {
  const width = box.width * zoom, height = width / shape;
  const left = Math.min(0, Math.max(box.width - width, box.width / 2 - x * width));
  // A picture lower than its box sits a little above the middle, clear of the captions.
  const top = height < box.height ? Math.max(0, box.height * 0.42 - height / 2) : Math.min(0, Math.max(box.height - height, box.height * 0.45 - y * height));
  return tag.replace(/ data-aim="[^"]*"/, '').replace(/ class=/, ` data-aim="${x} ${y} ${zoom}" class=`)
    .replace(/left:[^;]*;top:[^;]*;width:[^;]*;height:[^;]*/, `left:${Math.round(box.left + left)}px;top:${Math.round(box.top + top)}px;width:${Math.round(width)}px;height:${Math.round(height)}px`)
    .replace(/;?object-position:[^;"]*/, '').replace(/;scale:[\d.]+/, '');
}

export interface Applied { problem: string; done: string[]; missed: string[] }

/** Cuts and dresses the clip in its style, then lays the agent's edit over it. What could not be placed is reported, never guessed. */
export async function applyEdit(project: string, home: string, given?: ClipStyle): Promise<Applied> {
  const root = resolve(project), done: string[] = [], missed: string[] = [];
  const edit = cleanEdit(await readFile(join(root, EDIT_FILE), 'utf8').then(JSON.parse, () => ({})));
  const saved = await readFile(join(root, 'production/clipstyle.json'), 'utf8').then(JSON.parse, () => ({})) as { id?: string; settings?: unknown };
  const style = given ?? (saved.settings ? resolveStyle(cleanSettings(saved.settings)) : clipStyle(saved.id) ?? CLIP_STYLES[0]);
  const clipFile = join(root, 'production/clip.json'), clip = JSON.parse(await readFile(clipFile, 'utf8')) as Record<string, unknown>;
  if (edit.hook) clip.headline = edit.hook;
  if (edit.spans) clip.spans = edit.spans; else delete clip.spans;
  if (edit.fixes.length) clip.fixes = edit.fixes; else delete clip.fixes;
  await writeFile(clipFile, JSON.stringify(clip));

  // From a clean cut, so laying the same edit twice gives the same video.
  const cutBefore = await readFile(join(root, 'compositions/cut.html'), 'utf8').catch(() => '');
  for (const f of ['compositions/captions.html', effects.EFFECTS_FILE, 'compositions/cut.html']) await rm(join(root, f), { force: true });
  let index = await readFile(join(root, 'index.html'), 'utf8');
  for (const s of readRoot(index).sounds) if (s.id.startsWith('sfx-')) index = removeSound(index, s.id);
  await writeFile(join(root, 'index.html'), index);
  const problem = await dress(root, String(clip.hook ?? ''), home, undefined, style);
  if (!existsSync(join(root, 'compositions/cut.html'))) {
    if (cutBefore) await writeFile(join(root, 'compositions/cut.html'), cutBefore);
    return { problem: problem || 'the clip could not be cut', done, missed };
  }

  const cutFile = join(root, 'compositions/cut.html'), cold = coldEnd(await readFile(cutFile, 'utf8')), words = await wordsOf(root), right = await wordsOf(root, edit.fixes);
  const size = readRoot(await readFile(join(root, 'index.html'), 'utf8'));
  if (style.hook && clip.headline) (cold ? done : missed).push(cold ? `hook: first ${cold.toFixed(1)} s` : `hook "${clip.headline}": it already opens the clip, is longer than 8 s, or is not said in it; the opening sentence is the hook`);
  const takeShape = await shapeOf(join(root, 'assets/clip.mp4')), aimed: string[] = [];
  // The hook repeats a line of the clip: everything else belongs to the clip proper.
  const at = (line: string, after = cold) => findLine(words, line, after);
  const window = (i: Insert, what: string) => {
    const a = at(i.from, i.hook ? 0 : cold), b = a && i.to ? at(i.to, a.start) : a;
    if (!a || !b) { missed.push(`${what}: "${!a ? i.from : i.to}" is not said${a ? ' after its start' : ''}`); return null; }
    return { start: Math.max(i.hook ? 0 : cold, a.start - (a.start < 0.3 ? a.start : 0.12)), end: Math.min(i.hook && cold ? cold : size.duration, b.end + 0.25), named: !!i.to };
  };

  // 0. Where the picture looks. Whole shots take a framing: the one most of the words fall in.
  const box = pictureBox(size, style.treatment);
  if (edit.frames.length) {
    let cut = await readFile(cutFile, 'utf8');
    for (const f of edit.frames) {
      const when = window(f, 'frame');
      if (!when) continue;
      let n = 0;
      cut = cut.replace(/<video id="(cut-s\d+)-footage"[^>]*>/g, (tag, shot: string) => {
        const start = Number(/data-start="([\d.]+)"/.exec(tag)?.[1]), long = Number(/data-duration="([\d.]+)"/.exec(tag)?.[1]);
        if (Math.min(start + long, when.end) - Math.max(start, when.start) < Math.min(long, when.end - when.start) * 0.5) return tag;
        n++; aimed.push(shot);
        return aim(tag, f.at, f.zoom, box, takeShape);
      });
      if (n) done.push(`${n} shot${n === 1 ? '' : 's'} aimed from ${when.start.toFixed(1)} s`); else missed.push(`frame "${f.from}": no shot there`);
    }
    // What was framed by hand holds still: a push would move it off what it shows.
    for (const shot of aimed) cut = cut.replace(new RegExp(`(<div id="${shot}" [^>]*?data-move=")[^"]*`), '$1static').replace(new RegExp(`(<div id="${shot}-slot"[^>]*style=")`), '$1background:#000;');
    await writeFile(cutFile, cut);
  }

  // 1. Words heard wrong put right, words lit up, and whole lines set large.
  const taken: { start: number; end: number; name: string }[] = [];
  let made = await readFile(join(root, CAPTIONS), 'utf8').catch(() => '');
  if (made) {
    for (const f of edit.fixes) { const n = correct(await wordsOf(root), f.heard, f.said); (n ? done : missed).push(n ? `"${f.heard}" now reads "${f.said}"` : `fix: "${f.heard}" was not heard`); }
    for (const line of edit.highlights) {
      const found = at(line), set = found && setLarge(made, size, style, found.start - 0.05, found.end + 0.3, right, line);
      if (!found || !set?.ids.length) { missed.push(`highlight: "${line}" is not said`); continue; }
      made = set.made; taken.push({ ...found, name: `highlight "${line}"` });
      done.push(`highlight at ${found.start.toFixed(1)} s`);
    }
    for (const line of edit.marks) {
      const found = at(line), lit = found && mark(made, size, line, found, style);
      if (!lit) { missed.push(`mark: "${line}" is not said in one running caption`); continue; }
      made = lit; done.push(`marked "${line}"`);
    }
    await writeFile(join(root, CAPTIONS), made);
  }

  // 2. B-roll, over the speaker and inside the cut, so it takes the style's colour, frame and shade.
  const shots: string[] = [], cuts = [cold, ...[...(await readFile(cutFile, 'utf8')).matchAll(/<div id="cut-s\d+" [^>]*data-start="([\d.]+)"/g)].map((m) => Number(m[1])), size.duration];
  // It changes with the cut beneath it when there is one close by, so no sliver of the take shows on either side.
  const snap = (t: number) => cuts.reduce((best, c) => (Math.abs(c - t) < Math.min(0.45, Math.abs(best - t) || 0.45) ? c : best), t);
  for (const [i, b] of edit.broll.entries()) {
    const when = window(b, `b-roll ${basename(b.file)}`);
    if (!when) continue;
    when.start = snap(when.start); when.end = Math.max(when.start + 0.5, snap(when.end));
    const name = basename(b.file).replace(/^broll-/, ''), src = [`assets/${basename(b.file)}`, `assets/broll-${name}`].find((f) => existsSync(join(root, f)));
    const shelf = join(home, '.broll', name);
    if (!src && !existsSync(shelf)) { missed.push(`b-roll ${b.file}: no such file in assets/ or in the library`); continue; }
    if (!src) { await mkdir(join(root, 'assets'), { recursive: true }); await copyFile(shelf, join(root, 'assets', `broll-${name}`)); }
    // Large words over a picture need it darker than words over the speaker do.
    const long = Math.max(1.2, when.end - when.start), under = (b.hook && !!style.hook) || taken.some((t) => t.name.startsWith('highlight') && t.start < when.start + long && t.end > when.start);
    const grade = `${style.treatment.grade}${under && !style.treatment.page ? ' brightness(0.74)' : ''}`.trim(), id = `broll-${i + 1}`;
    const common = `id="${id}-footage" class="clip" data-added="" data-follows="${id}" data-start="${when.start.toFixed(3)}" data-duration="${long.toFixed(3)}" data-track-index="5" src="${src ?? `assets/broll-${name}`}"${grade ? ` data-grade="${grade}"` : ''} style="position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;object-fit:cover;z-index:3${grade ? `;filter:${grade}` : ''}"`;
    const place = src ? join(root, src) : join(root, 'assets', `broll-${name}`), shape = b.at ? await shapeOf(place) : 1;
    // Brought closer, but never so little that the frame shows past its edge.
    const near = (tag: string) => (b.at ? aim(tag, b.at, Math.max(b.zoom ?? 1, (box.height * shape) / box.width), box, shape) : tag);
    shots.push(near(`      <div id="${id}" class="clip" data-start="${when.start.toFixed(3)}" data-duration="${long.toFixed(3)}" data-track-index="6" data-move="push" data-scale="1.07" data-face="0.5 0.5"></div>\n${/\.(mp4|mov|webm|m4v)$/i.test(name) ? `      <video ${common} data-hf-media-start-basis="global" data-media-start="${(b.start ?? 0).toFixed(2)}" muted playsinline></video>\n` : `      <img ${common} alt="">\n`}`));
    taken.push({ start: when.start, end: when.start + long, name: `b-roll ${name}` });
    done.push(`b-roll ${name} at ${when.start.toFixed(1)} s for ${long.toFixed(1)} s`);
  }
  if (shots.length) {
    const cut = await readFile(cutFile, 'utf8');
    await writeFile(cutFile, cut.replace(/( {4}<\/div>\n {2}<\/div>\n {2}<script>)/, `${shots.join('')}$1`));
  }

  // 3. Graphics. A time given as words is found in what is said while the graphic is up.
  const planned = edit.graphics.flatMap((g) => { const when = window(g, g.effect); return when ? [{ g, when }] : []; }).sort((a, b) => a.when.start - b.when.start);
  for (const [i, { g, when }] of planned.entries()) {
    // The breath after the last word gives way to whatever comes next.
    const next = Math.min(planned[i + 1]?.when.start ?? Infinity, ...taken.map((t) => t.start - 0.05).filter((t) => t > when.start + 1));
    if (next < when.end && next > when.end - 0.45) when.end = next;
    // Nothing more is said after it: it holds to the end, not a second of leftover picture.
    if (when.end < size.duration && size.duration - when.end < 1.6 && !words.some((w) => w.start > when.end) && !taken.some((t) => t.start >= when.end)) when.end = size.duration;
    const spec = effectOf(g.effect), length = when.named ? Math.max(1.5, when.end - when.start) : Math.max(spec.seconds, when.end - when.start);
    const second = (v: string) => {
      if (/^[\d.]+$/.test(v)) return v;
      const f = findLine(words, v, when.start - 0.2);
      if (!f || f.start > when.start + length) { missed.push(`${g.effect}: "${v}" is not said while it is up`); return ''; }
      return Math.max(0, f.start - when.start).toFixed(2);
    };
    const content = { ...g.content };
    for (const f of spec.fields) if (f.kind === 'lines' && /\| ?second$/.test(f.hint ?? '')) {
      const places = f.hint!.split('|').length;
      content[f.key] = array(content[f.key]).map((row) => { const parts = String(row).split('|').map((x) => x.trim()); if (parts.length >= places) parts[places - 1] = second(parts[places - 1]); return parts.join(' | '); });
    }
    if (content.at !== undefined) content.at = [content.at].flat().map((v) => second(String(v)) || 0.3);
    try {
      const placed = await effects.add(root, { effect: g.effect, at: when.start, length, content, by: 'agent', why: g.why });
      await writeFile(join(root, effects.EFFECTS_FILE), placed.effects);
      await writeFile(join(root, 'index.html'), style.whoosh || style.boom ? placed.index : effects.unsound(placed.index, placed.id));
      if (placed.missing.length) missed.push(`${g.effect}: still empty: ${placed.missing.join(', ')}`);
      taken.push({ start: when.start, end: when.start + length, name: spec.name });
      done.push(`${spec.name} at ${when.start.toFixed(1)} s for ${length.toFixed(1)} s`);
    } catch (e) { missed.push(`${g.effect} at ${when.start.toFixed(1)} s: ${(e as Error).message}`); }
  }
  if (edit.graphics.length) await effects.sync(root);
  // Two things asked for at the same moment cover each other: said plainly, for the agent to settle.
  taken.sort((a, b) => a.start - b.start).forEach((t, i) => { const next = taken[i + 1]; if (next && next.start < t.end - 0.15) missed.push(`${t.name} and ${next.name} overlap at ${next.start.toFixed(1)} s: move one`); });
  return { problem, done, missed };
}

/** Sets a phrase in the running captions that say it as their key words, in the style's own look for words that matter. */
export function mark(made: string, size: { width: number; height: number; duration: number }, line: string, found: { start: number; end: number }, style: ClipStyle) {
  const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ''), want = new Set(line.split(/\s+/).map(bare)), key = style.hook ?? clipStyle(style.id)!.hook!, unit = Math.min(size.width, size.height) / 1080;
  const { clips, elements } = parse(made);
  let out = made, lit = 0;
  for (const c of clips) {
    if (!/^cap-\d+$/.test(c.id) || c.start >= found.end || c.start + c.duration <= found.start + 0.02 || new RegExp(`id="${c.id}"[^>]* data-large=`).test(made)) continue;
    const words = (elements.find((e) => e.id === `${c.id}-t`)?.text ?? '').replaceAll('*', '').split(' ');
    // The longest run of the phrase's words in this caption.
    let best: [number, number] = [0, 0], from = -1;
    for (let i = 0; i <= words.length; i++) {
      if (i < words.length && want.has(bare(words[i]))) { if (from < 0) from = i; } else if (from >= 0) { if (i - from > best[1] - best[0]) best = [from, i]; from = -1; }
    }
    if (best[1] === best[0]) continue;
    const look = style.number && /^\d[\d,.]*$/.test(words.slice(...best).join(' ')) ? style.number : key.look;
    out = dressSome(out, size, { ids: [c.id], look, text: keyed(look, words, best), ...(key.tune?.colour && { colour: key.tune.colour }), ...(key.motion && { motion: key.motion }) });
    const px = 84 * style.treatment.size * 0.92 * unit;
    out = setAttributes(setTop(setStyle(out, `${c.id}-t`, { 'font-size': `${Math.round(px)}px` }), `${c.id}-t`, topFor(size, style.treatment.captions[size.height > size.width ? 0 : 1], px)), c.id, { 'data-key': '' });
    lit++;
  }
  return lit ? out : null;
}

/** What the agent writes the edit from: every sentence with its time, what is lit up or shown, and the graphics on offer. */
export async function describe(project: string) {
  const root = resolve(project), words = await wordsOf(root), cold = coldEnd(await readFile(join(root, 'compositions/cut.html'), 'utf8').catch(() => ''));
  const lines: string[] = [];
  let line: Said[] = [];
  for (const [i, w] of words.entries()) {
    line.push(w);
    if (/[.!?]$/.test(w.text) || !words[i + 1] || words[i + 1].start - w.end > 0.8 || (cold && w.start < cold && words[i + 1].start >= cold - 0.05)) { lines.push(`${line[0].start.toFixed(1).padStart(6)}  ${`${line[0].take!.toFixed(2)}-${(line.at(-1)!.take! + line.at(-1)!.end - line.at(-1)!.start).toFixed(2)}`.padEnd(12)}  ${line.map((x) => x.text).join(' ')}${line[0].start < cold - 0.05 ? '   (the hook)' : ''}`); line = []; }
  }
  const kit = EFFECTS.filter((e) => e.group === 'Clip graphics').map((e) => `- ${e.id}: ${e.use}`).join('\n');
  return `What is said: its second in the edit, where it is in clip.mp4 (for spans), the words\n${lines.join('\n')}\n\nGraphics in this clip's own style:\n${kit}\n\nWrite ${EDIT_FILE}, then apply it.`;
}
