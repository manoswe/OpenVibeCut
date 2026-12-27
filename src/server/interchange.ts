import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Clip, readRoot } from './composition.ts';

import { basicTitle, escapeXml as escape, titleTracks, type titles } from './titles.ts';

export function timelineXml(root: string, main: ReturnType<typeof readRoot>, clips: Clip[], fps: number, finalCut: boolean, overlays: ReturnType<typeof titles> = []) {
  const frame = (seconds: number) => Math.round(seconds * fps);
  const time = (frames: number) => `${frames}/${fps}s`;
  const total = frame(main.duration);
  const media = clips.flatMap(({ footage: f, start, duration }) => f ? [{
    src: f.src, start, duration, trim: f.trim, video: true, audio: f.sound, still: f.kind === 'image',
  }] : []);
  const sounds = [...main.sounds, ...(main.audio ? [{ ...main.audio, start: 0, duration: main.duration }] : [])];
  for (const s of sounds) if (s.volume > 0) media.push({ ...s, trim: 0, video: false, audio: true, still: false });
  const rows = media.map((m, i) => {
    const start = Math.max(0, frame(m.start)), end = Math.min(total, frame(m.start + m.duration));
    const input = frame(m.trim + Math.max(0, -m.start));
    return { ...m, start, end, input, output: input + end - start, id: i + 2,
      name: escape(basename(m.src)), url: escape(pathToFileURL(resolve(root, m.src)).href) };
  }).filter(m => m.src && m.end > m.start);
  // Keep silent inserts above sync footage, even if they start during a gap.
  const tracks: (typeof rows)[] = [];
  for (const group of [rows.filter(m => m.video && m.audio), rows.filter(m => m.video && !m.audio), rows.filter(m => !m.video)]) {
    const lanes: (typeof rows)[] = [];
    for (const row of group.sort((a,b) => a.start - b.start)) {
      const free = lanes.find(lane => lane.at(-1)!.end <= row.start);
      if (free) free.push(row);
      else lanes.push([row]);
    }
    tracks.push(...lanes);
  }
  const { graphics, assets: mattes } = titleTracks(root, overlays, fps, main.width, main.height, tracks.length, finalCut);
  const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const name = escape(basename(root));
  if (finalCut) {
    const assets = rows.map(m => `<asset id="r${m.id}" name="${m.name}" start="0s" hasVideo="${+m.video}" hasAudio="${+m.audio}"><media-rep kind="original-media" src="${m.url}"/></asset>`).join('');
    const layers = tracks.flatMap((track, i) => track.map(m =>
      `<asset-clip ref="r${m.id}" name="${m.name}" lane="${(i + 1) * (m.video ? 1 : -1)}" offset="${time(m.start)}" start="${time(m.input)}" duration="${time(m.end - m.start)}"${m.video && !m.audio && !m.still ? ' audioRole="dialogue"' : ''}>${m.video && !m.audio && !m.still ? '<adjust-volume amount="-96dB"/>' : ''}</asset-clip>`)).join('');
    return header + `<!DOCTYPE fcpxml>
<fcpxml version="1.10"><resources><format id="r1" frameDuration="1/${fps}s" width="${main.width}" height="${main.height}"/>${assets}${mattes}${graphics ? basicTitle : ''}</resources>
<library><event name="${name}"><project name="${name}"><sequence format="r1" duration="${time(total)}" tcStart="0s" tcFormat="NDF"><spine><gap name="Timeline" offset="0s" start="0s" duration="${time(total)}">${layers}${graphics}</gap></spine></sequence></project></event></library></fcpxml>`;
  }
  const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
  const section = (kind: 'video' | 'audio') => tracks.filter(t => t[0][kind]).map(track =>
    '<track>' + track.map(m => `<clipitem id="${kind}-${m.id}"><name>${m.name}</name>${rate}<start>${m.start}</start><end>${m.end}</end><in>${m.input}</in><out>${m.output}</out>${m.still ? '<stillframe>TRUE</stillframe>' : ''}<file id="file-${m.id}"><name>${m.name}</name><pathurl>${m.url}</pathurl>${rate}<media>${m.video ? '<video/>' : ''}${m.audio ? '<audio/>' : ''}</media></file><sourcetrack><mediatype>${kind}</mediatype><trackindex>1</trackindex></sourcetrack></clipitem>`).join('') + '</track>').join('');
  return header + `<!DOCTYPE xmeml>
<xmeml version="5"><sequence><name>${name}</name><duration>${total}</duration>${rate}<media><video><format><samplecharacteristics>${rate}<width>${main.width}</width><height>${main.height}</height></samplecharacteristics></format>${section('video')}${graphics}</video><audio>${section('audio')}</audio></media></sequence></xmeml>`;
}
