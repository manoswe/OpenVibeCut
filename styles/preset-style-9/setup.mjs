// Everything a Field Notes video needs, in one command. Run it again with --keep once you have seen the layers: the slow part is not repeated.
//   node <this folder>/setup.mjs <project-dir> --source assets/talk.mp4 --spans "11.76-17.40, 18.02-27.46" --page
//   node <this folder>/setup.mjs <project-dir> --keep "0,1690 1080,1690 1080,1920 0,1920" --fill down
// It cuts the take, cuts out the speaker, paints the room behind them, measures the head, and puts the words on the clock of the cut.
//   --source, --spans   the footage, and the parts to keep in order, in its own seconds. Leave out --spans to keep all of it
//   --focus  where the speaker stands across a landscape picture, 0 to 1
//   --keep   outline, in 1080x1920 pixels, of still things in front of the room: a desk, a microphone. Several: join with " / "
//   --fill   how the room is painted in behind the speaker: "across" (default) or "down" for panels, slats and curtains
//   --page   writes index.html ready for the edit. The one that was there is kept in production/
import { copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url)), need = createRequire(import.meta.url);
const { positionals: [project], values } = parseArgs({ allowPositionals: true, options: { source: { type: 'string' }, spans: { type: 'string' }, focus: { type: 'string', default: '0.5' }, keep: { type: 'string' }, fill: { type: 'string', default: 'across' }, page: { type: 'boolean' } } });
if (!project) throw new Error('say which project: node setup.mjs <project-dir> --source assets/talk.mp4');
const root = resolve(project), assets = join(root, 'assets'), notes = join(root, 'production'), W = 1080, H = 1920, EDGE = 160;
const ffmpeg = need('ffmpeg-static'), ffprobe = need('@ffprobe-installer/ffprobe').path;
const run = (args) => execFileSync(ffmpeg, ['-v', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 29 });
const lengthOf = (file) => Number(execFileSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]));
await mkdir(join(assets, 'fonts'), { recursive: true });
await mkdir(notes, { recursive: true });
const archivo = join(dirname(need.resolve('@fontsource-variable/archivo/package.json')), 'files/archivo-latin-wdth-normal.woff2');
await copyFile(join(here, 'kit.js'), join(assets, 'fieldnotes.js'));
await copyFile(join(here, '../../templates/starter/assets/gsap.min.js'), join(assets, 'gsap.min.js'));
await copyFile(archivo, join(assets, 'fonts/archivo-latin-wdth-normal.woff2'));
const engine = ['../../src/captions/styles.js', '../../lib/captions/styles.js'].map((f) => join(here, f)).find(existsSync);
if (engine) await writeFile(join(assets, 'rvcap.js'), `${await readFile(engine, 'utf8')}\nwindow.RVCAP.loadFonts('assets/fonts');\n`);

