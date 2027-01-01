import { parentPort } from 'node:worker_threads';
import { scan } from './scan.js';
parentPort.on('message', async ({ input, options }) => {
  try { parentPort.postMessage({ result: await scan(input, options) }); }
  catch (e) { parentPort.postMessage({ error: { code: typeof e?.code === 'string' ? e.code : 'SCAN_FAILED', message: String(e?.message ?? e) } }); }
});
