"""LlamaIndex (Python) reader that runs the Blacklight command line on the original files.

Needs Node, the blacklight command and: pip install llama-index-core
"""
import json
import subprocess

from llama_index.core.readers.base import BaseReader
from llama_index.core.schema import Document


class UnsafeDocument(Exception):
    pass


class BlacklightReader(BaseReader):
    """on_unsafe: "raise" (default) or "skip". command: how to start Blacklight."""

    def __init__(self, on_unsafe="raise", fail_on="review", command=("blacklight",)):
        if on_unsafe not in ("raise", "skip") or fail_on not in ("review", "critical"):
            raise ValueError("on_unsafe must be raise or skip, and fail_on review or critical")
        self.on_unsafe, self.fail_on, self.command = on_unsafe, fail_on, list(command)

    def load_data(self, files):
        # "--" keeps a file name that starts with a dash from being read as an option.
        run = subprocess.run([*self.command, "scan", "--json", "--", *map(str, files)], capture_output=True, text=True, encoding="utf-8")
        if run.returncode not in (0, 1, 2) or not run.stdout:
            raise RuntimeError(run.stderr.strip() or "Blacklight did not run")
        bad = {"critical"} if self.fail_on == "critical" else {"critical", "review"}
        documents = []
        for r in json.loads(run.stdout)["results"]:
            if "error" in r or not r["complete"] or r["verdict"] in bad:
                if self.on_unsafe == "raise":
                    raise UnsafeDocument(f"{r['path']}: {r['error']['message'] if 'error' in r else r['verdict']}")
                continue
            documents.append(Document(text=r["safeText"], metadata={"source": r["path"], "blacklight_verdict": r["verdict"]}))
        return documents
