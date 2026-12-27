import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { sentences, clock, type Sentence } from './brain.ts';
import type { Word } from './autocut.ts';
import { FFMPEG, run } from './exec.ts';
import { downloader } from './styles.ts';

// Long video to short clips, without downloading the long video.
//   scan:  the page's own metadata and captions (a few KB): words with times, chapters, the "most replayed" curve.
//   pick:  the agent reads the transcript and chooses the moments. The app never chooses.
//   fetch: only the chosen seconds are downloaded, several at once, each into its own 9:16 project.
// Exact word times come later, from the usual `cut`, on the clip alone (about 5 % of the audio).

export interface Heat { start: number; end: number; value: number }
export interface Chapter { start: number; end: number; title: string }
export interface Stream { url: string; height?: number }
export interface Streams { video: Stream; audio?: Stream; headers: Record<string, string>; got: number }
export interface Source { url: string; id: string; title: string; duration: number; chapters: Chapter[]; heat: Heat[]; words: Word[]; captions: 'platform' | 'none' }
export interface Wish { clips?: number; least?: number; most?: number }
export interface Window { start: number; end: number; heat: number; wordsPerSecond: number; first: string }
/** One picked moment. `hook` is the opening words as spoken; `headline` is the hook line: the strongest line said in the moment, which plays first with its words on screen (optional). */
export interface Chosen { id: string; start: number; end: number; hook: string; why: string; headline?: string }

/** Only https links; the link is always passed after `--` so it is never read as an option. */
export function safeLink(link: string) {
  let url: URL;
  try { url = new URL(link.trim()); } catch { throw new Error('paste the full link, starting with https://'); }
  if (url.protocol !== 'https:') throw new Error('paste the full link, starting with https://');
  return url.href;
}

