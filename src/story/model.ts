import { createDocStore } from '../core/docstore';
import { C, H, W, fitSize, textHeight, wrap, type Deck, type Prim, type Slide } from '../decks/engine';

// ── Storyboard: presentations Colin builds himself, slide by slide (Mark 2026-12-01).
// Every slide starts BLANK. A slide holds one "look", or two blocks when one of them is photos-only
// and the other is text-only (e.g. 3 photos across + a text block under or above them).
// Slides are stored one entry each (with a fractional `order`) so iPhone ⇄ iPad sync merges per slide.

export interface Pic { id: string; caption?: string; whole?: boolean } // whole = show the whole photo instead of filling the box
export interface PhotosBlock { k: 'photos'; n: 1 | 2 | 3; pics: (Pic | null)[]; gap: number } // gap in inches (0–1)
export interface TextBlock { k: 'text'; text: string }
export interface SplitBlock { k: 'split'; side: 'left' | 'right'; pic: Pic | null; text: string } // side = where the photo is
export type Block = PhotosBlock | TextBlock | SplitBlock;

export interface StorySlide { id: string; deck: string; order: number; name?: string; blocks: Block[]; createdAt: number }
export interface StoryDeck { id: string; title: string; createdAt: number }
interface StoryDoc { schema: 1; decks: StoryDeck[]; slides: StorySlide[] }

export const stories = createDocStore<StoryDoc>('stories', () => ({ schema: 1, decks: [], slides: [] }));

// ---------- looks (the picture buttons) ----------
export type Look = 'p1' | 'p2' | 'p3' | 'text' | 'pt' | 'tp';
export const LOOKS: { id: Look; label: string }[] = [
  { id: 'p1', label: 'Big photo' }, { id: 'p2', label: '2 photos' }, { id: 'p3', label: '3 photos' },
  { id: 'text', label: 'Text' }, { id: 'pt', label: 'Photo + text' }, { id: 'tp', label: 'Text + photo' },
];
export function blockFor(look: Look): Block {
  if (look === 'text') return { k: 'text', text: '' };
  if (look === 'pt' || look === 'tp') return { k: 'split', side: look === 'pt' ? 'left' : 'right', pic: null, text: '' };
  const n = Number(look[1]) as 1 | 2 | 3;
  return { k: 'photos', n, pics: Array(n).fill(null), gap: 0.25 };
}
export const lookOf = (b: Block): Look => (b.k === 'text' ? 'text' : b.k === 'split' ? (b.side === 'left' ? 'pt' : 'tp') : (`p${b.n}` as Look));

/** Which looks can still be added to this slide. */
export function canAdd(s: StorySlide): Look[] {
  if (!s.blocks.length) return LOOKS.map((l) => l.id);
  if (s.blocks.length >= 2) return [];
  const b = s.blocks[0];
  if (b.k === 'photos') return ['text'];
  if (b.k === 'text') return ['p1', 'p2', 'p3'];
  return []; // photo + text side by side already fills the slide
}

/** Same layout, nothing filled in (for "Repeat this layout"). */
export function emptied(b: Block): Block {
  if (b.k === 'photos') return { ...b, pics: Array(b.n).fill(null) };
  if (b.k === 'text') return { k: 'text', text: '' };
  return { ...b, pic: null, text: '' };
}
export function setPhotoCount(b: PhotosBlock, n: 1 | 2 | 3): PhotosBlock {
  return { ...b, n, pics: Array.from({ length: n }, (_, i) => b.pics[i] ?? null) };
}

// ---------- reading ----------
export const deckOf = (id: string) => stories.get().decks.find((d) => d.id === id);
export const slidesOf = (deck: string) => stories.get().slides.filter((s) => s.deck === deck).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
export const slideLabel = (s: StorySlide, i: number) => (s.name?.trim() ? `${i + 1} · ${s.name.trim()}` : `Slide ${i + 1}`);

// ---------- writing ----------
const uid = () => crypto.randomUUID();
const blankSlide = (deck: string, order: number, blocks: Block[] = []): StorySlide => ({ id: uid(), deck, order, blocks, createdAt: Date.now() });

