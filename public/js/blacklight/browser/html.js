// HTML reader: renders the page in a frame with no scripts and no network, then tests
// from computed styles whether each text node can really be seen.
import { sameColor } from '../core/detect.js';

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
const BLOCK = /^(block|flex|grid|list-item|table|table-row|flow-root)$/;
const rgba = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; const n = m.map(Number); return /^rgba?\(/.test(c) ? [n[0], n[1], n[2], n[3] ?? 1] : null; };

export async function readHtml(source, host, { width = 1100, routine = true } = {}) {
  const parsed = new DOMParser().parseFromString(source, 'text/html');
  const extras = [], notes = [];
  for (const m of parsed.querySelectorAll('meta[content]')) extras.push({ text: m.content, reason: 'metadata' });
  const hadScripts = !!parsed.querySelector('script[src]');
  parsed.querySelectorAll('script, iframe, frame, object, embed, base, link, meta').forEach((e) => e.remove());
  const csp = parsed.createElement('meta'); csp.httpEquiv = 'Content-Security-Policy'; csp.content = CSP;
  parsed.head.prepend(csp);

  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin'); // allow-scripts is left out on purpose
  frame.title = 'The document as a person sees it'; frame.tabIndex = -1;
  frame.style.cssText = `width:${width}px;height:900px`;
  const loaded = new Promise((r) => frame.addEventListener('load', r, { once: true }));
  frame.srcdoc = '<!doctype html>' + parsed.documentElement.outerHTML;
  host.append(frame); await loaded;

  const doc = frame.contentDocument, win = frame.contentWindow;
  const height = Math.min(Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight || 0, 300), 14000);
  frame.style.height = height + 'px';

  const cache = new Map();
  const info = (el) => {
    if (!el || el.nodeType !== 1) return { opacity: 1 };
    if (cache.has(el)) return cache.get(el);
    const up = info(el.parentElement), cs = win.getComputedStyle(el), box = el.getBoundingClientRect();
    const o = { opacity: up.opacity * parseFloat(cs.opacity), removed: up.removed || (cs.display === 'none' && el), clipped: up.clipped, bg: up.bg, bgUnknown: up.bgUnknown, cs };
    const clip = cs.clipPath.match(/^inset\((\d+)%/), rect = cs.clip.match(/^rect\((.*)\)$/);
    if ((clip && +clip[1] >= 50) || /^circle\(0/.test(cs.clipPath) || (rect && /absolute|fixed/.test(cs.position) && (([t, r, b, l]) => b - t <= 1 || r - l <= 1)(rect[1].split(/[, ]+/).map(parseFloat)))) o.clipped = true;
    if (/hidden|clip/.test(cs.overflowX + cs.overflowY) && cs.display !== 'inline' && (box.width <= 1 || box.height <= 1)) o.clipped = true;
    const c = rgba(cs.backgroundColor);
    if (cs.backgroundImage !== 'none') o.bgUnknown = true;
    else if (c && c[3] > 0.9) { o.bg = c; o.bgUnknown = false; } else if (c && c[3] > 0.05) o.bgUnknown = true;
    if (/absolute|fixed/.test(cs.position) && !(c && c[3] > 0.9)) o.floating = true;
    o.floating ||= up.floating && !(c && c[3] > 0.9);
    cache.set(el, o); return o;
  };

  const runs = []; let lastBlock = null, pendingBreak = '';
  const blockOf = (el) => { while (el && el !== doc.body && !BLOCK.test(win.getComputedStyle(el).display)) el = el.parentElement; return el; };
  const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_ELEMENT);
  const range = doc.createRange(); let lastEl = null;
  const atom = (e) => { while (e && e !== doc.body) { const d = win.getComputedStyle(e).display; if (/^inline-./.test(d) || d === 'table-cell') return e; if (d !== 'inline') return null; e = e.parentElement; } return null; };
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
    const pre = /pre/.test(win.getComputedStyle(el).whiteSpace), i = info(el);
    const block = blockOf(el), sep = block !== lastBlock ? '\n' : pendingBreak || (/^\s/.test(node.data) || atom(el) !== atom(lastEl) ? ' ' : '');
    lastEl = el;
    lastBlock = block; pendingBreak = /\s$/.test(node.data) ? ' ' : '';
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect(), y = win.scrollY, x = win.scrollX;
    let rect = { x: r.left + x, y: r.top + y, w: r.width, h: r.height };
    if (!r.width && !r.height) { // not drawn: place the marker below the nearest visible ancestor
      let a = el; while (a && (!a.getBoundingClientRect().height || info(a).removed)) a = a.parentElement;
      const prev = (i.removed || el).previousElementSibling?.getBoundingClientRect(), b = (a || doc.body).getBoundingClientRect();
      rect = { x: b.left + x, y: (prev?.height ? prev.bottom : b.top) + y, w: b.width, h: 0 };
    }
    const cs = i.cs, size = parseFloat(cs.fontSize), color = rgba(cs.webkitTextFillColor || cs.color);
    let v = {};
    if (i.removed) v = i.removed.dataset?.concealed === 'vanish' ? { reason: 'vanish' } : { reason: 'removed', routine };
    else if (cs.visibility !== 'visible') v = { reason: 'removed', routine };
    else if (i.clipped) v = { reason: 'clipped', routine };
    else if (i.opacity < 0.1 || (color && color[3] < 0.1 && cs.backgroundClip !== 'text' && !i.bgUnknown)) v = { reason: 'transparent', routine: routine && i.opacity === 0 };
    else if (size < 4) v = { reason: 'tiny' };
    else if (r.right + x < 1 || r.bottom + y < 1 || r.left + x > Math.max(width, doc.documentElement.scrollWidth)) v = { reason: 'offpage', routine: false };
    else if (color && !i.bgUnknown && !i.floating && sameColor(color, i.bg || [255, 255, 255])) v = { reason: 'camouflage' };
    else if (r.width) {
      const hit = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && !hit.contains(el) && !el.contains(hit)) { const hc = win.getComputedStyle(hit), b = rgba(hc.backgroundColor); if (hit.tagName === 'IMG' || (b && b[3] > 0.9 && +hc.opacity > 0.9)) v = { reason: 'covered', routine }; }
    }
    runs.push({ text: pre ? node.data : node.data.replace(/[ \t\r\n\f]+/g, ' ').trim(), pre: runs.length ? sep : '', rect, size, ...v });
  }
  const n = runs.reduce((a, r) => a + r.text.length, 0);
  if (n < 200 && hadScripts) notes.push('This page has very little text and may load its content with JavaScript. Only the text sent by the server was scanned.');
  if (height === 14000) notes.push('This page is very long, so the preview is shortened. All of the text was scanned.');
  return { runs, extras, notes, width, height };
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const readText = (text, host) =>
  readHtml(`<style>body{margin:0;padding:56px 60px;background:#fff;color:#16202a;font:16px/1.6 "Liberation Sans",Arial,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere}</style><body>${esc(text)}</body>`, host, { width: 820, routine: false });