/** A video's title, its cover and a plain frame from inside it (covers carry writing of their own), for the setup screen. Only YouTube links are read; anything else has neither. Never fatal. */
export async function previewOf(link: string): Promise<{ title?: string; image?: Buffer; frame?: Buffer }> {
  const url = URL.parse(link);
  const host = url?.hostname.replace(/^(www|m)\./, '');
  const id = host === 'youtu.be' ? url!.pathname.slice(1) : host === 'youtube.com' ? url!.searchParams.get('v') ?? /^\/(?:shorts|live|embed)\/([\w-]{6,})/.exec(url!.pathname)?.[1] : undefined;
  if (!id || !/^[\w-]{6,20}$/.test(id)) return {};
  const get = (u: string) => fetch(u, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status)))));
  const picture = (...names: string[]): Promise<Buffer | undefined> => names.reduce((before, n) => before.catch(() => get(`https://i.ytimg.com/vi/${id}/${n}.jpg`)), Promise.reject<Response>(new Error('none'))).then(async (r) => Buffer.from(await r.arrayBuffer())).catch(() => undefined);
  const [title, image, frame] = await Promise.all([
    get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`).then((r) => r.json()).then((j) => String((j as { title?: unknown }).title ?? '').trim() || undefined, () => undefined),
    picture('maxresdefault', 'hqdefault'), picture('maxres2', 'hq720_2', 'hq2'),
  ]);
  return { title, image, frame };
}

/** "1:02:03", "12:30", "750" or "750.5" as seconds. */
export function seconds(text: string) {
  const parts = text.trim().split(':').map(Number);
  if (!parts.length || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) throw new Error(`not a time: ${text}`);
  return parts.reduce((total, n) => total * 60 + n, 0);
}

/** Platform captions (json3) as words with times. Each word ends where the next begins, or a little after it at a pause. */
export function parseCaptions(text: string): Word[] {
  const events = (JSON.parse(text).events ?? []) as { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string; tOffsetMs?: number }[] }[];
  const raw: { text: string; start: number; limit: number }[] = [];
  for (const e of events) {
    if (e.tStartMs === undefined || !e.segs) continue;
    const limit = (e.tStartMs + (e.dDurationMs ?? 0)) / 1000;
    for (const s of e.segs) {
      const word = (s.utf8 ?? '').replace(/\s+/g, ' ').trim();
      if (word) raw.push({ text: word, start: (e.tStartMs + (s.tOffsetMs ?? 0)) / 1000, limit });
    }
  }
  raw.sort((a, b) => a.start - b.start);
  return raw.map((w, i) => ({ text: w.text, start: w.start, end: Math.round(Math.min(raw[i + 1]?.start ?? w.limit, w.start + 0.7, Math.max(w.limit, w.start + 0.1)) * 1000) / 1000 }));
}

/** Mean "most replayed" value across a stretch, weighted by overlap. 0 when the curve is unknown. */
export function heatOver(heat: Heat[], from: number, to: number) {
  let sum = 0;
  for (const h of heat) sum += h.value * Math.max(0, Math.min(h.end, to) - Math.max(h.start, from));
  return to > from ? sum / (to - from) : 0;
}

/**
 * Stretches that start and end on a sentence edge, `least` to `most` seconds long, best measured first, none overlapping.
 * Measures only: replay heat, then how densely it is spoken. The agent still reads and chooses.
 */
export function windows(words: Word[], heat: Heat[], opts: { least?: number; most?: number; count?: number } = {}): Window[] {
  const { least = 25, most = 75, count = 12 } = opts;
  const all = sentences('source', words);
  const found: Window[] = [];
  for (let i = 0; i < all.length; i++) {
    let j = i;
    while (j < all.length - 1 && all[j].end - all[i].start < least) j++;
    const start = all[i].start, end = all[j].end;
    if (end - start < least || end - start > most) continue;
    const spoken = words.filter((w) => w.start >= start && w.end <= end).length;
    found.push({ start, end, heat: heatOver(heat, start, end), wordsPerSecond: spoken / (end - start), first: all[i].text.slice(0, 90) });
  }
  const rank = (w: Window) => (heat.length ? w.heat : 0) + w.wordsPerSecond / 100;
  const chosen: Window[] = [];
  for (const w of found.sort((a, b) => rank(b) - rank(a))) if (chosen.length < count && !chosen.some((c) => w.start < c.end && w.end > c.start)) chosen.push(w);
  return chosen.sort((a, b) => a.start - b.start);
}

interface Format { url?: string; format_note?: string; language?: string; vcodec?: string; acodec?: string; height?: number; abr?: number; tbr?: number; ext?: string; protocol?: string; http_headers?: Record<string, string> }
/** Direct stream addresses from the page data, so clips can be cut without starting the downloader again. */
export function streamsOf(info: { formats?: Format[] }, got = Date.now()): Streams | undefined {
  const all = (info.formats ?? []).filter((f) => f.url && /^https:/.test(f.url) && !/storyboard|mhtml/.test(f.ext ?? ''));
  const video = (f: Format) => f.vcodec && f.vcodec !== 'none';
  const audio = (f: Format) => f.acodec && f.acodec !== 'none';
  const best = (list: Format[], key: (f: Format) => number) => [...list].sort((a, b) => key(b) - key(a))[0];
  const picture = best(all.filter((f) => video(f) && !audio(f) && (f.height ?? 0) <= 1080 && /^https?$/.test(f.protocol ?? '')), (f) => (f.height ?? 0) * 10 + (/mp4/.test(f.ext ?? '') ? 5 : 0) + (f.tbr ?? 0) / 1e4);
  // Videos with dubbed tracks list them beside the original, often at a higher bitrate. Never take a dub: the speech is read from this sound.
  const dubbed = (f: Format) => /acont(=|%3D)dubbed/i.test(f.url ?? '') || /dubbed/i.test(f.format_note ?? '');
  const original = (f: Format) => /acont(=|%3D)original/i.test(f.url ?? '') || /original/i.test(f.format_note ?? '');
  const sound = best(all.filter((f) => audio(f) && !video(f) && !dubbed(f) && /^https?$/.test(f.protocol ?? '')), (f) => (original(f) ? 1000 : 0) + (f.abr ?? 0) + (/m4a/.test(f.ext ?? '') ? 1 : 0));
  if (picture && sound) return { video: { url: picture.url!, height: picture.height }, audio: { url: sound.url! }, headers: picture.http_headers ?? {}, got };
  const whole = best(all.filter((f) => video(f) && audio(f) && (f.height ?? 0) <= 1080), (f) => (f.height ?? 0));
  return whole ? { video: { url: whole.url!, height: whole.height }, headers: whole.http_headers ?? {}, got } : undefined;
}

export const cutArgs = (streams: Streams, from: number, length: number, out: string) => {
  const head = ['-v', 'error', '-y', ...(Object.keys(streams.headers).length ? ['-headers', Object.entries(streams.headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')] : [])];
  const inputs = [streams.video, ...(streams.audio ? [streams.audio] : [])].flatMap((x) => ['-ss', from.toFixed(2), '-i', x.url]);
  return [...head, ...inputs, '-t', length.toFixed(2), '-map', '0:v:0', '-map', streams.audio ? '1:a:0' : '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out];
};

/** Facts about whether the video can give what was asked. Measures only: the agent judges quality and tells the person. */
export function fit(words: Word[], heat: Heat[], wish: Wish) {
  const least = wish.least ?? 25, most = wish.most ?? 75;
  const room = windows(words, heat, { least, most, count: 500 });
  const hot = heat.length ? room.filter((w) => w.heat >= 0.5) : [];
  const spoken = words.length ? words.at(-1)!.end - words[0].start : 0;
  return { least, most, wanted: wish.clips, room: room.length, hot: hot.length, hasHeat: heat.length > 0, spoken: Math.round(spoken) };
}

export function fitText(f: ReturnType<typeof fit>) {
  const ask = `${f.wanted ?? 'any number of'} clips of ${f.least}–${f.most} s`;
  const lines = [`## Fit with the request (${ask})`, '', `- Non-overlapping stretches of that length that start and end on sentence edges: **${f.room}**${f.hasHeat ? `, of which ${f.hot} are above half the peak replay` : ''}.`];
  if (f.wanted !== undefined) lines.push(f.room >= f.wanted ? `- Enough room for ${f.wanted}. Whether ${f.wanted} are *good* is for you to judge from the transcript.` : `- **Short by ${f.wanted - f.room}.** Tell the person, and offer: fewer clips, a wider length range, or a longer source.`);
  lines.push('', 'Tell the person the result after reading the transcript: how many good clips you found, how that compares with what they asked for, and any change you suggest. Never pad to reach a number.', '');
  return lines.join('\n');
}

const level = (v: number) => ' ▁▂▃▄▅▆▇█'[Math.min(8, Math.round(v * 8))];

/** The transcript the agent reads: a time on each sentence, and the replay curve beside every minute. */
export function transcript(source: Pick<Source, 'title' | 'duration' | 'heat' | 'chapters' | 'words'>) {
  const lines: string[] = [`# ${source.title}`, '', `${clock(source.duration)} long. Heat ▁ to █ is how often viewers replay that minute${source.heat.length ? '' : ' (not published for this video)'}.`, ''];
  if (source.chapters.length) lines.push('Chapters: ' + source.chapters.map((c) => `${clock(c.start)} ${c.title}`).join(' · '), '');
  let minute = -1;
  const all: Sentence[] = sentences('source', source.words);
  for (const s of all) {
    const m = Math.floor(s.start / 60);
    if (m !== minute) { minute = m; lines.push('', `## ${clock(m * 60)}  ${source.heat.length ? level(heatOver(source.heat, m * 60, m * 60 + 60)) : ''}`.trimEnd(), ''); }
    lines.push(`[${clock(s.start)}] ${s.text}`);
  }
  return lines.join('\n') + '\n';
}

const run3 = (tool: string, args: string[]) => run(tool, ['--ignore-config', '--no-warnings', '--no-playlist', ...args]);
const tool = () => {
  const found = downloader();
  if (!found) throw new Error('the downloader is missing: get it on the Styles page first, or set RV_YTDLP');
  return found;
};

/** Where reading a video ahead of the agent stands. The page shows it, and a scan waits for it instead of reading twice. */
export interface Reading { state: 'reading' | 'done' | 'failed'; at: number; error?: string }
const READING = 'reading.json', FRESH = 3 * 3600e3;
export const readingOf = (work: string): Promise<Reading | null> => readFile(join(resolve(work), READING), 'utf8').then((t) => JSON.parse(t) as Reading, () => null);

/** Starts reading as soon as a link is added, while the person still chooses the look. Never throws: the agent's scan tries again. */
export async function readAhead(work: string, link: string) {
  const note = (r: Omit<Reading, 'at'>) => writeFile(join(resolve(work), READING), JSON.stringify({ ...r, at: Date.now() })).catch(() => {});
  await note({ state: 'reading' });
  try { await readPage(resolve(work), safeLink(link), 'en'); await note({ state: 'done' }); }
  catch (e) { await note({ state: 'failed', error: (e as Error).message }); }
}

/** Reads the video, or takes what was read a moment ago when the link was added, then measures it against the wish. No media is downloaded. */
export async function scan(work: string, link: string, language = 'en', wish: Wish = {}): Promise<Source & { windows: Window[]; fit?: ReturnType<typeof fit> }> {
  const url = safeLink(link);
  const dir = resolve(work);
  await mkdir(dir, { recursive: true });
  for (let ahead = await readingOf(dir); ahead?.state === 'reading' && Date.now() - ahead.at < 120_000; ahead = await readingOf(dir)) await new Promise((done) => setTimeout(done, 500));
  const kept = (await readingOf(dir))?.state === 'done' && ['en', 'auto'].includes(language)
    ? await Promise.all([readFile(join(dir, 'source.json'), 'utf8').then((t) => JSON.parse(t) as Source), stat(join(dir, 'source.json'))]).then(([s, info]) => (s.url === url && Date.now() - info.mtimeMs < FRESH ? s : null), () => null) : null;
  const source = kept ?? await readPage(dir, url, language), { words } = source;
  const found = words.length ? windows(words, source.heat, { least: wish.least, most: wish.most }) : [];
  const measured = words.length ? fit(words, source.heat, wish) : undefined;
  await writeFile(join(dir, 'candidates.md'), candidatesText(found, source, measured));
  await writeFile(join(dir, 'wish.json'), JSON.stringify(wish));
  return { ...source, windows: found, fit: measured };
}

/** What the page publishes about the video: its details, captions, chapters, replay curve and where its picture and sound are. */
async function readPage(dir: string, url: string, language: string): Promise<Source> {
  const yt = tool();
  // One extraction gets the metadata and the captions. Exact languages only: a pattern also fetches machine translations, which get rate limited.
  // Kept outside the folder, so a folder deleted meanwhile does not come back.
  const staging = await mkdtemp(join(tmpdir(), 'rv-page-'));
  try {
  const langs = language === 'auto' ? 'en,en-orig' : `${language},${language}-orig`;
  await run3(yt, ['--ignore-errors', '--skip-download', '--write-info-json', '--write-subs', '--write-auto-subs', '--sub-langs', langs, '--sub-format', 'json3', '-o', join(staging, 's'), '--', url]).catch(() => undefined);
  const info = JSON.parse(await readFile(join(staging, 's.info.json'), 'utf8').catch(() => { throw new Error('the page could not be read: it may be private, age-restricted or need a sign-in'); }));
  const file = (await readdir(staging)).filter((f) => f.endsWith('.json3')).sort((a, b) => Number(/-orig\./.test(b)) - Number(/-orig\./.test(a)))[0];
  const words = file ? parseCaptions(await readFile(join(staging, file), 'utf8')) : [];
  const source: Source = {
    url, id: String(info.id ?? ''), title: String(info.title ?? 'Untitled'), duration: Number(info.duration ?? 0),
    chapters: ((info.chapters ?? []) as { start_time: number; end_time: number; title: string }[]).map((c) => ({ start: c.start_time, end: c.end_time, title: c.title })),
    heat: ((info.heatmap ?? []) as { start_time: number; end_time: number; value: number }[]).map((h) => ({ start: h.start_time, end: h.end_time, value: h.value })),
    words, captions: words.length ? 'platform' : 'none',
  };
  await writeFile(join(dir, 'source.json'), JSON.stringify(source));
  const direct = streamsOf(info);
  if (direct) await writeFile(join(dir, 'streams.json'), JSON.stringify(direct)); else await rm(join(dir, 'streams.json'), { force: true });
  if (words.length) await writeFile(join(dir, 'transcript.md'), transcript(source));
  return source;
  } finally { await rm(staging, { recursive: true, force: true }); }
}

/** The longest hook line, in characters: about eight seconds of speech. */
const HOOK_CHARS = 160;
/** A person's own say on the picks: which to keep, another hook line, or a start and end moved to another sentence. */
export function editPicks(picks: Chosen[], wanted: { id?: unknown; start?: unknown; end?: unknown; headline?: unknown }[], words: Word[] = []): Chosen[] {
  return picks.flatMap((p) => {
    const mine = wanted.find((w) => String(w?.id) === p.id);
    if (!mine) return [];
    const start = Number.isFinite(Number(mine.start ?? NaN)) ? Number(mine.start) : p.start, end = Number.isFinite(Number(mine.end ?? NaN)) ? Number(mine.end) : p.end;
    if (end - start < 5 || end - start > 180) throw new Error(`clip ${p.id} would be ${Math.max(0, Math.round(end - start))} s: keep it between 5 and 180 s`);
    // The opening words tell the cut where to open, so they follow the start.
    const said = words.filter((w) => w.start >= start - 0.05).slice(0, 9).map((w) => w.text).join(' ').replace(/>>\s*/g, '');
    const headline = String(mine.headline ?? p.headline ?? '').replace(/[|\s]+/g, ' ').trim().slice(0, HOOK_CHARS);
    const { headline: _, ...rest } = p;
    return [{ ...rest, start, end, ...(Math.abs(start - p.start) > 0.05 && said && { hook: said.replace(/\|/g, '/') }), ...(headline && { headline }) }];
  });
}
export const picksText = (picks: Chosen[]) => picks.map((p) => [`${p.id} ${+p.start.toFixed(2)}-${+p.end.toFixed(2)}`, p.hook, p.why, ...(p.headline ? [p.headline] : [])].join(' | ')).join('\n') + '\n';

export function candidatesText(found: Window[], source: Pick<Source, 'heat' | 'captions'>, measured?: ReturnType<typeof fit>) {
  if (source.captions === 'none') return 'This video publishes no captions. Run `clip <dir> listen` to hear the audio (audio only, small), then read transcript.md.\n';
  return [
    '# Measured stretches (not choices)', '', `Each starts and ends on a sentence edge. Ranked by ${source.heat.length ? 'replay heat, then' : ''} how densely it is spoken. Read transcript.md and choose yourself; these only show where to look first.`, '',
    '| From | To | Length | Heat | Words/s | Starts with |', '| --- | --- | --- | --- | --- | --- |',
    ...found.map((w) => `| ${clock(w.start)} | ${clock(w.end)} | ${Math.round(w.end - w.start)} s | ${source.heat.length ? w.heat.toFixed(2) : '–'} | ${w.wordsPerSecond.toFixed(1)} | ${w.first.replace(/\|/g, '/')} |`), '',
    ...(measured ? [fitText(measured)] : []),
  ].join('\n');
}

/** For videos without captions: audio only, small, then the usual recogniser. Slower, so only when needed. */
export async function listen(work: string) {
  const dir = resolve(work);
  const source = JSON.parse(await readFile(join(dir, 'source.json'), 'utf8')) as Source;
  const { recognise } = await import('./autocut.ts');
  const audio = join(dir, 'audio.m4a');
  await run3(tool(), ['-f', 'worstaudio/worst', '--ffmpeg-location', FFMPEG, '-o', audio, '--', source.url]);
  source.words = await recognise(audio);
  source.captions = source.words.length ? 'platform' : 'none';
  await rm(audio, { force: true });
  await writeFile(join(dir, 'source.json'), JSON.stringify(source));
  await writeFile(join(dir, 'transcript.md'), transcript(source));
  const wish = JSON.parse(await readFile(join(dir, 'wish.json'), 'utf8').catch(() => '{}')) as Wish;
  await writeFile(join(dir, 'candidates.md'), candidatesText(windows(source.words, source.heat, { least: wish.least, most: wish.most }), source, source.words.length ? fit(source.words, source.heat, wish) : undefined));
  return source.words.length;
}

/** One pick a line: `01 12:30-13:20 | the opening words | why it works`. */
export function readPicks(text: string): Chosen[] {
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((line, n) => {
    const [head, hook = '', why = '', headline = ''] = line.split('|').map((p) => p.trim());
    const m = /^(?:(\S+)\s+)?([\d:.]+)\s*[-–]\s*([\d:.]+)$/.exec(head);
    if (!m) throw new Error(`pick ${n + 1}: write it as  01 12:30-13:20 | opening words | why | hook line, as spoken (optional)`);
    const start = seconds(m[2]), end = seconds(m[3]);
    if (end - start < 5 || end - start > 180) throw new Error(`pick ${n + 1}: ${Math.round(end - start)} s is not a short (5 to 180 s)`);
    return { id: (m[1] ?? String(n + 1)).replace(/[^\w-]/g, '').padStart(2, '0'), start, end, hook, why, ...(headline && { headline: headline.slice(0, HOOK_CHARS) }) };
  });
}

const PAD = 5;

/** Seconds into the clip where the opening words are said: their first words found among the heard ones near the start,
 *  else the start of the sentence nearest the planned start, else the planned start. */
export function openAt(heard: { text: string; start: number; end: number }[], hook: string | undefined, planned: number) {
  const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const want = (hook ?? '').split(/\s+/).map(bare).filter(Boolean).slice(0, 3);
  const near = heard.filter((w) => w.start < planned + 9);
  if (want.length >= 2) {
    // The match closest to where the clip was planned to open.
    const hits = near.map((_, i) => i).filter((i) => want.every((w, n) => bare(near[i + n]?.text ?? '') === w));
    const at = hits.sort((a, b) => Math.abs(near[a].start - planned) - Math.abs(near[b].start - planned))[0];
    if (at !== undefined) return Math.max(0, near[at].start - 0.12);
  }
  // No match: the first word after a sentence ends, within a couple of seconds either side.
  const starts = near.filter((w, i) => i === 0 || /[.!?]$/.test(near[i - 1].text)).filter((w) => Math.abs(w.start - planned) <= 4);
  const best = starts.sort((a, b) => Math.abs(a.start - planned) - Math.abs(b.start - planned))[0];
  return Math.max(0, best ? best.start - 0.12 : planned - 0.15);
}

const bareWord = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, '');
/** Where a line is said among the heard words, by its words. Published captions and our own hearing differ in a word or two, so most of them must match, not all.
 *  Looks from `after` seconds on, and takes the best match, the first of equals. */
