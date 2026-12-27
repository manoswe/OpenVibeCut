import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIP_STYLES, HOOKS, cleanSettings, clipStyle, coldEnd, keyed, resolve, setLarge, settingsOf, treat, turn } from '../src/server/clipStyles.ts';
import { existsSync } from 'node:fs';
import { isHeadline, RVCAP } from '../src/captions/catalogue.ts';
import { glimpse } from '../src/server/clipTreatment.ts';
import { TEMPLATES } from '../src/server/captionConfig.ts';
import { joinShort, phrases, splitAt, splitLong } from '../src/server/autocut.ts';
import { placeFor, subject, subjectX } from '../src/server/reframe.ts';
import { parse } from '../src/server/composition.ts';

test('every clip edit names caption and headline looks that exist', () => {
  for (const s of CLIP_STYLES) {
    assert.ok(TEMPLATES.some((t) => t.id === s.captions && t.clip), `${s.id}: captions ${s.captions}`);
    assert.ok(isHeadline(s.hook!.look), `${s.id}: hook ${s.hook!.look}`);
    if (s.guide) assert.ok(existsSync(`styles/${s.guide}/SKILL.md`), `${s.id}: guide ${s.guide}`);
    assert.ok(s.shot >= 1.5 && s.every >= 1);
  }
  assert.equal(new Set(HOOKS.map(([id]) => id)).size, RVCAP.styles.length, 'every headline style is on offer for the hook');
  assert.equal(clipStyle('nope'), undefined);
});

const captions = (lines: [string, number, number][]) => `<template id="captions"><div id="captions-root" data-composition-id="captions" data-width="1080" data-height="1920" data-duration="20">
${lines.map(([text, start, end], i) => {
  const id = `cap-${String(i + 1).padStart(3, '0')}`;
  return `      <div id="${id}" class="clip" data-added="" data-start="${start}" data-duration="${end - start}" data-track-index="1" data-look="neue">
        <div id="${id}-t" data-added="" style="left:70px;top:1205px;width:940px;z-index:50;font-size:100px;line-height:1.2;text-align:center">${text}</div>
      </div>`;
}).join('\n')}
</div></template>`;

const canvas = (made: string) => made.replace('</div></template>', '      <canvas width="1080" height="1920"></canvas>\n</div></template>');
const spoken = (line: string, step = 0.4) => line.split(' ').map((text, i) => ({ text, start: i * step, end: i * step + step * 0.9 }));
const size = { width: 1080, height: 1920, duration: 20 };

test('the hook line is set phrase by phrase in the style, in place of the running captions, with the starred words as its key', () => {
  const made = canvas(captions([['I have to work', 0, 1.6], ['for twenty years', 1.6, 2.8], ['Next line', 3, 4]]));
  const out = setLarge(made, size, clipStyle('editors-cut')!, 0, 2.9, spoken('I have to work for twenty years'), 'I have to work for *twenty years*');
  const { clips, elements } = parse(out.made);
  assert.ok(out.ids.length >= 1);
  assert.deepEqual(clips.filter((c) => /^cap-0/.test(c.id)).map((c) => c.id), ['cap-003'], 'only the captions under the hook are gone');
  const words = out.ids.map((id) => elements.find((e) => e.id === `${id}-t`)!.text).join(' ').replace(/[|\s]+/g, ' ').trim();
  assert.equal(words, 'I have to work for twenty years', 'said word for word, nothing written');
  assert.match(out.made, /\| ?twenty years ?\|/);
  assert.match(out.made, /data-look="neon-serif"/);
  assert.equal(setLarge(made, size, clipStyle('editors-cut')!, 10, 12, spoken('nothing here')).ids.length, 0);
});

test('key words are written the way each look takes them', () => {
  assert.equal(keyed('neon-serif', ['it', 'is', 'eighty', 'times'], [2, 4]).replace(/\s+/g, ' ').trim(), 'it is | eighty times |');
  for (const s of CLIP_STYLES) assert.equal(keyed(s.hook!.look, ['work', 'for', 'twenty', 'years'], [2, 4]).replace(/[|*\s]+/g, ' ').trim(), 'work for twenty years', s.id);
});