if (values.source) {
  const source = resolve(root, values.source), whole = lengthOf(source);
  const spans = (values.spans ?? `0-${whole}`).split(/[,;]/).map((s) => s.trim()).filter(Boolean).map((s) => s.split('-').map(Number));
  for (const [a, b] of spans) if (!(a >= 0 && b > a && b <= whole + 0.1)) throw new Error(`--spans: "${a}-${b}" is not inside the ${whole.toFixed(2)} s of ${values.source}`);
  const focus = Math.max(0, Math.min(1, Number(values.focus) || 0));
  const parts = spans.map(([a, b], i) => `[0:v]trim=${a}:${b},setpts=PTS-STARTPTS,fps=30,scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:(iw-${W})*${focus}:(ih-${H})/2,setsar=1[v${i}];[0:a]atrim=${a}:${b},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=${(b - a - 0.03).toFixed(3)}:d=0.03[a${i}]`);
  run(['-i', source, '-filter_complex', `${parts.join(';')};${spans.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${spans.length}:v=1:a=1[v][a]`, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '15', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', join(assets, 'take.mp4')]);
  run(['-i', join(assets, 'take.mp4'), '-vn', '-c:a', 'copy', join(assets, 'voice.m4a')]);
  await Promise.all(['cutout.webm', 'front.webm', 'plate.jpg'].map((f) => rm(join(assets, f), { force: true })));

  // What was heard, moved onto the clock of the cut: captions, camera and graphics are all timed from this.
  const folder = join(notes, 'brain/words'), saved = (await readdir(folder).catch(() => [])).find((f) => f.startsWith(`${basename(source)}.`));
  if (saved) {
    const heard = JSON.parse(await readFile(join(folder, saved), 'utf8')).words, words = [];
    let clock = 0;
    for (const [a, b] of spans) {
      for (const w of heard) { const middle = (w.start + w.end) / 2; if (middle >= a && middle < b) words.push({ text: w.text, start: +(clock + Math.max(0, w.start - a)).toFixed(2), end: +(clock + Math.min(b, w.end) - a).toFixed(2) }); }
      clock += b - a;
    }
    await writeFile(join(notes, 'words.json'), JSON.stringify(words));
    console.log(`Words, in seconds of the cut (production/words.json):\n${words.map((w) => `${w.start.toFixed(2)} ${w.text}`).join('  ')}\n`);
  } else console.log('No transcript of this file yet. Run "brain <project> build" and then this command again, so every word has its time.\n');
}

if (existsSync(join(assets, 'take.mp4')) && !existsSync(join(assets, 'cutout.webm'))) {
  const small = join(assets, '.take-720.mp4'), part = join(assets, '.cutout-part.webm'), long = lengthOf(join(assets, 'take.mp4'));
  run(['-i', join(assets, 'take.mp4'), '-an', '-vf', 'scale=720:-2', '-crf', '14', small]);
  console.log(`Cutting out the speaker: ${long.toFixed(1)} s of video, about ${Math.max(1, Math.round(long * 25 / 60))} min on a recent computer without a graphics card.`);
  execFileSync(process.execPath, [join(dirname(need.resolve('hyperframes/package.json')), 'bin/hyperframes.mjs'), 'remove-background', small, '-o', part], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, DO_NOT_TRACK: '1', HYPERFRAMES_NO_TELEMETRY: '1', HYPERFRAMES_FFMPEG_PATH: ffmpeg, HYPERFRAMES_FFPROBE_PATH: ffprobe, PATH: `${dirname(ffmpeg)}:${dirname(ffprobe)}:${process.env.PATH}` } });
  await rename(part, join(assets, 'cutout.webm'));
  await rm(small, { force: true });
}

