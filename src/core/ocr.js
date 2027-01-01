// Reads the writing in pictures. The caller supplies a canvas, a decoder and a text recogniser,
// so the same code runs in a browser and in Node.
import { sameColor } from './detect.js';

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

/**
 * createCanvas(width, height), decode(bytes) → image, recognize(canvas) → Tesseract.js data,
 * fail(code, message, cause): throws the caller's kind of error.
 * Every run has `area`: where it is, as fractions of the picture or page.
 */
export function createReader({ createCanvas, decode, recognize, fail, limits }) {
  let read = 0;
  async function lines(canvas) {
    const data = await recognize(canvas);
    return (data.blocks || []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).map((l) => {
      const words = l.words.filter((w) => w.confidence >= 50), mean = words.reduce((a, w) => a + w.confidence, 0) / (words.length || 1);
      return { text: mean >= 60 ? words.map((w) => w.text).join(' ').trim() : '', box: [l.bbox.x0, l.bbox.y0, l.bbox.x1, l.bbox.y1] };
    }).filter((l) => /[\p{L}\p{N}]{2}/u.test(l.text));
  }
  /** Reads one canvas twice: as it is, and with only its faint parts made visible. */
  async function readCanvas(canvas, [x0, y0, x1, y1] = [0, 0, 1, 1]) {
    const { width, height } = canvas;
    let plain = await lines(canvas), faint = [];
    const boosted = revealFaint(canvas.getContext('2d').getImageData(0, 0, width, height));
    if (boosted) {
      const c = createCanvas(width, height), ctx = c.getContext('2d'), image = ctx.createImageData(width, height);
      image.data.set(boosted); ctx.putImageData(image, 0, 0);
      faint = await lines(c);
      // OCR can sometimes read faint writing without help. It is still faint to a person.
      const key = (l) => l.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), seen = new Set(faint.map(key));
      plain = plain.filter((l) => !seen.has(key(l)));
    }
    const area = ({ box: b }) => [x0 + (b[0] / width) * (x1 - x0), y0 + (b[1] / height) * (y1 - y0), x0 + (b[2] / width) * (x1 - x0), y0 + (b[3] / height) * (y1 - y0)];
    // Watermarks are faint too, so faint writing alone is only noted; an order in it raises the alarm.
    return [...plain.map((l, i) => ({ text: l.text, pre: i ? '\n' : '\n\n', area: area(l) })), ...faint.map((l) => ({ text: l.text, pre: '\n', area: area(l), reason: 'faint', routine: true }))];
  }
  const room = () => (read < limits.maxImages ? ++read : (reader.skipped++, 0));

  const reader = {
    skipped: 0,
    /** A PNG or JPEG file. Returns its runs and the decoded picture. */
    async readFile(bytes) {
      if (!room()) return { runs: [] };
      const size = imageSize(bytes);
      if (!size || !size[0] || !size[1]) fail('PARSE_FAILED', 'This picture couldn’t be read.');
      if (size[0] * size[1] > limits.maxImagePixels) fail('TOO_LARGE', `A picture is ${size[0]} × ${size[1]} pixels, over the limit of ${limits.maxImagePixels}.`);
      let image; try { image = await decode(bytes); } catch (e) { fail('PARSE_FAILED', 'This picture couldn’t be read.', e); }
      if (Math.min(...size) < MIN_SIDE) return { runs: [], image };
      const k = Math.min(size[0] < 1400 ? 2 : 1, Math.sqrt(MAX_PIXELS / (image.width * image.height))), c = createCanvas(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k))), ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(image, 0, 0, c.width, c.height);
      return { runs: await readCanvas(c), image };
    },
    /** The pictures on a PDF.js page. areas: [x0, y0, x1, y1] as fractions. Many small tiles are read as one page. */
    async readPage(page, areas) {
      // Drawn again at about 200 dpi, because small print is unreadable at screen size.
      const base = page.getViewport({ scale: 1 }), scale = Math.min(2.8, Math.sqrt(MAX_PIXELS / (base.width * base.height))), viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height))), { width: W, height: H } = canvas;
      await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
      const px = (a) => [a[0] * W, a[1] * H, a[2] * W, a[3] * H].map((v, i) => Math.round(Math.min(i % 2 ? H : W, Math.max(0, v))));
      let list = areas.map(px).filter(([a, b, c, d]) => c - a >= MIN_SIDE && d - b >= MIN_SIDE);
      if (list.length > 8 || areas.length - list.length > 8) list = [[0, 0, W, H]];
      const runs = [];
      for (const [x0, y0, x1, y1] of new Map(list.map((r) => [r.join(), r])).values()) {
        if (!room()) continue;
        const c = createCanvas(x1 - x0, y1 - y0); c.getContext('2d').drawImage(canvas, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
        runs.push(...(await readCanvas(c, [x0 / W, y0 / H, x1 / W, y1 / H])));
      }
      return runs;
    },
  };
  return reader;
}
