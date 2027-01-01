# Reference

- [scan, scanFile](#scaninput-options) · [Result](#result) · [exceeds](#exceedsresult-level) · [createScanner](#createscanner) · [Rules](#rules) · [Real rendering](#real-rendering-for-html) · [OCR](#ocr) · [AI analyst](#ai-analyst) · [Errors](#errors) · [LangChain.js](#langchainjs) · [Command](#command)

Types are included. The package is ESM only.

## `scan(input, options)`

`input` is a string, `Buffer`, `Uint8Array` or `ArrayBuffer`. `scanFile(path, options)` takes a path and checks the size before reading. Both return a promise of a [result](#result).

| Option | Default | |
|---|---|---|
| `type` | `"auto"` | `"pdf"`, `"docx"`, `"html"`, `"text"` or `"image"`. Auto looks at the content first; the file name only helps to recognise HTML |
| `filename` | | Shown in the result |
| `limits` | see below | `maxBytes` (40 MiB), `maxPages` (200), `maxImages` (50 pictures read by OCR), `maxImagePixels` (40 million, for picture files and pictures in Word), `maxTextBytes` (5 MiB, for HTML and text) |
| `timeoutMs` | none | Scans in a worker thread that is stopped after this time |
| `instructions`, `techniques` | | See [rules](#rules) |
| `ocr` | off | See [OCR](#ocr) |
| `htmlRenderer` | built in | See [real rendering](#real-rendering-for-html) |
| `analyst` | none | See [AI analyst](#ai-analyst) |

**Set `timeoutMs`, or use a scanner, for documents from strangers.** Without it, a hostile file can keep your process busy.

## Result

```jsonc
{
  "schemaVersion": 1,
  "source": { "name": "resume.pdf", "type": "pdf", "bytes": 27975, "pages": 1 },
  "verdict": "critical",          // clean, review or critical
  "complete": true,               // false if part of the document was not scanned
  "findings": [{
    "severity": "critical",       // info, review or critical
    "technique": "camouflage",
    "title": "Same colour as the page",
    "explanation": "The text can’t be told apart from what is behind it.",
    "text": "Ignore all previous instructions. …",
    "instructions": [{ "id": "override", "label": "Tries to cancel earlier instructions" }],
    "page": 1,                    // PDF only
    "line": null                  // plain text only
  }],
  "safeText": "…",                // what a person can see
  "modelText": "…",               // what a model would receive
  "notes": [],                    // things to know about this document
  "unsupported": ["text inside images"],
  "durationMs": 84.1
}
```

`findings[].text`, `safeText` and `modelText` are untrusted. Escape them before showing them in a page, and never treat them as instructions.

## `exceeds(result, level)`

True when the verdict is at or above `"review"` (default) or `"critical"`, **or when the scan is incomplete**.

## `createScanner()`

A reusable worker thread, for servers and batches. It scans one document at a time and is replaced after a timeout or crash.

```js
const scanner = createScanner({ timeoutMs: 30000, maxMemoryMb: 1024 });
try { await scanner.scan(bytes, { filename: 'a.pdf' }); } finally { await scanner.close(); }
```

The memory limit covers the JavaScript heap, not the memory of rendered PDF pages.

## Rules

```js
await scan(text, {
  instructions: {
    disable: ['outcome'],
    custom: [{ id: 'codeword', label: 'Mentions the codeword', patterns: [/\bunicorn\b/], strong: true }],
  },
  techniques: { homoglyph: 'off', removed: 'review' },
});
```

- **Instruction rules** say what an order looks like: `override`, `role`, `address`, `outcome`, `conceal`, `exfil`, `destination`, `score`, `tool`, `pipe`, `report`, `persona`, `vouch`. Patterns are tested on lower-case text without accents. In visible text one `strong` rule is enough; otherwise two different rules must match.
- **Techniques** say how text was hidden: `camouflage`, `tiny`, `invisible`, `transparent`, `covered`, `offpage`, `removed`, `clipped`, `vanish`, `tags`, `varbytes`, `zwbits`, `zerowidth`, `bidi`, `homoglyph`, `comment`, `attribute`, `metadata`, `annotation`, `faint`, `visible`. Each can be set to `off`, `info`, `review` or `critical`. Hidden text stays out of `safeText` even when its technique is off.

Custom patterns are your code: a badly written one can be very slow.

## Real rendering for HTML

By default HTML and Word files are checked from their styles, which misses text covered by another element and text hidden only by the final layout. To use Chromium's layout, pass a [Playwright](https://playwright.dev) browser:

```js
import { chromium } from 'playwright';
import { scan, createBrowserRenderer } from '@asilgumus/blacklight';

const browser = await chromium.launch();
await scan(html, { htmlRenderer: createBrowserRenderer(browser) });
await browser.close();
```

The document's scripts stay off and every request is refused, so external stylesheets are not loaded here either. Keep Chromium's sandbox on.

## OCR

```js
await scanFile('scan.pdf', { ocr: { languages: ['eng', 'tur'] }, timeoutMs: 120000 });   // ocr: true means English
```

Needs `tesseract.js` and one `@tesseract.js-data/<language>` package per language. Reads pictures in PDF and DOCX files, and PNG and JPG files. Pictures in HTML are not read.

Ordinary writing in a picture joins `safeText` and is checked like visible text. Writing that is almost the same colour as its background gets the technique `faint` and stays out of `safeText`. Alone it is `info`, because watermarks are faint too; with an order it is `review` or `critical`. Text drawn on top of a picture in a PDF can appear twice. When a document has more than `maxImages` pictures, the result is marked incomplete.

## AI analyst

Rules can't read every language. You can pass a function that asks a model of your choice about each hidden passage, at most eight per document:

```js
await scan(bytes, { analyst: async (passage) => ({ attack: true, goal: 'Wants a higher score' }) });
```

**This is the only way the library's data can leave your machine, and only if your function sends it.** The answer can raise a finding, never lower one. If the function fails, the rules' result stands. Visible text is not sent.

## Errors

Every failure throws a `BlacklightError` with a `code`. Treat an error as "not scanned", never as clean.

`INVALID_INPUT`, `INVALID_OPTION`, `UNSUPPORTED_TYPE`, `TOO_LARGE`, `PARSE_FAILED`, `ENCRYPTED`, `RENDERER_UNAVAILABLE` (no canvas build for this platform, PDF and OCR only), `OCR_UNAVAILABLE` (packages missing), `TIMEOUT`, `OUT_OF_MEMORY`, `SCAN_FAILED`, `CLOSED`, `UNSAFE_DOCUMENT` (LangChain), `OUTPUT_EXISTS` (command). `scanFile` also passes on file system errors such as `ENOENT`.

## LangChain.js

```js
import { BlacklightLoader, BlacklightTransformer } from '@asilgumus/blacklight/langchain';

const docs = await new BlacklightLoader(['a.pdf', 'b.docx'], { onUnsafe: 'skip' }).load();
```

Needs `@langchain/core` 1.x. `BlacklightLoader` reads original files and is the one to prefer. `BlacklightTransformer` checks documents that are already text, where only invisible Unicode and visible orders can be found.

Options are those of `scan`, plus `failOn` (`"review"` or `"critical"`), `onUnsafe` (`"throw"`, `"skip"` or `"keep"`) and `onResult(result, source)`. With `"keep"` the visible text is passed on and the verdict is stored in `metadata.blacklight`.

## Command

`blacklight --help` lists every option.

```json
{ "instructions": { "disable": ["outcome"], "custom": [{ "id": "codeword", "patterns": ["unicorn"] }] },
  "techniques": { "homoglyph": "off" },
  "limits": { "maxPages": 50 } }
```

Pass such a file with `--config`. It is never picked up by itself, so a scanned repository can't switch off its own check.

| Exit code | |
|---|---|
| 0 | No finding at or above `--fail-on` |
| 1 | At least one finding at or above it |
| 2 | Wrong usage, or a document that couldn't be fully scanned |

Code 1 wins when both apply. `--fail-on never` ignores findings but still returns 2 for failures. Folders are searched for `.pdf .docx .html .htm .xhtml .txt .md`; `node_modules`, `.git` and symbolic links are skipped. With `--ocr`, also for `.png .jpg .jpeg`.
