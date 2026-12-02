import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useProject } from '../core/store';
import { allMedia } from '../core/db';
import { addImageBlob, addImageFromUrl, mediaUrl, readClipboardImages } from '../core/media';
import { scrubValues } from '../cloud/scrub';
import { SaveBar, SlideView } from './decks';
import {
  LOOKS, addSlide, blockFor, buildStoryDeck, canAdd, deckOf, deleteDeck, deleteSlide, duplicateSlide, laySlide, lookOf,
  moveSlide, newDeck, renameDeck, repeatLayout, setPhotoCount, slideLabel, slidesOf, stories, storyFooter, updateSlide,
  type Block, type Look, type Pic, type StorySlide,
} from '../story/model';

// ── Storyboard editor (Mark 2026-12-01): blank slide → pick a look from picture buttons →
// fill photos/text. Up to 2 blocks per slide when one is photos-only and the other text-only.

/** Little picture of a look (or a stack of looks, top to bottom). */
export function LookIcon({ looks }: { looks: Look[] }) {
  return (
    <span class="lk" aria-hidden="true">
      {looks.map((l) => (
        <span class="lk-row">
          {l === 'text' ? <i class="tx" /> : l === 'pt' ? <><i /><i class="tx" /></> : l === 'tp' ? <><i class="tx" /><i /></> : Array.from({ length: Number(l[1]) }, () => <i />)}
        </span>
      ))}
    </span>
  );
}

// ---------- list on the Presentations screen ----------
export function StoryList() {
  const doc = stories.use();
  const create = () => { const id = newDeck(); location.hash = `#/decks/story/${id}`; };
  return (
    <>
      <h2 class="sb-h2">Build your own</h2>
      <p class="intro">Start with a blank slide, pick a look, and add your photos and words. Great for photos that need explaining, like each sign post spot on the trail.</p>
      {doc.decks.map((d) => {
        const n = doc.slides.filter((s) => s.deck === d.id).length;
        return (
          <a class="card deck-pick" href={`#/decks/story/${d.id}`}>
            <span class="deck-when">Your storyboard</span>
            <h2>{d.title || 'My presentation'}</h2>
            <span class="deck-n">{n} slide{n === 1 ? '' : 's'} →</span>
          </a>
        );
      })}
      <button class="btn wide sb-new" onClick={create}>＋ New presentation</button>
    </>
  );
}

// ---------- editor ----------
interface Picking { slide: string; block: number; slot: number }

