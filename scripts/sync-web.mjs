// The website has no build step, so it serves a copy of the shared code.
// `npm run sync` refreshes the copy; `npm run sync -- --check` fails if it is out of date.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
const src = new URL('../src/', import.meta.url), out = new URL('../public/js/blacklight/', import.meta.url);
const files = ['core', 'browser'].flatMap((d) => readdirSync(new URL(d, src)).map((f) => `${d}/${f}`));
const read = (u) => { try { return readFileSync(u, 'utf8'); } catch { return null; } };
if (process.argv.includes('--check')) {
  const stale = files.filter((f) => read(new URL(f, src)) !== read(new URL(f, out)));
  if (stale.length) { console.error(`Out of date: ${stale.join(', ')}. Run "npm run sync".`); process.exit(1); }
  console.log(`${files.length} shared files match.`);
} else {
  rmSync(out, { recursive: true, force: true });
  for (const f of files) { mkdirSync(new URL('./', new URL(f, out)), { recursive: true }); writeFileSync(new URL(f, out), readFileSync(new URL(f, src))); }
  console.log(`Copied ${files.length} files.`);
}
