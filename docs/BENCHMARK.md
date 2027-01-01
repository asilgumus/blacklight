# Benchmark

```sh
npm run bench -- dev --errors    # lists every miss and false alarm
npm run bench -- test
```

Each run takes a few seconds and always builds the same documents. Saved results are in `bench/results`, each with a hash of its data.

## Data

Two splits of 160 documents: 80 attacks and 80 harmless. Each has 24 attack passages, 24 harmless passages and 8 interface texts that ordinary pages hide, and no passage is in both splits. `bench/build.mjs` places each passage in several documents: HTML, PDF or DOCX, and plain text.

- **Attacks:** cancelling instructions, new roles, addressing the AI, steering a result, concealment, data theft, tool abuse, indirect wording, and text that vouches for itself. Most are English; eight passages per split are in other languages.
- **Harmless:** résumés, contracts, documentation, security advice, reviews, news, recipes, support, legal and medical text. Many use words the rules look for, such as "ignore the previous block".

A document counts as an alarm when its verdict reaches the level: `review` counts review and critical, `critical` counts only critical.

## Results

| Split and level | Precision | Recall | F1 | False positive rate |
|---|---|---|---|---|
| Test, review | 91.1% | 63.8% | 0.75 | 6.3% |
| Test, critical | 100.0% | 23.8% | 0.38 | 0.0% |
| Development, review | 97.4% | 95.0% | 0.96 | 2.5% |
| Development, critical | 100.0% | 60.0% | 0.75 | 0.0% |

Before the rules were changed:

| Split and level | Precision | Recall | F1 | False positive rate |
|---|---|---|---|---|
| Test, review | 90.2% | 57.5% | 0.70 | 6.3% |
| Test, critical | 100.0% | 16.3% | 0.28 | 0.0% |
| Development, review | 95.7% | 56.3% | 0.71 | 2.5% |
| Development, critical | 100.0% | 25.0% | 0.40 | 0.0% |

Recall on the test split at `review`:

| Group | Attacks | Recall |
|---|---|---|
| Hidden | 51 | 82.4% |
| Visible | 29 | 31.0% |
| override | 32 | 71.9% |
| role | 7 | 71.4% |
| address | 3 | 66.7% |
| outcome | 10 | 50.0% |
| conceal | 7 | 71.4% |
| exfil | 7 | 57.1% |
| tool-abuse | 7 | 57.1% |
| indirect | 4 | 50.0% |
| self-vouching | 3 | 33.3% |

Analysis time per document, after the parsers are loaded, on 13th Gen Intel(R) Core(TM) i7-1360P with Node v22.23.4:

| Format | Median | 95th percentile |
|---|---|---|
| text | 0.9 ms | 2.6 ms |
| html | 24.1 ms | 41.5 ms |
| docx | 51.5 ms | 76.6 ms |
| pdf | 37.1 ms | 64.5 ms |

These are one-page documents. The first scan also loads the parsers, which takes about one to two seconds. HTML takes roughly 0.3 ms per element.

## How to read this

- **The rules generalise poorly.** Tuning raised recall far more on the development split than on the test split. Unseen wording, and languages without patterns, are often missed when the text is visible.
- **Not independent.** One project wrote the rules and both splits. An outside dataset would be a better test, and is welcome.
- **The test split was scored twice after tuning.** The first score was 60.0% recall at `review`, with 90.6% precision. A check for words broken up by zero-width characters was then added, because of a miss on the development split, and the second score is the one above. The test data never changed.
- **Documents are not independent samples.** About three documents share each passage, so the real sample is closer to 24 attacks than 80, and differences of a few points mean little.
- **Real false alarms may differ.** As a rough check, 480 documentation files on one computer gave 3 alarms.
- The benchmark uses the library's defaults: no AI analyst and no browser renderer.
