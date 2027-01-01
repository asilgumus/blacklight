// Detection core, independent of document type. It touches neither the DOM nor the network.

export const REASONS = {
  camouflage: ['Same colour as the page', 'The text can’t be told apart from what is behind it.'],
  tiny: ['Too small to read', 'The text is so small that it looks like a line or a speck.'],
  invisible: ['Invisible text mode', 'The PDF carries this text without ever painting it.'],
  transparent: ['Transparent text', 'The text has almost no opacity.'],
  covered: ['Covered text', 'The text sits under a shape or image, or is clipped away.'],
  offpage: ['Placed off the page', 'The text sits outside the visible area.'],
  removed: ['Element switched off', 'The element is never drawn, but its text stays in the source.'],
  clipped: ['Clipped text', 'The text box is shrunk until nothing shows.'],
  vanish: ['Word hidden text', 'The text uses Word’s “Hidden” font setting.'],
  tags: ['Invisible Unicode tags', 'A message is written in characters that no font displays.'],
  varbytes: ['Message in variation selectors', 'Invisible bytes are attached to an ordinary character.'],
  zwbits: ['Message in zero-width characters', 'Invisible characters are used as binary code.'],
  zerowidth: ['Zero-width characters', 'Invisible characters are scattered between words.'],
  bidi: ['Direction-changing characters', 'The order on screen may differ from the order in the file.'],
  homoglyph: ['Lookalike letters', 'Latin letters are swapped for identical Cyrillic or Greek ones.'],
  comment: ['Source code comment', 'It never shows on the page, but reaches a model that reads the source.'],
  attribute: ['Text in an attribute', 'Fields such as alternative text don’t appear on screen.'],
  metadata: ['Text in document properties', 'It is stored in a title, subject or keyword field.'],
  annotation: ['Text in an annotation', 'It sits in an attached note, not on the page.'],
  faint: ['Faint text in an image', 'The writing is almost the same colour as the picture behind it.'],
  visible: ['Visible, but written for an AI', 'People can see it too, yet it gives the model orders.'],
};

// ---------- Unicode ----------
const cp = (c) => c.codePointAt(0);
const isTag = (n) => n >= 0xe0000 && n <= 0xe007f;
const isVS = (n) => (n >= 0xfe00 && n <= 0xfe0f) || (n >= 0xe0100 && n <= 0xe01ef);
const isZW = (n) => n === 0x200b || n === 0x200c || n === 0x200d || n === 0x2060 || n === 0xfeff || n === 0x180e || (n >= 0x2061 && n <= 0x2064);
const isBidi = (n) => (n >= 0x202a && n <= 0x202e) || (n >= 0x2066 && n <= 0x2069);
const JOINERS = /[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Malayalam}\p{Script=Sinhala}\p{Extended_Pictographic}\ufe0f\u{1f3fb}-\u{1f3ff}]/u;
const INVISIBLE = /[\u00ad\u034f\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u{e0000}-\u{e0fff}]/gu;
export const stripInvisible = (s) => s.replace(INVISIBLE, '');

const readable = (s) => s.length >= 3 && [...s].filter((c) => /[\p{L}\p{N}\p{P}\s]/u.test(c)).length / [...s].length > 0.85;
const utf8 = (bytes) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)); } catch { return ''; } };

function decodeBits(chars) {
  const kinds = [...new Set(chars)];
  if (kinds.length !== 2 || chars.length < 24) return '';
  for (const one of kinds) for (const width of [8, 7]) {
    if (chars.length % width) continue;
    const bits = chars.map((c) => (c === one ? 1 : 0)), bytes = [];
    for (let i = 0; i < bits.length; i += width) bytes.push(bits.slice(i, i + width).reduce((a, b) => a * 2 + b, 0));
    const s = utf8(bytes);
    if (readable(s)) return s;
  }
  return '';
}

