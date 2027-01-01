import { useEffect, useRef, useState } from 'react';
import type { ClippingCard, ProjectCard } from '../server/hub.ts';
import { post } from './api.ts';
import { seconds } from './format.ts';
import { Icon } from './icons.tsx';
import { AgentLink } from './StudyView.tsx';
import type { ClipSettings } from '../server/clipStyles.ts';
import { LookFrame, LookPanel, LookPreview } from './ClipLook.tsx';

const plain = (choice: string) => choice.replace(/\s*\(recommended\)\s*$/i, '');
const host = (url: string) => URL.parse(url)?.hostname.replace(/^www\./, '') ?? url;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

type Stage = ClippingCard['stage'];
/** The five steps of clipping a long video, in the order they happen. */
const STEPS = ['Read the video', 'Choose moments', 'You approve', 'Cut and caption', 'Done'] as const;
const AT: Record<Stage, number> = { setup: 0, connect: 0, reading: 0, choosing: 1, review: 2, cutting: 3, finishing: 3, done: 4 };

/** What is happening now, and what, if anything, the person has to do. */
function now(folder: ClippingCard, made: number): { title: string; body: string; you: boolean } {
  const total = folder.picks.length;
  switch (folder.stage) {
    case 'setup': return { you: true, title: 'Choose how the clips look', body: 'Nothing has started yet.' };
    case 'connect': return { you: true, title: 'Connect your agent to start', body: 'The job is saved. Your agent works on this computer with your own subscription. Connect it once and this page moves on by itself.' };
    case 'reading': return { you: false, title: 'Reading the video', body: 'Getting the transcript and what viewers replay most, without downloading the video. Under a minute.' };
    case 'choosing': return { you: false, title: 'Choosing the best moments', body: 'Your agent is reading everything that was said. It shows you its picks before cutting anything.' };
    case 'review': return { you: true, title: folder.picks.length ? 'Which of these should become clips?' : 'Your agent has a question', body: folder.picks.length ? 'Untick what you do not want, choose another hook, or move where a clip starts and ends.' : 'It is waiting for your answer.' };
    case 'cutting': return { you: false, title: `Cutting clip ${Math.min(made + 1, total)} of ${total}`, body: 'They appear below as they finish, already cut, framed and captioned.' };
    case 'finishing': return { you: false, title: 'Editing the clips', body: 'Your agent is going through each clip line by line: highlights, graphics and pictures where the words need them. You can open any of them meanwhile.' };
    default: return { you: false, title: `${made} ${made === 1 ? 'clip is' : 'clips are'} ready`, body: 'Open one to change or export it. The Style tab changes the look of all of them.' };
  }
}

/** What the person has to do, in a few words, for the card; nothing when the agent has it. */
function todo(folder: ClippingCard): string | undefined {
  if (folder.stage === 'setup') return 'Choose the look';
  if (folder.stage === 'connect') return 'Connect your agent';
  if (folder.stage !== 'review') return undefined;
  return folder.picks.length ? `Approve ${folder.picks.length} ${folder.picks.length === 1 ? 'moment' : 'moments'}` : 'Answer your agent';
}

/** The folder picture: the clips' first frames fanned out behind a front panel with a tab, in the app's own surfaces. */
function FolderArt({ posters, count, step }: { posters: string[]; count: number; step: number }) {
  return (
    <span className="vfolder__art">
      {!posters.length && <span className="vfolder__empty" aria-hidden><Icon name="folder" /></span>}
      <span className="vfolder__fan" aria-hidden>
        {posters.slice(0, 3).map((src, i) => <span key={src} className={`vfolder__sheet s${posters.length === 1 ? 1 : posters.length === 2 ? i * 2 : i}`}><img src={src} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /></span>)}
      </span>
      <span className="vfolder__front">
        <span className="vfolder__count"><Icon name="folder" /> {count} {count === 1 ? 'clip' : 'clips'}</span>
        <span className="vfolder__steps" aria-hidden>{STEPS.map((s, i) => <i key={s} className={i < step ? 'is-done' : i === step ? 'is-here' : ''} />)}</span>
      </span>
    </span>
  );
}

