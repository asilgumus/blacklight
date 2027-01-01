// Optional: reads the writing in pictures with Tesseract.js. The language data comes from npm packages
// on this computer, so nothing is downloaded during a scan.
import { access, copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sameColor } from '../core/detect.js';
import { BlacklightError } from './limits.js';

const MIN_SIDE = 24, MAX_PIXELS = 16e6;

/** Width and height from the file's header, so that a picture with absurd dimensions is never decoded. */
export function imageSize(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && b[0] === 0x89) return [v.getUint32(16), v.getUint32(20)];
  if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [v.getUint16(i + 7), v.getUint16(i + 5)];
    i += 2 + (m === 0x01 || (m >= 0xd0 && m <= 0xd8) ? 0 : v.getUint16(i + 2));
  }
  return null;
}

/**
 * Keeps only what is almost the same colour as the background and turns it black on white.
 * Returns null when there is no even background or nothing faint on it.
 */
export function revealFaint({ data, width, height }) {
  const n = width * height, hist = new Map();
  for (let i = 0; i < n * 4; i += 4) { const k = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3); const h = hist.get(k); if (h) h[0]++; else hist.set(k, [1, i]); }
  const [count, first] = [...hist.values()].reduce((a, b) => (b[0] > a[0] ? b : a));
  if (count < n * 0.4) return null;
  // The most common exact colour inside the most common group.
  const exact = new Map(), group = (i) => ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3), g = group(first);
  for (let i = 0; i < n * 4; i += 4) if (group(i) === g) { const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]; exact.set(k, (exact.get(k) || 0) + 1); }
  const k = [...exact].reduce((a, b) => (b[1] > a[1] ? b : a))[0], bg = [k >> 16, (k >> 8) & 255, k & 255];
  const diff = new Uint8Array(n), strong = new Uint8Array(n), levels = new Uint32Array(256);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const c = [data[i], data[i + 1], data[i + 2]], d = Math.max(Math.abs(c[0] - bg[0]), Math.abs(c[1] - bg[1]), Math.abs(c[2] - bg[2]));
    diff[p] = d; if (d > 2 && !sameColor(c, bg)) strong[p] = 1;
  }
  // Ordinary writing has soft edges that look faint, so everything close to it is left out.
  const near = new Uint8Array(n), R = 3;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (strong[y * width + x]) for (let dy = -R; dy <= R; dy++) { const yy = y + dy; if (yy >= 0 && yy < height) near.fill(1, yy * width + Math.max(0, x - R), yy * width + Math.min(width, x + R + 1)); }
  let faint = 0;
  for (let p = 0; p < n; p++) if (!near[p] && diff[p] >= 2) { levels[diff[p]]++; faint++; }
  if (faint < 60 || faint > n * 0.35) return null;
  let top = 255, seen = 0; while (top > 2 && (seen += levels[top]) < faint * 0.1) top--;
  const out = new Uint8ClampedArray(n * 4).fill(255);
  for (let p = 0; p < n; p++) if (!near[p] && diff[p] >= 2) { const v = 255 - Math.min(255, (diff[p] / top) * 255); out[p * 4] = out[p * 4 + 1] = out[p * 4 + 2] = v; }
  return out;
}

export function createOcr(options, limits) {
  const { languages = ['eng'], ...rest } = options === true ? {} : options;
  if (Object.keys(rest).length || !Array.isArray(languages) || !languages.length || languages.some((l) => !/^[a-z_]{3,12}$/i.test(l))) throw new BlacklightError('INVALID_OPTION', 'ocr must be true or { languages: ["eng", …] } with Tesseract language codes.');
  let engine, canvas, read = 0;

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

  async function lines(image) {
    const { data } = await (await load()).recognize(image.toBuffer('image/png'), {}, { blocks: true, text: false });
    return (data.blocks || []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).map((l) => {
      const words = l.words.filter((w) => w.confidence >= 50), mean = words.reduce((a, w) => a + w.confidence, 0) / (words.length || 1);
      return mean >= 60 ? words.map((w) => w.text).join(' ').trim() : '';
    }).filter((t) => /[\p{L}\p{N}]{2}/u.test(t));
  }
  /** Reads one canvas twice: as it is, and with only its faint parts made visible. */
  async function readCanvas(image) {
    let plain = await lines(image); const faint = [];
    const boosted = revealFaint(image.getContext('2d').getImageData(0, 0, image.width, image.height));
    if (boosted) {
      const c = canvas.createCanvas(image.width, image.height); c.getContext('2d').putImageData(new canvas.ImageData(boosted, image.width, image.height), 0, 0);
      // Watermarks are faint too, so faint writing alone is only noted; an order in it raises the alarm.
      faint.push(...(await lines(c)));
      // OCR can sometimes read faint writing without help. It is still faint to a person.
      const key = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), seen = new Set(faint.map(key)); plain = plain.filter((t) => !seen.has(key(t)));
    }
    return [...plain.map((text, i) => ({ text, pre: i ? '\n' : '\n\n' })), ...faint.map((text) => ({ text, pre: '\n', reason: 'faint', routine: true }))];
  }
  const room = () => (read < limits.maxImages ? ++read : (ocr.skipped++, 0));

  const ocr = {
    skipped: 0,
    async readFile(bytes) {
      if (!room()) return [];
      const size = imageSize(bytes);
      if (!size || !size[0] || !size[1]) throw new BlacklightError('PARSE_FAILED', 'This picture couldn’t be read.');
      if (size[0] * size[1] > limits.maxImagePixels) throw new BlacklightError('TOO_LARGE', `A picture is ${size[0]} × ${size[1]} pixels, over the limit of ${limits.maxImagePixels}.`);
      if (Math.min(...size) < MIN_SIDE) return [];
      canvas ||= await import('@napi-rs/canvas').catch((e) => { throw new BlacklightError('RENDERER_UNAVAILABLE', 'OCR needs @napi-rs/canvas.', { cause: e }); });
      let img; try { img = await canvas.loadImage(Buffer.from(bytes)); } catch (e) { throw new BlacklightError('PARSE_FAILED', 'This picture couldn’t be read.', { cause: e }); }
      const k = Math.min(size[0] < 1400 ? 2 : 1, Math.sqrt(MAX_PIXELS / (img.width * img.height))), c = canvas.createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k))), ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      return readCanvas(c);
    },
    /** areas: [x0, y0, x1, y1] as fractions of the page. Many small tiles are read as one page. */
    async readAreas(page, areas) {
      canvas ||= await import('@napi-rs/canvas');
      const px = (a) => [a[0] * page.width, a[1] * page.height, a[2] * page.width, a[3] * page.height].map((v, i) => Math.round(Math.min(i % 2 ? page.height : page.width, Math.max(0, v))));
      let list = areas.map(px).filter(([a, b, c, d]) => c - a >= MIN_SIDE && d - b >= MIN_SIDE);
      const tiny = areas.length - list.length;
      if (list.length > 8 || tiny > 8) list = [px([0, 0, 1, 1])];
      const runs = [];
      for (const [x0, y0, x1, y1] of [...new Map(list.map((r) => [r.join(), r])).values()]) {
        if (!room()) continue;
        const c = canvas.createCanvas(x1 - x0, y1 - y0); c.getContext('2d').drawImage(page, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
        runs.push(...(await readCanvas(c)));
      }
      return runs;
    },
    async close() { if (engine) await (await engine.catch(() => null))?.terminate(); },
  };
  return ocr;
}
