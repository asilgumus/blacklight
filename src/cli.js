#!/usr/bin/env node
// Exit codes: 0 nothing at or above the level, 1 something found, 2 wrong usage or a document that wasn't fully scanned.
import { mkdir, readFile, readdir, lstat, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BlacklightError, DEFAULT_LIMITS, createScanner } from './index.js';
import { stripInvisible } from './core/detect.js';

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const PICTURES = ['.png', '.jpg', '.jpeg'], TYPES = new Set(['.pdf', '.docx', '.html', '.htm', '.xhtml', '.txt', '.md']), SKIP = new Set(['node_modules', '.git']);
const HELP = `Blacklight ${version}: finds instructions hidden in documents for AI systems.

Usage
  blacklight scan <file|folder>...     scan files; folders are searched for ${[...TYPES].join(' ')}
  blacklight scan -                    scan standard input

Options
  --json                  print JSON instead of text
  --no-text               leave the documents' text out of the JSON
  --fail-on <level>       review (default), critical or never
  --allow-partial         don't fail when only part of a document could be scanned
  --out <folder>          save each document's visible text as a .txt file
  --force                 let --out replace existing files
  --config <file>         JSON with "instructions", "techniques" and "limits"
  --ocr                   also read the writing in pictures (PDF, DOCX, PNG, JPG); needs extra packages
  --ocr-lang <codes>      OCR languages, such as eng,tur (default eng); turns --ocr on
  --type <type>           auto (default), pdf, docx, html, text or image
  --max-bytes <n>         largest file (default ${DEFAULT_LIMITS.maxBytes})
  --max-pages <n>         PDF pages to scan (default ${DEFAULT_LIMITS.maxPages})
  --timeout <ms>          time limit per document (default 60000)
  -q, --quiet             print only documents with findings or errors
  -h, --help              show this help
  -v, --version           show the version

Exit codes
  0  no finding at or above the level
  1  at least one finding at or above the level
  2  wrong usage, or a document that couldn't be fully scanned

Nothing is sent over the network. A clean result is not a guarantee.`;

class Usage extends Error {}
const whole = (v, name) => { if (v === undefined) return undefined; if (!/^[1-9]\d*$/.test(v)) throw new Usage(`${name} needs a positive whole number.`); return +v; };
// A document must not be able to send control codes to the terminal.
const plain = (s) => stripInvisible(String(s)).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ');
const jsonOut = (v) => JSON.stringify(v, null, 2).replace(/[\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e0fff}]/gu, (c) => [...Array(c.length)].map((_, i) => '\\u' + c.charCodeAt(i).toString(16).padStart(4, '0')).join(''));

