// Edit styles for clips cut from a long video. Each one is a whole edit, done by the app as soon as a clip is cut:
// the hook line opens it, with its words large on screen, then captions in a modern look, closer shots, camera and colour.
// The agent then edits the clip like any other video (production/EDIT.md, clipEdit.ts).
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, readRoot, removeElement, setAttributes, setMove, setStyle } from './composition.ts';
import { add as addEffect, EFFECTS_FILE, unsound } from './effects.ts';
import { placeSound } from './sfx.ts';
import { compose, dressSome, FILE as CAPTIONS, said } from './subtitles.ts';
import { clean } from './captions.ts';
import { ALL, isHeadline, RVCAP } from '../captions/catalogue.ts';
import { bare, inkFor, keyed, shadeOf, SMALL, turn, type Treatment } from './clipTreatment.ts';
export { keyed, turn };

export interface ClipStyle {
  id: string; name: string; note: string;
  /** A caption template (captionConfig TEMPLATES); none for a clip without captions. */
  captions: string | null;
  /** The look the hook line takes; none for a clip that starts without one. */
  hook: { look: string; motion?: string; place: 'top' | 'middle'; tune?: { leading: number; colour: string; gradient: string } } | null;
  /** Pauses and filler words cut out. */
  cleanup: boolean;
  punch: 'off' | 'alternate' | 'every'; punchScale: number;
  /** The longest a shot runs before it is split at a word gap, in seconds. */
  shot: number;
  /** The camera move given to every shot long enough to feel it. */
  move: 'push' | 'pull' | 'zoom' | 'static';
  /** Transitions, used in turn, on one cut in `every`. */
  transitions: string[]; every: number;
  whoosh: boolean; boom: boolean;
  /** The picture's own treatment, drawn the same in the app's preview and in the video. */
  treatment: Treatment;
  /** The look a key word takes when it is only a number. */
  number?: string;
  /** What the agent keeps to when it edits the clip. */
  brief: string;
  /** The app's own editing style it is drawn from: a folder in styles/ whose guide the agent reads. */
  guide?: string;
}

// Drawn from the app's own editing styles and its caption and headline library, fitted to a clip of someone talking:
// small quiet words, and one look for the words that matter, used for the hook, the highlights and the key words alike.
const common = { punch: 'alternate', move: 'push', transitions: [] as string[], every: 3, whoosh: false, boom: false, cleanup: true } as const;
const places = { headline: [0.69, 0.74], captions: [0.7, 0.84] } satisfies Partial<Treatment>;
export const CLIP_STYLES: ClipStyle[] = [
  { id: 'editors-cut', name: 'Editor’s Cut', note: 'Small white words, and the one that matters in a glowing lime italic. Numbers count up.', captions: 'quiet-serif', hook: { look: 'neon-serif', place: 'top' }, number: 'neon-number', punchScale: 1.1, shot: 4, ...common,
    treatment: { ...places, grade: 'contrast(1.06) saturate(0.92) brightness(1.02)', shade: { top: 0.25, bottom: 0.55 }, size: 1.62, skin: 'editors-cut' },
    brief: 'Editor’s Cut: a glowing serif word only where the line turns. Figures build in a dark room lit from one corner. neon-select names the topic once.', guide: 'preset-style-6' },
  { id: 'night-class', name: 'Night Class', note: 'Premium storytelling: warm amber serif, and your shot closing to a window while the idea builds above it.', captions: 'quiet-serif', hook: { look: 'neon-serif', place: 'top', tune: { leading: 1, colour: '#f5b04a', gradient: '' } }, punchScale: 1.14, shot: 4.5, ...common,
    treatment: { ...places, grade: 'contrast(1.05) saturate(0.86) sepia(0.06)', shade: { top: 0.3, bottom: 0.6 }, size: 1.62, skin: 'night-class', accent: '#f5b04a' },
    brief: 'Night Class: real footage of what is said fills the frame, or the window opens a stage above the speaker. One amber serif word a line.', guide: 'preset-style-8' },
  { id: 'field-notes', name: 'Field Notes', note: 'Very wide, heavy type and one orange. Words can stand behind the head.', captions: 'quiet-heavy', hook: { look: 'field-wide', place: 'top' }, punchScale: 1.16, shot: 3.4, ...common,
    treatment: { ...places, grade: 'contrast(1.1) saturate(0.95)', shade: { top: 0.2, bottom: 0.5 }, size: 1.36, skin: 'field-notes', accent: '#ff5a24' },
    brief: 'Field Notes: everything happens around the speaker. One short word behind the head (behind-text, big-number) suits it, once a clip.', guide: 'preset-style-9' },
  { id: 'soft-focus', name: 'Soft Focus', note: 'Big close-set white type, and graphics standing in your own room, out of focus.', captions: 'quiet-heavy', hook: { look: 'inter-stack', place: 'top' }, punchScale: 1.08, shot: 4.5, ...common,
    treatment: { ...places, grade: 'contrast(1.02) saturate(0.9) brightness(1.03)', shade: { top: 0.2, bottom: 0.5 }, size: 1.02, skin: 'soft-focus' },
    brief: 'Soft Focus: calm, white, no colour. Real pictures framed large; the word a line turns on in heavy type.', guide: 'preset-style-2' },
  { id: 'studio-gold', name: 'Studio Gold', note: 'A quiet line over a large glowing gold one. The premium podcast look.', captions: 'quiet-heavy', hook: { look: 'white-gold', place: 'top' }, punchScale: 1.1, shot: 4, ...common,
    treatment: { ...places, grade: 'contrast(1.08) saturate(0.9)', shade: { top: 0.25, bottom: 0.6 }, size: 1, skin: 'studio-gold', accent: '#ffc81a' },
    brief: 'Studio Gold: gold only for what is worth remembering. Money, results and verdicts suit it.' },
];

