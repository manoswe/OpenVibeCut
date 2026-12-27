import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from '../src/server/composition.ts';
import { timelineXml } from '../src/server/interchange.ts';

test('timeline interchange preserves source trims, overlays, and separate sound', () => {
  const { clips } = parse(`<video class="clip" id="a" src="assets/a b.mov" data-start="0" data-duration="4" data-media-start="2" data-has-audio="true"></video>
    <img class="clip" id="b" src="assets/detail.png" data-start="1" data-duration="2">`);
  const main = { width: 1080, height: 1920, duration: 4, audio: { src: 'assets/music.wav', volume: 1 }, sounds: [] };
  const exportXml = (fc: boolean) => timelineXml('/tmp/a&b', main, clips, 30, fc);
  const fc = exportXml(true);
  assert.match(fc, /a&amp;b/);
  assert.match(fc, /a%20b.mov/);
  assert.match(fc, /lane="1" offset="0\/30s" start="60\/30s"/);
  assert.match(fc, /lane="2" offset="30\/30s"/);
  assert.match(fc, /lane="-3"/);
  const xml = exportXml(false);
  assert.equal(xml.match(/<track>/g)?.length, 4);
  assert.match(xml, /<in>60<\/in><out>180<\/out>/);
  assert.match(xml, /<stillframe>TRUE/);
});

import { titles, subtitles } from '../src/server/titles.ts';
import { compose } from '../src/server/motionLayer.ts';

test('overlapping caption, single digit and motion label remain separate editable titles', () => {
  const main = { width: 1080, height: 1920, duration: 4, audio: null, sounds: [] };
  const caption = parse('<div id="cap-001" class="clip" data-start="0.5" data-duration="2"><div id="cap-001-t">A &amp; B</div></div>', true);
  const graphic = parse(compose([{ kind: 'heading', text: '3', sub: 'tips', mood: 'plain', at: 1, length: 2 }], main), true);
  const list = titles([caption, graphic], main);
  assert.equal(subtitles(list), '1\n00:00:00,500 --> 00:00:02,500\nA & B\n\n');
  const fc = timelineXml('/tmp/test', main, [], 30, true, list);
  assert.match(fc, />3<\/text-style>/);
  assert.match(fc, /A &amp; B/);
  assert.match(fc, /keyframeAnimation/);
  assert.equal(fc.match(/<title ref=/g)?.length, 3);
  assert.match(fc, /asset-clip ref="plate/);
  const xml = timelineXml('/tmp/test', main, [], 30, false, list);
  assert.equal(xml.match(/<generatoritem /g)?.length, 3);
  assert.match(xml, /<value>TIPS<\/value>/);
  assert.match(xml, /<keyframe>/);
});

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { writeMattes } from '../src/server/titles.ts';
import { classify } from '../src/server/visualPortable.ts';

test('portable labels retain aliases and discard low-confidence predictions', () => {
  const names = ['automobile, car', 'hammer', 'coffee', 'microphone'];
  assert.deepEqual(classify([1000,0,0,0], names), { labels: 'automobile', related: 'car' });
  assert.deepEqual(classify([0,0,0,0], names), { labels: '', related: '' });
});

test('motion export preserves transparent rounded plates, spring scale and animated opacity', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ovc-export-'));
  try {
    const main = { width: 1080, height: 1920, duration: 4, audio: null, sounds: [] };
    const panel = parse(compose([{ kind: 'heading', text: '3', sub: 'tips', mood: 'plain', at: 1, length: 2 }], main), true);
    const list = titles([panel], main);
    await writeMattes(root, list, main.width, main.height);
    const dir = join(root, 'exports', 'graphics');
    const files = await readdir(dir);
    assert.equal(files.length, 1);
    const image = await sharp(join(dir, files[0])).raw().toBuffer();
    assert.equal(image[(810*1080+90)*4+3], 0);
    assert.ok(Math.abs(image[(960*1080+540)*4+3] - 209) <= 1);
    const fc = timelineXml(root, main, [], 30, true, list);
    assert.ok(fc.includes(files[0]));
    assert.match(fc, /scale="0.55 0.55"/);
    assert.match(fc, /<param name="amount">/);
    assert.doesNotMatch(fc, /█/);
    const xml = timelineXml(root, main, [], 30, false, list);
    assert.ok(xml.includes(files[0]));
    assert.match(xml, /<parameterid>opacity/);
    assert.match(xml, /<parameterid>center/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