test('without stars the word that says the most is the key, and a still never runs over two sentences', () => {
  const words = 'the entry salary has not changed'.split(' ');
  assert.deepEqual(turn(words), [4, 6]);
  assert.deepEqual(turn('it takes 20 years'.split(' ')), [2, 4]);
  const plain = (t: string) => t.replace(/[|*\s]+/g, ' ').trim();
  assert.equal(plain(glimpse('neon-serif', 'The entry salary has not changed. CEO salaries have rocketed')), 'CEO salaries have rocketed');
  assert.match(plain(glimpse('neon-serif', 'I work for *twenty years* for a house')), /twenty years$/);
  assert.equal(glimpse('neon-serif', ''), '');
});

test('the hook ends where the recording goes back', () => {
  const shot = (n: number, at: number, from: number) => `<video id="cut-s0${n}-footage" data-start="${at}" data-media-start="${from}">`;
  assert.equal(coldEnd(shot(1, 0, 56) + shot(2, 3.7, 5) + shot(3, 7, 9)), 3.7);
  assert.equal(coldEnd(shot(1, 0, 5) + shot(2, 3.7, 9)), 0);
  assert.equal(coldEnd(shot(1, 0, 5) + shot(2, 30, 1)), 0, 'a clip that goes back late did not open on a hook');
});

test('long shots split in the gap between words, so a short has something to punch into', () => {
  const words = Array.from({ length: 24 }, (_, i) => ({ text: i === 9 ? 'end.' : 'word', start: i * 0.5, end: i * 0.5 + 0.4 }));
  const parts = splitLong([{ start: 0, end: 12, words }], 3);
  assert.ok(parts.length >= 3);
  assert.equal(parts[0].start, 0);
  assert.equal(parts.at(-1)!.end, 12);
  for (let i = 1; i < parts.length; i++) {
    assert.equal(parts[i].start, parts[i - 1].end, 'nothing is lost between shots');
    // Every cut falls in a gap between two words.
    assert.ok(words.some((w, n) => words[n + 1] && parts[i].start > w.end && parts[i].start < words[n + 1].start));
  }
  assert.equal(splitLong([{ start: 0, end: 12, words }], 0).length, 1, 'no limit, no split');
});

test('the tall frame moves across to the face and stays inside the picture', () => {
  const W = 96, H = 54, P = W * H;
  // A grey room with a skin-toned face at a third of the way across.
  const frame = new Uint8Array(P * 3).fill(128);
  for (let y = 8; y < 24; y++) for (let x = 28; x < 36; x++) { frame[y * W + x] = 150; frame[P + y * W + x] = 105; frame[2 * P + y * W + x] = 155; }
  const x = subjectX([frame, frame, frame, frame], 0, 1)!;
  assert.ok(Math.abs(x - 0.33) < 0.05, String(x));
  const wide = { width: 1920, height: 1080 }, tall = { width: 1080, height: 1920 };
  assert.equal(placeFor(0.5, wide, tall), 50);
  assert.equal(placeFor(0, wide, tall), 0);
  assert.equal(placeFor(1, wide, tall), 100);
  assert.equal(placeFor(0.3, tall, tall), 50, 'nothing to move when the shapes match');
  assert.equal(subjectX([new Uint8Array(P * 3).fill(128)], 0, 1), undefined, 'no face, no move');
});

test('settings: every recipe round-trips, and bad input falls back to the default', () => {
  for (const r of CLIP_STYLES) {
    const settings = settingsOf(r);
    assert.deepEqual(cleanSettings(settings), settings, r.id);
    const edit = resolve(settings);
    assert.equal(edit.captions, r.captions);
    assert.equal(edit.punch, r.punch);
  }
  const bad = cleanSettings({ recipe: 'nope', captions: 7, hook: 'no-such-look', zoom: 'yes' });
  assert.equal(bad.captions, CLIP_STYLES[0].captions);
  assert.equal(bad.hook, CLIP_STYLES[0].hook?.look);
  assert.equal(bad.zoom, true);
  assert.equal(cleanSettings({ captions: 'neue' }, ['other']).captions, CLIP_STYLES[0].captions, 'a look that is not offered is not taken');
});