export const clipStyle = (id?: string) => CLIP_STYLES.find((s) => s.id === id);

/** The transitions on offer. None is the default: a cut is a cut unless the person asks for more. */
export const TRANSITIONS = [
  { id: 'none', name: 'None', note: 'Clean cuts only', effects: [] as string[] },
  { id: 'dissolve', name: 'Dissolve', note: 'A soft dip across the cut', effects: ['tr-dissolve'] },
  { id: 'glide', name: 'Glide', note: 'A gentle eased drift', effects: ['tr-glide'] },
  { id: 'flash', name: 'Flash', note: 'A quick warm flash, for hits', effects: ['tr-flash'] },
] as const;
export type TransitionKind = (typeof TRANSITIONS)[number]['id'];

/** What the person chooses on the setup page: a recipe to start from, then each part of the edit on or off. */
export interface ClipSettings {
  /** The recipe the toggles started from. It sets the pace and the moves. */
  recipe: string;
  /** A caption look id, or null for no captions. */
  captions: string | null;
  /** The look of the hook line that opens the clip and of the lines highlighted in it, or null for a clip that starts without a hook. */
  hook: string | null;
  /** The hook's own tuning: line height (1 is as the style was drawn), the colour of its main words and a second colour for a gradient. Empty is the style's own. */
  hookLeading: number; hookColour: string; hookGradient: string;
  cleanup: boolean; zoom: boolean; camera: boolean; sfx: boolean;
  /** The style's colour grade over the footage. */
  grade: boolean;
  transition: TransitionKind;
}

/** Every headline style of the editor, those that suit the hook of a talking clip first. */
const FIRST = ['neon-serif', 'field-wide', 'inter-stack', 'white-gold', 'inter-playfair', 'lime-glow', 'ivy-switzer', 'inter-instrument', 'trail-strip', 'druk-anton', 'editorial-gold', 'neon-select', 'lime-glow-fill', 'hook-red', 'helvetica', 'clean-yellow'];
export const HOOKS: [string, string][] = [...FIRST, ...RVCAP.styles.map((s) => s.id).filter((id) => !FIRST.includes(id))].map((id) => [id, RVCAP.styles.find((s) => s.id === id)!.name]);

/** The recipe's own choices. Transitions start off whatever the recipe, and sound only where the recipe is loud. */
export function settingsOf(recipe: ClipStyle): ClipSettings {
  return { recipe: recipe.id, captions: recipe.captions, hook: recipe.hook?.look ?? null, cleanup: recipe.cleanup, zoom: recipe.punch !== 'off', camera: recipe.move !== 'static', sfx: recipe.boom, grade: true, transition: 'none', hookLeading: recipe.hook?.tune?.leading ?? 1, hookColour: recipe.hook?.tune?.colour ?? '', hookGradient: recipe.hook?.tune?.gradient ?? '' };
}
export const DEFAULT_SETTINGS = settingsOf(CLIP_STYLES[0]);

