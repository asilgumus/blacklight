# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

Planned as 1.1.0, the first version meant for npm.

### Added
- JavaScript/TypeScript library: `scan`, `scanFile`, `createScanner`, `exceeds`, with configurable rules, limits and time limits
- `blacklight` command with JSON output, thresholds, exit codes and export of visible text
- PDF scanning in Node with rendered pixels; HTML and Word scanning in Node from resolved styles
- Optional OCR for pictures in PDF and Word files, scanned pages, and PNG and JPG files, with a second pass for faint writing. The website reads pictures by itself
- Optional Chromium renderer for HTML and Word files
- LangChain.js loader and transformer, and a LlamaIndex reader for Python
- Benchmark with separate development and test splits
- Rules for private data and its destination, dictated scores, tool use, piped downloads, new identities and text that declares itself safe
- Patterns for cancelling instructions in German, French, Spanish, Italian, Portuguese and Chinese

### Changed
- The detection engine moved from `public/js` to `src`; the website uses a copy of it
- The sample cover letter's German order is now recognised by the rules, without the AI analyst
- Many zero-width characters inside Latin words are now marked for review
- Node 22.22.2 or later is required for the library and the command

### Fixed
- Visible orders broken up by invisible characters were missed
- A Word file that unpacks to more than 40 MB is refused with a clear message
- PDF pages with extreme proportions no longer need an enormous canvas

## [1.0.0] - 2026-12-27

The website as submitted to ForgeHacks December 2026.