test('settings: each part off leaves that part out of the edit', () => {
  const off = resolve({ ...settingsOf(CLIP_STYLES[2]), captions: null, hook: null, zoom: false, camera: false, transition: 'none', sfx: false, cleanup: false });
  assert.equal(off.captions, null);
  assert.equal(off.hook, null);
  assert.equal(off.punch, 'off');
  assert.equal(off.move, 'static');
  assert.deepEqual(off.transitions, []);
  assert.equal(off.whoosh || off.boom, false);
  assert.equal(off.cleanup, false);
  const on = resolve({ ...settingsOf(CLIP_STYLES[0]), hook: HOOKS[1][0] });
  assert.equal(on.hook?.look, HOOKS[1][0]);
});

test('a look saved before these styles starts from the first, and keeps what was turned off', () => {
  const old = cleanSettings({ recipe: 'podcast', captions: 'lit', hook: null });
  assert.equal(old.recipe, CLIP_STYLES[0].id);
  assert.equal(old.captions, CLIP_STYLES[0].captions);
  assert.equal(old.hook, null);
});

test('a still skin-coloured wall loses to a face that moves', () => {
  const W = 96, H = 54, plane = W * H;
  const frame = (n: number) => {
    const f = new Uint8Array(plane * 3).fill(128);
    f.fill(30, 0, plane);
    const patch = (x0: number, x1: number, luma: number) => { for (let y = 10; y < 22; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; f[i] = luma; f[plane + i] = 100; f[plane * 2 + i] = 150; } };
    patch(70, 84, 120);                      // wood: the same every frame
    patch(14, 28, n % 2 ? 150 : 110);        // a face: its light changes as it talks
    return f;
  };
  const all = Array.from({ length: 8 }, (_, n) => frame(n));
  const found = subject(all, 0, 2.5)!;
  assert.ok(found.x < 0.4, `the moving face is on the left, not the wall (${found.x})`);
  assert.ok(found.y > 0.1 && found.y < 0.5);
});

test('a change of camera in the recording starts a shot of its own, without a flash at the edge', () => {
  const words = [{ text: 'one', start: 0.5, end: 1 }, { text: 'two', start: 1.2, end: 2 }, { text: 'three', start: 4.2, end: 5 }];
  const parts = splitAt([{ start: 0.1, end: 6, words }], [0.3, 3, 5.8]);
  assert.deepEqual(parts.map((p) => [p.start, p.end, !!p.fresh, p.words.length]), [[0.3, 3, false, 2], [3, 5.8, true, 1]]);
});

test('a shot too short to read joins its neighbour, unless a filler was cut between them', () => {
  const a = { src: 'assets/t.mp4', start: 0, end: 3, words: [{ text: 'one', start: 0, end: 2.9 }] }, b = { src: 'assets/t.mp4', start: 3.4, end: 3.9, words: [{ text: 'two', start: 3.4, end: 3.8 }] };
  assert.deepEqual(joinShort([a, b], {}).map((p) => [p.start, p.end]), [[0, 3.9]]);
  assert.equal(joinShort([a, b], { 't.mp4': [{ text: 'um', start: 3.05, end: 3.3 }] }).length, 2);
});

test('a caption never leaves its last word alone', () => {
  const say = (t: string) => t.split(' ').map((text, i) => ({ text, start: i, end: i + 0.9 }));
  assert.deepEqual(phrases(say('there is an amazing quote'), { words: 4, chars: 40 }).map((p) => p.text), ['there is an', 'amazing quote']);
});

test('a treatment grades every shot and lays one layer over them, however often it is applied', () => {
  const shot = `<div id="cut-q">\n      <video id="cut-s01-footage" class="clip" style="position:absolute;left:0px;top:0px;width:1080px;height:1920px;object-fit:cover;scale:1.08"></video>\n    </div>\n  </div>\n  <script>`;
  const size = { width: 1080, height: 1920, duration: 20 };
  for (const s of CLIP_STYLES) {
    const once = treat(shot, size, s.treatment);
    assert.equal(treat(once, size, s.treatment), once, s.id);
    assert.equal(once.match(/id="cut-look"/g)?.length, 1);
    assert.ok(once.includes(`data-grade="${s.treatment.grade}"`) && once.includes(`filter:${s.treatment.grade}`));
  }
  const page = { ...CLIP_STYLES[0].treatment, page: { colour: '#fff', radius: 0.03, tall: [0.0556, 0.262, 0.888, 0.5] as [number, number, number, number], wide: [0.1, 0.1, 0.8, 0.8] as [number, number, number, number] } };
  assert.match(treat(shot, size, page), /left:60px;top:503px;width:959px;height:960px/);
});
