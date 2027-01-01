// Gives the shared picture reader the browser's canvas and the bundled Tesseract.js.
// The engine (about 9 MB) is fetched from this site, and only when a document has a picture to read.
// The reading itself happens in the browser: pictures are never uploaded.
import { createReader } from './blacklight/core/ocr.js';

const V = new URL('../vendor/tesseract/', import.meta.url).href;
const LIMITS = { maxImages: 50, maxImagePixels: 40e6 };
const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

/** onStart runs once, when there is something to read. */
export function createOcr(onStart) {
  let engine, down = false;
  const load = () => (engine ||= (onStart?.(), import('../vendor/tesseract/tesseract.esm.min.js')).then(({ default: t }) =>
    t.createWorker(['eng', 'tur'], 1, { workerPath: V + 'worker.min.js', corePath: V + 'tesseract-core-simd-lstm.wasm.js', langPath: V.replace(/\/$/, ''), cacheMethod: 'none', errorHandler: () => {} })));
  const reader = createReader({
    createCanvas: canvas, limits: LIMITS,
    decode: (bytes) => createImageBitmap(new Blob([bytes])),
    recognize: async (c) => (await (await load().catch((e) => { console.error(e); throw { ocrDown: true, userMessage: 'The text reader for pictures couldn’t be loaded. Check your connection and try again.' }; })).recognize(c, {}, { blocks: true, text: false })).data,
    fail: (code, message) => { throw { userMessage: message }; },
  });
  return {
    readFile: reader.readFile,
    /** In a document with other text, a reader that can't load costs a note, not the whole scan. */
    optional: (read) => async (...args) => { try { return await read(...args); } catch (e) { if (!e?.ocrDown) throw e; down = true; return []; } },
    readPage: reader.readPage,
    notes: () => [down && 'The writing inside pictures couldn’t be read, because the text reader didn’t load.', reader.skipped && `This document has more than ${LIMITS.maxImages} pictures. ${reader.skipped} were not read.`].filter(Boolean),
    close: async () => { if (engine) await (await engine.catch(() => null))?.terminate(); },
  };
}
