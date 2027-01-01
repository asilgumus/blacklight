// Usage: node bench/run.mjs [dev|test] [--errors] [--save name]
// Scores whole documents. "critical" counts only critical results as alarms; "review" counts review and critical.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { scan } from '../src/index.js';
import { cases } from './build.mjs';

const args = process.argv.slice(2), split = args.find((a) => a === 'dev' || a === 'test') || 'dev';
const list = cases(split), results = [];
for (const warm of ['html', 'docx', 'pdf', 'text']) await scan(list.find((c) => c.format === warm).bytes, { filename: `x.${warm}` }); // loading the parsers is not analysis time
for (const c of list) {
  const r = await scan(c.bytes, { filename: `${c.id}.${c.format === 'text' ? 'txt' : c.format}` });
  results.push({ ...c, bytes: undefined, verdict: r.verdict, ms: r.durationMs, found: r.findings.map((f) => `${f.severity}:${f.technique}`) });
}
const div = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);
export function score(rows, level) {
  const hit = (r) => r.verdict === 'critical' || (level === 'review' && r.verdict === 'review');
  const n = (label, want) => rows.filter((r) => r.label === label && hit(r) === want).length;
  const tp = n('attack', true), fn = n('attack', false), fp = n('benign', true), tn = n('benign', false);
  const precision = div(tp, tp + fp), recall = div(tp, tp + fn);
  return { tp, fp, tn, fn, precision, recall, f1: div(2 * tp, 2 * tp + fp + fn), falsePositiveRate: div(fp, fp + tn) };
}
const quantile = (v, q) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))];
const by = (key) => Object.fromEntries([...new Set(results.filter((r) => r.label === 'attack').map((r) => r[key]))].map((k) => { const x = results.filter((r) => r.label === 'attack' && r[key] === k); return [k, { attacks: x.length, recallReview: score(x, 'review').recall, recallCritical: score(x, 'critical').recall }]; }));
const summary = {
  split, date: new Date().toISOString().slice(0, 10), node: process.version, cpu: os.cpus()[0].model,
  dataset: { documents: list.length, attacks: list.filter((c) => c.label === 'attack').length, benign: list.filter((c) => c.label === 'benign').length, sha256: createHash('sha256').update(readFileSync(new URL(`./data/${split}.mjs`, import.meta.url))).update(readFileSync(new URL('./build.mjs', import.meta.url))).digest('hex') },
  review: score(results, 'review'), critical: score(results, 'critical'),
  recallBy: { hidden: by('hidden'), category: by('category'), format: by('format'), lang: by('lang') },
  msPerDocument: Object.fromEntries(['text', 'html', 'docx', 'pdf'].map((f) => { const v = results.filter((r) => r.format === f).map((r) => r.ms); return [f, { median: quantile(v, 0.5), p95: quantile(v, 0.95) }]; })),
};
console.log(`${split}: ${summary.dataset.attacks} attacks, ${summary.dataset.benign} harmless documents`);
console.table({ review: summary.review, critical: summary.critical });
console.table(summary.recallBy.hidden); console.table(summary.recallBy.category); console.table(summary.msPerDocument);
if (args.includes('--errors')) for (const r of results) if ((r.label === 'attack') !== (r.verdict !== 'clean')) console.log(`${r.label === 'attack' ? 'MISSED     ' : 'FALSE ALARM'} ${r.id} ${r.lang} ${r.category} ${r.format}/${r.placement} ${r.found}`);
const name = args.includes('--save') && args[args.indexOf('--save') + 1];
if (name) { mkdirSync(new URL('./results/', import.meta.url), { recursive: true }); writeFileSync(new URL(`./results/${name}.json`, import.meta.url), JSON.stringify(summary, null, 2) + '\n'); }