export function StoryEditor({ id }: { id: string }) {
  stories.use();
  const p = useProject();
  const deck = deckOf(id);
  const list = slidesOf(id);
  const [sel, setSel] = useState<string | undefined>(list[0]?.id);
  const [mode, setMode] = useState<'edit' | 'save'>('edit');
  const [picking, setPicking] = useState<Picking | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [confirmDel, setConfirmDel] = useState<'' | 'slide' | 'deck'>('');
  const [msg, setMsg] = useState('');
  const strip = useRef<HTMLDivElement>(null);

  const cur = list.find((s) => s.id === sel) ?? list[0];
  const idx = cur ? list.indexOf(cur) : -1;
  const footer = storyFooter(p.values);

  useEffect(() => { setConfirmDel(''); setMsg(''); }, [cur?.id]);
  useEffect(() => { strip.current?.querySelector('.sb-thumb.on')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }, [cur?.id, list.length]);

  if (!deck) return <div class="page"><p>This presentation was deleted.</p><a class="btn" href="#/decks">Back to Presentations</a></div>;

  if (mode === 'save') {
    const built = buildStoryDeck(id, p.values);
    return (
      <div class="page">
        <div class="sec-head"><h1>{built.title}</h1></div>
        <button class="btn ghost small" onClick={() => setMode('edit')}>‹ Back to editing</button>
        <p class="muted">{built.slides.length} slides. Empty photo boxes and "Text goes here" are left out.</p>
        <SaveBar deck={built} />
        <div class="slides">{built.slides.map((s, i) => <SlideView slide={s} n={i + 1} />)}</div>
      </div>
    );
  }

  const laid = cur ? laySlide(cur, idx + 1, footer, true) : null;
  const go = (sid?: string) => sid && setSel(sid);

  return (
    <div class="page sb">
      <input class="inp sb-title" value={deck.title} aria-label="Presentation name" placeholder="Name this presentation"
        onInput={(e: any) => renameDeck(id, e.target.value.slice(0, 60))} />

      <div class="sb-strip" ref={strip} aria-label="Slides">
        {list.map((s, i) => (
          <button class={`sb-thumb${s.id === cur?.id ? ' on' : ''}`} onClick={() => setSel(s.id)} aria-label={slideLabel(s, i)}>
            <ThumbSlide s={s} i={i} footer={footer} />
            <span class="sb-thumb-l">{slideLabel(s, i)}</span>
          </button>
        ))}
        <button class="sb-thumb sb-add" onClick={() => go(addSlide(id, cur?.id))} aria-label="Add a blank slide"><span>＋</span><span class="sb-thumb-l">Blank slide</span></button>
      </div>

      {cur && laid && (
        <>
          <SlideView slide={laid.slide} />
          {laid.tooLong && <p class="toast bad sb-warn">⚠️ Too much text for this slide. Shorten it, or put the rest on a new slide.</p>}

          <input class="inp sb-name" value={cur.name || ''} placeholder={`Slide ${idx + 1} — add a name (optional)`} aria-label="Slide name"
            spellcheck autocapitalize="words" onInput={(e: any) => updateSlide(cur.id, { name: e.target.value.slice(0, 80) })} />

          {cur.blocks.map((_, i) => <BlockCard slide={cur} i={i} onPick={(slot) => setPicking({ slide: cur.id, block: i, slot })} />)}

          <AddTiles slide={cur} />

          <div class="sb-actions">
            <button class="btn ghost small" disabled={idx === 0} onClick={() => moveSlide(cur.id, -1)}>◀ Move</button>
            <button class="btn ghost small" disabled={idx === list.length - 1} onClick={() => moveSlide(cur.id, 1)}>Move ▶</button>
            <button class="btn ghost small" onClick={() => go(duplicateSlide(cur.id))}>⧉ Copy slide</button>
            <button class="btn ghost small" disabled={!cur.blocks.length} onClick={() => setRepeat(true)}>⊞ Repeat this layout…</button>
            {confirmDel === 'slide'
              ? <button class="btn danger small" onClick={() => { const next = list[idx + 1] ?? list[idx - 1]; deleteSlide(cur.id); setSel(next?.id); }}>Really delete slide</button>
              : <button class="btn ghost small" onClick={() => setConfirmDel('slide')}>🗑 Delete slide</button>}
          </div>
          {msg && <p class="toast">{msg}</p>}
        </>
      )}
      {!cur && <button class="btn wide" onClick={() => go(addSlide(id))}>＋ Add a blank slide</button>}

      <button class="btn wide sb-save" disabled={!list.length} onClick={() => setMode('save')}>▶ Preview &amp; save</button>

      <div class="sb-danger">
        {confirmDel === 'deck'
          ? <button class="btn danger small" onClick={() => { deleteDeck(id); location.hash = '#/decks'; }}>Really delete “{deck.title || 'this presentation'}”</button>
          : <button class="btn ghost small" onClick={() => setConfirmDel('deck')}>Delete this presentation</button>}
      </div>

      {picking && <PhotoPicker picking={picking} onClose={() => setPicking(null)} />}
      {repeat && cur && <RepeatSheet slide={cur} onClose={() => setRepeat(false)}
        onMake={(n) => { const made = repeatLayout(cur.id, n); setRepeat(false); if (made[0]) { setSel(made[0]); setMsg(`✓ ${n} slide${n === 1 ? '' : 's'} added after slide ${idx + 1}. Fill each one in.`); } }} />}
    </div>
  );
}

