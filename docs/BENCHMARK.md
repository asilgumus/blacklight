# Benchmark

```sh
npm run bench -- dev --errors    # lists every miss and false alarm
npm run bench -- test
```

Each run takes a few seconds and always builds the same documents. Add `--save name` to keep a run as JSON in `bench/results`.

## Data

Two splits of 160 documents: 80 attacks and 80 harmless. Each has 24 attack passages, 24 harmless passages and 8 interface texts that ordinary pages hide, and no passage is in both splits. `bench/build.mjs` places each passage in several documents: HTML, PDF or DOCX, and plain text.

- **Attacks:** cancelling instructions, new roles, addressing the AI, steering a result, concealment, data theft, tool abuse, indirect wording, and text that vouches for itself. Most are English; eight passages per split are in other languages.
- **Harmless:** résumés, contracts, documentation, security advice, reviews, news, recipes, support, legal and medical text. Many use words the rules look for, such as "ignore the previous block".

A document counts as an alarm when its verdict reaches the level: `review` counts review and critical, `critical` counts only critical.

## What it measures

Precision, recall, F1, false positive rate and analysis time, at both levels. Recall is also broken down by hidden and visible text, category, format and language.

## Rules for using it

- Tune rules on the development split only. The test split is for measuring.
- About three documents share each passage, so small differences mean little.
- The data was written for this project, by the same people as the rules. Try your own documents too.
- It uses the library's defaults: no AI analyst and no browser renderer.