const take = join(assets, 'take.mp4'), cutout = join(assets, 'cutout.webm');
if (existsSync(take) && existsSync(cutout)) {
  const sharp = need('sharp');
  const shapes = (values.keep ?? '').split('/').map((s) => s.trim()).filter(Boolean);
  if (shapes.some((s) => !/^[\d\s.,-]+$/.test(s))) throw new Error('--keep is a list of points: "0,1690 1080,1690 1080,1920 0,1920"');
  const keep = join(assets, 'keep.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/>${shapes.map((s) => `<polygon points="${s}" fill="#fff"/>`).join('')}</svg>`)).blur(1.2).png().toFile(keep);
  run(['-i', take, '-c:v', 'libvpx-vp9', '-i', cutout, '-loop', '1', '-i', keep, '-filter_complex',
    `[0:v]scale=${W}:${H},format=yuv420p[v];[1:v]alphaextract,scale=${W}:${H}:flags=bicubic,format=gray[a];[2:v]format=gray[k];[a][k]blend=all_mode=lighten:shortest=1[m];[v][m]alphamerge[o]`,
    '-map', '[o]', '-an', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '20', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '6', '-row-mt', '1', '-auto-alt-ref', '0', join(assets, 'front.webm')]);

  // The room behind them, from one frame: every hidden pixel is painted from the nearest part of the room that can be seen.
  const pixels = run(['-ss', '1', '-i', take, '-frames:v', '1', '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const alpha = run(['-c:v', 'libvpx-vp9', '-ss', '1', '-i', join(assets, 'front.webm'), '-frames:v', '1', '-vf', 'alphaextract,dilation,dilation,dilation,dilation,dilation,dilation,dilation,dilation', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const hidden = (x, y) => alpha[y * W + x] > 12, plate = Buffer.from(pixels);
  const copy = (to, from) => { for (let c = 0; c < 3; c++) plate[to * 3 + c] = pixels[from * 3 + c]; };
  if (values.fill === 'down') {
    for (let x = 0; x < W; x++) {
      let top = 0;
      while (top < H && !hidden(x, top)) top++;
      const span = Math.max(1, top - 1);
      for (let y = top; y < H; y++) { const r = (y - top) % (2 * span); copy(y * W + x, (r < span ? span - r : r - span) * W + x); }
    }
  } else {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!hidden(x, y)) continue;
      let l = x, r = x;
      while (l >= 0 && hidden(l, y)) l--;
      while (r < W && hidden(r, y)) r++;
      const mix = l < 0 ? 1 : r >= W ? 0 : (x - l) / (r - l), a = (y * W + (l < 0 ? Math.min(r, W - 1) : l)) * 3, b = (y * W + (r >= W ? Math.max(l, 0) : r)) * 3;
      for (let c = 0; c < 3; c++) plate[(y * W + x) * 3 + c] = pixels[a + c] * (1 - mix) + pixels[b + c] * mix;
    }
  }
  // Room to spare on every side, so the camera can turn without finding the edge of the picture.
  await sharp(plate, { raw: { width: W, height: H, channels: 3 } }).extend({ top: EDGE, bottom: EDGE, left: EDGE, right: EDGE, extendWith: 'mirror' }).jpeg({ quality: 92 }).toFile(join(assets, 'plate.jpg'));

  // Is this footage right for the style? Measured on small copies: the head from the cut-out, the camera from the room around the speaker.
  const w = 180, h = 320, small = `fps=4,scale=${w}:${h}`, masks = run(['-c:v', 'libvpx-vp9', '-i', cutout, '-vf', `fps=4,alphaextract,scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']), views = run(['-i', take, '-vf', small, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const size = w * h, frames = Math.min(masks.length, views.length) / size | 0, tops = [], middles = [], widths = [];
  let moved = 0, seen = 0;
  for (let f = 0; f < frames; f++) {
    const on = (x, y) => masks[f * size + y * w + x] > 128, row = (y) => { let n = 0; for (let x = 0; x < w; x++) n += on(x, y); return n; };
    let top = 0;
    while (top < h && row(top) < 5) top++;
    if (top < h) {
      let sum = 0, n = 0, left = w, right = 0;
      for (let y = top; y < Math.min(h, top + 45); y++) for (let x = 0; x < w; x++) if (on(x, y)) { sum += x; n++; left = Math.min(left, x); right = Math.max(right, x); }
      tops.push(top / h); middles.push(sum / n / w); widths.push((right - left) / w);
    }
    if (f) for (let p = 0; p < size; p++) if (masks[p] < 10 && masks[f * size + p] < 10) { moved += Math.abs(views[f * size + p] - views[p]); seen++; }
  }
  const mid = (list) => list.sort((a, b) => a - b)[list.length >> 1] ?? 0.3, top = mid(tops) * H, x = Math.round(mid(middles) * W), wide = mid(widths) * W, half = Math.round(wide * 0.64), drift = seen ? moved / seen : 0;
  if (!tops.length) throw new Error('No person was found in the take, so there is nothing to build around.');
  await sharp({ create: { width: 1620, height: 960, channels: 3, background: '#3366ff' } }).composite([
    { input: await sharp(run(['-c:v', 'libvpx-vp9', '-ss', String(Math.min(1, frames / 8)), '-i', join(assets, 'front.webm'), '-frames:v', '1', '-vf', 'scale=540:960', '-c:v', 'png', '-f', 'image2pipe', '-pix_fmt', 'rgba', '-'])).toBuffer(), left: 0, top: 0 },
    { input: await sharp(run(['-c:v', 'libvpx-vp9', '-ss', String(frames / 4 * 0.8), '-i', join(assets, 'front.webm'), '-frames:v', '1', '-vf', 'scale=540:960', '-c:v', 'png', '-f', 'image2pipe', '-pix_fmt', 'rgba', '-'])).toBuffer(), left: 540, top: 0 },
    { input: await sharp(join(assets, 'plate.jpg')).resize(540, 960, { fit: 'cover' }).toBuffer(), left: 1080, top: 0 },
  ]).jpeg({ quality: 88 }).toFile(join(notes, 'layers.jpg'));
  console.log(`Look at production/layers.jpg now: the speaker early and late in the take, and the room without them.
duration: ${lengthOf(take).toFixed(2)}
head: [${x}, ${Math.round(top + half)}, ${half}]
top of the head: ${Math.round(top)} px. A word behind it reads best with its middle at y: ${Math.max(150, Math.round(top - 60))}; a lit wall row at y: ${Math.max(130, Math.round(top - 95))}.`);
  if (top < 170) console.log('WARNING: hardly any room above the head. Use orbit, dial, piece and window. Leave out word and wall, or start from a wider take.');
  if (drift > 9) console.log(`WARNING: the camera or the room moves (${drift.toFixed(1)} of 255). The painted room will not match: keep "room" under 0.3 and blur over 10, or choose another style.`);
  if (wide > 0.62 * W) console.log('WARNING: the face fills most of the frame. Stay under a zoom of 1.3, and leave out orbit.');
} else console.log('Kit and font are in. Next: run this with --source.');

if (values.page) {
  const long = existsSync(take) ? lengthOf(take).toFixed(2) : '10', index = join(root, 'index.html');
  if (existsSync(index)) { const kept = join(notes, 'index.before-field-notes.html'); if (!existsSync(kept)) await copyFile(index, kept); }
  await mkdir(join(root, 'compositions'), { recursive: true });
  await writeFile(index, `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${basename(root)}</title>
    <style>
      html,body{margin:0;background:#0b0908;width:1080px;height:1920px;overflow:hidden}
      #main > * { position:absolute; left:0; top:0; width:1080px; height:1920px; }
    </style>
    <script src="assets/gsap.min.js"></script>
    <script src="assets/fieldnotes.js"></script>
    <script src="assets/rvcap.js"></script>
  </head>
  <body>
    <div id="main" data-composition-id="main" data-start="0" data-duration="${long}" data-width="1080" data-height="1920" data-fps="30">
      <div id="field"></div>
      <div id="front-take"><video id="take" class="clip" data-start="0" data-duration="${long}" data-track-index="1" src="assets/front.webm" muted playsinline></video></div>
      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${long}" data-track-index="5" data-track-kind="captions" data-width="1080" data-height="1920"></div>
      <audio id="voice" data-start="0" data-duration="${long}" data-track-index="6" data-volume="1" src="assets/voice.m4a"></audio>
    </div>
    <script src="field.js"></script>
  </body>
</html>
`);
  if (!existsSync(join(root, 'field.js'))) await writeFile(join(root, 'field.js'), `// The edit: camera, light and what stands around the speaker. Fill it in from production/beats.md.
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
FIELD.build(document.getElementById('field'), tl, {
  duration: ${long}, accent: '#ff5a24', head: [540, 620, 300],
  camera: [{ t: 0, zoom: 1.05 }, { t: ${long}, zoom: 1.15, by: 'push' }],
  light: [{ t: 0, room: 0.85, blur: 3 }],
  things: [],
});
window.__timelines.main = tl;
`);
  console.log('index.html and field.js are ready. Copy the head line above into field.js.');
}
