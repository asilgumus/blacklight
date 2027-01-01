# Threat model and known limitations

## What it protects

An application gives a document from a stranger to a language model. The stranger wants the model to follow orders in the document, often without a person noticing. Blacklight looks at the document before the model does.

The attacker controls every byte of the document and can read this source code. They don't control your configuration, your code or your dependencies.

## What it does about it

| Threat | Response |
|---|---|
| Text hidden from people | Found by comparing visible and extracted text |
| Messages in invisible Unicode | Decoded and reported |
| Orders in plain sight | Matched against patterns, reported for review |
| A document that attacks the scanner | Scripts never run, external resources are never loaded, and sizes, pages and unpacked Word data are limited. Time and memory are limited when you use `timeoutMs`, `createScanner` or the command |
| Text that tries to fool an AI analyst | An analyst can only raise a finding |
| Control codes in a file printed to a terminal | Removed from text output, escaped in JSON |
| A repository that disables its own check | The command reads a configuration only when you name it |

## What it does not do

- **It does not stop all prompt injection.** Rewording a visible order is enough to avoid the patterns.
- **In the library and the command, pictures are read only with `ocr` on.** Without it, a scanned PDF is reported as holding no text. With it, handwriting, decorative or very small writing, faint writing on a photo or pattern, and attacks hidden in pixel patterns can be missed. Pictures in HTML files are not read.
- **No layout for HTML and Word in Node by default.** Covered text needs the browser renderer.
- **No external stylesheets or scripts.** Text they hide looks visible, and text they create is not seen. The result has a note about stylesheets.
- **Word:** tracked deletions, charts, embedded files and text under shapes are not checked. Headers, footers, comments and notes are.
- **PDF:** attachments and form scripts are not checked. Pages over the limit are not scanned, and the result is marked incomplete.
- **Routinely hidden web text:** an order inside `display:none`, clipped or zero-opacity HTML that matches no pattern is only `info`, and the verdict stays `clean`. Set those techniques to `review` if you prefer more alarms: `{ techniques: { removed: 'review', clipped: 'review', transparent: 'review' } }`. Comments, attributes and metadata are reported only when they match.
- **Languages:** patterns cover English and Turkish, plus cancelling orders in six more languages.
- **Encodings** such as Base64 or ROT13 in visible text are not decoded.
- **Attacks spread over several documents** are not connected.
- **A worker is not a sandbox.** It limits time and memory, but a flaw in PDF.js, jsdom or the native canvas library would run with your process's rights. For high-risk input, scan in a container without network access.

## Use it as one layer

Keep document text apart from instructions, give the model as few rights as possible, ask a person before important actions, and log what was scanned.