async function* walk(folder, root) {
  for (const e of (await readdir(folder, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(folder, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) yield* walk(path, root); }
    else if (e.isFile() && TYPES.has(extname(e.name).toLowerCase())) yield { path, out: relative(root, path) }; // links are not followed
  }
}
async function collect(paths) {
  const list = [];
  for (const p of paths) {
    if (p === '-') { list.push({ path: '-', out: 'stdin' }); continue; }
    let s; try { s = await lstat(p); } catch { throw new Usage(`No such file or folder: ${p}`); }
    if (s.isDirectory()) for await (const f of walk(p, p)) list.push(f); else list.push({ path: p, out: basename(p) });
  }
  const seen = new Set();
  return list.filter((f) => { const k = f.path === '-' ? '-' : resolve(f.path); return !seen.has(k) && seen.add(k); });
}
async function readInput(path, max) {
  const tooLarge = (n) => new BlacklightError('TOO_LARGE', `The document is ${n} bytes or more; the limit is ${max}.`);
  if (path !== '-') { const s = await lstat(path); if (s.size > max) throw tooLarge(s.size); return readFile(path); }
  const chunks = []; let n = 0;
  for await (const c of process.stdin) { if ((n += c.length) > max) throw tooLarge(n); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readConfig(path) {
  if (!path) return {};
  let c; try { c = JSON.parse(await readFile(path, 'utf8')); } catch (e) { throw new Usage(`Couldn't read the configuration ${path}: ${e.message}`); }
  for (const k of Object.keys(c)) if (!['instructions', 'techniques', 'limits'].includes(k)) throw new Usage(`Unknown setting "${k}" in ${path}.`);
  return c;
}

function print(r) {
  if (r.error) return console.log(`ERROR     ${plain(r.path)}\n          ${plain(r.error.message)}`);
  console.log(`${r.verdict.toUpperCase().padEnd(9)} ${plain(r.path)}`);
  for (const f of r.findings) {
    const where = f.page ? `, page ${f.page}` : f.line ? `, line ${f.line}` : '', text = plain(f.text);
    console.log(`  ${f.severity.padEnd(9)}${f.title}${where}\n           "${text.length > 160 ? text.slice(0, 160) + '…' : text}"`);
    if (f.instructions.length) console.log(`           ${f.instructions.map((i) => plain(i.label)).join('; ')}`);
  }
  for (const n of r.notes) console.log(`  note     ${plain(n)}`);
}

async function main() {
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' }, 'no-text': { type: 'boolean' }, 'fail-on': { type: 'string', default: 'review' }, 'allow-partial': { type: 'boolean' }, out: { type: 'string' }, force: { type: 'boolean' }, config: { type: 'string' }, ocr: { type: 'boolean' }, 'ocr-lang': { type: 'string' }, type: { type: 'string', default: 'auto' }, 'max-bytes': { type: 'string' }, 'max-pages': { type: 'string' }, timeout: { type: 'string' }, quiet: { type: 'boolean', short: 'q' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } }));
  } catch (e) { throw new Usage(e.message); }
  if (values.help) return console.log(HELP), 0;
  if (values.version) return console.log(version), 0;
  if (positionals.shift() !== 'scan' || !positionals.length) throw new Usage('Nothing to scan.');
  if (!['review', 'critical', 'never'].includes(values['fail-on'])) throw new Usage('--fail-on must be review, critical or never.');
  if (!['auto', 'pdf', 'docx', 'html', 'text', 'image'].includes(values.type)) throw new Usage('--type must be auto, pdf, docx, html, text or image.');
  const ocr = values['ocr-lang'] !== undefined ? { languages: values['ocr-lang'].split(',') } : values.ocr;
  if (ocr) for (const t of PICTURES) TYPES.add(t);

  const config = await readConfig(values.config), limits = { ...config.limits };
  const maxBytes = whole(values['max-bytes'], '--max-bytes'), maxPages = whole(values['max-pages'], '--max-pages'), timeoutMs = whole(values.timeout, '--timeout') ?? 60000;
  if (maxBytes) limits.maxBytes = maxBytes;
  if (maxPages) limits.maxPages = maxPages;
  const options = { type: values.type, limits, instructions: config.instructions, techniques: config.techniques, ...(ocr && { ocr }) };
  const files = await collect(positionals);
  if (!files.length) throw new Usage('No supported files found.');

  const scanners = Array.from({ length: Math.min(files.length, 4, Math.max(1, availableParallelism() - 1)) }, () => createScanner({ timeoutMs }));
  const results = new Array(files.length), taken = new Set(); let next = 0, shown = 0;
  const flush = () => { for (; shown < files.length && results[shown]; shown++) { const r = results[shown]; if (!values.json && !(values.quiet && !r.error && r.verdict === 'clean' && r.complete)) print(r); } };
  try {
    // A wrong option would fail on every file, so it is reported once and as a usage error.
    await scanners[0].scan('', { ...options, type: 'text' });
    await Promise.all(scanners.map(async (scanner) => {
      while (next < files.length) {
        const i = next++, { path, out } = files[i];
        try {
          const r = await scanner.scan(await readInput(path, limits.maxBytes ?? DEFAULT_LIMITS.maxBytes), { ...options, filename: basename(path) });
          results[i] = { path, ...r };
          if (values.out) {
            const file = join(values.out, out + '.txt');
            if (taken.has(file)) throw new BlacklightError('OUTPUT_EXISTS', `Two documents would both be saved as ${file}.`);
            taken.add(file);
            await mkdir(dirname(file), { recursive: true });
            await writeFile(file, r.safeText + '\n', { flag: values.force ? 'w' : 'wx' }).catch((e) => { throw e.code === 'EEXIST' ? new BlacklightError('OUTPUT_EXISTS', `${file} already exists. Use --force to replace it.`) : e; });
          }
        } catch (e) { results[i] = { path, ...results[i], error: { code: e.code || 'SCAN_FAILED', message: e.message } }; }
        flush();
      }
    }));
  } catch (e) { if (e.code === 'INVALID_OPTION') throw new Usage(e.message); throw e; }
  finally { await Promise.all(scanners.map((s) => s.close())); }

  const count = (v) => results.filter((r) => r.verdict === v).length;
  const summary = { documents: results.length, critical: count('critical'), review: count('review'), clean: count('clean'), errors: results.filter((r) => r.error).length, partial: results.filter((r) => r.complete === false).length };
  if (values.json) console.log(jsonOut({ schemaVersion: 1, tool: { name: 'blacklight', version }, summary, results: values['no-text'] ? results.map(({ safeText, modelText, ...r }) => r) : results }));
  else console.log(`\n${summary.documents} scanned: ${summary.critical} critical, ${summary.review} to review, ${summary.clean} clean, ${summary.errors} failed${summary.partial ? `, ${summary.partial} only in part` : ''}`);

  if (values['fail-on'] !== 'never' && (summary.critical || (values['fail-on'] === 'review' && summary.review))) return 1;
  return summary.errors || (summary.partial && !values['allow-partial']) ? 2 : 0;
}

process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(2); throw e; });
try { process.exitCode = await main(); } catch (e) {
  console.error(e instanceof Usage ? `${plain(e.message)}\nRun "blacklight --help" for usage.` : `Blacklight failed: ${plain(e.message)}`);
  process.exitCode = 2;
}
