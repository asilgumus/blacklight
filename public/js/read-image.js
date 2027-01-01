// A PNG or JPEG file: shown as it is, and read by OCR.
import { createOcr } from './ocr.js';

const WIDTH = 900, MAX_HEIGHT = 14000;

export async function readImage(bytes, host, onOcr) {
  const ocr = createOcr(onOcr);
  try {
    const { runs, image } = await ocr.readFile(bytes);
    const width = Math.min(WIDTH, (MAX_HEIGHT * image.width) / image.height), height = Math.max(1, Math.round((width * image.height) / image.width));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width), height });
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'The picture');
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, height); ctx.drawImage(image, 0, 0, canvas.width, height);
    host.append(canvas);
    for (const r of runs) { const [x0, y0, x1, y1] = r.area; r.rect = { x: x0 * width, y: y0 * height, w: (x1 - x0) * width, h: (y1 - y0) * height }; r.size = r.rect.h * 0.8; }
    return { runs, extras: [], notes: runs.length ? [] : ['No writing was recognised in this picture.'], width: canvas.width, height };
  } finally { await ocr.close(); }
}
