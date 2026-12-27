import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { ClipSettings } from '../server/clipStyles.ts';
import { glimpse, inkFor, shadeOf, type Treatment } from '../server/clipTreatment.ts';
import { ALL } from '../captions/catalogue.ts';
import { CaptionArt } from './CaptionArt.tsx';

/** A caption look from the Captions page: its id, its name, one line on when to use it, and how it is drawn. */
export interface CaptionLook { id: string; name: string; note?: string; clip?: boolean; mine?: boolean; look: { style: { look: string; motion?: string; letters?: string; place?: string } } }
/** A style is a whole treatment: type, colour, layout and camera. Any part of it can be changed. */
export interface Recipe { id: string; name: string; note: string; settings: ClipSettings; treatment: Treatment }
export interface Hook { id: string; name: string; top: boolean }
interface Offer { recipes: Recipe[]; hooks: Hook[]; looks: CaptionLook[]; transitions: { id: string; name: string; note: string }[] }

/** What the server offers for a clip's edit. Loaded once and shared by everything on the page that draws a look. */
let offered: Promise<Offer> | undefined;
const load = () => (offered ??= Promise.all([fetch('/api/clip-styles').then((r) => r.json()), fetch('/api/caption-templates').then((r) => r.json())])
  .then(([d, t]) => ({ recipes: d.recipes ?? [], hooks: d.hooks ?? [], transitions: d.transitions ?? [], looks: [...(t.mine ?? []), ...(t.builtin ?? []).filter((x: CaptionLook) => x.clip), ...(t.builtin ?? []).filter((x: CaptionLook) => !x.clip)] }))
  .catch((e) => { offered = undefined; throw e; }));
export function useOffer() {
  const [offer, setOffer] = useState<Offer>({ recipes: [], hooks: [], looks: [], transitions: [] });
  useEffect(() => { let here = true; load().then((o) => here && setOffer(o), () => {}); return () => { here = false; }; }, []);
  return offer;
}

export const HOOKLINE = 'I had to work twenty years for this', SPOKEN = 'the truth is most people never ask';
const cased = (text: string, letters?: string) => (letters === 'upper' ? text.toUpperCase() : letters === 'lower' ? text.toLowerCase() : text);
const flows = (id: string) => !!ALL.find((s) => s.id === id)?.flow;

/** A frame of the video wearing a look: graded, framed and captioned by the same code and the same numbers as the finished clip. Still, it shows the hook that opens the clip; playing, the hook and then the running captions, one after the other as in the video. */
export function LookFrame({ settings, still, focus, wide, play, w = 200, hook = HOOKLINE, spoken = SPOKEN, children }: { settings: ClipSettings; still?: string; focus?: number; wide?: boolean; play?: boolean; w?: number; hook?: string; spoken?: string; children?: ReactNode }) {
  const { recipes, looks } = useOffer();
  const treatment = (recipes.find((r) => r.id === settings.recipe) ?? recipes[0])?.treatment;
  const look = looks.find((l) => l.id === settings.captions), page = treatment?.page, shape = wide ? 1 : 0;
  const hooked = !!settings.hook && !!hook, [later, setLater] = useState(false);
  useEffect(() => { setLater(false); if (!play || !hooked || !spoken || !settings.captions) return; const id = setInterval(() => setLater((v) => !v), 3400); return () => clearInterval(id); }, [play, hooked, spoken, settings.captions]);
  const h = Math.round(wide ? (w * 9) / 16 : (w * 16) / 9), [x, y, bw, bh] = page ? page[wide ? 'wide' : 'tall'] : [0, 0, 1, 1];
  const box: CSSProperties = { left: `${x * 100}%`, top: `${y * 100}%`, width: `${bw * 100}%`, height: `${bh * 100}%`, borderRadius: page ? page.radius * Math.min(w, h) : 0, filter: settings.grade ? treatment?.grade : undefined, objectPosition: `${focus ?? 50}% 50%` };
  return <span className={`lookframe${wide ? ' wide' : ''}`} style={{ background: page?.colour }}>
    {still ? <img src={still} alt="" style={box} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span className="lookframe__blank" style={box} />}
    {treatment && !page && <span className="lookframe__shade" style={{ background: shadeOf(treatment) }} />}
    {treatment && settings.hook && hooked && !later && <CaptionArt look={settings.hook} text={glimpse(settings.hook, hook)} play={play} hold={2.4} w={w} h={h} size={treatment.size} at={[0.5, treatment.headline[shape]]}
      leading={settings.hookLeading} colour={settings.hookColour || undefined} gradient={settings.hookGradient || undefined} {...inkFor(settings.hook, flows(settings.hook), !!page)} />}
    {treatment && look && spoken && (!hooked || later) && <CaptionArt look={look.look.style.look} motion={look.look.style.motion} text={cased(spoken, look.look.style.letters)} play={play} w={w} h={h} at={[0.5, treatment.captions[shape]]} {...inkFor(look.look.style.look, flows(look.look.style.look), !!page)} />}
    {children}
  </span>;
}