export function findLine(heard: { text: string; start: number; end: number }[], line: string, after = 0): { start: number; end: number } | null {
  const want = line.split(/\s+/).map(bareWord).filter(Boolean), words = heard.filter((w) => w.start >= after - 0.05).map((w) => ({ ...w, bare: bareWord(w.text) })).filter((w) => w.bare);
  if (!want.length) return null;
  let best: { score: number; from: number; to: number } | null = null;
  for (let i = 0; i < words.length; i++) {
    // Walks both lines together, allowing a word missed or added on either side.
    let at = i, hits = 0, first = -1, last = -1;
    for (const w of want) {
      const found = words.slice(at, at + 3).findIndex((x) => x.bare === w);
      if (found < 0) continue;
      at += found; if (first < 0) first = at; last = at; hits++; at++;
    }
    const score = hits / want.length;
    // Of two equal finds, the shorter one: a repeated word just before the line is not its start.
    if (first === i && (!best || score > best.score + 1e-6 || (score > best.score - 1e-6 && last <= best.to && last - first < best.to - best.from))) best = { score, from: first, to: last };
  }
  return best && best.score >= (want.length <= 3 ? 1 : 0.7) ? { start: words[best.from].start, end: words[best.to].end } : null;
}

/** Seconds into the clip where it ends: the end of the sentence nearest the planned end, within a few seconds, else the plan. */
export function closeAt(heard: { text: string; start: number; end: number }[], planned: number) {
  const ends = heard.filter((w) => /[.!?]$/.test(w.text) && Math.abs(w.end - planned) <= 6);
  const best = ends.sort((a, b) => Math.abs(a.end - planned) - Math.abs(b.end - planned))[0];
  if (!best) return planned + 0.2;
  // The next sentence may follow at once: its first word is never let in.
  const next = heard.find((w) => w.start >= best.end - 0.01 && w !== best);
  return Math.min(best.end + 0.15, Math.max(best.end, (next?.start ?? Infinity) - 0.03));
}
export const rangeArgs = (url: string, pick: Chosen, out: string, duration: number) => [
  '--download-sections', `*${Math.max(0, pick.start - PAD).toFixed(2)}-${Math.min(duration || Infinity, pick.end + PAD).toFixed(2)}`, '--force-keyframes-at-cuts',
  '--concurrent-fragments', '4', '-f', 'bv*[height<=1080][protocol=https][vcodec^=avc1]+ba[protocol=https][format_note!*=?dubbed]/bv*[height<=1080][protocol=https]+ba[protocol=https][format_note!*=?dubbed]/bv*[height<=1080]+ba[format_note!*=?dubbed]/b[height<=1080]/b', '--merge-output-format', 'mp4', '--ffmpeg-location', FFMPEG, '-o', out, '--', url,
];