export function newDeck(title = 'My presentation'): string {
  const id = uid();
  stories.set((d) => ({ ...d, decks: [...d.decks, { id, title, createdAt: Date.now() }], slides: [...d.slides, blankSlide(id, 1)] }));
  return id;
}
export const renameDeck = (id: string, title: string) => stories.set((d) => ({ ...d, decks: d.decks.map((x) => (x.id === id ? { ...x, title } : x)) }));
export const deleteDeck = (id: string) => stories.set((d) => ({ ...d, decks: d.decks.filter((x) => x.id !== id), slides: d.slides.filter((s) => s.deck !== id) }));

export function updateSlide(id: string, patch: Partial<StorySlide> | ((s: StorySlide) => Partial<StorySlide>)) {
  stories.set((d) => ({ ...d, slides: d.slides.map((s) => (s.id === id ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s)) }));
}
export const deleteSlide = (id: string) => stories.set((d) => ({ ...d, slides: d.slides.filter((s) => s.id !== id) }));

/** Orders for `count` new slides placed right after `afterId` (or at the end). */
function ordersAfter(deck: string, afterId: string | undefined, count: number): number[] {
  const list = slidesOf(deck);
  const i = afterId ? list.findIndex((s) => s.id === afterId) : list.length - 1;
  const a = i >= 0 ? list[i].order : 0;
  const b = list[i + 1]?.order ?? a + count + 1;
  return Array.from({ length: count }, (_, k) => a + ((b - a) * (k + 1)) / (count + 1));
}

export function addSlide(deck: string, afterId?: string): string {
  const s = blankSlide(deck, ordersAfter(deck, afterId, 1)[0]);
  stories.set((d) => ({ ...d, slides: [...d.slides, s] }));
  return s.id;
}
export function duplicateSlide(id: string): string | undefined {
  const src = stories.get().slides.find((s) => s.id === id); if (!src) return;
  const s = { ...blankSlide(src.deck, ordersAfter(src.deck, id, 1)[0], JSON.parse(JSON.stringify(src.blocks))), name: src.name };
  stories.set((d) => ({ ...d, slides: [...d.slides, s] }));
  return s.id;
}
/** "Make 7 more slides like this one": same layout, empty contents, right after this slide. */
export function repeatLayout(id: string, count: number): string[] {
  const src = stories.get().slides.find((s) => s.id === id); if (!src || count < 1) return [];
  const orders = ordersAfter(src.deck, id, count);
  const made = orders.map((o) => blankSlide(src.deck, o, src.blocks.map(emptied)));
  stories.set((d) => ({ ...d, slides: [...d.slides, ...made] }));
  return made.map((s) => s.id);
}
export function moveSlide(id: string, dir: -1 | 1) {
  const s = stories.get().slides.find((x) => x.id === id); if (!s) return;
  const list = slidesOf(s.deck); const i = list.findIndex((x) => x.id === id); const j = i + dir;
  if (j < 0 || j >= list.length) return;
  const other = list[j];
  // give the moved slide a fresh order beyond its neighbour (only ONE slide changes, so sync merges cleanly)
  const beyond = list[j + dir];
  const o = beyond ? (other.order + beyond.order) / 2 : other.order + dir;
  updateSlide(id, { order: o });
}

// ---------- layout: the same shapes go to the screen, PowerPoint, and PDF ----------
const M = 0.7;               // side margin
const FOOT = H - 0.55;       // footer line
const GAP_STACK = 0.25;      // between stacked photo + text blocks
const SPLIT_GAP = 0.4;
const EMPTY = 'E9E4D8';

export interface Laid { slide: Slide; tooLong: boolean }