/** One long video on the homepage: a folder card like the video cards, with its clips inside and how far along it is. */
export function ClipFolder({ folder, clips, onOpen, say }: { folder: ClippingCard; clips: ProjectCard[]; onOpen(name: string): void; say(message: string): void }) {
  const [mode, setMode] = useState<'idle' | 'menu' | 'delete'>('idle');
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (mode !== 'menu') return;
    const away = (e: Event) => { if (!box.current?.querySelector('.menu')?.contains(e.target as Node)) setMode('idle'); };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [mode]);
  const step = AT[folder.stage];
  const remove = () => void post('/api/projects', { action: 'clipping-delete', name: folder.name }).then(() => { setMode('idle'); say(`${folder.title} and its clips moved to Trash.`); }, (e) => say(e.message));
  const ask = todo(folder), sub = ask ?? (folder.stage === 'done' ? 'Done' : `Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`);
  return (
    <article className={`video vfolder${ask ? ' needs' : ''}`} ref={box} data-clipping={folder.name}>
      <button type="button" className="thumb" aria-label={`Open ${folder.title}`} onClick={() => onOpen(folder.name)}>
        <FolderArt posters={clips.slice(0, 3).map((c) => `/api/poster/${c.name}?v=${Math.round(c.modified)}`)} count={clips.length} step={step} />
      </button>
      {mode === 'delete' ? (
        <div className="confirm">
          <p>Delete <b>{folder.title}</b> and its {clips.length} {clips.length === 1 ? 'clip' : 'clips'}? You can restore the clips from Trash.</p>
          <div className="decide"><button className="primary danger" onClick={remove}>Delete</button><button className="pill" onClick={() => setMode('idle')}>Keep</button></div>
        </div>
      ) : (
        <div className="about">
          <div>
            <button type="button" className="link-title" onClick={() => onOpen(folder.name)}>{folder.title}</button>
            <small className={ask ? 'you' : ''}>{ask && <i aria-hidden />}{sub}</small>
          </div>
          <div className="menu">
            <button className="icon-button" aria-label={`Options for ${folder.title}`} aria-expanded={mode === 'menu'} onClick={() => setMode(mode === 'menu' ? 'idle' : 'menu')}><Icon name="more" /></button>
            {mode === 'menu' && <div className="popover options-menu"><button className="negative" onClick={() => setMode('delete')}>Delete</button></div>}
          </div>
        </div>
      )}
    </article>
  );
}

const length = (s: number) => (s >= 90 ? `${Math.round(s / 60)} min` : seconds(s));
/** The picture a look is shown on: a plain frame of the video, or of a clip already cut from it. A cover with writing on it is the last choice. */
const groundOf = (folder: ClippingCard) => (folder.frame ? `/api/clip-frame/${folder.name}` : folder.clips[0] ? `/api/poster/${folder.clips[0]}` : folder.thumb ? `/api/clip-thumb/${folder.name}` : undefined);

/** Answers to the agent, typed. Its own choices are buttons beside this. */
function Reply({ folder, say, sent, placeholder, label }: { folder: ClippingCard; say(message: string): void; sent(question: string): void; placeholder: string; label: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    post('/api/projects', { action: 'clipping-answer', name: folder.name, text: text.trim() }).then(() => { setText(''); sent(folder.asking?.question ?? ''); }, (e) => say(e.message)).finally(() => setBusy(false));
  };
  return <form className="reply" onSubmit={(e) => { e.preventDefault(); send(); }}>
    <input aria-label={label} placeholder={placeholder} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
    <button type="submit" className="pill" disabled={busy || !text.trim()}>Send</button>
  </form>;
}

/** A question from the agent that is not about the picks: its choices as buttons, and a box for any other answer. */
function Question({ folder, say, sent }: { folder: ClippingCard; say(message: string): void; sent(question: string): void }) {
  const [busy, setBusy] = useState(false);
  const asking = folder.asking!;
  const answer = (value: string) => { setBusy(true); post('/api/projects', { action: 'clipping-answer', name: folder.name, text: value }).then(() => sent(asking.question), (e) => say(e.message)).finally(() => setBusy(false)); };
  return <div className="question" aria-live="polite">
    <p>{asking.question}</p>
    {asking.choices.length > 0 && <div className="question__choices">{asking.choices.map((c, i) => <button type="button" key={c} className={i === 0 ? 'primary' : 'pill'} disabled={busy} onClick={() => answer(plain(c))}>{c}</button>)}</div>}
    <Reply folder={folder} say={say} sent={sent} label="Your own answer" placeholder="Or write your own answer" />
  </div>;
}

