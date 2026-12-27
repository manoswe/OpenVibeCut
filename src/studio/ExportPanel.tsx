import { useState } from 'react';
import { url } from './api.ts';
import { Icon } from './icons.tsx';
import finalCut from './logos/final-cut-pro.png';
import premiere from './logos/premiere-pro.svg';
import resolve from './logos/davinci-resolve.png';

export interface ExportOptions { format: string; resolution: string; fps: number; quality: string }

/** Other apps the edit can be opened in, and the file each one reads. */
const APPS = [
  { id: 'final-cut', name: 'Final Cut Pro', logo: finalCut, path: '/api/timeline.fcpxml', ending: 'fcpxml' },
  { id: 'premiere', name: 'Premiere Pro', logo: premiere, path: '/api/timeline.xml', ending: 'xml' },
  { id: 'resolve', name: 'DaVinci Resolve', logo: resolve, path: '/api/timeline.xml', ending: 'xml' },
];
const CAPTIONS = { id: 'captions', name: 'Captions only', logo: null, path: '/api/captions.srt', ending: 'srt' };
type Target = Omit<(typeof APPS)[number], 'logo'> & { logo: string | null };

/** The export menu: a finished video, or the edit itself to carry on with in another app. */
export function ExportPanel({ title, portrait45, options, onOptions, exporting, percent, step, queued, ended, onExport }: {
  title: string; portrait45: boolean; options: ExportOptions; onOptions(next: ExportOptions): void;
  exporting: boolean; percent: number; step: string; queued: boolean; ended: { ok: boolean; text: string } | null; onExport(): void;
}) {
  const [tab, setTab] = useState<'video' | 'apps'>('video');
  const [saving, setSaving] = useState('');
  const [saved, setSaved] = useState<{ id: string; file?: string; problem?: string } | null>(null);
  const choose = (name: keyof ExportOptions, label: string, values: [string | number, string][]) => (
    <div className="option" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="segmented">{values.map(([v, text]) => <button type="button" key={v} data-option={`${name}:${v}`} aria-pressed={options[name] === v} className={options[name] === v ? 'on' : ''} onClick={() => onOptions({ ...options, [name]: v })}>{text}</button>)}</div>
    </div>
  );

  async function save(app: Target) {
    setSaving(app.id); setSaved(null);
    try {
      const answer = await fetch(url(`${app.path}?fps=${options.fps}`));
      if (!answer.ok) throw new Error((await answer.json().catch(() => null))?.error ?? 'The file could not be made. Try again.');
      const file = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'video'}.${app.ending}`, link = document.createElement('a'), blob = URL.createObjectURL(await answer.blob());
      link.href = blob; link.download = file; link.click();
      setTimeout(() => URL.revokeObjectURL(blob), 10_000);
      setSaved({ id: app.id, file });
    } catch (e) { setSaved({ id: app.id, problem: (e as Error).message }); }
    setSaving('');
  }
  const row = (app: Target) => {
    const mine = saved?.id === app.id ? saved : null;
    return (
      <li key={app.id}>
        <button type="button" className="export-app" disabled={!!saving} aria-busy={saving === app.id} onClick={() => void save(app)}>
          {app.logo ? <img src={app.logo} alt="" width={40} height={40} /> : <span className="export-app__plain"><Icon name="captions" /></span>}
          <span className="export-app__name"><b>{app.name}</b><small className={mine?.problem ? 'failed' : ''} role={mine ? 'status' : undefined}>{saving === app.id ? 'Preparing the file' : mine?.problem ?? (mine ? `Saved ${mine.file}` : `Downloads a .${app.ending} file`)}</small></span>
          <Icon name={mine?.file ? 'check' : 'save'} />
        </button>
      </li>
    );
  };

  return (
    <div className="export-panel">
      <div className="segmented export-tabs" role="group" aria-label="What to export">
        <button type="button" aria-pressed={tab === 'video'} className={tab === 'video' ? 'on' : ''} onClick={() => setTab('video')}>Video</button>
        <button type="button" aria-pressed={tab === 'apps'} className={tab === 'apps' ? 'on' : ''} onClick={() => setTab('apps')}>Editing app</button>
      </div>
      {tab === 'video' ? <>
        {choose('format', 'Format', [['mp4', 'MP4'], ['webm', 'WebM'], ['mov', 'MOV'], ['gif', 'GIF']])}
        {choose('resolution', 'Resolution', portrait45 ? [['source', 'Source']] : [['source', 'Source'], ['1080p', '1080p'], ['1440p', '1440p'], ['4k', '4K']])}
        {choose('fps', 'Frame rate', [[24, '24'], [30, '30'], [60, '60']])}
        {choose('quality', 'Quality', [['draft', 'Draft'], ['standard', 'Standard'], ['high', 'High']])}
        <button type="button" className="primary block" id="export" disabled={exporting} onClick={onExport}>{exporting ? `Exporting ${percent}%` : `Export ${options.format.toUpperCase()}`}</button>
      </> : <>
        {choose('fps', 'Timeline frame rate', [[24, '24'], [30, '30'], [60, '60']])}
        <ul className="export-apps">{APPS.map(row)}{row(CAPTIONS)}</ul>
        <p className="export-note">Clips, sound, captions and titles stay editable. Effects, framing and volume changes may need redoing. Keep this project where it is, because the timeline links to its files.</p>
      </>}
      {exporting && <progress className="export-progress" max={100} value={percent} aria-label="Export progress" />}
      {exporting && !queued && step && <p className="export-ended" role="status">{step}</p>}
      {exporting && queued && <p className="export-ended" role="status">Waiting for another export on this computer to finish. This one starts by itself.</p>}
      {!exporting && ended && <p className={`export-ended${ended.ok ? '' : ' failed'}`} role={ended.ok ? 'status' : 'alert'}>{ended.text}</p>}
    </div>
  );
}