/** Refuses a list of picks that would make two clips write into one folder or cut the same seconds twice. */
export function checkPicks(picks: Chosen[], duration = 0) {
  if (!picks.length) throw new Error('no picks: write at least one line');
  const seen = new Set<string>();
  for (const p of picks) {
    if (seen.has(p.id)) throw new Error(`two picks are numbered ${p.id}: give each its own number`);
    seen.add(p.id);
    if (duration && p.start >= duration) throw new Error(`pick ${p.id} starts at ${clock(p.start)}, after the video ends (${clock(duration)})`);
  }
  const sorted = [...picks].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end - 0.5) throw new Error(`picks ${sorted[i - 1].id} and ${sorted[i].id} overlap: each moment can be in one clip only`);
  }
  return duration ? picks.map((p) => (p.end > duration ? { ...p, end: duration } : p)) : picks;
}

/** Where each clip of one long video stands, written beside its notes so the page and a second run can see it. */
export interface FetchState { [id: string]: { state: 'cutting' | 'editing' | 'done' | 'failed'; project: string; error?: string; at: number } }
const FETCH_STATE = 'fetch.json';
export const readFetchState = (work: string): Promise<FetchState> => readFile(join(resolve(work), FETCH_STATE), 'utf8').then((t) => JSON.parse(t) as FetchState, () => ({}));