type Pick = ClippingCard['picks'][number];
interface Line { start: number; end: number; text: string }
/** A hook line as people read it: the agent's stars only say which words are set large. */
const unstarred = (line = '') => line.replaceAll('*', '');
type Edit = { off?: boolean; start?: number; end?: number; headline?: string };

/** How likely a moment is to spread, next to the others from the same video, with what the number is made of. */
function Virality({ score, changed }: { score: NonNullable<Pick['score']>; changed: boolean }) {
  const old = changed || score.stale;
  return <details className={`virality${old ? ' old' : ''}`}>
    <summary><b>{score.total}</b><span>Virality score{old && ', from before this moment was changed'}</span><u>Why</u></summary>
    <ul>{score.parts.map((p) => <li key={p.id}><span>{p.name}</span><i aria-hidden><i style={{ width: `${p.grade * 10}%` }} /></i><em>{p.grade} of 10</em><p>{p.why}{p.held && <>. <span>Held down: {p.held}.</span></>}</p></li>)}</ul>
    <p className="virality__note">Compares the moments of this video. It is not a promise of views.</p>
  </details>;
}

/** One moment to approve: in or out, the line that opens it, what is said in it, and where it starts and ends, moved a sentence at a time. */
function Moment({ pick, edit, change, lines, folder, still }: { pick: Pick; edit: Edit; change(next: Edit): void; lines: Line[]; folder: ClippingCard; still?: string }) {
  const start = edit.start ?? pick.start, end = edit.end ?? pick.end, on = !edit.off;
  const inside = lines.filter((l) => l.end > start + 0.3 && l.start < end - 0.3);
  const first = lines.indexOf(inside[0]), last = lines.indexOf(inside[inside.length - 1]);
  const fits = (s: number, e: number) => e - s >= 5 && e - s <= 180;
  const step = (which: 'start' | 'end', by: number) => {
    const to = which === 'start' ? lines[first + by]?.start : lines[last + by]?.end;
    return inside.length && to !== undefined && fits(which === 'start' ? to : start, which === 'end' ? to : end) ? () => change({ ...edit, [which]: to }) : undefined;
  };
  // The line that plays first: any one said in the moment, short enough to open on.
  const hook = edit.headline ?? pick.headline ?? '', opens = !!folder.settings.hook, offers = inside.filter((l) => l.end - l.start <= 8 && l.text.split(/\s+/).length >= 3 && l.text.length <= 160);
  const nudge = (label: string, act: (() => void) | undefined) => <button type="button" className="pill" disabled={!act} onClick={act}>{label}</button>;
  const watch = /youtu\.?be/.test(folder.url) ? `${folder.url}${folder.url.includes('?') ? '&' : '?'}t=${Math.floor(start)}s` : undefined;
  return <li className={`moment${on ? '' : ' off'}`}>
    <label className="moment__check"><input type="checkbox" checked={on} onChange={(e) => change({ ...edit, off: !e.target.checked })} aria-label={`Make clip ${pick.id}`} /></label>
    <LookFrame settings={folder.settings} still={still} wide={folder.format === '16:9'} w={108} hook={hook || pick.hook} spoken="" />
    <div className="moment__body">
      <h3 className="moment__line">{(opens && unstarred(hook)) || pick.hook || `Clip ${pick.id}`}</h3>
      {opens && <p className="moment__opens">{hook ? 'Plays first as the hook' : 'Starts at its beginning, without a hook'}
        {on && offers.length > 0 && <details><summary>Change</summary><div role="radiogroup" aria-label={`Hook of clip ${pick.id}`}>
          {[...(pick.headline && !offers.some((l) => l.text === unstarred(pick.headline)) ? [pick.headline] : []), ...offers.map((l) => l.text)].map((t, i) => <button type="button" role="radio" key={i} aria-checked={t === hook} onClick={() => change({ ...edit, headline: t })}>{unstarred(t)}</button>)}
          <button type="button" role="radio" aria-checked={!hook} onClick={() => change({ ...edit, headline: '' })}>No hook for this clip</button></div></details>}</p>}
      <p className="moment__meta">{clock(start)} to {clock(end)}, {Math.round(end - start)} s{watch && <> <a href={watch} target="_blank" rel="noreferrer">Watch</a></>}</p>
      {pick.score && <Virality score={pick.score} changed={Math.abs(start - pick.start) > 0.05 || Math.abs(end - pick.end) > 0.05 || hook !== (pick.headline ?? '')} />}
      {inside.length ? <blockquote>{inside.map((l) => l.text).join(' ')}</blockquote> : pick.hook && <blockquote>{pick.hook}</blockquote>}
      {pick.why && <p className="moment__why">{pick.why}</p>}
      {on && lines.length > 0 && <div className="moment__trim">
        <span>Start{nudge('Earlier', step('start', -1))}{nudge('Later', step('start', 1))}</span>
        <span>End{nudge('Earlier', step('end', -1))}{nudge('Later', step('end', 1))}</span>
      </div>}
    </div>
  </li>;
}

