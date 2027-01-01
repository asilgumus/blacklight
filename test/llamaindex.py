"""The LlamaIndex reader against the real llama-index-core. Usage: python3 test/llamaindex.py"""
import sys
from pathlib import Path
ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT / "examples/python"))
from blacklight_reader import BlacklightReader, UnsafeDocument
from llama_index.core.node_parser import SentenceSplitter

S = ROOT / "public/samples"; cmd = ("node", str(ROOT / "src/cli.js"))
docs = BlacklightReader(on_unsafe="skip", command=cmd).load_data([S / "resume.pdf", S / "resume-clean.pdf"])
assert [Path(d.metadata["source"]).name for d in docs] == ["resume-clean.pdf"]
nodes = SentenceSplitter(chunk_size=128, chunk_overlap=10).get_nodes_from_documents(docs)
assert nodes and all(n.metadata["blacklight_verdict"] == "clean" for n in nodes)
try: BlacklightReader(command=cmd).load_data([S / "resume.pdf"]); raise SystemExit("an unsafe file was accepted")
except UnsafeDocument: pass
print(f"ok   {len(nodes)} nodes from the clean file, the unsafe file refused")
