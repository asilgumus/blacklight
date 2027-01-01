// Optional: lays HTML and Word files out in a real Chromium, using the same reader as the website.
// You supply a Playwright browser; nothing is installed or launched for you.
import { readFile } from 'node:fs/promises';

const ORIGIN = 'http://blacklight.invalid'; // never resolves: every request is answered here or refused
const MODULES = new Set(['/browser/html.js', '/core/detect.js']);

export function createBrowserRenderer(browser) {
  return async (source, options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', acceptDownloads: false });
    try {
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== ORIGIN) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' });
        if (!MODULES.has(url.pathname)) return route.abort();
        return route.fulfill({ contentType: 'text/javascript', body: await readFile(new URL('..' + url.pathname, import.meta.url), 'utf8') });
      });
      const page = await context.newPage();
      await page.goto(ORIGIN + '/');
      return await page.evaluate(async ([html, opts]) => {
        const { readHtml } = await import('/browser/html.js');
        const { runs, extras, notes } = await readHtml(html, document.body, opts);
        return { runs: runs.map(({ rect, ...r }) => r), extras, notes };
      }, [source, options]);
    } finally { await context.close(); }
  };
}
