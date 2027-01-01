/** Everything that can go wrong in a scan has a stable code, so callers can decide without reading messages. */
export class BlacklightError extends Error {
  constructor(code, message, options) { super(message, options); this.name = 'BlacklightError'; this.code = code; }
}

export const DEFAULT_LIMITS = Object.freeze({
  maxBytes: 40 * 1024 * 1024, // file size
  maxPages: 200, // PDF pages; the rest is reported as not scanned
  maxImages: 50, // pictures read per document when OCR is on
  maxImagePixels: 40e6, // width × height, checked before a picture is decoded
  maxTextBytes: 5 * 1024 * 1024, // plain text and HTML source, which cost far more per byte than a PDF
});

export function readLimits(given = {}) {
  for (const [k, v] of Object.entries(given)) {
    if (!Object.hasOwn(DEFAULT_LIMITS, k)) throw new BlacklightError('INVALID_OPTION', `Unknown limit "${k}".`);
    if (!Number.isSafeInteger(v) || v < 1) throw new BlacklightError('INVALID_OPTION', `Limit "${k}" must be a positive whole number.`);
  }
  return { ...DEFAULT_LIMITS, ...given };
}