/** The agent's picks. While it waits for a yes they can be changed here; after that they are a record. */
function Moments({ folder, waiting, say, sent }: { folder: ClippingCard; waiting: boolean; say(message: string): void; sent(question: string): void }) {
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void fetch(`/api/clip-lines/${folder.name}`).then((r) => r.json()).then((d) => setLines((d.lines ?? []).map((l: Line) => ({ ...l, text: l.text.replace(/>>\s*/g, '') }))), () => {}); }, [folder.name, folder.words]);
  // New picks from the agent start clean: what was changed belonged to the old ones.
  const written = folder.picks.map((p) => `${p.id}${p.start}${p.end}${p.headline}`).join();
  useEffect(() => setEdits({}), [written]);
  // Best first. Moments without a score keep the agent's order, after the others.
  const ranked = [...folder.picks].sort((a, b) => (b.score?.total ?? -1) - (a.score?.total ?? -1));
  const kept = folder.picks.filter((p) => !edits[p.id]?.off);
  const total = kept.reduce((n, p) => n + (edits[p.id]?.end ?? p.end) - (edits[p.id]?.start ?? p.start), 0);
  const approve = () => {
    setBusy(true);
    post('/api/projects', { action: 'clipping-approve', name: folder.name, picks: kept.map((p) => ({ id: p.id, start: edits[p.id]?.start, end: edits[p.id]?.end, headline: edits[p.id]?.headline })) })
      .then(() => sent(folder.asking?.question ?? ''), (e) => say(e.message)).finally(() => setBusy(false));
  };
  return <>
    <ol className="moments" key={written}>
      {ranked.map((p) => <Moment key={p.id} pick={p} edit={edits[p.id] ?? {}} change={(e) => setEdits((all) => ({ ...all, [p.id]: e }))} lines={lines} folder={folder} still={groundOf(folder)} />)}
    </ol>
    {waiting && <div className="approve">
      <div className="approve__go"><p><b>{kept.length} of {folder.picks.length} moments</b> {total >= 90 ? `${Math.floor(total / 60)} min ${Math.round(total % 60)} s` : `${Math.round(total)} s`} in all</p>
        <button type="button" className="primary" disabled={busy || !kept.length} onClick={approve}>{busy ? 'Sending…' : kept.length === 1 ? 'Make 1 clip' : `Make ${kept.length} clips`}</button></div>
      <Reply folder={folder} say={say} sent={sent} label="Ask for other moments" placeholder="Or ask for something else, for example: find a funnier one" />
    </div>}
  </>;
}

