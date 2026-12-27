import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { parse } from '../src/server/composition.ts';
import { aim, cleanEdit, mark } from '../src/server/clipEdit.ts';
import { findLine } from '../src/server/clipper.ts';
import { clipStyle } from '../src/server/clipStyles.ts';
import { correct } from '../src/server/subtitles.ts';

const heard = (line: string, from = 0) => line.split(' ').map((text, i) => ({ text, start: from + i * 0.4, end: from + i * 0.4 + 0.35 }));

test('a line is found where it is said, tightly, and not when it is not said', () => {
  const words = [...heard('I will I will buy a house.'), ...heard('Housing is unaffordable now.', 5)];
  assert.equal(findLine(words, 'I will buy a house')!.start, 0.8, 'not from the false start');
  assert.equal(findLine(words, 'unaffordable')!.start, 5.8);
  assert.equal(findLine(words, 'I will buy a house', 4), null);
  assert.equal(findLine(words, 'salaries went up'), null);
});

test('an edit is read strictly: what is missing or outside the project is refused', () => {
  assert.deepEqual(cleanEdit(undefined), { marks: [], highlights: [], fixes: [], frames: [], graphics: [], broll: [] });
  assert.throws(() => cleanEdit({ graphics: [{ effect: 'clip-number' }] }), /"from" is missing/);
  assert.throws(() => cleanEdit({ graphics: [{ effect: 'no-such-effect', from: 'a' }] }));
  assert.throws(() => cleanEdit({ frames: [{ from: 'a', at: [2, 0], zoom: 3 }] }), /from 0 to 1/);
  for (const file of ['../../secret.jpg', 'notes.txt', '']) assert.throws(() => cleanEdit({ broll: [{ from: 'a', file }] }), /picture or video/);
});

test('words heard wrong are put right in the time of the old ones', () => {
  const words = heard('a times of india report.');
  assert.equal(correct(words, 'times of india', 'Times of India'), 1);
  assert.equal(words.map((w) => w.text).join(' '), 'a Times of India report.');
  assert.equal(words[1].start, 0.4);
  assert.equal(correct(words, 'not here', 'x'), 0);
});

test('a shot aimed by hand always fills its frame', () => {
  const box = { left: 0, top: 0, width: 1080, height: 1920 }, tag = '<video class="clip" style="position:absolute;left:0px;top:0px;width:1080px;height:1920px;object-fit:cover">';
  for (const at of [[0, 0], [1, 1], [0.5, 0.5]] as [number, number][]) {
    const [l, t, w, h] = /left:(-?\d+)px;top:(-?\d+)px;width:(\d+)px;height:(\d+)px/.exec(aim(tag, at, 4, box, 16 / 9))!.slice(1).map(Number);
    assert.ok(l <= 0 && t <= 0 && l + w >= 1079 && t + h >= 1919, String(at));
  }
});

test('a marked word takes the key look of the style, and a phrase nobody said is left alone', () => {
  const made = `<template id="captions"><div id="captions-root" data-composition-id="captions" data-width="1080" data-height="1920" data-duration="20">
      <div id="cap-001" class="clip" data-added="" data-start="0" data-duration="2" data-track-index="1" data-look="neue">
        <div id="cap-001-t" data-added="" style="left:70px;top:1205px;width:940px;z-index:50;font-size:100px;line-height:1.2;text-align:center">grown eighty times</div>
      </div>
</div></template>`, size = { width: 1080, height: 1920, duration: 20 };
  const out = mark(made, size, 'eighty times', { start: 0.4, end: 1.5 }, clipStyle('field-notes')!)!;
  assert.match(out, /data-look="field-wide"/);
  assert.equal(parse(out).elements.find((e) => e.id === 'cap-001-t')!.text!.replace(/[|\s]+/g, ' ').trim(), 'grown eighty times');
  assert.equal(mark(made, size, 'something else', { start: 0.4, end: 1.5 }, clipStyle('field-notes')!), null);
});

test('the effects engine is one valid script', () => {
  const engine = /const ENGINE = ([\s\S]*?);\n/.exec(readFileSync('src/server/effects.ts', 'utf8'))![1];
  const files = [...engine.matchAll(/effects\/([\w-]+\.js)/g)].map((m) => m[1]);
  const all = files.length ? files : [...engine.matchAll(/'([\w-]+)(?:\.js)?'/g)].map((m) => `${m[1]}.js`);
  assert.ok(all.includes('clip.js') && all.includes('runtime.js'), all.join());
  new Script(all.map((f) => readFileSync(`src/effects/${f}`, 'utf8')).join('\n'));
});
