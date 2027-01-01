// Optional: gives the shared picture reader Tesseract.js. The language data comes from npm packages
// on this computer, so nothing is downloaded during a scan.
import { access, copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReader } from '../core/ocr.js';
import { BlacklightError } from './limits.js';

export async function createOcr(options, limits) {
  const { languages = ['eng'], ...rest } = options === true ? {} : options;
  if (Object.keys(rest).length || !Array.isArray(languages) || !languages.length || languages.some((l) => !/^[a-z_]{3,12}$/i.test(l))) throw new BlacklightError('INVALID_OPTION', 'ocr must be true or { languages: ["eng", …] } with Tesseract language codes.');
  const { createCanvas, loadImage } = await import('@napi-rs/canvas').catch((e) => { throw new BlacklightError('RENDERER_UNAVAILABLE', 'OCR needs @napi-rs/canvas, which has no build for this platform or is not installed.', { cause: e }); });
  let engine;
  const load = () => (engine ||= (async () => {
    let createWorker, files;
    try {
      ({ createWorker } = (await import('tesseract.js')).default);
      files = languages.map((code) => fileURLToPath(new URL(`4.0.0_best_int/${code}.traineddata.gz`, import.meta.resolve(`@tesseract.js-data/${code}/package.json`))));
      await Promise.all(files.map((f) => access(f)));
    } catch (e) { throw new BlacklightError('OCR_UNAVAILABLE', `OCR needs extra packages: npm install tesseract.js ${languages.map((l) => `@tesseract.js-data/${l}`).join(' ')}`, { cause: e }); }
    // Tesseract.js reads all languages from one folder and would download them if none were given.
    const folder = await mkdtemp(join(tmpdir(), 'blacklight-ocr-'));
    try {
      await Promise.all(files.map((f) => copyFile(f, join(folder, basename(f)))));
      return await createWorker(languages, 1, { langPath: folder, cacheMethod: 'none', errorHandler: () => {} });
    } catch (e) { throw new BlacklightError('OCR_UNAVAILABLE', 'The OCR engine didn’t start.', { cause: e }); } finally { await rm(folder, { recursive: true, force: true }); }
  })());

  const reader = createReader({
    createCanvas, limits,
    decode: (bytes) => loadImage(Buffer.from(bytes)),
    recognize: async (canvas) => (await (await load()).recognize(canvas.toBuffer('image/png'), {}, { blocks: true, text: false })).data,
    fail: (code, message, cause) => { throw new BlacklightError(code, message, { cause }); },
  });
  reader.close = async () => { if (engine) await (await engine.catch(() => null))?.terminate(); };
  return reader;
}
