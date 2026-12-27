import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cpuRuntime } from './faces.ts';
import { FFMPEG, run } from './exec.ts';
import { cacheRoot } from './models.ts';

async function resource(name: string, url: string, digest: string) {
  const dir = join(cacheRoot(), 'openvibecut', 'vision');
  const file = join(dir, name);
  const valid = (data: Buffer) => createHash('sha256').update(data).digest('hex') === digest;
  const cached = await readFile(file).catch(() => null);
  if (cached && valid(cached)) return file;
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Cannot download ${name} (${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!valid(bytes)) throw new Error(`Checksum mismatch for ${name}`);
  await mkdir(dir, { recursive: true });
  const temp = file + '.' + randomUUID();
  try { await writeFile(temp, bytes); await rename(temp, file); }
  finally { await rm(temp, { force: true }); }
  return file;
}

async function createClassifier() {
  const [ort, model, labels] = await Promise.all([
    cpuRuntime(),
    resource('mobilenetv2-7.onnx', 'https://huggingface.co/onnxmodelzoo/mobilenetv2-7/resolve/main/mobilenetv2-7.onnx', 'c1c513582d56afceff8516c73804e484c81c6a830712ab6d682253f4a3cd042f'),
    resource('synset.txt', 'https://raw.githubusercontent.com/onnx/models/main/validated/vision/classification/synset.txt', 'acf75ef0abe89694b19056e0796401068b459c457baa30335f240c7692857355'),
  ]);
  const names = (await readFile(labels, 'utf8')).trim().split(/\r?\n/).map(line => line.slice(10));
  const session = await ort.InferenceSession.create(model, { executionProviders: ['cpu'] });
  return async (path: string) => {
    const rgb = await run(FFMPEG, ['-v','error','-i',path,'-vf','scale=256:256:force_original_aspect_ratio=increase,crop=224:224','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
    const area = 224*224, pixels = new Float32Array(3*area);
    if (rgb.length !== pixels.length) throw new Error('Incomplete visual sample');
    const mean = [0.485,0.456,0.406], std = [0.229,0.224,0.225];
    for (let c = 0; c < 3; c++) for (let i = 0; i < area; i++)
      pixels[c*area+i] = (rgb[3*i+c]/255 - mean[c])/std[c];
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', pixels, [1,3,224,224]) });
    return classify(Array.from(Object.values(out)[0].data), names);
  };
}

export function classify(logits: number[], names: string[]) {
  const max = Math.max(...logits), weights = logits.map(v => Math.exp(v-max));
  const total = weights.reduce((sum,v) => sum+v,0);
  const selected = weights.flatMap((v,i) => v/total >= 0.30 ? [names[i].split(', ')] : []);
  return { labels: selected.map(group => group[0]).join(' '), related: selected.flatMap(group => group.slice(1)).join(' ') };
}

// Use the installed Windows language packs. No filenames are interpolated into PowerShell.
const ocr = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$engine = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]::TryCreateFromUserProfileLanguages()
if (!$engine) { exit 0 }
$method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetGenericArguments().Count -eq 1 } | Select-Object -First 1
function Wait-VisionResult($op, $type) {
  $task = $method.MakeGenericMethod($type).Invoke($null, @($op))
  $task.GetAwaiter().GetResult()
}
foreach ($image in Get-ChildItem -File -Filter '*.jpg') {
  try {
    $file = Wait-VisionResult ([Windows.Storage.StorageFile]::GetFileFromPathAsync($image.FullName)) ([Windows.Storage.StorageFile])
    $stream = Wait-VisionResult ($file.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $decoder = Wait-VisionResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Wait-VisionResult ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-VisionResult ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    @{file=$image.Name; text=$result.Text} | ConvertTo-Json -Compress
  } catch { continue } finally {
    if ($bitmap) { $bitmap.Dispose(); $bitmap = $null }
    if ($stream) { $stream.Dispose(); $stream = $null }
  }
}`;

let classifier: ReturnType<typeof createClassifier> | undefined;
export async function portableFrames(dir: string, files: string[]) {
  const text = new Map<string,string>();
  if (process.platform === 'win32') {
    const output = await run('powershell.exe', ['-NoProfile','-NonInteractive','-Command',ocr], dir, AbortSignal.timeout(60000)).catch(() => '');
    for (const line of String(output).trim().split(/\r?\n/).filter(Boolean)) {
      try { const item = JSON.parse(line); text.set(item.file, item.text); } catch { /* ignore shell diagnostics */ }
    }
  }
  const predict = await (classifier ??= createClassifier()).catch(error => {
    classifier = undefined;
    console.warn('Object recognition unavailable:', String(error).slice(0,180));
  });
  const results = [];
  for (const file of files) {
    const objects = await predict?.(join(dir, file)).catch(() => undefined);
    if (objects || text.has(file)) results.push({ file, text: text.get(file) ?? '', labels: '', related: '', ...objects });
  }
  return results;
}