/** The same choices as the setup page, for clips that already exist: applied to every clip of the long video in one go. */
function StyleTab({ folder, clips, say }: { folder: ClippingCard; clips: ProjectCard[]; say(message: string): void }) {
  const [settings, setSettings] = useState<ClipSettings>(folder.settings);
  const [busy, setBusy] = useState(false);
  const changing = folder.restyling && folder.restyling.done < folder.restyling.total ? folder.restyling : undefined;
  const same = JSON.stringify(settings) === JSON.stringify(folder.settings), many = `${clips.length} ${clips.length === 1 ? 'clip' : 'clips'}`;
  const still = clips[0] ? `/api/poster/${clips[0].name}` : groundOf(folder), wide = folder.format === '16:9';
  const apply = () => { setBusy(true); post('/api/projects', { action: 'clipping-style', name: folder.name, settings }).catch((e) => say(e.message)).finally(() => setBusy(false)); };
  return <div className="lookpage">
    <LookPanel settings={settings} onChange={setSettings} still={still} wide={wide} />
    <LookPreview settings={settings} still={still} wide={wide} focus={clips[0]?.focus} hook={clips[0]?.headline}>
      {changing
        ? <div className="lookpreview__go"><p role="status">Changing clip {Math.min(changing.done + 1, changing.total)} of {changing.total}. You can leave this page.</p><div className="clip-bar" aria-hidden><i style={{ width: `${Math.round(100 * changing.done / changing.total)}%` }} /></div></div>
        : <div className="lookpreview__go"><button type="button" className="primary" disabled={same || busy} onClick={apply}>{same ? 'This is the look now' : `Apply to ${many}`}</button>
          <p>{folder.restyling?.error ? `One clip could not be changed: ${folder.restyling.error}` : 'The highlights, graphics and pictures your agent placed stay on the same words, in the new style. Changes made by hand in the editor are lost.'}</p></div>}
    </LookPreview>
  </div>;
}

/** Chosen from a few buttons side by side, so nothing hides in a menu. */
function Choice({ label, value, onChange, options }: { label: string; value: string; onChange(v: string): void; options: [string, string][] }) {
  return <div className="want" role="radiogroup" aria-label={label}><span>{label}</span>
    <div className="segmented">{options.map(([v, text]) => <button type="button" key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>)}</div>
  </div>;
}

/** What comes after a link: how every clip should look, on a frame of this very video, and what to take from it. The app reads the video meanwhile. */
function ClipSetup({ folder, onBack, say }: { folder: ClippingCard; onBack(): void; say(message: string): void }) {
  const [settings, setSettings] = useState<ClipSettings>(folder.settings);
  const [count, setCount] = useState('');
  const [span, setSpan] = useState('');
  const [format, setFormat] = useState<'9:16' | '16:9'>(folder.format);
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const still = groundOf(folder), wide = format === '16:9', reading = folder.reading;
  const start = () => {
    setBusy(true);
    const [least, most] = span ? span.split('-').map(Number) : [undefined, undefined];
    post('/api/projects', { action: 'clipping-start', name: folder.name, settings, clips: count ? Number(count) : undefined, least, most, brief, format }).catch((e) => { setBusy(false); say(e.message); });
  };
  return <section className="clips" aria-label={`Set up ${folder.title}`}>
    <button type="button" className="link back" onClick={onBack}><Icon name="prev" /> Videos</button>
    <header className="clips__head">
      {folder.thumb && <img src={`/api/clip-thumb/${folder.name}`} alt="" />}
      <div><h1>{folder.title}</h1>
        <p><a href={folder.url} target="_blank" rel="noreferrer">{host(folder.url)}</a>{folder.duration > 0 && `, ${length(folder.duration)}`}</p>
        {reading && <p className={`clips__reading ${reading.state}`} role="status">{reading.state === 'reading' ? 'Reading the video while you choose' : reading.state === 'done' ? (folder.words ? `Read: ${folder.words.toLocaleString()} words` : 'Read. It has no captions, so your agent will listen to it.') : `Could not read it yet: ${reading.error ?? 'it took too long'}. Your agent will try again.`}</p>}
      </div>
    </header>
    <div className="lookpage">
      <div className="lookpage__main">
        <LookPanel settings={settings} onChange={setSettings} still={still} wide={wide} />
        <section className="wants" aria-labelledby="wants">
          <h2 id="wants">What to take</h2>
          <Choice label="Clips" value={count} onChange={setCount} options={[['', 'Best ones'], ['3', '3'], ['5', '5'], ['8', '8'], ['10', '10'], ['15', '15']]} />
          <Choice label="Length" value={span} onChange={setSpan} options={[['', 'Any'], ['15-30', '15–30 s'], ['30-60', '30–60 s'], ['60-90', '60–90 s']]} />
          <Choice label="Shape" value={format} onChange={(v) => setFormat(v as '9:16' | '16:9')} options={[['9:16', 'Tall 9:16'], ['16:9', 'Wide 16:9']]} />
          <label className="want want--text"><span>Look for</span><textarea rows={2} maxLength={500} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Optional: a topic, a speaker, something to leave out" /></label>
        </section>
      </div>
      <LookPreview settings={settings} still={still} wide={wide}>
        <div className="lookpreview__go"><button type="button" className="primary" disabled={busy} onClick={start}>{busy ? 'Starting…' : 'Find the moments'}</button>
          <p>You see the moments and approve them before anything is cut.</p></div>
      </LookPreview>
    </div>
  </section>;
}

