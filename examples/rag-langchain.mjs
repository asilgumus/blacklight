// RAG ingestion with LangChain.js: scan the original files, keep the visible text, then split it.
// Needs: npm install @langchain/core @langchain/textsplitters
// Usage: node examples/rag-langchain.mjs <file>...
import { pathToFileURL } from 'node:url';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { BlacklightLoader } from '@asilgumus/blacklight/langchain';

export async function ingest(paths) {
  const rejected = [];
  const loader = new BlacklightLoader(paths, { onUnsafe: 'skip', onResult: (r, path) => { if (r.verdict !== 'clean' || !r.complete) rejected.push(path); } });
  const docs = await loader.load();
  const chunks = await new RecursiveCharacterTextSplitter({ chunkSize: 500, chunkOverlap: 50 }).splitDocuments(docs);
  return { chunks, rejected }; // hand the chunks to your vector store
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) { const { chunks, rejected } = await ingest(process.argv.slice(2)); console.log(`${chunks.length} chunks ready. Rejected: ${rejected.join(', ') || 'none'}`); }