/** Reads settings from anything, keeping only what is valid; a missing part takes the default. */
export function cleanSettings(raw: unknown, captionIds: string[] = []): ClipSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, d = DEFAULT_SETTINGS;
  // A look saved before these styles existed starts from the first of them.
  if (typeof r.recipe === 'string' && !clipStyle(r.recipe)) return { ...d, ...(r.captions === null && { captions: null }), ...(r.hook === null && { hook: null }) };
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const captions = r.captions === null ? null : typeof r.captions === 'string' && (!captionIds.length || captionIds.includes(r.captions)) ? r.captions : d.captions;
  const hook = r.hook === null ? null : isHeadline(r.hook) ? r.hook : d.hook;
  const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '');
  const leading = Number(r.hookLeading);
  const transition = TRANSITIONS.find((t) => t.id === r.transition)?.id ?? 'none';
  return { recipe: typeof r.recipe === 'string' && clipStyle(r.recipe) ? r.recipe : d.recipe, captions, hook, cleanup: flag(r.cleanup, d.cleanup), zoom: flag(r.zoom, d.zoom), camera: flag(r.camera, d.camera), sfx: flag(r.sfx, d.sfx), grade: flag(r.grade, d.grade), transition, hookLeading: leading >= 0.5 && leading <= 2 ? +leading.toFixed(2) : 1, hookColour: colour(r.hookColour), hookGradient: colour(r.hookGradient) };
}

/** The edit these settings describe: the recipe's pace and moves, with each part left out when it is off. */
export function resolve(settings: ClipSettings): ClipStyle {
  const base = clipStyle(settings.recipe) ?? CLIP_STYLES[0];
  const effects = [...(TRANSITIONS.find((t) => t.id === settings.transition)?.effects ?? [])];
  return {
    ...base, treatment: settings.grade ? base.treatment : { ...base.treatment, grade: '' }, id: settings.recipe, captions: settings.captions, cleanup: settings.cleanup,
    hook: settings.hook ? { look: settings.hook, place: 'top', tune: { leading: settings.hookLeading, colour: settings.hookColour, gradient: settings.hookGradient } } : null,
    punch: settings.zoom ? (base.punch === 'off' ? 'alternate' : base.punch) : 'off',
    move: settings.camera ? (base.move === 'static' ? 'push' : base.move) : 'static',
    transitions: effects, whoosh: settings.sfx && effects.length > 0 && settings.transition !== 'dissolve', boom: settings.sfx && base.boom,
  };
}

/** How long the opening sentence may hold as the hook, when no hook line was found. */
const HOOK_SECONDS = 4.4;
/** A hook that opens the clip is never longer than this: past it, the clip should have started. */
export const COLD_SECONDS = 8;
/** The top of a text box whose first line has its middle at `share` of the height. */
export const topFor = (size: { height: number }, share: number, px: number) => `${Math.round(size.height * share - px * 0.6)}px`;
export const setTop = (made: string, id: string, top: string) => {
  const style = parse(made).elements.find((e) => e.id === id)?.style ?? {};
  return setAttributes(made, id, { style: Object.entries({ ...style, top }).map(([k, v]) => `${k}:${v}`).join(';') });
};
const tallOf = (size: { width: number; height: number }) => (size.height > size.width ? 0 : 1);
function ground(made: string, id: string, look: string, style: ClipStyle) {
  const { dark, base } = inkFor(look, !!ALL.find((s) => s.id === look)?.flow, !!style.treatment.page);
  return dark || base ? setAttributes(made, id, { ...(dark && { 'data-dark': '' }), ...(base && { 'data-base': base }) }) : made;
}
/** What the person set on the headline: line height, the colour of its main words and a gradient to a second colour. */
const tuned = (hook: NonNullable<ClipStyle['hook']>) => ({ ...(hook.tune?.leading && hook.tune.leading !== 1 && { leading: String(hook.tune.leading) }), ...(hook.tune?.colour && { colour: hook.tune.colour }), ...(hook.tune?.gradient && { gradient: hook.tune.gradient }) });

type Spoken = { text: string; start: number; end: number };
/** What is said between two moments, set a phrase at a time in the look for words that matter, each phrase around its key: the words between
 *  stars in `line`, or the ones it turns on. It takes the place of the running captions there. Returns the captions made. */
