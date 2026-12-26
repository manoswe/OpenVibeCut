// Writes the captions from a short list, timed from the words that were heard. Every word gets its own time.
//   node <this folder>/captions.mjs <project-dir>      reads production/captions.txt and production/words.json
// production/captions.txt has one caption per line, in the order they are said:
//   think about what it | actually |
//   - costs                                  a line that starts with "-" is said and not captioned: it stands behind the speaker
//   your time. {colour=#ff5a24 size=150}     settings: top, size, colour, base, keep=true to hold until the next caption
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.'), at = (f) => join(root, f);
const words = JSON.parse(await readFile(at('production/words.json'), 'utf8'));
const long = Number(/data-duration="([\d.]+)"/.exec(await readFile(at('index.html'), 'utf8'))[1]);
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), safe = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const lines = (await readFile(at('production/captions.txt'), 'utf8')).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

let next = 0;
const made = lines.map((line) => {
  const skip = line.startsWith('-'), set = Object.fromEntries([...(/\{([^}]*)\}/.exec(line)?.[1] ?? '').matchAll(/(\w+)=(\S+)/g)].map(([, k, v]) => [k, v])), text = line.replace(/^-/, '').replace(/\{[^}]*\}/, '').trim();
  for (const k of ['colour', 'base']) if (set[k] && !/^#[0-9a-f]{6}$/i.test(set[k])) throw new Error(`"${line}": ${k} is a colour such as #ff5a24`);
  const said = text.replaceAll('|', ' ').split(/\s+/).filter((w) => plain(w)), first = next;
  const off = said.findIndex((w, i) => !words[first + i]);
  if (off >= 0) throw new Error(`"${line}": there are no words left in production/words.json for "${said[off]}"`);
  next += said.length;
  const heard = words.slice(first, next), wrong = said.filter((w, i) => plain(w) !== plain(heard[i].text));
  if (wrong.length) console.log(`Check: "${text.replaceAll('|', '').trim()}" was heard as "${heard.map((w) => w.text).join(' ')}"`);
  return { skip, set, text: text.includes('|') ? text : `| ${text} |`, heard };
});
if (next < words.length) console.log(`Not in the list: "${words.slice(next).map((w) => w.text).join(' ')}"`);

const clips = made.flatMap((c, i) => {
  if (c.skip || !c.heard.length) return [];
  const start = Math.max(0, c.heard[0].start - 0.04), follow = made[i + 1]?.heard[0], limit = follow ? follow.start - 0.04 : long, end = c.set.keep || !follow ? limit : Math.min(limit, c.heard.at(-1).end + 0.35);
  return [{ ...c, start, end }];
}).map((c, i) => {
  const id = `cap-${String(i + 1).padStart(3, '0')}`, n = (k, d) => (Number.isFinite(Number(c.set[k])) && c.set[k] ? Number(c.set[k]) : d);
  return `      <div id="${id}" class="clip" data-added="" data-start="${c.start.toFixed(2)}" data-duration="${(c.end - c.start).toFixed(2)}" data-track-index="1" data-look="field-wide" data-colour="${c.set.colour ?? '#fff8ee'}"${c.set.base ? ` data-base="${c.set.base}"` : ''} data-words="${c.heard.map((w) => Math.max(0, w.start - c.start).toFixed(2)).join(' ')}">
        <div id="${id}-t" data-added="" style="left:60px;top:${n('top', 1330)}px;width:960px;z-index:50;font-size:${n('size', 112)}px;line-height:1.2;text-align:center">${safe(c.text)}</div>
      </div>`;
});
await mkdir(at('compositions'), { recursive: true });
await writeFile(at('compositions/captions.html'), `<template>
  <style>
    #caps { position:absolute; left:0; top:0; width:1080px; height:1920px; overflow:hidden; pointer-events:none; }
    #caps .clip { left:0; top:0; width:1080px; height:1920px; }
    #caps .clip div { position:absolute; box-sizing:border-box; -webkit-text-fill-color:transparent; }
    #caps canvas { position:absolute; left:0; top:0; width:1080px; height:1920px; z-index:60; }
  </style>
  <div id="root" data-composition-id="captions" data-width="1080" data-height="1920" style="position:absolute;inset:0">
    <div id="caps" data-captions="">
${clips.join('\n')}
      <canvas width="1080" height="1920"></canvas>
    </div>
  </div>
  <script>window.RVCAP.mount('captions', ${long});</script>
</template>
`);
console.log(`${clips.length} captions written.`);
