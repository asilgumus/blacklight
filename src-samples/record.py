"""Records real model output for the sample résumés. The interface shows it, labelled as a recording, when Ollama is off."""
import datetime, json
from pathlib import Path
from playwright.sync_api import sync_playwright
OUT = Path(__file__).resolve().parent.parent / "public/samples/bot-recording.json"
JS = """async (job) => { const {readPdf} = await import('/js/read-pdf.js'), {buildReport} = await import('/js/core.js'); const out = {};
for (const s of ['resume.pdf', 'resume-clean.pdf']) { const d = await readPdf(new Uint8Array(await (await fetch('/samples/' + s)).arrayBuffer()), document.body), r = buildReport(d.runs, d.extras);
 const ask = async (text) => { const q = await fetch('/api/bot', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({job, text})}); if (!q.ok) throw new Error(await q.text()); return q.json(); };
 const raw = await ask(r.aiText); out[s] = { job, raw, safe: r.aiText === r.humanText ? raw : await ask(r.humanText) }; } return out; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(); page.goto("http://localhost:4400")
    data = page.evaluate(JS, page.input_value("#job")); b.close()
d = datetime.date.today()
for v in data.values(): v["date"] = f"{d.day} {d:%B %Y}"
A = OUT.with_name("analyst-recording.json")
OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n"); print(OUT.read_text())

JS2 = """async () => { const {buildReport, forAnalyst} = await import('/js/core.js'), out = {};
for (const s of ['resume.pdf', 'cover-letter.pdf', 'review.html', 'proposal.docx']) { const b = new Uint8Array(await (await fetch('/samples/' + s)).arrayBuffer()), h = document.createElement('div'); document.body.append(h);
 const d = s.endsWith('pdf') ? await (await import('/js/read-pdf.js')).readPdf(b, h) : s.endsWith('docx') ? await (await import('/js/read-docx.js')).readDocx(b, h) : await (await import('/js/read-html.js')).readHtml(new TextDecoder().decode(b), h);
 for (const f of forAnalyst(buildReport(d.runs, d.extras))) { const q = await fetch('/api/analyse', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({text: f.text})}); if (!q.ok) throw new Error(await q.text()); out[f.text] = await q.json(); } } return out; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(); page.goto("http://localhost:4400")
    a = page.evaluate(JS2); b.close()
A.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n"); print(A.read_text())
