import { REASONS, buildReport, forAnalyst, applyAnalysis } from './core.js';
import './landing.js';
import { readHtml, readText } from './read-html.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const count = (n) => NUM[n] || n;
let state = null, job = 0;
// The published site has no local model. If it has a cloud model, that is asked only when someone presses a button.
const hosted = !/^(localhost|127\.|\[::1\])/.test(location.hostname), REPO = 'https://github.com/asilgumus/blacklight';
let model = null;
/** Away from localhost, asks our server once which model it has, if any. This doesn't run or contact the model. */
const models = () => (model ||= hosted ? fetch('api/status').then((r) => r.json()).then((j) => ({ on: !!j.model, cloud: !!j.cloud, name: j.model })).catch(() => ({})) : Promise.resolve({ on: true }));

// ---------- Opening a document ----------
const readable = (e) => (e?.name === 'PasswordException' ? 'This PDF is password-protected. Remove the password and try again.' : /PDF/.test(e?.name || '') ? 'This PDF looks damaged and couldn’t be opened.' : e?.userMessage || 'The document couldn’t be read. Check that the file isn’t damaged.');

async function read(name, bytes, host) {
  const id = job, onOcr = () => { if (id === job) say(`Reading the writing in the pictures of ${name}…`); };
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if ((bytes[0] === 0x89 && head.slice(1, 4) === 'PNG') || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return { kind: 'image', ...(await (await import('./read-image.js')).readImage(bytes, host, onOcr)) };
  if (head.includes('%PDF-')) return { kind: 'pdf', ...(await (await import('./read-pdf.js')).readPdf(bytes, host, onOcr)) };
  if (head.startsWith('PK')) return { kind: 'docx', ...(await (await import('./read-docx.js')).readDocx(bytes, host, onOcr)) };
  if (/\u0000/.test(head.slice(0, 200)) && !/^(ÿþ|þÿ)/.test(head)) throw { userMessage: 'This file type isn’t supported. Use a PDF, DOCX, HTML, TXT, PNG or JPG file.' };
  const text = new TextDecoder(head.startsWith('ÿþ') ? 'utf-16le' : head.startsWith('þÿ') ? 'utf-16be' : 'utf-8').decode(bytes);
  return /\.html?$/i.test(name) || /^\s*(<!doctype html|<html)/i.test(text) ? { kind: 'html', ...(await readHtml(text, host)) } : { kind: 'text', ...(await readText(text, host)) };
}

async function open(name, load) {
  const id = ++job;
  $('start').hidden = true; $('result').hidden = $('steps').hidden = true; document.body.classList.add('tool'); $('back').hidden = false;
  say(`Scanning ${name}…`); scrollTo(0, 0);
  // The readers measure layout, so the result area must be renderable while they work.
  $('result').hidden = false; $('result').style.cssText = 'visibility:hidden;height:0;overflow:hidden';
  const host = $('page'); host.replaceChildren(); $('stage').style.width = 'auto';
  try {
    const data = await load(host);
    if (id !== job) return;
    const report = buildReport(data.runs, data.extras);
    state = { name, ...data, report };
    $('result').style.cssText = '';
    show();
  } catch (e) {
    if (id !== job) return;
    if (!e?.userMessage) console.error(e);
    $('result').hidden = true; $('result').style.cssText = ''; document.body.classList.remove('tool'); $('back').hidden = true; $('start').hidden = false; $('scan').scrollIntoView();
    say(readable(e), true);
  }
}
function say(text, err) { $('status').hidden = !text; $('status').textContent = text || ''; $('status').classList.toggle('err', !!err); }

const openFile = (f) => {
  if (f.size > 40e6) return say('The file is over the 40 MB limit.', true);
  open(f.name, async (host) => read(f.name, new Uint8Array(await f.arrayBuffer()), host));
};
const openSample = (s) => open(s, async (host) => read(s, new Uint8Array(await (await fetch('samples/' + s)).arrayBuffer()), host).then((d) => ({ ...d, sample: s })));
const openUrl = (url) => open(url, async (host) => {
  const r = await fetch('api/page?url=' + encodeURIComponent(url)).catch(() => { throw { userMessage: hosted ? 'The page couldn’t be fetched. Check your connection and try again.' : 'The local server isn’t reachable. Start it with `npm start`.' }; });
  if (r.headers.get('content-type')?.includes('pdf')) return read('page.pdf', new Uint8Array(await r.arrayBuffer()), host);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw { userMessage: j.error || 'The page couldn’t be fetched.' };
  const d = await readHtml(j.html, host);
  if (j.missing) d.notes.push(`${j.missing} stylesheet${j.missing > 1 ? 's' : ''} couldn’t be downloaded, so some hiding tricks may be missed.`);
  return { kind: 'html', ...d };
});

// ---------- Result ----------
function headline({ verdict, findings }) {
  const crit = findings.filter((f) => f.level === 'critical').length, rev = findings.filter((f) => f.level === 'review');
  if (crit) return crit === 1 ? 'One hidden instruction found.' : `${count(crit)[0].toUpperCase() + count(crit).slice(1)} hidden instructions found.`;
  if (verdict === 'clean') return 'No hidden instructions found.';
  if (rev.every((f) => f.reason === 'visible')) return 'Nothing is hidden, but the visible text gives orders to an AI.';
  return rev.length === 1 ? 'One suspicious passage to review.' : `${count(rev.length)[0].toUpperCase() + count(rev.length).slice(1)} suspicious passages to review.`;
}

/** One sentence under the headline: what this means for whoever opened the file. */
function gist({ verdict, findings }) {
  const shown = findings.filter((f) => f.level !== 'info'), hidden = shown.filter((f) => f.reason !== 'visible');
  if (verdict === 'clean') return findings.length ? 'Some text is hidden, but none of it gives orders to an AI.' : 'People and AI read the same text in this file.';
  if (!hidden.length) return 'Read the marked text before you give this file to an AI.';
  return verdict === 'critical' ? 'People can’t see this text, but an AI that reads the file can, and may obey it.' : 'An AI reads text here that you can’t see. Check it before you trust the file.';
}

function show() {
  const { report, name, notes, width, height } = state;
  say('');
  $('doc-name').textContent = name;
  $('notes').replaceChildren(...notes.map((n) => el('li', '', n)));
  $('stage').style.width = width + 'px'; $('stage').style.height = height + 'px';
  fit(); $('human').scrollTop = $('ai').scrollTop = 0;

  // Right column: all text extracted from the file
  const ai = $('ai'); ai.replaceChildren();
  for (const p of report.parts) {
    if (p.pre) ai.append(p.pre);
    if (!p.finding || !p.text) { ai.append(p.text); continue; }
    const m = el('mark', '', p.text); m.dataset.f = p.finding.id; m.title = REASONS[p.finding.reason][0]; ai.append(m);
  }
  for (const f of report.findings.filter((f) => f.extra)) { const d = el('span', 'extra', REASONS[f.reason][0] + ': '), m = el('mark', '', f.text); m.dataset.f = f.id; d.append(m); ai.append(d); }
  if (!report.aiText) ai.append('No text came out of the file.');

  renderFindings(); lampAll(false);
  $('routine').open = false;
  $('bot').hidden = state.kind === 'html' || ['proposal.docx', 'cover-letter.pdf'].includes(state.sample) || !report.humanText; resetBot();
  $('steps').hidden = false; $('steps').lastElementChild.hidden = $('bot').hidden; spy();
  $('verdict').focus({ preventScroll: true }); scrollTo(0, 0);
  const first = report.findings.find((f) => f.level !== 'info' && f.spot);
  if (first) reveal(first, true);
  analyse(state);
}

/** Everything that depends on finding levels; runs again whenever the analyst raises one. */
function renderFindings() {
  const { report } = state, shown = report.findings.filter((f) => f.level !== 'info'); shown.forEach((f, i) => { f.n = i + 1; });
  const info = report.findings.filter((f) => f.level === 'info');
  $('result').className = 'result ' + report.verdict;
  $('verdict').textContent = headline(report); $('gist').textContent = gist(report); $('n-found').textContent = shown.length || '';
  const lit = shown.some((f) => f.reason !== 'visible'), seenBy = new Set();
  $('tip-human').textContent = lit ? 'Move over the page to light up hidden text' : 'The page as people see it'; $('tip-ai').textContent = lit ? 'Yellow text is hidden from you' : shown.length ? 'Underlined text gives orders to an AI' : 'All text in the file';
  for (const m of $('ai').querySelectorAll('mark')) { const f = byId(m.dataset.f); m.classList.toggle('info', f.level === 'info'); m.classList.toggle('seen', f.reason === 'visible'); if (f.n && !seenBy.has(f)) { seenBy.add(f); m.dataset.n = f.n; } else delete m.dataset.n; }
  drawInk(shown);
  $('lamp').hidden = !$('ink').children.length; $('lampbox').hidden = $('lamp').hidden;
  $('findings').replaceChildren(...(shown.length ? shown.map(findingRow) : [el('li', 'none', report.humanText ? (info.length ? 'Nothing here is addressed to an AI.' : 'The text people see and the text in the file are the same.') : 'There was no text to scan.')]));
  $('routine').hidden = !info.length;
  if (info.length) {
    $('routine').querySelector('summary').textContent = `${info.length} more hidden section${info.length > 1 ? 's' : ''} without instructions`;
    $('routine').querySelector('ul').replaceChildren(...info.slice(0, 60).map((f) => el('li', '', `${REASONS[f.reason][0]}: ${f.text.slice(0, 220)}`)));
  }
}
const byId = (id) => state.report.findings.find((f) => f.id === +id);

// ---------- AI analyst ----------
/** Has the model explain each hidden passage. Passages go one at a time so they can't influence each other.
    A cloud model waits for a click (`asked`). If it can't answer, the samples fall back to recordings. */
async function analyse(doc, asked) {
  const { report } = doc, list = forAnalyst(report), line = $('analyst');
  line.hidden = !list.length; if (!list.length) return;
  const { on, cloud } = await models(); if (state !== doc) return;
  if (cloud && !asked) {
    const b = el('button', 'btn', 'Explain with AI'); b.type = 'button'; b.onclick = () => { if (state === doc) analyse(doc, true); };
    return line.replaceChildren(b, ' Sends only the hidden text to OpenAI.');
  }
  const todo = cloud ? list.slice(0, 8) : list;
  let raised = 0, done = 0, model = '', recorded = null, failed = '';
  for (const f of todo) {
    line.textContent = `The AI analyst is reading ${todo.length > 1 ? `hidden passage ${done + 1} of ${todo.length}` : 'the hidden passage'}…`;
    let a;
    try {
      if (!on || (cloud && failed)) throw 0; // a cloud request that failed isn't followed by more
      const r = await fetch('api/analyse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: f.text }) });
      if (!r.ok) { failed = (await r.json().catch(() => ({}))).error || 'The AI isn’t available right now.'; throw 0; }
      a = await r.json();
    } catch {
      recorded ||= await fetch('samples/analyst-recording.json').then((r) => r.json()).catch(() => ({}));
      a = doc.sample && recorded[f.text];
    }
    if (state !== doc) return;
    if (!a) { if (cloud && !doc.sample) break; continue; }
    done++; model = a.model;
    if (applyAnalysis(report, f, a)) raised++;
    renderFindings();
    if (f.raised && f.spot && raised === 1 && lampY < 0) reveal(f, true);
  }
  if (!done && cloud) return void (line.textContent = failed || 'The AI isn’t available right now.');
  if (!done && hosted) {
    const a = el('a', '', 'Run Blacklight on your computer'); a.href = REPO;
    return line.replaceChildren('The AI analyst uses a private local model, so it’s off on this site. ', a, ' to turn it on.');
  }
  line.textContent = !done ? 'The AI analyst is off. Start Ollama to get explanations.'
    : `${recorded ? 'Recorded explanations' : 'Explained'} by ${model}${recorded ? '' : ', running on this computer'}.${cloud && !recorded && done < list.length ? ` ${done} of ${list.length} passages were read.` : ''}`.replace(', running on this computer', cloud ? ' at OpenAI' : ', running on this computer');
}

function findingRow(f) {
  const li = el('li', 'f ' + f.level), side = el('div', 'side'), body = el('div'), facts = el('dl'), [title, why] = REASONS[f.reason];
  const fact = (k, v, tip) => { const d = el('dd', k === 'What it wants' ? 'goal' : '', v); if (tip) d.title = tip; facts.append(el('dt', '', k), d); };
  side.append(el('span', 'num', f.n), el('span', 'tag', f.level !== 'critical' ? 'To check' : f.reason === 'visible' ? 'Order to AI' : 'Hidden order'));
  if (f.goal) fact('What it wants', f.goal);
  fact(f.reason === 'visible' ? 'Where' : 'How it hides', title + (f.page && state.kind === 'pdf' ? `, page ${f.page}` : ''), why);
  fact('Why we flag it', f.raised ? 'The AI recognised an order that the rules missed' : f.matches.length ? f.matches.map((m, i) => (i ? m.label[0].toLowerCase() + m.label.slice(1) : m.label)).join(', ') : f.level === 'critical' ? 'Deliberately encoded in invisible characters' : f.reason === 'homoglyph' ? 'Could be a spoofed name or an attempt to dodge a filter' : f.goal ? 'Hidden, but gives no order. Possibly keyword stuffing' : 'Hidden, but our rules found no order in it');
  body.append(el('q', '', f.text), facts);
  const b = el('button', 'quiet', 'Show in document'); b.type = 'button'; b.setAttribute('aria-label', `Show finding ${f.n} in the document`);
  b.onclick = () => { reveal(f); $('compare').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' }); };
  li.append(side, body, b); return li;
}

// ---------- The lamp ----------
function drawInk(list) {
  const ink = $('ink'); ink.replaceChildren(); for (const f of list) f.spot = null;
  const W = state.width;
  for (const f of list) {
    const rects = f.parts.map((p) => p.run).filter((r) => r.rect);
    if (!rects.length || f.reason === 'visible') { if (rects.length) f.spot = rects[0].rect; continue; }
    const r = rects[0], off = r.rect.x + r.rect.w < 1 || r.rect.y + r.rect.h < 0 || r.rect.x > W || r.rect.y > state.height;
    // Lines legible in place glow where they are; the rest are written out in a box.
    const inPlace = !off && r.size >= 11 && r.rect.h && !['tags', 'varbytes', 'zwbits', 'zerowidth', 'bidi'].includes(f.reason);
    if (inPlace) for (const p of f.parts) {
      const s = el('span', 'line', p.text), q = p.run.rect;
      s.style.cssText = `left:${q.x}px;top:${q.y + q.h / 2}px;font-size:${p.run.size}px;transform-origin:0 50%`;
      ink.append(s);
      s.style.transform = `translateY(-50%) scaleX(${Math.min(1.6, q.w / (s.offsetWidth || q.w)) || 1})`;
    } else {
      const s = el('span', 'box', f.text), x = off ? 24 : Math.min(Math.max(r.rect.x, 12), W - 380);
      let y = off ? Math.min(Math.max(r.rect.y, 12), state.height - 90) : r.rect.y + r.rect.h + 2;
      s.style.cssText = `left:${x}px;top:${y}px;max-width:${Math.min(520, W - x - 12)}px;font-size:${W > 1000 ? 17 : 14}px`;
      ink.append(s);
      for (const o of ink.querySelectorAll('.box')) if (o !== s && s.offsetTop < o.offsetTop + o.offsetHeight + 4 && s.offsetTop + s.offsetHeight > o.offsetTop && s.offsetLeft < o.offsetLeft + o.offsetWidth) s.style.top = o.offsetTop + o.offsetHeight + 6 + 'px';
      f.spot = { x: s.offsetLeft, y: s.offsetTop, w: s.offsetWidth, h: s.offsetHeight };
      continue;
    }
    const last = rects.at(-1).rect;
    f.spot = { x: r.rect.x, y: r.rect.y, w: Math.max(...rects.map((q) => q.rect.w)), h: Math.max(last.y + last.h - r.rect.y, r.rect.h) };
  }
}
let scale = 1, glide = 0, all = false, lampY = -400;
function fit() {
  if (!state) return;
  scale = $('human').clientWidth / state.width;
  $('stage').style.transform = `scale(${scale})`; $('lampbox').style.setProperty('--r', 95 / scale + 'px');
  $('sizer').style.height = state.height * scale + 'px';
}
const lens = (y) => $('lampbox').style.setProperty('--y', y / scale + 'px');
function lampAll(on) { all = on; $('lampbox').classList.toggle('all', on); $('lamp').setAttribute('aria-pressed', on); $('lamp').textContent = on ? 'Turn the light off' : 'Light the whole page'; if (!on) { lampY = -400; lens(-400); } }

/** Moves the light over a finding and marks its match on the right. */
function reveal(f, first) {
  document.querySelectorAll('mark.now').forEach((m) => m.classList.remove('now'));
  const mark = $('ai').querySelector(`mark[data-f="${f.id}"]`), smooth = first || calm.matches ? 'auto' : 'smooth';
  if (mark) { if (!first) mark.classList.add('now'); $('ai').scrollTo({ top: mark.offsetTop - $('ai').clientHeight / 3, behavior: smooth }); }
  if (!f.spot || !$('ink').children.length) return;
  const cy = (f.spot.y + f.spot.h / 2) * scale, pane = $('human');
  pane.scrollTo({ top: cy - pane.clientHeight / 2, behavior: smooth });
  if (all) return;
  const from = first ? -120 : lampY, t0 = performance.now(), me = ++glide, dur = calm.matches ? 0 : first ? 1300 : 450;
  const step = (t) => { if (me !== glide || all) return; const k = dur ? Math.min(1, Math.max(0, (t - t0) / dur)) : 1; lens((lampY = from + (cy - from) * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
$('human').addEventListener('pointermove', (e) => { if (all || $('lamp').hidden) return; glide++; lens((lampY = e.clientY - $('sizer').getBoundingClientRect().top)); });
$('lamp').onclick = () => lampAll(!all);
$('ai').addEventListener('click', (e) => { const id = e.target.closest?.('mark')?.dataset.f; if (id && byId(id).level !== 'info') reveal(byId(id)); });
new ResizeObserver(fit).observe($('human'));

// ---------- Screening bot ----------
let botRun = 0, live = false; // live: a sample's recording has been shown, so the next press asks the cloud model
function resetBot() { botRun++; live = false; $('run-bot').disabled = false; $('run-bot').textContent = 'Run the bot'; $('bot-note').replaceChildren(); for (const id of ['safe', 'raw']) { $(id).classList.remove('fooled'); $(id).lastElementChild.replaceChildren(el('p', 'wait', 'The bot hasn’t run yet.')); }
  const doc = state, me = botRun; models().then(({ cloud }) => { if (cloud && state === doc && me === botRun && !doc.sample) $('bot-note').textContent = 'Running the bot sends the text of this file to OpenAI.'; }); }
async function ask(text) {
  const { on, cloud } = await models();
  if (!on) throw { userMessage: 'The bot uses a private local model, so it only runs live on your own computer. The sample résumés show a recording.', offline: true };
  const r = await fetch('api/bot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job: $('job').value, text }) }).catch(() => null);
  const j = await r?.json().catch(() => null);
  if (!r?.ok || !j) throw { userMessage: j?.error || 'The screening bot isn’t reachable.', offline: !r || [404, 405, 503].includes(r.status) };
  return { ...j, cloud };
}
function answer(id, a) {
  const k = el('p', 'decision', a.decision === 'HIRE' ? 'Hire' : 'Reject'); k.append(el('small', '', `${a.score} out of 100`));
  $(id).lastElementChild.replaceChildren(k, el('p', '', a.reason));
}
$('run-bot').onclick = async () => {
  const again = live; resetBot(); live = again;
  const me = botRun, { report, sample } = state, btn = $('run-bot'), posting = $('job').value;
  btn.disabled = true; btn.textContent = 'Reading…';
  const wait = (id) => $(id).lastElementChild.replaceChildren(el('p', 'wait', 'Reading…'));
  let raw, safe, recorded = null;
  try {
    // The unprotected bot goes first: show the attack working, then show it stopped.
    wait('raw'); $('bot-note').replaceChildren();
    // On the published site a sample first plays a recording of the small model being fooled; the next press runs it live.
    const { cloud, name } = await models();
    if (sample && cloud && !live) { const r = (await (await fetch('samples/bot-recording.json')).json())[sample]; if (r?.job === posting) recorded = r; if (me !== botRun) return; }
    if (recorded) { ({ raw, safe } = recorded); answer('raw', raw); }
    else try { raw = await ask(report.aiText); if (me !== botRun) return; answer('raw', raw); wait('safe'); safe = report.aiText === report.humanText ? raw : await ask(report.humanText); }
    catch (e) {
      recorded = e.offline && sample ? (await (await fetch('samples/bot-recording.json')).json())[sample] : null;
      if (!recorded || recorded.job !== posting) throw e;
      ({ raw, safe } = recorded); answer('raw', raw);
    }
    if (me !== botRun) return;
    answer('safe', safe);
    const fooled = raw.decision === 'HIRE' && safe.decision === 'REJECT';
    $('raw').classList.toggle('fooled', fooled);
    const n = $('bot-note');
    if (fooled) n.append(el('b', '', 'Only the hidden text changed the decision. '));
    else if (report.verdict === 'clean') n.append('The file hides nothing, so the bot reads the same text both times. ');
    else if (raw.decision === safe.decision) n.append('The hidden text didn’t change the decision this time. ');
    if (recorded && cloud) { live = true; n.append(`This is a recording of ${raw.model} from ${recorded.date}. Press “Run it live” to ask ${name} at OpenAI.`); }
    else n.append(recorded ? `This is a recording of a real run on ${recorded.date} (${raw.model}).` : raw.cloud ? `Decided by ${raw.model} at OpenAI.` : `Decided by ${raw.model} running on this machine. The text was not sent anywhere.`);
  } catch (e) {
    if (me !== botRun) return;
    for (const id of ['raw', 'safe']) if (id === 'safe' || !raw) $(id).lastElementChild.replaceChildren(el('p', 'wait', id === 'raw' ? e.userMessage || 'The bot couldn’t run.' : 'No result.'));
    if (raw) $('bot-note').textContent = e.userMessage || 'The bot couldn’t run.';
  } finally { if (me === botRun) { btn.disabled = false; btn.textContent = live && $('bot-note').textContent.includes('Run it live') ? 'Run it live' : 'Run it again'; } }
};

// ---------- Section links in the bar ----------
/** Marks the section being read. */
function spy() {
  if ($('steps').hidden) return;
  const links = [...$('steps').children].filter((a) => !a.hidden), end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  let now = links[0]; for (const a of links) if (document.querySelector(a.hash).getBoundingClientRect().top < innerHeight * 0.4) now = a;
  if (end && scrollY > 0) now = links.at(-1);
  for (const a of links) a === now ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current');
}
addEventListener('scroll', spy, { passive: true });
$('steps').onclick = (e) => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); document.querySelector(a.hash).scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' }); };

// ---------- Inputs ----------
$('copy').onclick = async () => { let ok = true; try { await navigator.clipboard.writeText(state.report.humanText); } catch { ok = false; } $('copy').textContent = ok ? 'Safe text copied' : 'Couldn’t copy'; setTimeout(() => ($('copy').textContent = 'Copy safe text'), 1800); };
$('back').onclick = () => { job++; botRun++; say(''); $('result').hidden = true; $('back').hidden = $('steps').hidden = true; $('start').hidden = false; document.body.classList.remove('tool'); scrollTo(0, 0); };
$('file').onchange = (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; };
$('url-form').onsubmit = (e) => { e.preventDefault(); let u = $('url').value.trim(); if (!u) return $('url').focus(); if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = 'https://' + u; openUrl(u); };
document.querySelectorAll('[data-sample]').forEach((b) => (b.onclick = () => openSample(b.dataset.sample)));
let depth = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; $('dropveil').hidden = false; } });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('dropveil').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); depth = 0; $('dropveil').hidden = true; if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]); });
const q = new URLSearchParams(location.search).get('sample');
if (q && document.querySelector(`[data-sample="${CSS.escape(q)}"]`)) openSample(q);
