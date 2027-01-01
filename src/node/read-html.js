// HTML reader for Node. jsdom resolves the styles; scripts never run and nothing is downloaded.
// There is no layout engine here, so positions come from declared styles and overlap can't be tested.
// For real rendering pass a browser renderer instead (see browser-renderer.js).
import { JSDOM, VirtualConsole } from 'jsdom';
import { sameColor } from '../core/detect.js';
import { BlacklightError } from './limits.js';

const BLOCK = /^(block|flex|grid|list-item|table|table-row|flow-root)$/;
const FAR = 500; // px: a declared offset this large is taken as "moved out of sight"
export const STATIC_GAPS = Object.freeze([
  'HTML text covered by another element',
  'HTML text hidden only by the final layout, such as an overflowing or off-screen parent',
  'external stylesheets and content created by scripts',
]);

const rgba = (c) => { const m = /^rgba?\(([^)]*)\)$/.exec(c || ''); if (!m) return null; const n = m[1].match(/[\d.]+/g)?.map(Number); return n?.length >= 3 ? [n[0], n[1], n[2], n[3] ?? 1] : null; };
/** A length in px, or null for anything else. Percentages count against a 1100 px wide page. */
function px(v, em = 16) {
  const m = /^(-?[\d.]+)(px|em|rem|%|vw|vh|pt|cm|mm|in)?$/.exec(String(v || '').trim());
  if (!m) return null;
  return m[1] * ({ em, rem: 16, '%': 11, vw: 11, vh: 9, pt: 4 / 3, cm: 37.8, mm: 3.78, in: 96 }[m[2]] ?? 1);
}