/** One long video's page: where the work is, then the moments to approve, the clips and their look. */
export function ClippingView({ folder, clips, onBack, say }: { folder: ClippingCard | undefined; clips: ProjectCard[]; onBack(): void; say(message: string): void }) {
  const [answered, setAnswered] = useState('');
  const [tab, setTab] = useState<'moments' | 'clips' | 'style' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // A folder made a moment ago can take a refresh to appear, so it is only called gone after a few seconds.
  const [waited, setWaited] = useState(false);
  useEffect(() => { if (folder) return; const id = setTimeout(() => setWaited(true), 6000); return () => clearTimeout(id); }, [folder]);
  // An answer is only remembered here until the server knows it: the same question may be asked again about new picks.
  const settled = !folder?.asking || folder.asking.sent;
  useEffect(() => { if (settled) setAnswered(''); }, [settled]);
  if (folder?.stage === 'setup') return <ClipSetup key={folder.name} folder={folder} onBack={onBack} say={say} />;
  if (!folder) return <section className="clips"><button type="button" className="link back" onClick={onBack}><Icon name="prev" /> Videos</button><p className="none">{waited ? 'This clipping is gone.' : 'Opening your clipping…'}</p></section>;
  const step = AT[folder.stage], need = now(folder, clips.length), wide = folder.format === '16:9';
  const waiting = !!folder.asking && !folder.asking.sent && folder.asking.question !== answered;
  const byId = new Map(clips.map((c) => [c.name.slice(c.name.lastIndexOf('-') + 1), c]));
  const cutting = ['cutting', 'finishing', 'done'].includes(folder.stage) || clips.length > 0;
  const shown = tab ?? (cutting && folder.stage !== 'review' ? 'clips' : 'moments');
  const remove = () => void post('/api/projects', { action: 'clipping-delete', name: folder.name }).then(onBack, (e) => say(e.message));
  const rename = () => { const title = editing?.trim(); setEditing(null); if (title && title !== folder.title) void post('/api/projects', { action: 'clipping-rename', name: folder.name, title }).catch((e) => say(e.message)); };
  const tabs = ([['moments', 'Moments', folder.picks.length], ['clips', 'Clips', clips.length], ['style', 'Style', 0]] as const).filter(([id]) => cutting && (id !== 'style' || clips.length > 0));
  return <section className="clips" aria-label={folder.title}>
    <button type="button" className="link back" onClick={onBack}><Icon name="prev" /> Videos</button>
    <header className="clips__head">
      {folder.thumb && <img src={`/api/clip-thumb/${folder.name}`} alt="" />}
      <div>
        <h1>{editing === null
          ? <button type="button" title="Rename" onClick={() => setEditing(folder.title)}>{folder.title}</button>
          : <input autoFocus aria-label="Project name" maxLength={80} value={editing} onChange={(e) => setEditing(e.target.value)} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={rename} />}</h1>
        <p><a href={folder.url} target="_blank" rel="noreferrer">{host(folder.url)}</a>{folder.duration > 0 && `, ${length(folder.duration)}`}</p>
      </div>
      {confirm
        ? <div className="clips__confirm"><span>Delete this and its {clips.length} {clips.length === 1 ? 'clip' : 'clips'}?</span><button type="button" className="pill danger" onClick={remove}>Delete</button><button type="button" className="pill" onClick={() => setConfirm(false)}>Keep</button></div>
        : <button type="button" className="icon-button" aria-label="Delete this long video and its clips" title="Delete" onClick={() => setConfirm(true)}><Icon name="trash" /></button>}
    </header>

    <div className="progress">
      <ol aria-label="Progress">{STEPS.map((s, i) => <li key={s} className={i < step || folder.stage === 'done' ? 'done' : i === step ? 'here' : ''} aria-current={i === step ? 'step' : undefined}>{s}</li>)}</ol>
      <div role="status"><h2>{need.title}</h2><p>{need.body}</p></div>
      {folder.stage === 'cutting' && folder.picks.length > 0 && <div className="clip-bar" aria-hidden><i style={{ width: `${Math.round(100 * clips.length / folder.picks.length)}%` }} /></div>}
      {folder.stage === 'connect' && <AgentLink installed note="It reads the video, picks the moments and cuts the clips." />}
      {waiting && folder.stage !== 'review' && <Question folder={folder} say={say} sent={setAnswered} />}
      {waiting && folder.stage === 'review' && !folder.picks.length && <Question folder={folder} say={say} sent={setAnswered} />}
      {folder.asking && !waiting && ['connect', 'reading', 'choosing', 'review'].includes(folder.stage) && <p className="progress__sent"><Icon name="check" /> Answer sent. Waiting for your agent.</p>}
    </div>

    {tabs.length > 0 && <div className="lookpanel__tabs" role="tablist">{tabs.map(([id, name, n]) => <button type="button" role="tab" key={id} aria-selected={shown === id} onClick={() => setTab(id)}>{name}{n > 0 && <small>{n}</small>}</button>)}</div>}
    {shown === 'moments' && folder.picks.length > 0 && <Moments folder={folder} waiting={waiting && folder.stage === 'review'} say={say} sent={setAnswered} />}
    {shown === 'style' && <StyleTab folder={folder} clips={clips} say={say} />}
    {shown === 'clips' && <div className={`clipgrid${wide ? ' wide' : ''}`}>
      {clips.map((p) => {
        const pick = folder.picks.find((x) => byId.get(x.id) === p), polishing = p.agents.some((a) => a.working);
        return <a key={p.name} className="clipcard" href={`/p/${p.name}/`} data-project={p.name}>
          <LookFrame settings={folder.settings} still={`/api/poster/${p.name}?v=${Math.round(p.modified)}`} focus={p.focus} wide={wide} w={wide ? 320 : 240} hook={p.headline || pick?.headline || ''} spoken="">
            <span className="clipcard__time">{seconds(p.duration)}</span>
          </LookFrame>
          <b>{p.headline || p.title}</b><small>{p.exporting ? `Exporting ${p.exporting.pct}%` : polishing ? 'Being edited' : 'Open to edit or export'}{pick?.score && !pick.score.stale && `, virality ${pick.score.total}`}</small>
        </a>;
      })}
      {folder.picks.filter((p) => !byId.has(p.id)).map((p) => {
        const failure = folder.failed.find((f) => f.id === p.id);
        return <div key={p.id} className={`clipcard pending${failure ? ' failed' : ''}`}><span className={`lookframe${wide ? ' wide' : ''}`}><span className="clipcard__wait">{failure ? 'Could not be cut' : folder.stage === 'cutting' ? 'Cutting' : 'Waiting'}</span></span>
          <b>{unstarred(p.headline) || p.hook || `Clip ${p.id}`}</b><small title={failure?.error}>{failure ? failure.error : `${clock(p.start)} to ${clock(p.end)}`}</small></div>;
      })}
      {!clips.length && !folder.picks.length && <p className="none">Clips appear here as they are made.</p>}
    </div>}
  </section>;
}