/** One thing to pick, shown as what it makes. */
function Tile({ on, name, onPick, children }: { on: boolean; name: string; onPick(): void; children(over: boolean): ReactNode }) {
  const [over, setOver] = useState(false);
  return <button type="button" role="radio" aria-checked={on} className="pick" onClick={onPick} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onFocus={() => setOver(true)} onBlur={() => setOver(false)}>
    {children(over)}<span className="pick__name">{name}</span>
  </button>;
}

/** Type, close up, on the ground the chosen style gives it. */
function TypeTile({ look, text, motion, on, name, onPick, treatment, still, grade, size = 2.7 }: { look?: string; text: string; motion?: string; on: boolean; name: string; onPick(): void; treatment?: Treatment; still?: string; grade: boolean; size?: number }) {
  const page = treatment?.page;
  return <Tile on={on} name={name} onPick={onPick}>{(over) => <span className="typeshot" style={{ background: page?.colour }}>
    {still && !page && <img src={still} alt="" style={{ filter: grade ? treatment?.grade : undefined }} />}
    {!page && <span className="typeshot__shade" />}
    {look ? <CaptionArt look={look} text={text} motion={motion} play={over} hold={2} w={180} h={112} size={size} {...inkFor(look, flows(look), !!page)} /> : <span className={`typeshot__none${page ? ' dark' : ''}`}>None</span>}
  </span>}</Tile>;
}

const PARTS: { key: 'cleanup' | 'grade' | 'zoom' | 'camera' | 'sfx'; title: string; note: string }[] = [
  { key: 'cleanup', title: 'Remove pauses and filler words', note: 'Cuts the ums and the gaps' },
  { key: 'grade', title: 'Colour grade', note: 'The style’s own colour over every shot' },
  { key: 'zoom', title: 'Closer shots', note: 'Every other cut comes in on the face' },
  { key: 'camera', title: 'Slow camera', note: 'A gentle push inside each shot' },
  { key: 'sfx', title: 'Sound effects', note: 'A low hit after the hook, a whoosh under transitions' },
];

const TABS = [['captions', 'Captions'], ['hook', 'Hook'], ['edit', 'Edit']] as const;