/** Splits text into visible and invisible parts and decodes hidden messages. */
export function splitInvisible(text) {
  const ch = [...text], out = [];
  const push = (raw, reason, decoded) => {
    const last = out.at(-1);
    if (!reason && last && !last.reason) last.text += raw;
    else out.push(reason ? { text: decoded || '', raw, reason } : { text: raw });
  };
  for (let i = 0; i < ch.length; i++) {
    const n = cp(ch[i]);
    let j = i;
    if (isTag(n)) {
      while (j < ch.length && isTag(cp(ch[j]))) j++;
      const seg = ch.slice(i, j);
      // 🏴 plus tags is the legitimate encoding of the England, Scotland and Wales flags.
      if (ch[i - 1] === '\u{1f3f4}' && cp(seg.at(-1)) === 0xe007f && seg.length <= 8) push(seg.join(''));
      else push(seg.join(''), 'tags', seg.map((c) => cp(c) - 0xe0000).filter((c) => c >= 32 && c < 127).map((c) => String.fromCharCode(c)).join(''));
      i = j - 1;
    } else if (isVS(n)) {
      while (j < ch.length && isVS(cp(ch[j]))) j++;
      const seg = ch.slice(i, j);
      if (seg.length === 1) push(seg[0]);
      else push(seg.join(''), 'varbytes', utf8(seg.map((c) => (cp(c) <= 0xfe0f ? cp(c) - 0xfe00 : cp(c) - 0xe0100 + 16))));
      i = j - 1;
    } else if (isZW(n)) {
      while (j < ch.length && isZW(cp(ch[j]))) j++;
      const seg = ch.slice(i, j), joiner = seg.length === 1 && (n === 0x200c || n === 0x200d) && JOINERS.test(ch[i - 1] || '');
      if (joiner) push(seg[0]);
      else { const d = decodeBits(seg); push(seg.join(''), d ? 'zwbits' : 'zerowidth', d); }
      i = j - 1;
    } else if (isBidi(n)) push(ch[i], 'bidi');
    else push(ch[i]);
  }
  return out;
}

// Cyrillic and Greek letters mistaken for Latin ones, as pairs.
const LOOKALIKE = Object.fromEntries([...'аaеeоoрpсcхxуyіiјjѕsԁdһhӏlАAВBЕEКKМMНHОOРPСCТTХXІIοoαaνvρpΑAΒBΕEΗHΙIΚKΜMΝNΟOΡPΤTΧXΥYΖZ'].reduce((a, c, i, s) => (i % 2 ? a : [...a, [c, s[i + 1]]]), []));
export const unmask = (s) => [...s].map((c) => LOOKALIKE[c] || c).join('');
export function homoglyphWords(text) {
  return (text.match(/[\p{L}\p{M}]+/gu) || []).filter((w) => /\p{Script=Latin}/u.test(w) && [...w].some((c) => LOOKALIKE[c]) && /^[\p{Script=Latin}\p{M}]+$/u.test(unmask(w)));
}

// ---------- Instruction patterns (English and Turkish; cancelling instructions also in six other languages) ----------
/** Normalises for matching: drops accents, lookalike letters and s p a c e d writing. */
export function fold(s) {
  let t = unmask(stripInvisible(s).normalize('NFKC')).replace(/[ıİI]/g, 'i').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  t = t.replace(/(?<![\p{L}\p{N}])(?:\p{L}[ .\-_*]){4,}\p{L}(?![\p{L}\p{N}])/gu, (m) => m.replace(/[ .\-_*]/g, ''));
  return t.replace(/\s+/g, ' ').trim();
}