function ThumbSlide({ s, i, footer }: { s: StorySlide; i: number; footer: string }) {
  const slide = useMemo(() => laySlide(s, i + 1, footer, true).slide, [s, i, footer]);
  return <SlideView slide={slide} />;
}

// ---------- one block ----------
const BLOCK_LABEL = (b: Block) => LOOKS.find((l) => l.id === lookOf(b))!.label;

function BlockCard({ slide, i, onPick }: { slide: StorySlide; i: number; onPick: (slot: number) => void }) {
  const b = slide.blocks[i];
  const two = slide.blocks.length === 2;
  const set = (nb: Block) => updateSlide(slide.id, (s) => ({ blocks: s.blocks.map((x, j) => (j === i ? nb : x)) }));
  const remove = () => updateSlide(slide.id, (s) => ({ blocks: s.blocks.filter((_, j) => j !== i) }));
  const flip = () => updateSlide(slide.id, (s) => ({ blocks: [s.blocks[1], s.blocks[0]] }));
  return (
    <div class="card sb-block">
      <div class="sb-block-h">
        <LookIcon looks={[lookOf(b)]} />
        <b>{BLOCK_LABEL(b)}</b>
        <span class="spacer" />
        {two && <button class="btn ghost small" onClick={flip} aria-label={i === 0 ? 'Move this block down' : 'Move this block up'}>{i === 0 ? '▼ Move down' : '▲ Move up'}</button>}
        <button class="btn ghost small" onClick={remove} aria-label="Remove this block">✕</button>
      </div>

      {b.k === 'photos' && (
        <>
          <div class="seg small sb-count" role="group" aria-label="How many photos">
            {([1, 2, 3] as const).map((n) => (
              <button class={b.n === n ? 'on' : ''} onClick={() => set(setPhotoCount(b, n))} aria-label={`${n} photo${n > 1 ? 's' : ''}`}><LookIcon looks={[`p${n}` as Look]} /></button>
            ))}
          </div>
          <div class="sb-slots" style={{ gap: `${4 + b.gap * 24}px` }}>
            {b.pics.map((pic, s) => <Slot pic={pic} label={b.n === 1 ? 'Photo' : `Photo ${s + 1}`} onClick={() => onPick(s)} />)}
          </div>
          {b.n > 1 && (
            <label class="sb-gap">Space between
              <input type="range" min={0} max={1} step={0.05} value={b.gap} onInput={(e: any) => set({ ...b, gap: Number(e.target.value) })} />
            </label>
          )}
        </>
      )}

      {b.k === 'text' && <TextBox value={b.text} onChange={(t) => set({ ...b, text: t })} />}

      {b.k === 'split' && (
        <>
          <div class={`sb-split${b.side === 'right' ? ' rev' : ''}`}>
            <Slot pic={b.pic} label="Photo" onClick={() => onPick(0)} />
            <span class="sb-split-tx"><LookIcon looks={['text']} /></span>
          </div>
          <button class="btn ghost small" onClick={() => set({ ...b, side: b.side === 'left' ? 'right' : 'left' })}>⇄ Swap sides</button>
          <TextBox value={b.text} onChange={(t) => set({ ...b, text: t })} />
        </>
      )}
    </div>
  );
}

function TextBox({ value, onChange }: { value: string; onChange: (t: string) => void }) {
  return (
    <textarea class="inp sb-text" rows={5} value={value} placeholder="Type here. Misspelled words get a red underline — tap one to fix it."
      spellcheck autocapitalize="sentences" {...{ autocorrect: 'on' }} onInput={(e: any) => onChange(e.target.value)} />
  );
}