/** Pick a whole style first; then, only if wanted, swap its captions, its hook or parts of the edit. */
export function LookPanel({ settings, onChange, still, wide }: { settings: ClipSettings; onChange(next: ClipSettings): void; still?: string; wide?: boolean }) {
  const offer = useOffer(), { recipes, transitions } = offer;
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('captions');
  const [all, setAll] = useState(false);
  const set = (part: Partial<ClipSettings>) => onChange({ ...settings, ...part });
  const recipe = recipes.find((r) => r.id === settings.recipe), treatment = recipe?.treatment;
  const { hooks, looks } = offer;
  const changed = !!recipe && JSON.stringify(recipe.settings) !== JSON.stringify(settings);
  const ground = { treatment, still, grade: settings.grade };
  // The style's own choice and the one picked are always in sight, whatever is folded away.
  const few = <T extends { id: string }>(list: T[], count: number, picked: string | null) => (all ? list : list.filter((x, i) => i < count || x.id === picked));
  const shownHooks = few(hooks, 8, settings.hook), shownLooks = few(looks, Math.max(5, looks.filter((l) => l.mine).length + 5), settings.captions);
  return <div className="lookpanel">
    <section aria-labelledby="look-style">
      <header className="lookpanel__head"><h2 id="look-style">Style</h2>
        {changed && <button type="button" className="link" onClick={() => onChange({ ...recipe!.settings })}>Reset to {recipe!.name}</button>}</header>
      <div className={`styles-row${wide ? ' wide' : ''}`} role="radiogroup" aria-labelledby="look-style">
        {recipes.map((r) => <Tile key={r.id} on={settings.recipe === r.id} name={r.name} onPick={() => onChange({ ...r.settings })}>{(over) => <LookFrame settings={r.settings} still={still} wide={wide} play={over} w={wide ? 260 : 180} />}</Tile>)}
      </div>
      <p className="lookpanel__note">{recipe?.note}</p>
    </section>
    <section aria-label="Change parts of the style">
      <div className="lookpanel__tabs" role="tablist">{TABS.map(([id, name]) => <button type="button" role="tab" key={id} aria-selected={tab === id} onClick={() => { setTab(id); setAll(false); }}>{name}</button>)}</div>
      {tab === 'captions' && <div role="tabpanel">
        <div className="type-grid" role="radiogroup" aria-label="Captions">
          {shownLooks.map((l) => <TypeTile key={l.id} {...ground} look={l.look.style.look} motion={l.look.style.motion} text={cased('most people never ask', l.look.style.letters)} name={l.name} on={settings.captions === l.id} onPick={() => set({ captions: l.id })} />)}
          <TypeTile {...ground} text="" name="No captions" on={settings.captions === null} onPick={() => set({ captions: null })} />
        </div>
        {shownLooks.length < looks.length && <button type="button" className="link more" onClick={() => setAll(true)}>Show {looks.length - shownLooks.length} more</button>}
      </div>}
      {tab === 'hook' && <div role="tabpanel">
        <p className="lookpanel__note">The strongest line said in the clip plays first, with its words large on screen. Then the clip starts.</p>
        <div className="type-grid" role="radiogroup" aria-label="How the hook looks">
          {shownHooks.map((h) => <TypeTile key={h.id} {...ground} look={h.id} text={glimpse(h.id, 'I had to work twenty years')} size={h.id === settings.hook && treatment ? Math.min(1.5, treatment.size) : 1.05} name={h.name} on={settings.hook === h.id} onPick={() => set({ hook: h.id })} />)}
          <TypeTile {...ground} text="" name="No hook" on={settings.hook === null} onPick={() => set({ hook: null })} />
        </div>
        {shownHooks.length < hooks.length && <button type="button" className="link more" onClick={() => setAll(true)}>Show {hooks.length - shownHooks.length} more</button>}
        {settings.hook && <details className="tune"><summary>Fine-tune the hook</summary><div>
          <label>Line height<input type="range" min={0.6} max={1.4} step={0.02} value={settings.hookLeading} onChange={(e) => set({ hookLeading: Number(e.target.value) })} /><output>{settings.hookLeading.toFixed(2)}</output></label>
          <label>Colour<input type="color" value={settings.hookColour || '#ffffff'} onChange={(e) => set({ hookColour: e.target.value })} /></label>
          <label>Fade to<input type="color" value={settings.hookGradient || '#ffffff'} onChange={(e) => set({ hookGradient: e.target.value })} /></label>
          {(settings.hookColour || settings.hookGradient || settings.hookLeading !== 1) && <button type="button" className="link" onClick={() => set({ hookColour: '', hookGradient: '', hookLeading: 1 })}>Reset</button>}
        </div></details>}
      </div>}
      {tab === 'edit' && <div role="tabpanel" className="parts">
        {PARTS.map((p) => <label className="switch" key={p.key}><span><b>{p.title}</b><small>{p.note}</small></span><input type="checkbox" role="switch" checked={settings[p.key]} onChange={(e) => set({ [p.key]: e.target.checked })} /><i /></label>)}
        <div className="parts__row"><span><b>Transitions</b><small>{transitions.find((t) => t.id === settings.transition)?.note}</small></span>
          <div className="segmented" role="radiogroup" aria-label="Transitions">{transitions.map((t) => <button type="button" role="radio" key={t.id} aria-checked={settings.transition === t.id} className={settings.transition === t.id ? 'on' : ''} onClick={() => set({ transition: t.id as ClipSettings['transition'] })}>{t.id === 'none' ? 'None' : t.name}</button>)}</div></div>
      </div>}
    </section>
  </div>;
}

/** The look as it will be, large, playing. What to do next sits under it. */
export function LookPreview({ settings, still, wide, focus, hook, children }: { settings: ClipSettings; still?: string; wide?: boolean; focus?: number; hook?: string; children?: ReactNode }) {
  return <aside className={`lookpreview${wide ? ' wide' : ''}`} aria-label="Preview">
    <LookFrame key={`${settings.recipe}${settings.hook}${settings.captions}`} settings={settings} still={still} wide={wide} focus={focus} hook={hook} play w={wide ? 360 : 300} />
    {children}
  </aside>;
}
