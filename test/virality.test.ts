import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FACTORS, readGrades, replayRank, scoreOf, scorePicks, scoresFor, scoresText, type Grades } from '../src/server/virality.ts';

const say = (text: string, from = 0) => text.split(' ').map((t, i) => ({ text: t, start: from + i * 0.5, end: from + i * 0.5 + 0.4 }));
const words = say('Hiring early was the worst thing we did and it nearly closed the company in one year', 10);
const pick = { id: '01', start: 10, end: 20, hook: 'Hiring early was', why: 'w' };
const grades = (grade: number, quote?: string): Grades[string] => Object.fromEntries(FACTORS.filter((f) => !f.measured).map((f) => [f.id, { grade, why: 'because', ...(quote && { quote }) }]));
const part = (s: ReturnType<typeof scoreOf>, id: string) => s.parts.find((p) => p.id === id);

test('the weights add up to 100, and the total runs the whole scale', () => {
  assert.equal(FACTORS.reduce((n, f) => n + f.weight, 0), 100);
  assert.equal(scoreOf(pick, grades(10, 'worst thing we did'), { words, heat: [] }, false).total, 100);
  assert.equal(scoreOf(pick, grades(0), { words, heat: [] }, false).total, 0);
});

test('a high grade needs words that are really said in the moment', () => {
  for (const quote of [undefined, 'we sold everything and moved abroad']) {
    const s = scoreOf(pick, grades(9, quote), { words, heat: [] }, false);
    assert.equal(part(s, 'emotion')?.grade, 6);
    assert.ok(part(s, 'emotion')?.held);
    assert.equal(part(s, 'hook')?.grade, 9, 'the hook is checked by what is heard first instead');
  }
  assert.equal(part(scoreOf(pick, grades(9, 'nearly closed the company'), { words, heat: [] }, false), 'emotion')?.held, undefined);
  assert.equal(part(scoreOf({ ...pick, end: 15 }, grades(9, 'nearly closed the company'), { words, heat: [] }, false), 'emotion')?.grade, 6, 'said, but outside the moment');
});

test('the hook is judged on what is heard first', () => {
  const slow = say('So um hiring early was the worst thing we did', 10), from = { words: slow, heat: [] };
  const pick = { id: '01', start: 10, end: 20, hook: 'So um hiring', why: 'w' };
  assert.equal(part(scoreOf({ ...pick, hook: 'hiring early was' }, grades(9), from, true), 'hook')?.grade, 9, 'the cut leaves the filler out');
  const line = { ...pick, headline: 'the *worst* thing we did' };
  assert.equal(part(scoreOf(pick, grades(9), from, true), 'hook')?.grade, 4);
  assert.equal(part(scoreOf(line, grades(9), from, true), 'hook')?.grade, 9, 'the hook line plays first');
  assert.equal(part(scoreOf(line, grades(9), from, false), 'hook')?.grade, 4, 'the person wants no hook');
  assert.match(part(scoreOf({ ...pick, headline: 'never said at all' }, grades(9), { words, heat: [] }, true), 'hook')?.held ?? '', /not found/);
  assert.equal(part(scoreOf({ ...pick, hook: 'Something changed that' }, grades(9), { words: say('Something changed that year', 10), heat: [] }, true), 'hook')?.grade, 9, '"Something" is not "so"');
});

test('replay ranks a moment within its own video, and is left out when unknown', () => {
  const heat = Array.from({ length: 10 }, (_, i) => ({ start: i * 10, end: i * 10 + 10, value: i / 10 }));
  assert.ok(replayRank(heat, 90, 100)! > 0.95);
  assert.ok(replayRank(heat, 0, 10)! < 0.05);
  assert.equal(replayRank(heat.map((h) => ({ ...h, value: 0.4 })), 20, 30), 0.5, 'a flat curve says nothing either way');
  assert.equal(replayRank([], 0, 10), null);
  const s = scoreOf(pick, grades(5), { words, heat: [] }, false);
  assert.equal(part(s, 'replay'), undefined);
  assert.equal(s.total, 50);
});

test('grades that are missing or out of range are named', () => {
  assert.throws(() => readGrades('{', ['01']), /not valid JSON/);
  assert.throws(() => readGrades('{"01":{"hook":{"grade":11,"why":"x"}}}', ['01']), /01 hook: a grade from 0 to 10[\s\S]*01 surprise/);
  assert.throws(() => readGrades(JSON.stringify({ '01': { ...grades(5), hook: { grade: null, why: 'x' } } }), ['01']), /01 hook/);
});

test('scores are kept best first, and a moment changed later is marked', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'rv-score-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const second = { ...pick, id: '02', start: 30, end: 40 };
  assert.deepEqual(await scoresFor(work, [pick]), {}, 'older folders have none');
  await writeFile(join(work, 'source.json'), JSON.stringify({ words, heat: [] }));
  await writeFile(join(work, 'grades.json'), JSON.stringify({ '01': grades(4), '02': grades(6) }));
  const scored = await scorePicks(work, [pick, second]);
  assert.deepEqual(scored.map((s) => [s.id, s.total]), [['02', 60], ['01', 40]]);
  assert.match(scoresText(scored), /02 {2}60\/100[\s\S]*No replay curve/);
  const now = await scoresFor(work, [pick, { ...second, end: 44 }]);
  assert.deepEqual([now['01'].stale, now['02'].stale, now['02'].total], [undefined, true, 60]);
  assert.deepEqual(await scoresFor(work, [{ ...pick, start: 300, end: 330 }]), {}, 'the same number on another moment has no score');
});
