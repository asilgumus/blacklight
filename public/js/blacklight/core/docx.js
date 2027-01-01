// DOCX reader: converts to HTML with formatting intact and leaves visibility checks to an HTML reader.
// The caller supplies fflate and a DOMParser, so the same code runs in a browser and in Node.

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const LIMIT = 40 * 1024 * 1024;

export function docxToHtml(bytes, { unzipSync, strFromU8, DOMParser }) {
  let size = 0;
  const files = unzipSync(bytes, { filter: (f) => /^(word\/[^/]+\.xml|docProps\/.+\.xml)$/.test(f.name) && (size += f.originalSize) < LIMIT });
  if (size >= LIMIT) throw { userMessage: 'This Word document unpacks to more than 40 MB of text, so it wasn’t scanned.' };
  const xml = (n) => (files[n] ? new DOMParser().parseFromString(strFromU8(files[n]), 'application/xml') : null);
  const main = xml('word/document.xml');
  if (!main) throw { userMessage: 'This file isn’t a valid Word document.' };
  const kids = (n) => [...(n?.children || [])], kid = (n, name) => kids(n).find((c) => c.localName === name), val = (n, a = 'val') => n && [...n.attributes].find((x) => x.localName === a)?.value;
  const on = (n) => n && !/^(0|false|off)$/.test(val(n) || '1');

  const props = (r) => {
    const o = {}; if (!r) return o;
    const c = val(kid(r, 'color')); if (c && c !== 'auto' && /^[0-9a-f]{6}$/i.test(c)) o.color = '#' + c;
    const sz = val(kid(r, 'sz')); if (sz) o.size = sz / 2;
    if (kid(r, 'b')) o.bold = on(kid(r, 'b')); if (kid(r, 'i')) o.italic = on(kid(r, 'i'));
    if (kid(r, 'vanish')) o.vanish = on(kid(r, 'vanish'));
    const f = val(kid(r, 'shd'), 'fill'); if (f && /^[0-9a-f]{6}$/i.test(f)) o.bg = '#' + f;
    const h = val(kid(r, 'highlight')); if (h && /^[a-zA-Z]+$/.test(h) && h !== 'none') o.bg = h.toLowerCase();
    return o;
  };
  const styles = {}, st = xml('word/styles.xml');
  const defaults = props(kid(kid(kid(st?.documentElement, 'docDefaults'), 'rPrDefault'), 'rPr'));
  for (const s of kids(st?.documentElement)) if (s.localName === 'style') styles[val(s, 'styleId')] = { based: val(kid(s, 'basedOn')), p: props(kid(s, 'rPr')) };
  const resolve = (id, d = 0) => (styles[id] && d < 12 ? { ...resolve(styles[id].based, d + 1), ...styles[id].p } : {});

  const css = (o) => [o.color && `color:${o.color}`, `font-size:${((o.size || 11) * 4) / 3}px`, o.bold && 'font-weight:700', o.italic && 'font-style:italic', o.bg && `background:${o.bg}`].filter(Boolean).join(';');
  const run = (r, base) => {
    const rp = kid(r, 'rPr'), o = { ...base, ...resolve(val(kid(rp, 'rStyle'))), ...props(rp) };
    let nested = '';
    const text = kids(r).map((c) => (c.localName === 't' ? esc(c.textContent) : c.localName === 'tab' ? '\t' : /^(br|cr)$/.test(c.localName) ? '\n' : ((nested += boxes(c)), ''))).join('');
    return (text ? `<span ${o.vanish ? 'data-concealed="vanish" ' : ''}style="${css(o)}${o.vanish ? ';display:none' : ''}">${text}</span>` : '') + nested;
  };
  // Text boxes. mc:Fallback repeats the same content, so it is skipped.
  const boxes = (n) => (n.localName === 'Fallback' ? '' : n.localName === 'txbxContent' ? `<div>${blocks(n)}</div>` : kids(n).map(boxes).join(''));
  const inline = (n, base) => kids(n).map((c) => (c.localName === 'r' ? run(c, base) : /^(hyperlink|ins|sdt|sdtContent|smartTag|fldSimple)$/.test(c.localName) ? inline(c, base) : '')).join('');
  const blocks = (n) => kids(n).map((c) => {
    if (c.localName === 'p') {
      const pp = kid(c, 'pPr'), base = { ...defaults, ...resolve(val(kid(pp, 'pStyle')) || 'Normal') }, al = val(kid(pp, 'jc')), f = val(kid(pp, 'shd'), 'fill');
      return `<p style="${/^(center|right)$/.test(al) ? 'text-align:' + al : ''}${/^[0-9a-f]{6}$/i.test(f || '') ? ';background:#' + f : ''}">${kid(pp, 'numPr') ? '<span>• </span>' : ''}${inline(c, base) || '<br>'}</p>`;
    }
    if (c.localName === 'tbl') return `<table>${kids(c).filter((t) => t.localName === 'tr').map((t) => `<tr>${kids(t).filter((d) => d.localName === 'tc').map((d) => { const f = val(kid(kid(d, 'tcPr'), 'shd'), 'fill'); return `<td${/^[0-9a-f]{6}$/i.test(f || '') ? ` style="background:#${f}"` : ''}>${blocks(d)}</td>`; }).join('')}</tr>`).join('')}</table>`;
    if (/^(sdt|sdtContent|ins|customXml)$/.test(c.localName)) return blocks(c);
    return '';
  }).join('');

  const part = (re) => Object.keys(files).filter((f) => re.test(f)).sort().map((f) => blocks(xml(f).documentElement)).join('');
  const html = `<style>body{margin:0;padding:64px 72px;background:#fff;color:#000;font-family:"Liberation Sans",Carlito,Calibri,Arial,sans-serif;line-height:1.35}p{margin:0 0 7px;white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse}td{border:1px solid #bbb;padding:4px 8px;vertical-align:top}</style><body>${part(/^word\/header\d*\.xml$/)}${blocks(kid(main.documentElement, 'body'))}${part(/^word\/footer\d*\.xml$/)}</body>`;
  const extras = [];
  for (const f of Object.keys(files).filter((f) => f.startsWith('docProps/'))) for (const e of kids(xml(f).documentElement)) if (e.textContent.trim()) extras.push({ text: e.textContent, reason: 'metadata' });
  for (const f of ['word/comments.xml', 'word/footnotes.xml', 'word/endnotes.xml']) for (const c of kids(xml(f)?.documentElement)) if (c.textContent.trim()) extras.push({ text: c.textContent, reason: 'annotation' });
  return { html, extras };
}

/** The PNG and JPEG pictures in the file. */
export function docxImages(bytes, { unzipSync }) {
  let size = 0;
  const files = unzipSync(bytes, { filter: (f) => /^word\/media\/.+\.(png|jpe?g)$/i.test(f.name) && (size += f.originalSize) < 100e6 });
  if (size >= 100e6) throw { userMessage: 'The pictures in this Word document unpack to more than 100 MB.' };
  return Object.values(files);
}