export function laySlide(s: StorySlide, num: number, footer: string, draft: boolean): Laid {
  const p: Prim[] = [{ k: 'rect', x: 0, y: 0, w: W, h: 0.12, fill: C.navy }];
  let tooLong = false;
  const name = s.name?.trim();
  let top = 0.55;
  if (name) {
    const size = fitSize(name, W - 2 * M, 0.75, 32, 20, true) ?? 20;
    p.push({ k: 'text', x: M, y: 0.42, w: W - 2 * M, h: 0.8, text: name, size, color: C.navy, bold: true, valign: 'middle' });
    p.push({ k: 'rect', x: M, y: 1.26, w: 1.1, h: 0.06, fill: C.gold });
    top = 1.6;
  }
  const bottom = FOOT - 0.2;
  p.push({ k: 'text', x: M, y: FOOT, w: 9, h: 0.3, text: footer, size: 10, color: C.muted });
  p.push({ k: 'text', x: W - M - 1, y: FOOT, w: 1, h: 0.3, text: String(num), size: 10, color: C.muted, align: 'right' });

  const x = M, w = W - 2 * M, full = bottom - top;
  const text = (t: string, bx: number, by: number, bw: number, bh: number, max = 28) => {
    if (!t.trim()) {
      if (draft) p.push({ k: 'text', x: bx, y: by, w: bw, h: bh, text: 'Text goes here', size: 18, color: 'A9A294', valign: 'middle', align: 'center' });
      return;
    }
    const size = fitSize(t, bw, bh, max, 12);
    if (size === null) tooLong = true;
    p.push({ k: 'text', x: bx, y: by, w: bw, h: bh, text: t, size: size ?? 12, color: C.ink });
  };
  const photo = (pic: Pic | null, bx: number, by: number, bw: number, bh: number, label: string) => {
    if (!pic) {
      if (draft) {
        p.push({ k: 'rect', x: bx, y: by, w: bw, h: bh, fill: EMPTY });
        p.push({ k: 'text', x: bx, y: by, w: bw, h: bh, text: label, size: 16, color: 'A9A294', align: 'center', valign: 'middle' });
      }
      return;
    }
    const cap = pic.caption?.trim(); const ch = cap ? 0.42 : 0;
    if (pic.whole) p.push({ k: 'rect', x: bx, y: by, w: bw, h: bh - ch, fill: C.white });
    p.push({ k: 'img', x: bx, y: by, w: bw, h: bh - ch, id: pic.id, fit: pic.whole ? 'contain' : 'cover' });
    if (cap) p.push({ k: 'text', x: bx, y: by + bh - ch + 0.06, w: bw, h: ch - 0.06, text: cap, size: 12, color: C.muted, align: 'center' });
  };
  const photos = (b: PhotosBlock, by: number, bh: number) => {
    const g = Math.max(0, Math.min(1, b.gap));
    const each = (w - g * (b.n - 1)) / b.n;
    for (let i = 0; i < b.n; i++) photo(b.pics[i] ?? null, x + i * (each + g), by, each, bh, b.n === 1 ? 'Photo' : `Photo ${i + 1}`);
  };

  const [a, b2] = s.blocks;
  if (!a) {
    if (draft) p.push({ k: 'text', x, y: top, w, h: full, text: 'Blank slide — pick a look below', size: 22, color: 'A9A294', align: 'center', valign: 'middle' });
  } else if (!b2) {
    if (a.k === 'text') text(a.text, x, top, w, full, 32);
    else if (a.k === 'photos') photos(a, top, full);
    else {
      const pw = (w - SPLIT_GAP) * 0.55, tw = w - SPLIT_GAP - pw;
      const left = a.side === 'left';
      photo(a.pic, left ? x : x + tw + SPLIT_GAP, top, pw, full, 'Photo');
      text(a.text, left ? x + pw + SPLIT_GAP : x, top, tw, full, 26);
    }
  } else {
    // photos + text stacked. Text gets what it needs at ~20pt, between 20% and 45% of the space.
    const tb = (a.k === 'text' ? a : b2) as TextBlock;
    const pb = (a.k === 'photos' ? a : b2) as PhotosBlock;
    const need = tb.text.trim() ? textHeight(wrap(tb.text, 20, w).length, 20) + 0.1 : full * 0.25;
    const th = Math.max(full * 0.2, Math.min(full * 0.45, need));
    const ph = full - th - GAP_STACK;
    if (a.k === 'text') { text(tb.text, x, top, w, th, 24); photos(pb, top + th + GAP_STACK, ph); }
    else { photos(pb, top, ph); text(tb.text, x, top + ph + GAP_STACK, w, th, 24); }
  }
  return { slide: { bg: C.cream, prims: p }, tooLong };
}

const safe = (s: string) => (s || '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

export function storyFooter(v: Record<string, any>) {
  const bits = [String(v['project.title'] || '').trim(), String(v['cand.fullName'] || '').trim()].filter(Boolean);
  return bits.join('  ·  ') || 'Eagle Scout Leadership Service Project';
}

/** The finished presentation (empty photo boxes and placeholder text left out). */
export function buildStoryDeck(deckId: string, v: Record<string, any>): Deck {
  const d = deckOf(deckId);
  const title = d?.title?.trim() || 'My presentation';
  const footer = storyFooter(v);
  return { id: `story-${deckId}`, title, file: safe(title) || 'Presentation', slides: slidesOf(deckId).map((s, i) => laySlide(s, i + 1, footer, false).slide) };
}