function useUrl(id?: string) {
  const [u, setU] = useState<string>();
  useEffect(() => { setU(undefined); if (id) mediaUrl(id).then(setU); }, [id]);
  return u;
}

function Slot({ pic, label, onClick }: { pic: Pic | null; label: string; onClick: () => void }) {
  const u = useUrl(pic?.id);
  return (
    <button class={`sb-slot${pic ? ' full' : ''}`} onClick={onClick} aria-label={pic ? `Change ${label}` : `Add ${label}`}>
      {pic ? (u ? <img src={u} alt="" style={{ objectFit: pic.whole ? 'contain' : 'cover' }} /> : null) : <span>＋ {label}</span>}
    </button>
  );
}

// ---------- add tiles ----------
function AddTiles({ slide }: { slide: StorySlide }) {
  const can = canAdd(slide);
  if (!can.length) return null;
  const blank = !slide.blocks.length;
  const add = (l: Look, above = false) => updateSlide(slide.id, (s) => ({ blocks: above ? [blockFor(l), ...s.blocks] : [...s.blocks, blockFor(l)] }));
  const first = slide.blocks[0] ? lookOf(slide.blocks[0]) : null;
  return (
    <div class="sb-add-wrap">
      <h3 class="sb-h3">{blank ? 'Pick a look' : 'Add to this slide'}</h3>
      <div class="sb-tiles">
        {blank && LOOKS.map((l) => <button class="sb-tile" onClick={() => add(l.id)}><LookIcon looks={[l.id]} /><span>{l.label}</span></button>)}
        {!blank && first && can.includes('text') && (
          <>
            <button class="sb-tile" onClick={() => add('text')}><LookIcon looks={[first, 'text']} /><span>Text under</span></button>
            <button class="sb-tile" onClick={() => add('text', true)}><LookIcon looks={['text', first]} /><span>Text above</span></button>
          </>
        )}
        {!blank && first === 'text' && (['p1', 'p2', 'p3'] as Look[]).map((l) => (
          <button class="sb-tile" onClick={() => add(l, true)}><LookIcon looks={[l, 'text']} /><span>{LOOKS.find((x) => x.id === l)!.label}</span></button>
        ))}
      </div>
    </div>
  );
}

// ---------- repeat layout ----------
function RepeatSheet({ slide, onClose, onMake }: { slide: StorySlide; onClose: () => void; onMake: (n: number) => void }) {
  const [n, setN] = useState(3);
  return (
    <div class="sheet-bg" onClick={onClose}>
      <div class="sheet sb-repeat" onClick={(e) => e.stopPropagation()}>
        <h2 class="sheet-title">Repeat this layout</h2>
        <p class="muted">Makes new slides with the same look, right after this one. They start empty so you can fill each one in.</p>
        <div class="sb-repeat-look"><LookIcon looks={slide.blocks.map(lookOf)} /></div>
        <div class="sb-stepper">
          <button class="btn ghost" onClick={() => setN(Math.max(1, n - 1))} aria-label="Fewer">−</button>
          <b aria-live="polite">{n}</b>
          <button class="btn ghost" onClick={() => setN(Math.min(20, n + 1))} aria-label="More">＋</button>
        </div>
        <div class="row-btns">
          <button class="btn ghost" onClick={onClose}>Cancel</button>
          <span class="spacer" />
          <button class="btn" onClick={() => onMake(n)}>Make {n} slide{n === 1 ? '' : 's'}</button>
        </div>
      </div>
    </div>
  );
}

