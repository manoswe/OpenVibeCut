// What a clip style does to the picture, kept free of server code: the video and the app's own preview are drawn from the same values.
import { ALL } from '../captions/catalogue.ts';

/** What is done to the picture itself: one grade, a shade behind the words, or the picture set in a page with the words outside it. */
export interface Treatment {
  /** A CSS filter over the footage, so every shot looks like one shoot. */
  grade: string;
  /** How dark the frame goes behind the headline and the captions, 0 to 1. */
  shade: { top: number; bottom: number };
  /** The picture in a page of one colour: its box as shares of the frame, for a tall and for a wide video. */
  page?: { colour: string; radius: number; tall: [number, number, number, number]; wide: [number, number, number, number] };
  /** Where the middle of the first line of the hook, and of the captions, sit, as shares of the height: tall, wide. */
  headline: [number, number]; captions: [number, number];
  /** Size of the hook, of highlighted lines and of the key words, against the size their look was drawn at. */
  size: number;
  /** The clip style whose type and colours the graphics are drawn in (src/effects/clip.js). */
  skin?: string;
  /** The one colour for the words the agent lights up. */
  accent?: string;
}

/** The shade behind the words as a CSS background: eased, so no edge shows. */
export function shadeOf({ shade }: Pick<Treatment, 'shade'>) {
  const eased = (dark: number, to: string, high: number) => `linear-gradient(${to},rgba(6,7,9,${dark}) 0%,rgba(6,7,9,${(dark * 0.74).toFixed(3)}) ${Math.round(high * 0.3)}%,rgba(6,7,9,${(dark * 0.3).toFixed(3)}) ${Math.round(high * 0.65)}%,rgba(6,7,9,0) ${high}%)`;
  return [shade.top && eased(shade.top, 'to bottom', 34), shade.bottom && eased(shade.bottom, 'to top', 52)].filter(Boolean).join(',') || 'none';
}

/** Words on a page are dark and words on footage are light, whatever look the person mixed in. */
export function inkFor(look: string, flow: boolean, page: boolean): { dark?: true; base?: string } {
  return !page || look.startsWith('trail-') ? {} : flow ? { dark: true } : { base: '#111214' };
}

export const SMALL = new Set("a an the and or but so if of to in on at by for from with into than then that this these those there there's here it it's its is are was were be been am do does did have has had i i'm i've you you're we we're they they're he she my your our their his her me us them as not no just very really will would can could should about like before after when where while because until which who what how there's get got".split(' '));
export const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}%']+/gu, '');
/** Words of one caption with a run of them set as its key: written the way the look takes it. */
export function keyed(look: string, words: string[], [from, to]: [number, number]) {
  const lines = ALL.find((s) => s.id === look)?.lines ?? [], hero = lines.reduce((best, l, i) => (l.h > lines[best].h ? i : best), 0);
  const lead = words.slice(0, from).join(' '), key = words.slice(from, to).join(' '), tail = words.slice(to).join(' ');
  if (from === to) return lines.length > 1 ? [words.join(' '), ...lines.slice(1).map(() => '')].join(' | ') : words.join(' ');
  if (lines.length === 3 && hero === 1) return `${lead} | ${key} | ${tail}`;
  if (lines.length === 2 && hero === 1) return `${lead} | ${`${key} ${tail}`.trim()}`;
  if (!lines.length) return `${lead} *${key}* ${tail}`.trim();
  return words.join(' ');
}
/** How much a word says on its own: a figure most, then the longer ones; everyday nouns hardly anything. */
const EVERYDAY = new Set('years year people person thing things way going lot time work before consider something someone actually basically maybe period sort kind'.split(' '));
const weight = (w: string) => { const b = bare(w); return !b || SMALL.has(b) ? 0 : /\d/.test(b) ? 12 : EVERYDAY.has(b) ? 2 : Math.min(b.length, 11); };
/** What a phrase turns on when nobody said: the word that says the most, with what follows it when that is short. */
export function turn(words: string[]): [number, number] {
  let at = words.length - 1;
  words.forEach((w, i) => { if (weight(w) >= Math.max(1, weight(words[at]))) at = i; });
  if (at > 0 && /^(not|no|never|\d.*)$/i.test(bare(words[at - 1]))) at--;
  if (words.slice(at).join(' ').length <= 17) return [at, words.length];
  // Too long to take whole: the word and what belongs to it, as "twenty years", up to the next small word.
  let to = at + 1;
  while (to < words.length && !SMALL.has(bare(words[to])) && words.slice(at, to + 1).join(' ').length <= 14) to++;
  return [at, to];
}
/** The few words of a line a still can show: the phrase around what it turns on, written for the look. */
export function glimpse(look: string, line: string) {
  // One phrase of the line, never the end of one and the start of the next: the one with the agent's stars, else the one that says the most.
  const phrases = line.split(/(?<=[.!?;:,])\s+/).map((p) => p.trim()).filter(Boolean);
  if (!phrases.length) return '';
  const best = phrases.reduce((a, b) => { const score = (p: string) => (p.includes('*') ? 100 : 0) + Math.max(...p.split(/\s+/).map(weight)); return score(b) > score(a) ? b : a; });
  const stars = /\*([^*]+)\*/.exec(best), tidy = (s: string) => s.replaceAll('*', '').split(/\s+/).filter(Boolean).map((w) => w.replace(/[,;:.]+$/, ''));
  const words = tidy(best), before = stars ? tidy(best.slice(0, stars.index)).length : 0;
  const [from, to] = stars ? [before, before + tidy(stars[1]).length] : turn(words), first = Math.max(0, Math.min(from, to - 5));
  return keyed(look, words.slice(first, to), [from - first, to - first]);
}