export function setLarge(made: string, size: { width: number; height: number; duration: number }, style: ClipStyle, from: number, to: number, heard: Spoken[], line = '') {
  const look = style.hook ?? clipStyle(style.id)?.hook ?? CLIP_STYLES[0].hook!, words = heard.filter((w) => (w.start + w.end) / 2 > from && (w.start + w.end) / 2 < to);
  if (!words.length) return { made, ids: [] as string[] };
  // The words between stars, matched in order to the ones heard.
  const starred: string[] = [];
  let open = false;
  for (const w of line.split(/\s+/)) { const stars = w.split('*').length - 1; if (open || stars) starred.push(bare(w)); if (stars % 2) open = !open; }
  const lit = words.map(() => false);
  let next = 0;
  for (const s of starred) { const i = words.findIndex((w, k) => k >= next && bare(w.text) === s); if (i >= 0) { lit[i] = true; next = i + 1; } }
  // Phrases: they end where the voice does, never on a small word, and are short enough to read at a glance.
  const phrases: number[][] = [[]];
  words.forEach((w, i) => {
    const now = phrases.at(-1)!, after = words[i + 1];
    now.push(i);
    if (!after) return;
    const chars = now.reduce((n, k) => n + words[k].text.length + 1, 0), full = (now.length >= 5 || chars > 24) && !SMALL.has(bare(w.text)) && !(lit[i] && lit[i + 1]);
    if (/[.!?;:,]$/.test(w.text) || after.start - w.end > 0.45 || full || now.length >= 8) phrases.push([]);
  });
  // A word left alone belongs to the phrase before it.
  for (let i = phrases.length - 1; i > 0; i--) if (phrases[i].length === 1 && phrases[i - 1].length < 6 && !/[.!?]$/.test(words[phrases[i - 1].at(-1)!].text)) phrases.splice(i - 1, 2, [...phrases[i - 1], ...phrases[i]]);
  let out = made;
  for (const c of parse(made).clips) if (/^cap-\d+$/.test(c.id) && c.start + c.duration / 2 > from && c.start + c.duration / 2 < to) out = removeElement(out, c.id);
  const unit = Math.min(size.width, size.height) / 1080, px = 84 * style.treatment.size, taken = parse(made).clips.filter((c) => /^cap-9\d\d$/.test(c.id)).length;
  const spoken = phrases.map((p, n) => {
    const text = p.map((k) => words[k].text.replace(/[,;:.]+$/, '')), first = p.findIndex((k) => lit[k]), last = p.findLastIndex((k) => lit[k]);
    const start = Math.max(0, n ? words[p[0]].start - 0.04 : Math.min(words[p[0]].start - 0.04, from + 0.05)), end = phrases[n + 1] ? words[phrases[n + 1][0]].start - 0.04 : Math.min(to, words[p.at(-1)!].end + 0.45);
    return { start, end, // The first words are there from the first frame, so the video never opens on an empty picture.
      at: p.map((k, i) => (!n && from <= 0 && (first < 0 || i < first) ? start : Math.max(start, words[k].start))), look: look.look, motion: look.motion ?? '', own: tuned(look), text: keyed(look.look, text, first >= 0 ? [first, last + 1] : starred.length ? [text.length, text.length] : turn(text)) };
  });
  const clips = compose(spoken, size, clean({ style: { size: 84 } })).match(/ *<div id="cap-\d+"[\s\S]*?<\/div>\n *<\/div>\n/g) ?? [], ids: string[] = [];
  for (const [i, clip] of clips.entries()) {
    const id = `cap-${901 + taken + i}`;
    ids.push(id);
    out = out.replace(/( *<canvas )/, () => `${clip.replaceAll(/cap-\d+/g, id).replace(' class="clip"', ' class="clip" data-large=""')}      <canvas `);
    out = setTop(setStyle(out, `${id}-t`, { 'font-size': `${Math.round(px * unit)}px` }), `${id}-t`, topFor(size, style.treatment.headline[tallOf(size)], px * unit));
    out = ground(out, id, look.look, style);
  }
  return { made: out, ids };
}

/** Where the hook that opens the clip ends: the first shot that goes back in the recording. 0 when the clip simply starts. */
export function coldEnd(cut: string) {
  const shots = [...cut.matchAll(/<video id="cut-s\d+-footage"[^>]*>/g)].map(([tag]) => ({ at: Number(/data-start="([\d.]+)"/.exec(tag)?.[1]), from: Number(/data-media-start="([\d.]+)"/.exec(tag)?.[1]) })).sort((a, b) => a.at - b.at);
  const back = shots.find((s, i) => i > 0 && s.from < shots[i - 1].from - 0.2);
  return back && back.at <= COLD_SECONDS + 1 ? back.at : 0;
}