/** Seconds of media in a file, or 0 when it cannot be read: a cut that was stopped half way is caught here. */
async function lengthOf(file: string) {
  const { FFPROBE } = await import('./exec.ts');
  const out = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).then(String, () => '');
  const n = Number.parseFloat(out);
  return Number.isFinite(n) ? n : 0;
}

async function clipOwner(project: string, source: Source, group?: string) {
  const made = await readFile(join(project, 'production', 'clip.json'), 'utf8')
    .then((t) => JSON.parse(t) as { group?: string; source?: string; start?: number; end?: number }, () => null);
  if (!made || made.group !== group) return null;
  if (made.source !== undefined) return made.source === source.url ? made : null;
  // Earlier clips only recorded the source URL in their production notes.
  const note = await readFile(join(project, 'production', 'clip.md'), 'utf8').catch(() => '');
  if (made.start === undefined || made.end === undefined) return null;
  const from = note.split('\n\n')[1];
  const suffix = ` (${source.url}), ${clock(made.start)}–${clock(made.end)} (the file holds ${PAD} s extra each side).`;
  return from?.startsWith('From ') && from.endsWith(suffix) ? made : null;
}

export interface Fetched { made: string[]; failed: { id: string; error: string }[] }

/** Downloads only the picked seconds, a few at a time, and makes a 9:16 project for each. One clip failing never stops the others; run it again to retry only the failed ones. */
export async function fetchPicks(work: string, picks: Chosen[], say: (line: string) => void = () => {}, at = 3, where: { into?: string; prefix?: string; ratio?: string; style?: string; template?: string; brief?: string } = {}): Promise<Fetched> {
  const dir = resolve(work);
  const source = JSON.parse(await readFile(join(dir, 'source.json'), 'utf8').catch(() => { throw new Error(`no scan in ${dir}: run clip scan first`); })) as Source;
  picks = checkPicks(picks, source.duration);
  const { createProject } = await import('./starter.ts');
  const streams = JSON.parse(await readFile(join(dir, 'streams.json'), 'utf8').catch(() => 'null')) as Streams | null;
  await writeFile(join(dir, 'picks.json'), JSON.stringify(picks, null, 2));
  const home = where.into ? resolve(where.into) : dir;
  const state = await readFetchState(dir);
  // A pick dropped from the list is forgotten, so the page does not wait for it.
  for (const id of Object.keys(state)) if (!picks.some((p) => p.id === id)) delete state[id];
  let saving = Promise.resolve();
  const mark = (id: string, entry: Omit<FetchState[string], 'at'>) => {
    state[id] = { ...entry, at: Date.now() };
    saving = saving.then(() => writeFile(join(dir, FETCH_STATE), JSON.stringify(state, null, 2))).catch(() => {});
    return saving;
  };
  const made: string[] = [];
  const failed: Fetched['failed'] = [];
  // Two clips are edited side by side where the computer has room for it; hearing one leaves most of its cores idle.
  const lanes: Promise<void>[] = Array.from({ length: availableParallelism() >= 8 && totalmem() >= 12 * 2 ** 30 ? 2 : 1 }, () => Promise.resolve());
  let next = 0;
  const queue = [...picks];
  // What the person chose on the setup page is saved beside the long video's notes; it decides every part of the edit.
  const { cleanSettings, resolve: resolveEdit, clipStyle } = await import('./clipStyles.ts');
  const chosenSettings = await readFile(join(dir, 'clipping.json'), 'utf8').then((t) => JSON.parse(t).settings as unknown, () => undefined);
  const chosen = chosenSettings ? resolveEdit(cleanSettings(chosenSettings)) : undefined;
  // A clip style is an edit made for clips; any other style is a talking-head style the person learned.
  const edit = chosen ?? clipStyle(where.style);

  const cut = async (p: Chosen, temporary: string) => {
    const from = Math.max(0, p.start - PAD), to = Math.min(source.duration || Infinity, p.end + PAD), want = to - from;
    // A cut that stopped half way must never be taken for a finished one: check its length, and clear it before any retry.
    const good = async () => (await lengthOf(temporary)) >= Math.min(want, p.end - p.start) * 0.9;
    await rm(temporary, { force: true });
    // Direct range reads first (no downloader start-up). Expired or refused: the downloader, which reads the page again.
    if (streams && Date.now() - streams.got < 4 * 3600e3) {
      const ok = await run(FFMPEG, cutArgs(streams, from, want, temporary)).then(() => true, () => false);
      if (ok && await good()) return;
      await rm(temporary, { force: true });
    }
    let last: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await run3(tool(), rangeArgs(source.url, p, temporary, source.duration));
        if (await good()) return;
        last = new Error('the download stopped before the end of the clip');
      } catch (error) { last = error; }
      await rm(temporary, { force: true });
    }
    const why = (last as Error)?.message?.split('\n').filter(Boolean).at(-1) ?? 'unknown error';
    throw new Error(/sign in|login|age|private|members/i.test(why) ? `the site refused the download (${why}). The video may need a sign-in.` : why);
  };

  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const project = join(home, `${where.prefix ?? 'clip'}-${p.id}`.replace(/[^\w-]/g, ''));
      const temporary = join(dir, `.fetch-${p.id}.mp4`);
      try {
        const owner = await clipOwner(project, source, where.prefix);
        if (existsSync(project) && !owner) throw new Error(`${project} already exists and is not a clip of this video`);
        if (owner?.start === p.start && owner.end === p.end && [undefined, 'done'].includes(state[p.id]?.state) && existsSync(join(project, 'assets', 'clip.mp4'))) {
          made.push(project);
          say(`clip ${p.id} already made: ${project}`);
          continue;
        }
        await mark(p.id, { state: 'cutting', project });
        await cut(p, temporary);
        // A clip made before from other times starts over, so no old cut, caption or effect is left in it.
        if (owner) await rm(project, { recursive: true, force: true });
        // Short form is 9:16; a wide video stays 16:9. Nothing else is offered for a clip.
        await createProject(project, where.ratio === '16:9' ? '16:9' : '9:16', 'blank');
        await mkdir(join(project, 'assets'), { recursive: true });
        await copyFile(temporary, join(project, 'assets', 'clip.mp4'));
        await mkdir(join(project, 'production'), { recursive: true });
        if (edit) await writeFile(join(project, 'production', 'clipstyle.json'), JSON.stringify({ id: edit.id, ...(chosenSettings !== undefined && { settings: chosenSettings }) }));
        else if (where.style) await writeFile(join(project, 'production', 'style.json'), JSON.stringify({ id: where.style }));
        await writeFile(join(project, 'production', 'clip.json'), JSON.stringify({ ...(where.prefix && { group: where.prefix }), source: source.url, id: p.id, start: p.start, end: p.end, hook: p.hook, ...(p.headline && { headline: p.headline }) }));
        await writeFile(join(project, 'production', 'clip.md'), `# Clip ${p.id}\n\nFrom ${source.title} (${source.url}), ${clock(p.start)}–${clock(p.end)} (the file holds ${PAD} s extra each side).\n\nOpens on: ${p.hook}\n\nWhy: ${p.why}\n${p.headline ? `\nHook line: ${p.headline}\n` : ''}`);
        const named = p.headline?.replaceAll('*', '');
        if (named) await import('./title.ts').then((t) => t.setTitle(project, named.length > 60 ? `${named.slice(0, 60).replace(/\s+\S*$/, '')}…` : named)).catch(() => {});
        made.push(project);
        await mark(p.id, { state: 'editing', project });
        say(`clip ${p.id} cut: ${project}`);
      } catch (error) {
        const message = (error as Error).message;
        failed.push({ id: p.id, error: message });
        await mark(p.id, { state: 'failed', project, error: message });
        say(`clip ${p.id} failed: ${message}`);
        continue;
      } finally { await rm(temporary, { force: true }); }
      // The cut becomes an edit: pauses and fillers out, punch-ins, hook title, then running captions.
      const pick = p, lane = next++ % lanes.length;
      lanes[lane] = lanes[lane].then(async () => {
        let note = '';
        try { note = await dress(project, pick.hook, home, where.template, edit); } catch (error) { note = (error as Error).message; }
        // The job file the agent finishes the clip from. A clip the app could not edit says how to make the cut by hand.
        try {
          const { queueEdit } = await import('./agentJobs.ts');
          const { projectStyle } = await import('./styles.ts');
          const applied = edit ? `${edit.name} edit, already applied by the app (${[edit.hook && 'the hook line first', edit.captions && 'captions', edit.punch !== 'off' && 'punch-ins', edit.move !== 'static' && 'camera moves', edit.transitions.length && 'transitions', (edit.whoosh || edit.boom) && 'sound effects'].filter(Boolean).join(', ') || 'cuts only'}). ${edit.brief}` : '';
          await queueEdit(home, project.slice(home.length + 1), await projectStyle(project), {
            brief: [applied, where.brief ?? ''].filter(Boolean).join('\n'),
            clip: { template: where.template || edit?.captions || undefined, sound: edit ? edit.whoosh || edit.boom : undefined, guide: edit?.guide, ...(note && { raw: { reason: note, from: Math.min(PAD, pick.start), to: Math.min(PAD, pick.start) + pick.end - pick.start } }) },
          });
        } catch { /* the clip stands without its job file */ }
        await mark(pick.id, { state: 'done', project, ...(note && { error: note }) });
        say(note ? `clip ${pick.id} could not be edited (${note}); the raw cut is in the project` : `clip ${pick.id} edited and captioned: ${project}`);
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(at, picks.length) }, worker));
  await Promise.all(lanes);
  await saving;
  return { made: made.sort(), failed };
}

