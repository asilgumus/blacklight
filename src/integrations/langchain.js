// LangChain.js: load files as documents that hold only the text a person can see.
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { BaseDocumentTransformer, Document } from '@langchain/core/documents';
import { BlacklightError, exceeds, scan, scanFile } from '../index.js';

const ACTIONS = ['throw', 'skip', 'keep'];
function policy({ failOn = 'review', onUnsafe = 'throw', onResult, ...options } = {}) {
  if (!['review', 'critical'].includes(failOn) || !ACTIONS.includes(onUnsafe)) throw new BlacklightError('INVALID_OPTION', `failOn must be review or critical, and onUnsafe one of ${ACTIONS.join(', ')}.`);
  return {
    options,
    /** null means the document is left out. */
    apply(result, source, metadata) {
      onResult?.(result, source);
      if (exceeds(result, failOn)) {
        if (onUnsafe === 'skip') return null;
        if (onUnsafe === 'throw') throw Object.assign(new BlacklightError('UNSAFE_DOCUMENT', `Blacklight flagged ${source}: ${result.complete ? result.verdict : 'only part of it could be scanned'}.`), { result });
      }
      return new Document({ pageContent: result.safeText, metadata: { ...metadata, blacklight: { verdict: result.verdict, complete: result.complete, techniques: [...new Set(result.findings.map((f) => f.technique))] } } });
    },
  };
}

/** Loads files from their original bytes, which is the only point where hidden text can still be told apart. */
export class BlacklightLoader extends BaseDocumentLoader {
  constructor(paths, options) { super(); this.paths = [paths].flat(); this.policy = policy(options); }
  async load() {
    const docs = [];
    for (const path of this.paths) { const d = this.policy.apply(await scanFile(path, this.policy.options), path, { source: path }); if (d) docs.push(d); }
    return docs;
  }
}

/** Checks documents that are already text. Formatting is gone by then, so only invisible Unicode and visible orders can be found. */
export class BlacklightTransformer extends BaseDocumentTransformer {
  lc_namespace = ['blacklight'];
  constructor(options) { super(); this.policy = policy(options); }
  async transformDocuments(documents) {
    const out = [];
    for (const d of documents) { const r = this.policy.apply(await scan(d.pageContent, { type: 'text', ...this.policy.options }), d.metadata?.source ?? 'a document', d.metadata); if (r) { if (d.id !== undefined) r.id = d.id; out.push(r); } }
    return out;
  }
}
