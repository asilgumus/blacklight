# Contributing

Missed attacks and false alarms are the most useful contributions. Open an issue with the smallest document that shows the problem, and remove personal data first.

## Set up

```sh
npm ci
npm run check      # shared files, types and tests
npm run bench -- dev --errors
```

Optional checks, which CI also runs:

```sh
node test/renderer.mjs                       # needs: npx playwright-core install chromium
python3 test/llamaindex.py                   # needs: pip install llama-index-core
npm start & python3 test/browser.py          # needs: pip install playwright
python3 test/cloud.py
python3 test/ocr_browser.py                  # needs: npm ci, playwright
```

## Rules of the project

- **Edit `src`, not `public/js/blacklight`.** The website has no build step and serves a copy. Run `npm run sync` after a change.
- **`src/core` has no DOM, network or dependencies.** Callers pass in what it needs.
- **Never tune against the test split.** Add cases and change rules using `bench/data/dev.mjs` only. If `bench/data/test.mjs` has to change, do it in its own pull request without rule changes.
- **Report scores as they are**, including when they get worse.
- **A scan that can't be finished is an error or incomplete**, never clean.
- **No network requests** in the library or the command.
- New dependencies need a good reason.

Every fix needs a test that fails without it. Add user-visible changes to `CHANGELOG.md`.

## Versions

The project follows [Semantic Versioning](https://semver.org). The public API is what `docs/API.md` describes: exports, options, the result's fields, error codes, the command's options and exit codes. New or better rules can change verdicts, and count as a minor version. `schemaVersion` changes only when the result's fields change in an incompatible way.
