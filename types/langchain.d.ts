import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';
import { BaseDocumentTransformer, Document, type DocumentInterface } from '@langchain/core/documents';
import type { ScanOptions, ScanResult } from './index.js';

export interface PolicyOptions extends ScanOptions {
  /** Default "review". */
  failOn?: 'review' | 'critical';
  /** Default "throw". "keep" passes the visible text on and records the verdict in the metadata. */
  onUnsafe?: 'throw' | 'skip' | 'keep';
  onResult?: (result: ScanResult, source: string) => void;
}
export class BlacklightLoader extends BaseDocumentLoader { constructor(paths: string | string[], options?: PolicyOptions); load(): Promise<Document[]> }
export class BlacklightTransformer extends BaseDocumentTransformer { constructor(options?: PolicyOptions); transformDocuments(documents: DocumentInterface[]): Promise<Document[]> }