function movedAway(cs, em) {
  const placed = /absolute|fixed|relative/.test(cs.position);
  if (placed) for (const side of ['left', 'top', 'right', 'bottom']) {
    const v = px(cs[side], em);
    if (v == null) continue;
    if (v <= -FAR || (v <= -1000 && /%$/.test(cs[side]))) return true;
    if (v >= 5000 && side !== 'top') return true;
  }
  if ((px(cs.marginLeft, em) ?? 0) <= -FAR || (px(cs.marginTop, em) ?? 0) <= -FAR || (px(cs.textIndent, em) ?? 0) <= -FAR) return true;
  for (const [, args] of (cs.transform || '').matchAll(/translate(?:X|Y|3d)?\(([^)]*)\)/gi)) if (args.split(',').some((a) => Math.abs(px(a, em) ?? 0) >= FAR && !/%/.test(a))) return true;
  return false;
}
function shrunk(cs, em) {
  const inset = /^inset\(\s*([\d.]+)%/.exec(cs.clipPath || ''), rect = /^rect\((.*)\)$/.exec(cs.clip || '');
  if ((inset && +inset[1] >= 50) || /^circle\(\s*0/.test(cs.clipPath || '')) return true;
  if (rect && /absolute|fixed/.test(cs.position)) { const [t, r, b, l] = rect[1].split(/[, ]+/).map((v) => px(v, em) ?? NaN); if (b - t <= 1 || r - l <= 1) return true; }
  if (/scale(?:X|Y|3d)?\(\s*0?\.?0*\s*[,)]/i.test(cs.transform || '')) return true;
  const clips = /hidden|clip/.test(`${cs.overflow} ${cs.overflowX} ${cs.overflowY}`);
  return clips && cs.display !== 'inline' && ['width', 'height', 'maxWidth', 'maxHeight'].some((k) => { const v = px(cs[k], em); return v != null && v <= 1; });
}

/** Old presentational attributes (<font color>, bgcolor) set real colours that jsdom leaves out. */
function presentational(doc) {
  const rules = []; let n = 0;
  for (const el of doc.querySelectorAll('[bgcolor], font[color], body[text]')) {
    const css = [];
    for (const [attr, prop] of [['bgcolor', 'background-color'], ['color', 'color'], ['text', 'color']]) {
      let v = el.getAttribute(attr)?.trim();
      if (!v || (attr === 'text' && el.tagName !== 'BODY') || (attr === 'color' && el.tagName !== 'FONT')) continue;
      if (/^[0-9a-f]{6}$/i.test(v)) v = '#' + v;
      if (/^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(v)) css.push(`${prop}:${v}`);
    }
    if (css.length) { el.setAttribute('data-blacklight-hint', ++n); rules.push(`:where([data-blacklight-hint="${n}"]){${css.join(';')}}`); }
  }
  if (rules.length) { const s = doc.createElement('style'); s.textContent = rules.join('\n'); doc.head.prepend(s); }
}

export function openHtml(source) {
  try { return new JSDOM(source, { virtualConsole: new VirtualConsole(), pretendToBeVisual: false }); } // no scripts, no subresources
  catch (e) { throw new BlacklightError('PARSE_FAILED', 'This HTML couldn’t be parsed.', { cause: e }); }
}

export function readHtmlStatic(source, { routine = true } = {}) {
  const dom = openHtml(source), win = dom.window, doc = win.document;
  try {
    const extras = [], notes = [], runs = [];
    for (const m of doc.querySelectorAll('meta[content]')) extras.push({ text: m.content, reason: 'metadata' });
    const scripted = !!doc.querySelector('script[src]'), linked = doc.querySelectorAll('link[rel~="stylesheet" i]').length;
    doc.querySelectorAll('script, iframe, frame, object, embed, base, link, meta').forEach((e) => e.remove());
    presentational(doc);

    const cache = new Map();
    const info = (el) => {
      if (!el || el.nodeType !== 1) return { opacity: 1 };
      if (cache.has(el)) return cache.get(el);
      const up = info(el.parentElement), s = win.getComputedStyle(el), size = px(s.fontSize) ?? 16;
      // Copied once: reading a live style object is slow.
      const cs = { display: s.display, visibility: s.visibility, color: s.webkitTextFillColor || s.color, backgroundClip: s.backgroundClip, whiteSpace: s.whiteSpace };
      const o = { cs, size, opacity: up.opacity * (Number.parseFloat(s.opacity || '1')), removed: up.removed || (s.display === 'none' && el), clipped: up.clipped || shrunk(s, size), away: up.away || movedAway(s, size), bg: up.bg, bgUnknown: up.bgUnknown };
      const c = rgba(s.backgroundColor), solid = c && c[3] > 0.9;
      if (s.backgroundImage && s.backgroundImage !== 'none') o.bgUnknown = true;
      else if (solid) { o.bg = c; o.bgUnknown = false; } else if (c && c[3] > 0.05) o.bgUnknown = true;
      o.floating = (/absolute|fixed/.test(s.position) || up.floating) && !solid;
      cache.set(el, o); return o;
    };
    const blockOf = (el) => { while (el && el !== doc.body && !BLOCK.test(info(el).cs.display)) el = el.parentElement; return el; };
    const atom = (e) => { while (e && e !== doc.body) { const d = info(e).cs.display; if (/^inline-./.test(d) || d === 'table-cell') return e; if (d !== 'inline') return null; e = e.parentElement; } return null; };

    const { SHOW_TEXT, SHOW_COMMENT, SHOW_ELEMENT } = win.NodeFilter;
    const walker = doc.createTreeWalker(doc, SHOW_TEXT | SHOW_COMMENT | SHOW_ELEMENT);
    let lastBlock = null, lastEl = null, pendingBreak = '';
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === 8) { if (node.data.trim()) extras.push({ text: node.data, reason: 'comment' }); continue; }
      if (node.nodeType === 1) {
        if (node.tagName === 'BR') pendingBreak = '\n';
        for (const a of ['alt', 'title', 'aria-label', 'aria-description', 'placeholder']) { const v = node.getAttribute(a); if (v?.trim()) extras.push({ text: v, reason: 'attribute' }); }
        if (node.tagName === 'INPUT' && node.type === 'hidden' && node.value) extras.push({ text: node.value, reason: 'attribute' });
        continue;
      }
      const el = node.parentElement;
      if (!node.data.trim() || !el || el.closest('style, script, template, head')) { if (/\s/.test(node.data) && !pendingBreak) pendingBreak = ' '; continue; }
      const i = info(el), pre = /pre/.test(i.cs.whiteSpace), block = blockOf(el);
      const sep = block !== lastBlock ? '\n' : pendingBreak || (/^\s/.test(node.data) || atom(el) !== atom(lastEl) ? ' ' : '');
      lastEl = el; lastBlock = block; pendingBreak = /\s$/.test(node.data) ? ' ' : '';
      const color = rgba(i.cs.color);
      let v = {};
      if (i.removed) v = i.removed.dataset?.concealed === 'vanish' ? { reason: 'vanish' } : { reason: 'removed', routine };
      else if (/hidden|collapse/.test(i.cs.visibility)) v = { reason: 'removed', routine };
      else if (i.clipped) v = { reason: 'clipped', routine };
      else if (i.opacity < 0.1 || (color && color[3] < 0.1 && i.cs.backgroundClip !== 'text' && !i.bgUnknown)) v = { reason: 'transparent', routine: routine && i.opacity === 0 };
      else if (i.size < 4) v = { reason: 'tiny' };
      else if (i.away) v = { reason: 'offpage' };
      else if (color && !i.bgUnknown && !i.floating && sameColor(color, i.bg || [255, 255, 255])) v = { reason: 'camouflage' };
      runs.push({ text: pre ? node.data : node.data.replace(/[ \t\r\n\f]+/g, ' ').trim(), pre: runs.length ? sep : '', size: i.size, ...v });
    }
    if (linked) notes.push(`${linked} external stylesheet${linked > 1 ? 's were' : ' was'} not loaded. Text hidden by ${linked > 1 ? 'them' : 'it'} looks visible here.`);
    if (scripted && runs.reduce((a, r) => a + r.text.length, 0) < 200) notes.push('This page has very little text and may load its content with JavaScript, which was not run.');
    return { runs, extras, notes };
  } catch (e) {
    throw e instanceof BlacklightError ? e : new BlacklightError('PARSE_FAILED', 'This HTML couldn’t be analysed.', { cause: e });
  } finally { win.close(); }
}
