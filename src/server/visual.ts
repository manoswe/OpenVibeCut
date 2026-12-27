import { portableFrames } from './visualPortable.ts';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FFMPEG, FFPROBE, run } from './exec.ts';

export interface Evidence { at: number; labels: string; related: string; text: string }
const cache = new Map<string, Evidence[]>();

/** Sample across a take in a local batch. Never send media or transcripts off device. */
export async function inspectFrames(files: string[]) {
  const found = new Map<string, Evidence[]>();
  if (!files.length) return found;
  const dir = await mkdtemp(join(tmpdir(), 'ovc-vision-'));
  const frames = new Map<string, { path: string; key: string; at: number }>();
  try {
    for (const path of new Set(files)) {
      const info = await stat(path).catch(() => null);
      if (!info?.isFile()) continue;
      const key = JSON.stringify([path, info.size, info.mtimeMs]);
      const saved = cache.get(key);
      if (saved) { found.set(path, saved); continue; }
      const seconds = Number(await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).catch(() => 0)) || 0;
      const count = Math.min(8, Math.max(1, Math.ceil(seconds / 3)));
      for (let i = 0; i < count; i++) {
        const at = seconds ? seconds * (i + 0.4) / count : 0;
        const file = frames.size + '.jpg';
        const ok = await run(FFMPEG, ['-v', 'error', '-y', '-ss', String(at), '-i', path, '-frames:v', '1', '-vf', 'scale=640:-2', join(dir, file)]).then(() => true, () => false);
        if (ok) frames.set(file, { path, key, at });
      }
    }
    if (frames.size) {
      const native = process.platform === 'darwin' ? await run('/usr/bin/swift', [fileURLToPath(new URL('./visual.swift', import.meta.url)), dir]).catch(() => null) : null;
      const results = native?.length ? String(native).trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
        : await portableFrames(dir, [...frames.keys()]);
      for (const { file, labels, related, text } of results) {
        const frame = frames.get(file);
        if (!frame) continue;
        const list = found.get(frame.path) ?? [];
        list.push({ at: frame.at, labels, related, text });
        found.set(frame.path, list);
        cache.set(frame.key, list);
      }
      while (cache.size > 500) cache.delete(cache.keys().next().value!);
    }
  } catch (error) {
    console.warn('Visual matching unavailable. Using descriptions.', String(error).slice(0, 180));
  } finally { await rm(dir, { recursive: true, force: true }); }
  return found;
}
