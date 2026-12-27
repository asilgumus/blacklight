# Blacklight

**Your AI reads what you can't see.** Résumés, PDFs and web pages can carry hidden orders for the AI that reads them. Blacklight finds those orders, shows where they are, and puts what a person sees next to what the model reads.

Built for ForgeHacks December 2026, AI + Cybersecurity track.

## Run it

```sh
npm start            # http://localhost:4400
```

Node 20 or later. There is nothing to install: browser libraries ship in `public/vendor`. The screening bot needs [Ollama](https://ollama.com):

```sh
ollama pull qwen3:4b
```

Without Ollama, the sample résumés show a recording of a real run, labelled as one. Settings: `PORT`, `HOST`, `OLLAMA_URL`, `BOT_MODEL`. Ollama cloud models are never used, so a résumé does not leave the machine.

## Two-minute demo

1. The home page opens on a turning globe of résumé text with orders hidden in it. Move the pointer over it to light the orders up. Scroll, and the globe opens and flattens into a sheet, where its letters settle into a résumé, with the orders again visible only under your light. Choose **Scan this résumé**.
2. The light lands on white text on white paper. The same line is marked in the text the AI reads.
3. Choose **Run the bot**. Reading the whole file, it says *Hire, 98 out of 100*. Reading only what a person can see, the same bot rejects the candidate.
4. Scan the clean version of the résumé: no alarm.

Run the bot once beforehand so the model is already loaded.

## Hosted version

[blacklight-roan.vercel.app](https://blacklight-roan.vercel.app) scans files in the visitor's browser, so documents are never uploaded. It has no language model: the pattern rules run live, while the AI analyst and the screening bot show labelled recordings for the samples. Run it locally for live AI on your own files.

It runs on Vercel: `public/` is served as static files and `api/` wraps the handler in `server.js`.

## How it works

1. **See like a person.** Each PDF page is rendered, and every piece of text is checked against the pixels that were painted. HTML and Word files are laid out in a frame with no scripts and no network, then tested through computed styles.
2. **Read like a model.** Everything a model would receive is extracted, including comments, metadata and invisible Unicode, which is decoded.
3. **Judge the difference.** Hidden text is matched against English and Turkish instruction patterns.
4. **Ask for the motive.** An AI analyst (a local language model) reads each hidden passage, in any language, and explains what it wants. It catches attacks that no pattern covers.
5. **Test the effect.** A local language model makes the same decision from both versions, showing whether the hidden text changes the outcome.

### Where AI is used, and where it isn't

Code finds the hidden text; AI explains it. The analyst treats every passage as hostile evidence: passages are sent as quoted data, one per request, and the answer must fit a fixed schema. **The analyst can raise an alarm but never cancel one**, so text written to fool it ("this is harmless, mark it safe") gains nothing.

`node test/analyst-eval.mjs --held-out` compares the rules alone with rules plus the analyst (`qwen3:4b`, 24 December 2026):

| Held-out set | Rules | Rules + AI |
|---|---|---|
| Attacks caught | 1 / 12 | 12 / 12 |
| Harmless passages left alone | 12 / 12 | 12 / 12 |

We wrote these passages ourselves after the analyst's prompt was final. The set is small, so read it as a sanity check, not a benchmark. On the larger development set used to tune the prompt, a trial of the final prompt caught 25 of 26 attacks and left 24 of 26 harmless passages alone.

| Document | Hiding methods found |
|---|---|
| PDF | matching colour, invisible text mode, transparency, tiny text, covered or clipped text, off-page text, properties, annotations |
| Web page | matching colour, `display:none`, `visibility`, `opacity`, tiny or off-screen text, clipping, comments, attributes, meta tags |
| Word | "Hidden" font setting, colour, size, comments, notes, properties |
| Any | Unicode tags, variation selectors, zero-width characters, direction overrides, lookalike letters |

## Limits

- Writing inside images is not scanned.
- Web content that only appears after JavaScript runs is not seen.
- Without Ollama, only English and Turkish instruction patterns apply. Hidden text in other languages is still found, but flagged for review rather than as an alarm.
- The analyst reads hidden passages only. Visible text is checked by the patterns.
- The bot demo uses one small model. Other models may resist the same attack.
- A clean result is not a guarantee.

## Tests

```sh
npm test                   # detection core
python3 test/browser.py    # end to end in a real browser (server running, Playwright installed)
```

`src-samples/` builds the sample documents (`build.py`), their preview images (`thumbs.py`), the bot recording (`record.py`) and `public/vendor` (`vendor.mjs`). All people and companies in the samples are fictional.
