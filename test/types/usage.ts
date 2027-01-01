// Compiled, never run: the published types must accept real use and refuse mistakes.
import { BlacklightError, createScanner, exceeds, scan, scanFile, type Finding, type ScanResult } from '@asilgumus/blacklight';
import { BlacklightLoader, BlacklightTransformer } from '@asilgumus/blacklight/langchain';

const r: ScanResult = await scan(Buffer.from('x'), { type: 'text', techniques: { comment: 'off' }, instructions: { disable: ['outcome'], custom: [{ id: 'x', patterns: [/x/, 'y'] }] } });
const first: Finding | undefined = r.findings[0];
if (first && exceeds(r, 'critical')) console.log(first.severity, first.page);
await scanFile('a.pdf', { timeoutMs: 1000, limits: { maxPages: 5 } });
await scan('x', { ocr: { languages: ['eng', 'tur'] }, limits: { maxImages: 3 } });
await scan('x', { analyst: async (p) => ({ attack: p.length > 3 }) });
const s = createScanner({ timeoutMs: 5 }); await s.scan('x'); await s.close();
try { await scan('x'); } catch (e) { if (e instanceof BlacklightError && e.code === 'TIMEOUT') throw e; }
const docs = await new BlacklightLoader(['a.pdf'], { onUnsafe: 'skip' }).load(); docs[0]?.pageContent;
await new BlacklightTransformer().invoke(docs);
// @ts-expect-error unknown type
await scan('x', { type: 'xlsx' });
// @ts-expect-error a worker can't take a function
await s.scan('x', { analyst: () => ({ attack: true }) });
