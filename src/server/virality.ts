import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Word } from './autocut.ts';
import { clock } from './brain.ts';
import { cleanSettings, COLD_SECONDS } from './clipStyles.ts';
import { findLine, heatOver, openAt, type Chosen, type Heat, type Source } from './clipper.ts';

// How likely a moment is to spread, from 0 to 100.
//   The agent grades what has to be understood (grades.json), each high grade with the words that earn it.
//   The app checks those words are really said, adds what viewers replayed, and does the sum. The agent never writes the total.
// What is scored, and why each part weighs what it does: skills/clipper/virality.md. The weights are judgement, not a fitted model.

export type FactorId = 'hook' | 'hold' | 'emotion' | 'share' | 'surprise' | 'replay';
export const FACTORS: { id: FactorId; name: string; weight: number; measured?: boolean }[] = [
  { id: 'hook', name: 'Hook', weight: 25 },
  { id: 'hold', name: 'Holds to the end', weight: 20 },
  { id: 'emotion', name: 'Strong feeling', weight: 15 },
  { id: 'share', name: 'Worth sending', weight: 15 },
  { id: 'surprise', name: 'Surprise', weight: 10 },
  { id: 'replay', name: 'Replayed by viewers', weight: 15, measured: true },
];
const GRADED = FACTORS.filter((f) => !f.measured);

export interface Grade { grade: number; why: string; quote?: string }
export type Grades = Record<string, Partial<Record<FactorId, Grade>>>;
export interface Part { id: FactorId; name: string; weight: number; grade: number; why: string; /** Why the app lowered the agent's grade. */ held?: string }
export interface Score { total: number; parts: Part[]; /** The moment was changed after it was scored. */ stale?: boolean }
/** A score with the moment it was given to, so a later change to the moment is noticed. */
type Kept = Score & Pick<Chosen, 'id' | 'start' | 'end' | 'headline'>;

const GRADES = 'grades.json', SCORES = 'scores.json';
/** The highest grade a claim can have when the words behind it were not found, or the clip opens badly. */
const UNPROVEN = 6, WEAK_OPENING = 4;
const FILLER = /^(so|and|but|um+|uh+|erm*|yeah|yes|okay|ok|like|well|right|you know|i mean)\b/i;
const spoken = (text: string) => text.replace(/>>|\[[^\]]*\]|\*/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim();

/** Reads the agent's grades. Every pick needs all of them, so no part is left out unnoticed. */
export function readGrades(text: string, ids: string[]): Grades {
  let raw: Record<string, Record<string, { grade?: unknown; why?: unknown; quote?: unknown } | undefined> | undefined>;
  try { raw = JSON.parse(text); } catch (e) { throw new Error(`${GRADES} is not valid JSON: ${(e as Error).message}`); }
  const out: Grades = {}, wrong: string[] = [];
  for (const id of ids) {
    out[id] = {};
    for (const f of GRADED) {
      const g = raw?.[id]?.[f.id];
      if (typeof g?.grade !== 'number' || !(g.grade >= 0 && g.grade <= 10)) { wrong.push(`${id} ${f.id}: a grade from 0 to 10`); continue; }
      const why = String(g.why ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), quote = String(g.quote ?? '').trim().slice(0, 300);
      if (!why) { wrong.push(`${id} ${f.id}: why, in one line`); continue; }
      out[id][f.id] = { grade: g.grade, why, ...(quote && { quote }) };
    }
  }
  if (wrong.length) throw new Error(`${GRADES} is missing:\n${wrong.map((w) => `- ${w}`).join('\n')}`);
  return out;
}

/** The share of this video's stretches of the same length that were replayed less, 0 to 1. Null when the site publishes no curve. */
export function replayRank(heat: Heat[], start: number, end: number): number | null {
  if (!heat.length || end <= start) return null;
  const last = Math.max(...heat.map((h) => h.end)), length = end - start, mine = heatOver(heat, start, end);
  let below = 0, count = 0;
  for (let at = 0; at + length <= last; at += Math.max(1, last / 1000)) {
    const other = heatOver(heat, at, at + length);
    below += Math.abs(other - mine) < 1e-6 ? 0.5 : other < mine ? 1 : 0;
    count++;
  }
  return count ? below / count : null;
}

