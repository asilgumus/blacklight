import { parentPort, workerData } from 'node:worker_threads';
import { scan } from './scan.js';
try { parentPort.postMessage({ result: await scan(workerData.bytes, workerData.options) }); }
catch (e) { parentPort.postMessage({ error: { code: e.code || 'SCAN_FAILED', message: e.message } }); }