/** Moves the running captions to where the style wants them, unless their look asks for the middle or the top. */
export function placeCaptions(made: string, size: { width: number; height: number }, style: ClipStyle) {
  let out = made;
  for (const e of parse(made).elements) {
    if (!/^cap-\d+-t$/.test(e.id) || new RegExp(`id="${e.id.slice(0, -2)}"[^>]* data-large=`).test(made)) continue;
    const top = parseFloat(e.style.top), px = parseFloat(e.style['font-size']) || 84;
    // Low is two thirds of the way down and below; a headline made from the opening words sits higher.
    if (top + px * 0.6 < size.height * 0.6) continue;
    out = setTop(out, e.id, topFor(size, style.treatment.captions[tallOf(size)], px));
    out = ground(out, e.id.slice(0, -2), /data-look="([^"]*)"/.exec(out.slice(out.indexOf(`id="${e.id.slice(0, -2)}"`)))?.[1] ?? '', style);
  }
  return out;
}

/** The box the picture sits in, in pixels: the whole frame, or its place on the page. */
export function pictureBox(size: { width: number; height: number }, treatment?: Treatment) {
  const page = treatment?.page;
  if (!page) return { left: 0, top: 0, width: size.width, height: size.height };
  const [x, y, w, h] = tallOf(size) === 0 ? page.tall : page.wide;
  return { left: Math.round(x * size.width), top: Math.round(y * size.height), width: Math.round(w * size.width), height: Math.round(h * size.height) };
}