/** One moment's score. `opens` says whether the hook line plays first, which decides what the viewer hears in the first seconds. */
export function scoreOf(pick: Chosen, grades: Grades[string], source: { words: Word[]; heat: Heat[] }, opens: boolean): Score {
  const said = source.words.filter((w) => w.start >= pick.start - 0.3 && w.start < pick.end + 0.3);
  // The cut opens where the picked opening words are said, not at the exact second written down, so that is what is judged.
  const around = source.words.filter((w) => w.start >= pick.start - 5 && w.start < pick.end);
  const from = openAt(around, pick.hook, pick.start), opening = around.filter((w) => w.start >= from);
  const parts: Part[] = [];
  for (const f of GRADED) {
    const g = grades[f.id];
    if (!g) throw new Error(`pick ${pick.id} has no ${f.id} grade`);
    let limit = 10, held = '';
    if (f.id === 'hook') {
      // What is judged is what is heard first: the hook line if it can be played, otherwise the clip's own first words.
      const line = opens && pick.headline ? spoken(pick.headline) : '', found = line && said.length ? findLine(said, line) : null;
      const plays = !!line && (!said.length || (!!found && found.end - found.start <= COLD_SECONDS));
      const first = plays ? line : spoken(opening.length ? opening.slice(0, 12).map((w) => w.text).join(' ') : pick.hook);
      if (line && !plays) { limit = UNPROVEN; held = found ? `The hook line is longer than ${COLD_SECONDS} s, so it will not play first` : 'The hook line was not found in this moment, so it will not play first'; }
      const filler = FILLER.exec(first)?.[0];
      if (filler) { limit = WEAK_OPENING; held = `Opens on “${filler.toLowerCase()}”`; }
    } else if (g.grade > UNPROVEN && said.length && !(g.quote && findLine(said, spoken(g.quote)))) {
      limit = UNPROVEN; held = g.quote ? 'The words given for this were not found in the moment' : 'No words from the moment were given for this';
    }
    parts.push({ id: f.id, name: f.name, weight: f.weight, grade: Math.min(g.grade, limit), why: g.why, ...(g.grade > limit && { held }) });
  }
  const rank = replayRank(source.heat, pick.start, pick.end), replay = FACTORS.find((f) => f.id === 'replay')!;
  // Without a replay curve that part is left out and the others carry its weight: nothing is guessed.
  if (rank !== null) parts.push({ id: 'replay', name: replay.name, weight: replay.weight, grade: Math.round(rank * 100) / 10, why: `Replayed more than ${Math.round(rank * 100)}% of this video` });
  const weight = parts.reduce((n, p) => n + p.weight, 0);
  return { total: Math.round(parts.reduce((n, p) => n + p.grade * p.weight, 0) / weight * 10), parts };
}

/** Scores the picks from the agent's grades and keeps the result for the page. Best first. */
export async function scorePicks(work: string, picks: Chosen[]): Promise<Kept[]> {
  const dir = resolve(work), read = (file: string) => readFile(join(dir, file), 'utf8');
  const source = JSON.parse(await read('source.json').catch(() => { throw new Error(`no scan in ${dir}: run clip scan first`); })) as Source;
  const grades = readGrades(await read(GRADES).catch(() => { throw new Error(`write ${join(dir, GRADES)} first: see skills/clipper/virality.md`); }), picks.map((p) => p.id));
  const settings = await read('clipping.json').then((t) => JSON.parse(t).settings as unknown, () => undefined);
  const opens = !!settings && !!cleanSettings(settings).hook;
  const scored = picks.map((p): Kept => ({ id: p.id, start: p.start, end: p.end, ...(p.headline && { headline: p.headline }), ...scoreOf(p, grades[p.id], { words: source.words ?? [], heat: source.heat ?? [] }, opens) }))
    .sort((a, b) => b.total - a.total);
  await writeFile(join(dir, SCORES), JSON.stringify(scored, null, 2));
  return scored;
}

/** The kept scores by pick. A moment whose times or hook line have changed since keeps its score, marked stale. */
export async function scoresFor(work: string, picks: Chosen[]): Promise<Record<string, Score>> {
  const kept = await readFile(join(resolve(work), SCORES), 'utf8').then((t) => JSON.parse(t) as Kept[], () => []);
  if (!Array.isArray(kept)) return {};
  return Object.fromEntries(picks.flatMap((p) => {
    const s = kept.find((k) => k?.id === p.id);
    if (!s || !Number.isFinite(s.total) || !Array.isArray(s.parts)) return [];
    // The same number on an entirely different moment is another pick, not a changed one.
    if (s.end <= p.start || s.start >= p.end) return [];
    const stale = Math.abs(s.start - p.start) > 0.05 || Math.abs(s.end - p.end) > 0.05 || (s.headline ?? '') !== (p.headline ?? '');
    return [[p.id, { total: s.total, parts: s.parts, ...(stale && { stale }) }]];
  }));
}

/** What the agent reads after scoring: each total, the part that costs the most points, and every grade the app lowered. */
export function scoresText(scored: Kept[]) {
  const lines = scored.flatMap((s) => {
    const cost = (p: Part) => (10 - p.grade) * p.weight, weakest = [...s.parts].sort((a, b) => cost(b) - cost(a))[0];
    return [
      `${s.id}  ${s.total}/100  ${clock(s.start)}-${clock(s.end)}  ${s.parts.map((p) => `${p.id} ${p.grade}`).join(', ')}`,
      `    costs the most: ${weakest.id} (${weakest.why})`,
      ...s.parts.filter((p) => p.held).map((p) => `    ${p.id} held at ${p.grade}: ${p.held}`),
    ];
  });
  return [...lines, ...(scored.some((s) => s.parts.some((p) => p.id === 'replay')) ? [] : ['No replay curve for this video: that part is left out.'])].join('\n');
}
