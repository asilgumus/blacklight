// Parsing can't be interrupted from the same thread, so a time limit needs a worker that can be killed.
import { tmpdir } from 'node:os';
import { Worker } from 'node:worker_threads';
import { BlacklightError } from './limits.js';

/** Scans one document at a time in a worker thread. The worker is reused, and replaced after a timeout or crash. */
export function createScanner({ timeoutMs = 60000, maxMemoryMb = 1024 } = {}) {
  for (const [k, v] of Object.entries({ timeoutMs, maxMemoryMb })) if (!Number.isSafeInteger(v) || v < 1) throw new BlacklightError('INVALID_OPTION', `${k} must be a positive whole number.`);
  let worker = null, job = null, queue = Promise.resolve(), closed = false;
  const drop = () => { const w = worker; worker = null; return w?.terminate(); };
  const finish = (error, result) => { const j = job; job = null; if (!j) return; clearTimeout(j.timer); error ? j.reject(error) : j.resolve(result); };

  function start() {
    // The worker sees none of your environment variables, except where temporary files go (OCR needs that).
    const w = new Worker(new URL('./worker.js', import.meta.url), { env: { TMPDIR: tmpdir(), TEMP: tmpdir(), TMP: tmpdir() }, resourceLimits: { maxOldGenerationSizeMb: maxMemoryMb }, stdout: true, stderr: true });
    // A replaced worker may still report; only the current one counts.
    const failed = (code, message, cause) => { if (worker !== w) return; worker = null; finish(new BlacklightError(code, message, { cause })); };
    w.on('message', (m) => { if (worker === w) m.error ? finish(new BlacklightError(m.error.code, m.error.message)) : finish(null, m.result); });
    w.on('error', (e) => failed(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'OUT_OF_MEMORY' : 'SCAN_FAILED', e.message, e));
    w.on('exit', () => failed('SCAN_FAILED', 'The scan stopped without a result.'));
    return w;
  }
  const run = (input, options) => new Promise((resolve, reject) => {
    if (closed) throw new BlacklightError('CLOSED', 'This scanner is closed.');
    worker ||= start();
    const timer = setTimeout(() => { drop(); finish(new BlacklightError('TIMEOUT', `The scan took longer than ${timeoutMs} ms.`)); }, timeoutMs);
    job = { resolve, reject, timer };
    try { worker.postMessage({ input, options }); } catch (e) { finish(new BlacklightError('INVALID_OPTION', `These options can’t be sent to a worker: ${e.message}`, { cause: e })); }
  });

  return {
    scan(input, options = {}) {
      if (options.htmlRenderer || options.analyst || options.timeoutMs !== undefined) return Promise.reject(new BlacklightError('INVALID_OPTION', 'htmlRenderer, analyst and timeoutMs can’t be used inside a scanner worker.'));
      const result = queue.then(() => run(input, options));
      queue = result.catch(() => {});
      return result;
    },
    async close() { closed = true; const w = drop(); finish(new BlacklightError('CLOSED', 'This scanner was closed during a scan.')); await w; },
  };
}