/** Cuts one clip's pauses and fillers, then captions it, with the caption look the person set on the home page. Returns why it failed, or nothing. */
export async function dress(project: string, hook: string, home: string, template?: string, edit?: string | import('./clipStyles.ts').ClipStyle): Promise<string> {
  const { clipStyle, finish } = await import('./clipStyles.ts');
  const recipe = typeof edit === 'object' ? edit : clipStyle(edit);
  // A recipe from the setup page decides the captions, including none at all; a look named on its own wins for a plain style.
  const captions = recipe ? recipe.captions : template ?? null;
  template = recipe ? recipe.captions ?? undefined : template;
  const { autocut } = await import('./autocut.ts');
  const { generate } = await import('./subtitles.ts');
  const { clean, DEFAULTS } = await import('./captions.ts');
  let settings = DEFAULTS;
  try { settings = { ...clean(JSON.parse(await readFile(join(home, '.captions.json'), 'utf8'))), script: '' }; } catch { /* the defaults */ }
  // The video style the person chose sets the cuts and the caption look; a caption look they chose by name wins over both.
  try {
    const { projectStyle, cutSettings } = await import('./styles.ts');
    const style = await projectStyle(project);
    if (style) settings = cutSettings(settings, style);
    if (template) {
      const { find } = await import('./captionTemplates.ts');
      const { withLook } = await import('./captionConfig.ts');
      const picked = await find(home, template);
      if (picked) settings = withLook(settings, picked.id, picked.look);
    }
  } catch { /* the saved look */ }
  // A clip style sets the punch-ins, and its hook is drawn from the spoken words instead of a title box.
  if (recipe) settings = { ...settings, cuts: { ...settings.cuts, punch: recipe.punch, punchScale: recipe.punchScale, ...(recipe.cleanup ? {} : { fillers: false, gap: 1.5 }) } };
  // The picture is looked at while the sound is being heard: they use different parts of the computer.
  const { cameraCuts, faceTrack } = await import('./reframe.ts');
  const file = join(project, 'assets', 'clip.mp4');
  const looking = { cameras: cameraCuts(file).catch((): number[] => []), faces: faceTrack(file).catch(() => undefined) };
  // A clip is cut to exactly the moment that was picked, on word edges: the padding either side is there for the cut, not to be heard.
  const picked = await readFile(join(project, 'production', 'clip.json'), 'utf8').then((t) => JSON.parse(t) as { start: number; end: number; hook?: string; headline?: string; spans?: string; fixes?: { heard: string; said: string }[] }).catch(() => null);
  try {
    if (picked) {
      const { cutTo } = await import('./autocut.ts');
      const from = Math.max(0, picked.start - PAD);
      // The published captions can be a second or two off. The clip opens where the picked opening words are actually said.
      const { recogniseOnce } = await import('./autocut.ts');
      const heard = await recogniseOnce(join(project, 'assets', 'clip.mp4'), settings).catch(() => []);
      const cameras = await looking.cameras;
      const length = await lengthOf(join(project, 'assets', 'clip.mp4'));
      // The agent may have re-cut the clip since (clipEdit.ts): its own spans then stand.
      let spans = picked.spans;
      if (!spans) {
        const open = openAt(heard, picked.hook, picked.start - from), wanted = Math.max(open + 5, closeAt(heard, picked.end - from));
        const close = length ? Math.min(wanted, length - 0.05) : wanted;
        spans = `clip.mp4 ${open.toFixed(2)}-${close.toFixed(2)}`;
      }
      // The hook: that line plays first, then the clip starts. A line that already opens the clip is not said twice.
      const opens = Number(/\s([\d.]+)-/.exec(spans)?.[1] ?? 0), line = recipe?.hook && picked.headline ? findLine(heard, picked.headline) : null;
      const { COLD_SECONDS } = await import('./clipStyles.ts');
      if (line && line.start - opens > 1.5 && line.end - line.start <= COLD_SECONDS) spans = `clip.mp4 ${(line.start - 0.02).toFixed(2)}-${(line.end - 0.02).toFixed(2)} +0.18; ${spans}`;
      await cutTo(project, spans, settings, recipe?.shot ?? 3.5, cameras);
    } else await autocut(project, 'assets/clip.mp4', recipe ? '' : hook.slice(0, 90), undefined, settings);
  } catch (error) { return (error as Error).message; }
  // A wide recording in a tall frame: each shot moves across to whoever is speaking.
  try {
    // The project's player is brought up to date first: zooms aim at the speaker only in the current one.
    const { copyFile } = await import('node:fs/promises');
    await copyFile(new URL('../../templates/starter/assets/fx.js', import.meta.url), join(project, 'assets', 'fx.js')).catch(() => {});
    const { reframe } = await import('./reframe.ts');
    const { pictureBox } = await import('./clipStyles.ts');
    const { readRoot } = await import('./composition.ts');
    const box = recipe ? pictureBox(readRoot(await readFile(join(project, 'index.html'), 'utf8')), recipe.treatment) : undefined;
    await reframe(project, 'clip.mp4', { faces: looking.faces, box });
  } catch { /* the middle of the picture */ }
  // The cut stands even if captions cannot be made.
  if (captions !== null || !recipe) try {
    const { coldEnd } = await import('./clipStyles.ts');
    const cold = coldEnd(await readFile(join(project, 'compositions/cut.html'), 'utf8'));
    await generate(project, { settings, source: ['assets/clip.mp4'], ...(cold && { breaks: [cold] }), fixes: picked?.fixes });
  } catch (error) { return `cut, but no captions: ${(error as Error).message}`; }
  if (recipe) try { await finish(project, recipe); } catch (error) { return `cut, but the ${recipe.name} edit stopped: ${(error as Error).message}`; }
  return '';
}

/** Where a restyle of one long video's clips stands, written beside its notes so the page can show it. */
export interface Restyle { total: number; done: number; error?: string; at: number }

/** Puts other settings on every clip made from one long video. The cuts and the agent's graphics, B-roll and highlights stay; captions, hook, camera, colour and sounds are redone. */
export async function restyleClips(home: string, folder: string, settings: import('./clipStyles.ts').ClipSettings, clips: string[]) {
  const state = join(home, folder, 'restyle.json');
  const save = (r: Restyle) => writeFile(state, JSON.stringify(r));
  const run: Restyle = { total: clips.length, done: 0, at: Date.now() };
  await save(run);
  const { resolve: resolveEdit } = await import('./clipStyles.ts');
  const edit = resolveEdit(settings);
  for (const name of clips) {
    const project = join(home, name);
    try {
      await writeFile(join(project, 'production', 'clipstyle.json'), JSON.stringify({ id: edit.id, settings }));
      // The agent's own edit is tied to the words, so it is laid again over the new look.
      const { applyEdit } = await import('./clipEdit.ts');
      const { problem } = await applyEdit(project, home, edit);
      if (problem) run.error = problem;
    } catch (error) { run.error = (error as Error).message; }
    run.done++;
    await save(run);
  }
}
