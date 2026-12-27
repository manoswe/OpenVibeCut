import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Composition } from './composition.ts';

export const escapeXml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const px = (s: string, fallback: number) => s?.endsWith('px') ? parseFloat(s) : fallback;

export function titles(panels: Composition[], { width, height, duration }: { width: number; height: number; duration: number }) {
  return panels.flatMap(panel => {
    const clips = new Map(panel.clips.map(c => [c.id, c]));
    return panel.elements.flatMap(e => {
      const clip = clips.get(e.clip), s = e.style;
      if (!clip || e.scripted || s.display === 'none') return [];
      const caption = /^cap-\d+$/.test(e.clip);
      const plate = /^mg-\d+-(plate|rule)$/.test(e.id) && s.background !== 'transparent';
      if (!plate && !e.text) return [];
      const delay = (e.anim?.delay ?? 0) - (clip.start === 0 && e.anim ? 0.45 : 0);
      const start = Math.max(0, clip.start + Math.max(0, delay)), end = Math.min(duration, clip.start + clip.duration);
      if (!(end > start)) return [];
      const size = px(s['font-size'], plate ? 100 : 64);
      const w = px(s.width, width), h = px(s.height, size * 1.2);
      const color = (plate ? s.background : s.color) ?? '';
      const alpha = color.startsWith('rgba(') ? parseFloat(color.split(',')[3]) : 1;
      const rgb = /^#[a-f\d]{6}$/i.test(color) ? [1,3,5].map(i => parseInt(color.slice(i,i+2),16))
        : color.startsWith('rgba(') ? color.slice(5).split(',').slice(0,3).map(Number) : [255,255,255];
      const content = s['text-transform'] === 'uppercase' ? e.text?.toUpperCase() : e.text;
      const layer = { caption, plate, start, end, size, rgb, alpha, text: content ?? '',
        w, h, radius: px(s['border-radius'], 0), bold: Number(s['font-weight']) >= 600,
        how: e.anim?.how, elapsed: Math.max(0, -delay),
        font: s['font-family']?.split(',')[0].replace(/['"]/g, '') || 'Helvetica',
        x: px(s.left, 0) + w/2 - width/2, y: px(s.top, (height-h)/2) + h/2 - height/2,
        anim: e.anim?.duration ?? 0 };
      if (/^mg-\d+-figure$/.test(e.id) && s['border-radius'] === '50%' && /^#[a-f\d]{6}$/i.test(s.background)) {
        const fill = [1,3,5].map(i => parseInt(s.background.slice(i,i+2),16));
        return [{ ...layer, plate: true, text: '', rgb: fill, radius: Math.min(w,h)/2 }, layer];
      }
      return [layer];
    });
  });
}

type Title = ReturnType<typeof titles>[number];
export function subtitles(list: Title[]) {
  const stamp = (s: number) => {
    const ms = Math.round(s*1000);
    return [Math.floor(ms/3600000), Math.floor(ms/60000)%60, Math.floor(ms/1000)%60].map(n => String(n).padStart(2,'0')).join(':') + ',' + String(ms%1000).padStart(3,'0');
  };
  return list.filter(t => t.caption).sort((a,b) => a.start-b.start).map((t,i) =>
    `${i+1}\n${stamp(t.start)} --> ${stamp(t.end)}\n${t.text}\n\n`).join('');
}

export const basicTitle = '<effect id="basic" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>';

// Center each matte on a transparent sequence-sized canvas so both importers use the same pivot.
function matte(t: Title, width: number, height: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="${(width-t.w)/2}" y="${(height-t.h)/2}" width="${t.w}" height="${t.h}" rx="${t.radius}" fill="rgb(${t.rgb.join(',')})" fill-opacity="${t.alpha}"/></svg>`;
  const file = createHash('sha256').update(svg).digest('hex').slice(0,24) + '.png';
  return { svg, file };
}

export async function writeMattes(root: string, list: Title[], width: number, height: number) {
  const plates = list.filter(t => t.plate);
  if (!plates.length) return;
  if (!(width > 0 && height > 0 && width*height <= 4096*4096*2)) throw new Error('Unsupported graphic dimensions');
  const { default: sharp } = await import('sharp');
  const dir = join(root, 'exports', 'graphics');
  await mkdir(dir, { recursive: true });
  const done = new Set<string>();
  for (const t of plates) {
    const { file, svg } = matte(t, width, height);
    if (done.has(file)) continue;
    await sharp(Buffer.from(svg)).png().toFile(join(dir, file));
    done.add(file);
  }
}

// Sample the entrance and exit curves used by FX.motion, leaving the middle hold unkeyed.
function movement(t: Title, length: number, fps: number) {
  const keys = [];
  for (let f = 0; f < length; f++) {
    const seconds = f/fps + t.elapsed;
    const remaining = (length-f)/fps;
    if (f && seconds > t.anim + 1/fps && remaining > 0.28 + 1/fps) continue;
    const p = t.anim ? Math.min(1, seconds/t.anim) : 1;
    const tail = p === 1 ? 0 : 2**(-9*p);
    const spring = p === 1 ? 0 : Math.exp(-7*p)*Math.cos(11*p);
    const leave = t.how ? Math.max(0, 1-remaining/0.28)**2 : 0;
    const zoom = 1 + 0.05*leave;
    let x = t.x, y = t.y, scale = 1, stretch = 1;
    switch (t.how) {
      case 'slam': scale += 1.1*tail; break;
      case 'pop': scale -= 0.45*spring; break;
      case 'spring': y += 150*spring; break;
      case 'rise': y += 70*tail; break;
      case 'left': x -= 1.1*t.w*tail; break;
      case 'right': x += 1.1*t.w*tail; break;
      case 'grow': stretch = 1-tail; x -= t.w*tail/2; break;
      case 'blur': y += 26*tail; scale += 0.06*tail; break;
    }
    const opacity = Math.min(1,p*(t.how === 'slam' ? 5 : 2.2))*(1-leave);
    keys.push({ f, x: x*zoom, y: y*zoom, sx: scale*stretch*zoom, sy: scale*zoom, opacity });
    if (!t.how) break;
  }
  return keys;
}

const num = (n: number) => Number(n.toFixed(6));
export function titleTracks(root: string, list: Title[], fps: number, width: number, height: number, base: number, fc: boolean) {
  const lanes: string[][] = [], ends: number[] = [], assets: string[] = [];
  const time = (f: number) => `${f}/${fps}s`;
  const param = (id: string, name: string, value: string) => `<parameter><parameterid>${id}</parameterid><name>${name}</name><value>${value}</value></parameter>`;
  // Assign backgrounds first so a recycled lane never covers the foreground.
  const ordered = [...list].sort((a,b) => Number(b.plate)-Number(a.plate) || Number(a.caption)-Number(b.caption) || a.start-b.start);
  let floor = 0;
  for (const [i,t] of ordered.entries()) {
    if (i && (ordered[i-1].plate !== t.plate || ordered[i-1].caption !== t.caption)) floor = lanes.length;
    const start = Math.round(t.start*fps), end = Math.round(t.end*fps), length = end-start;
    if (length <= 0) continue;
    let lane = ends.findIndex((v,j) => j >= floor && v <= start);
    if (lane < 0) { lane = lanes.length; lanes.push([]); }
    ends[lane] = end;
    const text = escapeXml(t.text), font = escapeXml(t.font);
    const name = t.caption ? 'Caption' : t.plate ? 'Graphic background' : 'Graphic';
    const url = t.plate ? escapeXml(pathToFileURL(join(root,'exports','graphics',matte(t,width,height).file)).href) : '';
    const keys = movement(t,length,fps);
    type Key = typeof keys[number];
    if (fc) {
      const curve = (name: string, value: (k: Key) => string) => keys.length < 2 ? '' :
        `<param name="${name}"><keyframeAnimation>${keys.map(k => `<keyframe time="${time(k.f)}" value="${value(k)}"/>`).join('')}</keyframeAnimation></param>`;
      const pos = (k: Key) => `${num(100*k.x/height)} ${num(-100*k.y/height)}`;
      const scale = (k: Key) => `${num(k.sx)} ${num(k.sy)}`;
      const transform = `<adjust-transform position="${pos(keys[0])}" scale="${scale(keys[0])}">${curve('position',pos)}${curve('scale',scale)}</adjust-transform><adjust-blend amount="${num(keys[0].opacity)}">${curve('amount',k => String(num(k.opacity)))}</adjust-blend>`;
      const timing = `name="${name}" lane="${base+lane+1}" offset="${time(start)}" start="0s" duration="${time(length)}"`;
      if (t.plate) {
        assets.push(`<asset id="plate${i}" name="${name}" start="0s" hasVideo="1"><media-rep kind="original-media" src="${url}"/></asset>`);
        lanes[lane].push(`<asset-clip ref="plate${i}" ${timing}>${transform}</asset-clip>`);
      } else {
        lanes[lane].push(`<title ref="basic" ${timing}><text><text-style ref="ts${i}">${text}</text-style></text>
<text-style-def id="ts${i}"><text-style font="${font}" bold="${+t.bold}" fontSize="${t.size}" fontColor="${t.rgb.map(v => num(v/255)).join(' ')} ${t.alpha}" alignment="center"/></text-style-def>${transform}</title>`);
      }
    } else {
      const [r,g,b] = t.rgb;
      const curve = (id: string, name: string, value: (k: Key) => string | number) =>
        `<parameter><parameterid>${id}</parameterid><name>${name}</name><value>${value(keys[0])}</value>${keys.length > 1 ? keys.map(k => `<keyframe><when>${k.f}</when><value>${value(k)}</value></keyframe>`).join('') : ''}</parameter>`;
      const filter = (id: string, name: string, body: string) => `<filter><effect><name>${name}</name><effectid>${id}</effectid><effecttype>motion</effecttype><mediatype>video</mediatype>${body}</effect></filter>`;
      const motion = filter('basic','Basic Motion',curve('scale','Scale',k => num(k.sy*100)) +
        curve('center','Center',k => `<horiz>${num((t.how === 'grow' ? t.x : k.x)/width)}</horiz><vert>${num(k.y/height)}</vert>`)) +
        filter('opacity','Opacity',curve('opacity','Opacity',k => num(k.opacity*100))) +
        (t.how === 'grow' ? filter('crop','Crop',curve('right','Right',k => num(100*(0.5 + (0.5-k.sx/k.sy)*t.w/width)))) : '');
      const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
      const timing = `<name>${name}</name><duration>${length}</duration>${rate}<start>${start}</start><end>${end}</end><in>0</in><out>${length}</out>`;
      if (t.plate) {
        lanes[lane].push(`<clipitem id="plate-${i}">${timing}<stillframe>TRUE</stillframe><file id="matte-${i}"><name>${name}</name><pathurl>${url}</pathurl>${rate}<media><video/></media></file>${motion}</clipitem>`);
      } else {
        lanes[lane].push(`<generatoritem id="title-${i}">${timing}<effect><name>Text</name><effectid>Text</effectid><effectcategory>Text</effectcategory><effecttype>generator</effecttype><mediatype>video</mediatype>
${param('str','Text',text)}${param('fontname','Font',font)}${param('fontsize','Size',String(t.size))}${param('fontstyle','Style',t.bold ? '2':'1')}${param('fontcolor','Color',`<alpha>${Math.round(t.alpha*255)}</alpha><red>${r}</red><green>${g}</green><blue>${b}</blue>`)}</effect>${motion}</generatoritem>`);
      }
    }
  }
  return { assets: assets.join(''), graphics: lanes.map(lane => fc ? lane.join('') : '<track>'+lane.join('')+'</track>').join('') };
}