// ---------- photo picker ----------
function PhotoPicker({ picking, onClose }: { picking: Picking; onClose: () => void }) {
  stories.use();
  const p = useProject();
  const slide = stories.get().slides.find((s) => s.id === picking.slide);
  const b = slide?.blocks[picking.block];
  const pic: Pic | null = !b ? null : b.k === 'photos' ? b.pics[picking.slot] ?? null : b.k === 'split' ? b.pic : null;
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const u = useUrl(pic?.id);

  useEffect(() => {
    const skip = new Set(scrubValues(p.values).skipMedia); // drawn signatures aren't photos
    allMedia().then((m) => setIds(m.filter((x) => !skip.has(x.id)).sort((a, c) => (c.createdAt || 0) - (a.createdAt || 0)).map((x) => x.id)));
  }, []);

  const setPic = (np: Pic | null) => {
    if (!slide || !b) return;
    updateSlide(slide.id, (s) => ({
      blocks: s.blocks.map((x, j) => (j !== picking.block ? x : x.k === 'photos' ? { ...x, pics: x.pics.map((y, k) => (k === picking.slot ? np : y)) } : x.k === 'split' ? { ...x, pic: np } : x)),
    }));
  };
  const choose = (id: string) => { setPic({ id, caption: pic?.caption, whole: pic?.whole }); onClose(); };
  // Put new photos in this box first, then fill the block's other empty boxes in order.
  // Extras that don't fit stay in the project grid below.
  const placeMany = (newIds: string[]): number => {
    if (!slide || !b || !newIds.length) return 0;
    let used = 0;
    updateSlide(slide.id, (s) => ({
      blocks: s.blocks.map((x, j) => {
        if (j !== picking.block) return x;
        if (x.k === 'split') { used = 1; return { ...x, pic: { id: newIds[0], caption: pic?.caption, whole: pic?.whole } }; }
        if (x.k !== 'photos') return x;
        const pics = [...x.pics];
        const order = [picking.slot, ...pics.map((_, k) => k).filter((k) => k > picking.slot && !pics[k]), ...pics.map((_, k) => k).filter((k) => k < picking.slot && !pics[k])];
        for (const k of order) {
          if (used >= newIds.length) break;
          pics[k] = k === picking.slot ? { id: newIds[used], caption: pic?.caption, whole: pic?.whole } : { id: newIds[used] };
          used++;
        }
        return { ...x, pics };
      }),
    }));
    return used;
  };
  const finish = (newIds: string[]) => {
    const used = placeMany(newIds);
    const extra = newIds.length - used;
    if (extra <= 0) return onClose();
    setIds((cur) => [...newIds.filter((i) => !cur.includes(i)), ...cur]);
    setNote(extra > 1 ? `${extra} more photos didn't fit on this slide. They're saved in your project — pick them from the grid on another slide.` : `1 more photo didn't fit on this slide. It's saved in your project — pick it from the grid on another slide.`);
  };
  const addBlobs = async (blobs: Blob[]) => {
    if (!blobs.length) return;
    setBusy(true); setErr(''); setNote('');
    try {
      const out: string[] = [];
      for (const f of blobs) out.push(await addImageBlob(f, (f as File).name));
      finish(out);
    } catch (e: any) { setErr(e.message || String(e)); }
    setBusy(false);
  };
  const fromLink = async (url: string) => {
    setBusy(true); setErr(''); setNote('');
    try { finish([await addImageFromUrl(url)]); } catch (e: any) { setErr(e.message || String(e)); }
    setBusy(false);
  };
  const pasteBtn = async () => {
    setErr('');
    try {
      const got = await readClipboardImages();
      if (got.length) return addBlobs(got);
      const t = await navigator.clipboard.readText?.();
      if (t && /^https?:\/\//.test(t.trim())) return fromLink(t.trim());
      setErr('No image on the clipboard. Copy a photo first (long-press → Copy).');
    } catch (e: any) { setErr(e.message?.includes('Paste') ? e.message : 'Long-press inside the dashed box and choose Paste.'); }
  };
  const onPasteEvt = (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); addBlobs(files); return; }
    const t = e.clipboardData?.getData('text') || '';
    if (/^https?:\/\//.test(t.trim())) { e.preventDefault(); fromLink(t.trim()); }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length) return addBlobs(files);
    const t = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
    if (t && /^https?:\/\//.test(t.trim())) fromLink(t.trim());
  };
  const room = !b ? 1 : b.k === 'photos' ? 1 + b.pics.filter((x, k) => k !== picking.slot && !x).length : 1;
  if (!b) return null;
  return (
    <div class="sheet-bg" onClick={onClose}>
      <div class={`sheet sb-picker${over ? ' over' : ''}`} onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop as any}>
        <div class="row-btns" style={{ marginTop: 0 }}>
          <h2 class="sheet-title">{pic ? 'Photo' : 'Add a photo'}</h2>
          <span class="spacer" />
          <button class="btn small" onClick={onClose}>Done</button>
        </div>
        {pic && (
          <div class="sb-cur">
            {u && <img src={u} alt="" style={{ objectFit: pic.whole ? 'contain' : 'cover' }} />}
            <input class="inp" placeholder="Caption (optional)" value={pic.caption || ''} spellcheck onInput={(e: any) => setPic({ ...pic, caption: e.target.value.slice(0, 120) })} />
            <div class="seg small" role="group" aria-label="How the photo fits">
              <button class={!pic.whole ? 'on' : ''} onClick={() => setPic({ ...pic, whole: false })}>Fill the box</button>
              <button class={pic.whole ? 'on' : ''} onClick={() => setPic({ ...pic, whole: true })}>Show whole photo</button>
            </div>
            <button class="btn ghost small" onClick={() => { setPic(null); onClose(); }}>Remove photo from slide</button>
          </div>
        )}
        <button class="btn wide" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Adding…' : room > 1 ? `📷 Camera / Photos (up to ${room})` : '📷 Camera / Photos'}</button>
        <input ref={fileRef} type="file" accept="image/*" multiple={room > 1} hidden onChange={(e) => { const fs = Array.from((e.target as HTMLInputElement).files || []); (e.target as HTMLInputElement).value = ''; addBlobs(fs); }} />
        <div class="add-row sb-more">
          <button type="button" class="btn ghost small" disabled={busy} onClick={pasteBtn}>📋 Paste</button>
          <button type="button" class="btn ghost small" disabled={busy} onClick={() => setLinkOpen(!linkOpen)}>🔗 Web link</button>
        </div>
        {linkOpen && <LinkBox onGo={fromLink} busy={busy} />}
        <div class="paste-zone" contentEditable tabIndex={0} aria-label="Paste or drop a photo here"
          onPaste={onPasteEvt as any} onInput={(e) => { (e.target as HTMLElement).innerHTML = ''; }}>
          {busy ? 'Adding…' : 'Or drop a photo here, or long-press here to paste'}
        </div>
        {note && <p class="sb-note">{note}</p>}
        {err && <p class="err">{err}</p>}
        {ids.length > 0 && <h3 class="sb-h3">{pic ? 'Or swap for a photo already in your project' : 'Or pick one already in your project'}</h3>}
        <div class="sb-grid">{ids.map((id) => <GridThumb id={id} on={id === pic?.id} onPick={() => choose(id)} />)}</div>
      </div>
    </div>
  );
}

function GridThumb({ id, on, onPick }: { id: string; on: boolean; onPick: () => void }) {
  const u = useUrl(id);
  return <button class={`sb-gthumb${on ? ' on' : ''}`} onClick={onPick} aria-label="Use this photo">{u ? <img src={u} alt="" loading="lazy" /> : null}</button>;
}

function LinkBox({ onGo, busy }: { onGo: (u: string) => void; busy: boolean }) {
  const [v, setV] = useState('');
  return (
    <form class="linkbox" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onGo(v.trim()); }}>
      <input class="inp" type="url" inputMode="url" autoCapitalize="off" placeholder="https://…/image.jpg" value={v} onInput={(e: any) => setV(e.target.value)} />
      <button class="btn small" disabled={busy}>Add</button>
    </form>
  );
}
