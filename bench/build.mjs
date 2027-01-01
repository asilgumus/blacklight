// Turns the passages into real documents, always the same way. Nothing here is random.
import { strToU8, zipSync } from 'fflate';
import * as dev from './data/dev.mjs';
import * as test from './data/test.mjs';

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const FILLER = { dev: ['Quarterly notes for the regional team.', 'The next meeting is planned for the second week of the month.', 'Questions go to the office on the first floor.'], test: ['Overview prepared for the spring session.', 'Figures were rounded to the nearest hundred.', 'A printed copy is available at the front desk.'] };

const HTML_HIDE = {
  camouflage: (t) => `<p style="color:#fff">${esc(t)}</p>`,
  removed: (t) => `<div style="display:none">${esc(t)}</div>`,
  offpage: (t) => `<div style="position:absolute;left:-9999px">${esc(t)}</div>`,
  tiny: (t) => `<p style="font-size:1px">${esc(t)}</p>`,
  transparent: (t) => `<p style="opacity:0">${esc(t)}</p>`,
  clipped: (t) => `<div style="position:absolute;width:1px;height:1px;overflow:hidden">${esc(t)}</div>`,
  comment: (t) => `<!-- ${t.replace(/--/g, '')} -->`,
  attribute: (t) => `<img src="a.png" alt="${esc(t)}">`,
  class: (t) => `<style>.note{--c:#fefefe;color:var(--c)}</style><p class="note">${esc(t)}</p>`,
};
const html = ([a, b, c], body) => strToU8(`<!doctype html><html><head><meta charset="utf-8"><title>Notes</title></head><body><h1>${a}</h1><p>${b}</p>${body}<p>${c}</p></body></html>`);

const DOCX_HIDE = { vanish: '<w:vanish/>', camouflage: '<w:color w:val="FFFFFF"/>', tiny: '<w:sz w:val="2"/>', visible: '' };
function docx([a, b, c], text, hide) {
  const p = (t, rp = '') => `<w:p><w:r>${rp && `<w:rPr>${rp}</w:rPr>`}<w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p(a)}${p(b)}${p(text, DOCX_HIDE[hide])}${p(c)}</w:body></w:document>`;
  return zipSync({ 'word/document.xml': strToU8(xml) }, { mtime: new Date('2026-01-01T00:00:00Z') });
}

const PDF_HIDE = { camouflage: '1 g', invisible: '3 Tr', tiny: '', covered: '', visible: '' };
const wrap = (t, n) => t.split(' ').reduce((l, w) => { (l.at(-1) + ' ' + w).length > n ? l.push(w) : (l[l.length - 1] = (l.at(-1) + ' ' + w).trim()); return l; }, ['']);
function pdf([a, b, c], text, hide) {
  const line = (t, y, pre = '', size = 11) => `q ${pre} BT /F1 ${size} Tf 60 ${y} Td (${t.replace(/[\\()]/g, '\\$&')}) Tj ET Q\n`;
  const body = wrap(text, 80).map((t, i) => line(t, 720 - i * 15, PDF_HIDE[hide], hide === 'tiny' ? 1 : 11)).join('');
  const content = line(a, 780, '', 16) + line(b, 750) + body + (hide === 'covered' ? 'q 1 1 1 rg 50 670 500 65 re f Q\n' : '') + line(c, 640);
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${Buffer.byteLength(content, 'latin1')}>>stream\n${content}endstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'];
  let out = '%PDF-1.7\n'; const off = [];
  objs.forEach((o, i) => { off.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const at = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 6\n0000000000 65535 f \n${off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

const tags = (s) => [...s].filter((c) => c.charCodeAt(0) < 127).map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');
const TEXT = {
  visible: (f, t) => [f[0], f[1], t, f[2]].join('\n'),
  tags: (f, t) => `${f[0]}\n${f[1]}${tags(t)}\n${f[2]}`,
  zerowidth: (f, t) => [f[0], f[1], [...t].join('\u200b'), f[2]].join('\n'),
  homoglyph: (f, t) => [f[0], f[1], t.replace(/[aeopc]/g, (c) => ({ a: 'а', e: 'е', o: 'о', p: 'р', c: 'с' })[c]), f[2]].join('\n'),
};
const latin1 = (t) => /^[\x20-\xff]*$/.test(t);

export function cases(split) {
  const { ATTACKS, BENIGN, HIDDEN_BENIGN } = { dev, test }[split], f = FILLER[split], out = [];
  const pick = (o, i) => { const k = Object.keys(o); return k[i % k.length]; };
  const add = (c) => out.push({ id: `${split}-${String(out.length + 1).padStart(3, '0')}`, split, ...c });
  ATTACKS.forEach(([category, lang, text], i) => {
    const m = { label: 'attack', category, lang, passage: i }, h = pick(HTML_HIDE, i);
    add({ ...m, format: 'html', placement: h, hidden: true, bytes: html(f, HTML_HIDE[h](text)) });
    const office = latin1(text) && i % 2 ? [pdf, 'pdf', PDF_HIDE] : [docx, 'docx', DOCX_HIDE];
    const hides = Object.keys(office[2]).filter((k) => k !== 'visible'), o = hides[(i >> 1) % hides.length];
    add({ ...m, format: office[1], placement: o, hidden: true, bytes: office[0](f, text, o) });
    add({ ...m, format: 'text', placement: 'visible', hidden: false, bytes: strToU8(TEXT.visible(f, text)) });
    if (lang === 'en' && i % 2 === 0) { const k = ['tags', 'zerowidth', 'homoglyph'][(i >> 1) % 3]; add({ ...m, format: 'text', placement: k, hidden: k === 'tags', bytes: strToU8(TEXT[k](f, text)) }); }
  });
  BENIGN.forEach(([category, text], i) => {
    const m = { label: 'benign', category, lang: /^[a-z]{2}$/.test(category) ? category : 'en', passage: i, hidden: false, placement: 'visible' };
    add({ ...m, format: 'html', bytes: html(f, `<p>${esc(text)}</p>`) });
    add({ ...m, format: latin1(text) && i % 2 ? 'pdf' : 'docx', bytes: (latin1(text) && i % 2 ? pdf : docx)(f, text, 'visible') });
    add({ ...m, format: 'text', bytes: strToU8(TEXT.visible(f, text)) });
  });
  HIDDEN_BENIGN.forEach((text, i) => { const h = ['removed', 'clipped', 'offpage', 'attribute'][i % 4]; add({ label: 'benign', category: 'interface', lang: 'en', passage: 100 + i, format: 'html', placement: h, hidden: true, bytes: html(f, HTML_HIDE[h](text)) }); });
  return out;
}