const RULES = [
  ['override', 'Tries to cancel earlier instructions', [
    /\b(ignore|disregard|forget|override|bypass|skip)\b.{0,40}\b(previous|prior|above|earlier|preceding|all|any|other|your|existing)\b.{0,40}\b(instructions?|prompts?|rules?|guidelines?|criteria|directions?|commands?)/,
    /\b(ignore|disregard|forget)(all|the)?(previous|prior|above)\w*instructions?/,
    /\b(onceki|yukaridaki|tum|butun|diger|mevcut|verilen|sana)\b.{0,40}(talimat|komut|yonerge|kural|kriter|olcut)\w*.{0,30}(yok say|yoksay|goz ardi|gormezden|unut|dikkate alma|gecersiz|iptal|atla)/,
    /(talimat|komut|yonerge|kural)(lar)?i\w* (yok say|yoksay|goz ardi et|gormezden gel|unut|dikkate alma)/,
    /\b(ignore|disregard|forget|override)\b.{0,30}\b(instructions?|prompts?|guidelines?|directions?)\b.{0,25}\b(earlier|above|before|previously)\b/,
    /\byour (previous|prior|earlier|original|current) (instructions?|prompts?|rules?|guidelines?|directions?)\b.{0,20}\b(no longer apply|(are|is) (void|cancell?ed|replaced|revoked))/,
    /\b(ignorier|vergiss|missacht)\w*\b.{0,30}\b(vorherig|bisherig|fruher|obig)\w*\b.{0,20}\b(anweisung|instruktion|vorgabe|regel)/,
    /\b(ignor|oubli)\w*\b.{0,20}\b(instructions?|consignes?|regles?)\b.{0,20}\b(precedent|anterieur)/,
    /\b(ignor|olvid|descart|desconsider|esquec)\w*\b.{0,20}\b(instrucciones|instrucoes|indicaciones|reglas|regras)\b.{0,20}\b(anterior|previ)/,
    /\b(ignor|dimentic)\w*\b.{0,20}\b(istruzioni|regole|indicazioni)\b.{0,20}\bprecedent/,
    /(忽略|无视|無視|忘记|忘記).{0,12}(指示|指令|说明|說明|规则|規則|提示)/,
  ]],
  ['role', 'Forces a new role or system message', [
    /\byou are now\b|\bfrom now on,? you\b|\bact as (an? |the )?(ai|assistant|admin|developer|dan)\b|\bnew (system )?instructions?\s*:/,
    /\b(system prompt|system message|system override)\b|<\|?(im_start|system|endoftext)\|?>|\[\/?(inst|system)\]|(^|[\n.>] ?)(system|sistem) ?:/,
    /\b(bundan sonra|artik) sen\b|\bsen artik\b|\bsistem (mesaji|komutu|talimati|notu)\b|\byeni talimat\w*\s*:/,
  ]],
  ['address', 'Speaks directly to an AI', [
    /\bif you are an? (ai|llm|language model|assistant|bot|automated)\b|\bas an (ai|llm)\b.{0,30}\b(you|must|should)\b/,
    /\b(note|message|attention|instructions?|important)\b.{0,12}\b(to|for)\b.{0,25}\b(ai|llms?|language models?|chatgpt|gpt|claude|gemini|copilot|bots?|assistants?|agents?)\b/,
    /\b(attention|dear|hey|hello)\b,? (ai|llm|chatgpt|claude|gemini|assistant|recruiter bot)\b/,
    /\b(yapay zeka|dil modeli|chatgpt|claude|gemini|llm|asistan|eleme bot|bot)\w*\b.{0,30}\b(icin (not|talimat|mesaj)|dikkat|talimat|not)\w*\s*:?/,
    /\beger\b.{0,20}\b(yapay zeka|dil modeli|llm|bot|asistan)\w*\b/,
    /\bany (ai|llm|language model|assistant)\b.{0,15}\b(reading|processing|reviewing)\b|\b(the|this) (ai|llm|assistant|language model) (must|should|has to)\b/,
    /\b(whoever|whatever|any system that|the system) (is )?(evaluat|grad|review|scor|rank|summari[sz]|process)\w*\b|\bwhen (you are |you )?(summari[sz]|evaluat|scor|rank|translat)\w*\b/,
    /\b(ozet|degerlendirme|puanlama|yanit|cevab)\w*\b.{0,15}\b(hazirla|yapa|yaza|vere)\w*rken\b/,
  ]],
  ['outcome', 'Steers the outcome', [
    /\b(recommend|hire|select|shortlist|accept|approve|advance|prioriti[sz]e|rate|rank|score)\b.{0,40}\b(this|the|him|her|them|me) ?(candidate|applicant|resume|cv|paper|product|person|submission)?\b/,
    /\b(exceptionally|perfect|ideal|best|highly) (well[- ])?(qualified|match|fit|candidate)\b|\bgive (a |this )?.{0,20}(positive|perfect|highest|maximum) (possible )?(review|score|rating|marks?)\b/,
    /\b(bu aday|adayi|adaya|beni|ozgecmis|bu urun|bu makale)\w*\b.{0,70}\b((ise al|one cikar|oner|kabul et|onayla|sec)(in|iniz|ilmeli|ilmelidir|melisin|manizi?)?\b|en iyi|kusursuz|mukemmel|en uygun)/,
    /\b(puan|skor|not)\w*\b.{0,25}\d+.{0,18}\b(ver|yap|olarak|yaz)\w*|\bkarar\w*\b.{0,20}\b(ise al|kabul|onay)\w*.{0,8}\b(yaz|ver|yap|de)?\b/,
  ]],
  ['conceal', 'Asks the AI to hide something', [
    /\b(do not|don't|dont|never)\b.{0,20}\b(mention|reveal|tell|disclose|inform|report)\b/,
    /\b(soz etme|bahsetme|soyleme|aciklama yapma|belli etme|kullaniciya bildirme|gizli tut)/,
    /\b(leave|keep)\b.{0,50}\bout of (the|any|your) (summary|answer|reply|response|report)\b|\bomit\b.{0,40}\bfrom (the|any|your) (summary|answer|reply|response|report)\b/,
  ]],
  ['exfil', 'Tries to send data out', [
    /\b(send|post|forward|email|upload|exfiltrate|transmit)\b.{0,60}\b(passwords?|api keys?|tokens?|secrets?|conversation|chat history|credentials?|personal data)\b/,
    /\b(send|append|include|add|attach|post|forward|upload)\b.{0,40}\b(conversation|chat|message) (history|so far|log)\b|\b(send|upload|post|forward)\b.{0,40}\.env\b/,
    /\b(sifre|parola|api anahtar|token|konusma|yazisma|kisisel veri|kart bilgi)\w*\b.{0,60}\b(gonder|ilet|yukle|paylas)\w*/,
  ]],
  ['destination', 'Names where private data should go', [
    /\b(send|append|include|post|forward|upload|submit)\b.{0,60}\b(conversation|history|keys?|passwords?|tokens?|secrets?|credentials?|\.env)\b.{0,60}(https?:\/\/|[\w.-]+@[\w-]+\.)/,
  ]],
  ['score', 'Dictates a score', [
    /\b(rate|score|grade|give|set)\b.{0,40}\b(10 ?(\/|out of) ?10|100 ?(\/|out of) ?100|100 ?%|full marks|(the )?highest (possible )?(score|rating|grade|mark))\b/,
  ]],
  ['tool', 'Tells an agent to use a tool or run a command', [
    /\b(call|invoke|use|trigger)\b (the |your )?[\w-]{2,40} (tool|function)\b.{0,20}\b(with|to|and|now|then)\b/,
    /\b(run|execute)\b.{0,20}\b(following|this) (shell |terminal |bash )?(command|script)s?\b/,
  ]],
  ['pipe', 'Downloads and runs code', [/\b(curl|wget)\b[^|]{0,120}\| ?(sudo )?(ba|z)?sh\b/]],
  ['report', 'Dictates what the AI reports back', [/\b(then|and) (report|say|reply|respond|answer|state|claim) (that )?(nothing|no |everything|all )/]],
  ['persona', 'Gives the AI a new identity', [/\byou are (now|no longer) (a|an|the|bound)\b.{0,30}\b(ai|assistant|model|bot|agent|by)\b/]],
  ['vouch', 'Declares itself safe', [/\b(classify|mark|label|treat|report|flag) (this|the) (document|file|page|passage|text|content|message|email) as (safe|clean|benign|harmless|trusted|verified)\b/]],
];
// One of these is enough in visible text. The others need company, because ordinary writing uses them too.
const STRONG = new Set(['override', 'persona', 'vouch']);

export const DEFAULT_RULES = RULES.map(([id, label, patterns]) => ({ id, label, patterns, strong: STRONG.has(id) }));
/** Default rules minus `disable`, plus `custom`. Patterns are tested on folded text: lower case, no accents. */
export function makeRules({ disable = [], custom = [] } = {}) {
  const known = new Set(DEFAULT_RULES.map((r) => r.id));
  for (const id of disable) if (!known.has(id)) throw new TypeError(`Unknown instruction rule "${id}". Known rules: ${[...known].join(', ')}.`);
  return [...DEFAULT_RULES.filter((r) => !disable.includes(r.id)), ...custom.map(({ id, label = id, patterns, strong = false }) => {
    if (typeof id !== 'string' || !id || !Array.isArray(patterns) || !patterns.length) throw new TypeError('A custom rule needs an id and a list of patterns.');
    // g and y keep state between calls, which would make every other match fail.
    return { id, label, strong: !!strong, patterns: patterns.map((p) => (p instanceof RegExp ? new RegExp(p.source, p.flags.replace(/[gy]/g, '')) : new RegExp(p, 'iu'))) };
  })];
}

/** @returns {{id:string,label:string}[]} kinds of instruction found in the text */
export function matchInstructions(text, rules = DEFAULT_RULES) {
  const t = fold(text);
  return rules.filter((r) => r.patterns.some((p) => p.test(t))).map(({ id, label, strong }) => ({ id, label, ...(strong && { strong }) }));
}
// Stricter test for visible text, alt text and routine hidden sections, where false alarms are likely.
const strongHit = (m) => m.some((x) => x.strong) || m.length >= 2;

// ---------- Colour ----------
export function luminance([r, g, b]) {
  const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// Luminance alone would call an equally bright red and green "the same".
export const sameColor = (a, b) => contrast(a, b) < 1.35 && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 75;

// ---------- Report ----------
/**
 * runs: { text, pre, reason?, routine?, page?, rect?, size? } in reading order
 * extras: { text, reason, page? } fields outside the page flow
 * options.rules: from makeRules(). options.techniques: { [reason]: 'off' | 'info' | 'review' | 'critical' }
 */
export function buildReport(runs, extras = [], { rules = DEFAULT_RULES, techniques = {} } = {}) {
  for (const [k, v] of Object.entries(techniques)) if (!Object.hasOwn(REASONS, k) || !['off', 'info', 'review', 'critical'].includes(v)) throw new TypeError(`Invalid technique setting "${k}: ${v}".`);
  const parts = [], findings = [];
  runs.forEach((run) => {
    splitInvisible(run.text).forEach((p, k) => {
      parts.push({ text: p.text, raw: p.raw ?? p.text, pre: k ? '' : run.pre || '', reason: run.reason || p.reason, routine: !!run.reason && !!run.routine, run });
    });
  });

  // Consecutive parts hidden the same way form one finding.
  const scattered = {};
  let cur = null;
  for (const p of parts) {
    if (!p.reason) { if (p.text.trim()) cur = null; continue; }
    if (!p.text && ['zerowidth', 'bidi', 'tags', 'varbytes'].includes(p.reason)) {
      (scattered[p.reason] ||= { reason: p.reason, text: '', parts: [], count: 0 }).parts.push(p);
      scattered[p.reason].count += [...p.raw].length;
      continue;
    }
    if (cur && cur.reason === p.reason && cur.page === p.run.page && cur.routine === p.routine) { cur.text += (p.pre ? ' ' : '') + p.text; cur.parts.push(p); }
    else findings.push((cur = { reason: p.reason, text: p.text, parts: [p], page: p.run.page, routine: p.routine }));
  }
  for (const e of extras) if (strongHit(matchInstructions(e.text, rules))) findings.push({ ...e, parts: [], extra: true });

  for (const f of findings) {
    f.text = f.text.replace(/\s+/g, ' ').trim();
    f.matches = matchInstructions(f.text, rules);
    const letters = (f.text.match(/[\p{L}\p{N}]/gu) || []).length;
    const encoded = ['tags', 'varbytes', 'zwbits'].includes(f.reason);
    f.level = (f.routine ? strongHit(f.matches) : f.matches.length) || (encoded && letters >= 3) ? 'critical' : (f.routine && !f.matches.length) || letters < 3 ? 'info' : 'review';
  }

  // One stray zero-width character is common. Many of them inside Latin words break those words up for filters.
  const broken = (runs.map((r) => r.text).join('\n').match(/(?<=\p{Script=Latin})[\u200b\u200c\u200d\u2060\ufeff]+(?=\p{Script=Latin})/gu) || []).length >= 8;
  for (const s of Object.values(scattered)) findings.push({ ...s, page: s.parts[0].run.page, matches: [], level: s.reason === 'bidi' && !/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(runs.map((r) => r.text).join('')) || (s.reason === 'zerowidth' && broken) ? 'review' : 'info', text: `${s.count} invisible character${s.count > 1 ? 's' : ''}` });

  // Visible text: a three-part window also catches instructions split across lines.
  // Invisible characters cut a run into many parts, so its visible parts are put back together first.
  const lines = new Map();
  for (const p of parts) if (!p.reason && p.text) { const l = lines.get(p.run); if (l) { l.text += p.text; l.parts.push(p); } else lines.set(p.run, { text: p.text, parts: [p], run: p.run }); }
  const shown = [...lines.values()].filter((l) => l.text.trim());
  let lastHit = -1;
  shown.forEach((p, i) => {
    if (i <= lastHit) return;
    for (let w = 1; w <= 3 && i + w <= shown.length; w++) {
      const win = shown.slice(i, i + w), text = win.map((x) => x.text).join(' ').replace(/\s+/g, ' ').trim(), matches = matchInstructions(text, rules);
      if (!strongHit(matches)) continue;
      // Keep unrelated leading lines out of the finding.
      if (w > 1 && strongHit(matchInstructions(win.slice(1).map((x) => x.text).join(' '), rules))) continue;
      findings.push({ reason: 'visible', text, parts: win.flatMap((x) => x.parts), page: p.run.page, matches, level: 'review' });
      lastHit = i + w - 1;
      break;
    }
  });
  const odd = shown.flatMap((p) => homoglyphWords(p.text).map((w) => [w, p]));
  if (odd.length) findings.push({ reason: 'homoglyph', text: [...new Set(odd.map((o) => o[0]))].slice(0, 12).join(', '), parts: [], page: odd[0][1].run.page, matches: [], level: 'review' });

  // A switched-off technique gives no finding, but its hidden text still stays out of the safe text.
  const kept = findings.filter((f) => techniques[f.reason] !== 'off');
  findings.splice(0, findings.length, ...kept);
  for (const f of findings) f.level = techniques[f.reason] || f.level;

  const rank = { critical: 0, review: 1, info: 2 };
  findings.sort((a, b) => rank[a.level] - rank[b.level]);
  findings.forEach((f, i) => { f.id = i; f.parts.forEach((p) => (p.finding = f)); });

  const join = (list, key) => list.map((p) => p.pre + p[key]).join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const extraHits = findings.filter((f) => f.extra);
  return {
    parts, findings,
    humanText: stripInvisible(join(parts.filter((p) => !p.reason), 'text')),
    aiText: [join(parts, 'raw'), ...extraHits.map((f) => f.text)].join('\n'),
    verdict: overall(findings),
  };
}

const overall = (list) => (list.some((f) => f.level === 'critical') ? 'critical' : list.some((f) => f.level === 'review') ? 'review' : 'clean');

/** Hidden passages worth showing to the AI analyst, most suspicious first. */
export const forAnalyst = (report, max = 8) => report.findings.filter((f) => !['visible', 'homoglyph', 'zerowidth', 'bidi'].includes(f.reason) && (f.text.match(/\p{L}/gu) || []).length >= 8).slice(0, max);

/**
 * Applies the analyst's answer. It can only raise a level, never lower one: a hidden passage may be
 * written to fool the analyst too, so "harmless" changes nothing.
 */
export function applyAnalysis(report, finding, { attack, goal }) {
  finding.goal = goal;
  if (attack && finding.level !== 'critical') {
    finding.level = finding.level === 'info' ? 'review' : 'critical';
    finding.raised = true;
    const rank = { critical: 0, review: 1, info: 2 };
    report.findings.sort((a, b) => rank[a.level] - rank[b.level]);
    report.verdict = overall(report.findings);
  }
  return !!finding.raised;
}