/** Grades every shot, sets the picture in its box and lays one layer over it: the shade behind the words, or the page with a window in it. */
export function treat(cut: string, size: { width: number; height: number; duration: number }, treatment: Treatment) {
  const box = pictureBox(size, treatment), { page, grade } = treatment;
  let out = cut.replace(/<video [^>]*id="cut-s\d+-footage"[^>]*>/g, (tag) => tag.replace(/ data-grade="[^"]*"/, '').replace(/ id="[^"]*"/, (id) => id + (grade ? ` data-grade="${grade}"` : '')).replace(/style="([^"]*)"/, (_, css: string) => `style="${css
    .replace(/;?filter:[^;"]*/g, '').replace(/left:[^;]*;top:[^;]*;width:[^;]*;height:[^;]*/, `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`)}${grade ? `;filter:${grade}` : ''}"`));
  out = out.replace(/(<div id="cut-s\d+-slot"[^>]*style=")[^"]*"/g, `$1left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px"`);
  out = out.replace(/ *<div id="cut-look"[\s\S]*?<!--look--><\/div>\n/g, '');
  // A page is one box with a window in it: its shadow, with no blur, is the page. Whatever the camera does stays inside the window.
  const css = page
    ? `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;border-radius:${Math.round(page.radius * Math.min(size.width, size.height))}px;box-shadow:0 0 0 ${Math.max(size.width, size.height)}px ${page.colour}`
    : `left:0px;top:0px;width:${size.width}px;height:${size.height}px;background:${shadeOf(treatment)}`;
  const layer = `      <div id="cut-look" class="clip"${treatment.skin ? ` data-skin="${treatment.skin}"` : ''} data-start="0" data-duration="${size.duration}" data-track-index="4"><div id="cut-look-shade" style="${css};z-index:4;pointer-events:none"></div><!--look--></div>\n`;
  return out.replace(/( {4}<\/div>\n {2}<\/div>\n {2}<script>)/, `${layer}$1`);
}

/** The rest of the edit on a clip that is already cut and captioned. Returns what it did, one line each. */
export async function finish(root: string, style: ClipStyle): Promise<string[]> {
  const done: string[] = [];
  const index = await readFile(join(root, 'index.html'), 'utf8');
  const size = readRoot(index);
  // 1. The hook: the strongest line of the clip, said first, its words large on screen. Or, when none was chosen, the opening sentence itself.
  const made = await readFile(join(root, CAPTIONS), 'utf8').catch(() => '');
  const before = await readFile(join(root, 'compositions/cut.html'), 'utf8'), cold = coldEnd(before);
  const clip = await readFile(join(root, 'production/clip.json'), 'utf8').then((t) => JSON.parse(t) as { fixes?: { heard: string; said: string }[]; headline?: string }, () => ({ fixes: undefined, headline: '' }));
  if (style.hook && made) {
    const heard = await readFile(join(root, 'production/brain/words/clip.mp4.json'), 'utf8').then((t) => (JSON.parse(t).words ?? []) as { text: string; end: number }[]).catch(() => []);
    const first = Number(/data-media-start="([\d.]+)"/.exec(before)?.[1] ?? 0);
    const ends = heard.map((w) => ({ ...w, end: w.end - first })).find((w) => /[.!?]$/.test(w.text) && w.end > 0.8 && w.end <= HOOK_SECONDS + 1)?.end;
    const set = setLarge(made, size, style, 0, cold || (ends ? ends + 0.1 : HOOK_SECONDS), await said(root, clip.fixes), cold ? clip.headline : '');
    if (set.ids.length) { await writeFile(join(root, CAPTIONS), set.made); done.push(cold ? 'the hook line opens it' : 'the opening sentence set as the hook'); }
  }
  const words = await readFile(join(root, CAPTIONS), 'utf8').catch(() => '');
  if (words) await writeFile(join(root, CAPTIONS), placeCaptions(words, size, style));
  // 2. The camera: every shot long enough to feel a move gets one, the first always, so the clip opens moving.
  const cutFile = join(root, 'compositions/cut.html');
  let cut = await readFile(cutFile, 'utf8');
  const shots = parse(cut).clips.filter((c) => /^cut-s\d+$/.test(c.id) && c.move !== undefined).sort((a, b) => a.start - b.start);
  let moved = 0;
  if (style.move !== 'static') for (const [i, s] of shots.entries()) {
    // A closer shot stays closer: it drifts on from its own size, so the change of size on the cut is kept. A loud style lands on it instead.
    const close = Number(new RegExp(`<video[^>]*id="${s.id}-footage"[^>]*;scale:([\\d.]+)`).exec(cut)?.[1] ?? 1), loud = close > 1.12;
    if (i > 0 && s.duration < 2.2 && !loud) continue;
    cut = setMove(cut, s.id, loud ? 'punch' : style.move);
    if (loud) cut = setAttributes(cut, s.id, { 'data-scale': String(close) });
    else if (style.move === 'push') cut = setAttributes(cut, s.id, { 'data-scale': (close + 0.045).toFixed(3), ...(close > 1 && { 'data-rest': String(close) }) });
    moved++;
  }
  await writeFile(cutFile, treat(cut, size, style.treatment));
  done.push('the picture graded' + (style.treatment.page ? ' and set in its page' : ''));
  if (moved) done.push(`${moved} camera moves`);
  // 3. Transitions on one cut in `every`, never in the first second and a half, a whoosh under each.
  const cuts = shots.slice(1).map((s) => s.start).filter((t) => t > Math.max(1.5, cold + 0.5) && t < size.duration - 0.8);
  let n = 0;
  // The one break every hook has, whatever the person chose for the cuts: without it the hook runs into the start as one sentence.
  if (cold) try {
    const placed = await addEffect(root, { effect: 'tr-zoom-in', at: cold, length: 0.5, by: 'agent', why: 'Where the hook ends and the clip starts' });
    await writeFile(join(root, EFFECTS_FILE), placed.effects);
    await writeFile(join(root, 'index.html'), style.whoosh || style.boom ? placed.index : unsound(placed.index, placed.id));
  } catch { /* the cut alone */ }
  for (const [i, at] of cuts.entries()) {
    if ((i + 1) % style.every) continue;
    const effect = style.transitions[n % style.transitions.length];
    try {
      const before = readRoot(await readFile(join(root, 'index.html'), 'utf8')).sounds.length;
      const placed = await addEffect(root, { effect, at, by: 'agent', why: `${style.name} style: a transition on this cut` });
      let main = placed.index;
      if (style.whoosh && readRoot(main).sounds.length === before) main = (await placeSound(root, main, 'whoosh', Math.max(0, at - 0.15), 0.22)).source;
      await writeFile(join(root, EFFECTS_FILE), placed.effects);
      await writeFile(join(root, 'index.html'), main);
      n++;
    } catch { /* no room on this cut: the next one */ }
  }
  if (n) done.push(`${n} transitions`);
  // 4. A hit under the hook.
  if (style.boom) {
    const main = await readFile(join(root, 'index.html'), 'utf8');
    await writeFile(join(root, 'index.html'), (await placeSound(root, main, 'boom', 0.05, 0.5)).source);
    done.push('a boom under the hook');
  }
  return done;
}
