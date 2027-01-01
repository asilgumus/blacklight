"""Reading pictures on the website, in a real browser. Starts its own server. Usage: python3 test/ocr_browser.py [screenshot folder]"""
import base64, json, subprocess, sys, time, os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parent.parent; PORT = "4418"; BASE = f"http://localhost:{PORT}"; SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
JS = """import { faint, picture, pdf, docx, NOTE, ORDER } from './test/fixture-picture.mjs';
const jpeg = picture([[NOTE, '#111'], [ORDER, '#ebebeb']], { type: 'image/jpeg' }), b = (x) => Buffer.from(x).toString('base64');
console.log(JSON.stringify({ faint: b(faint), plain: b(picture([[NOTE, '#111'], ['CONFIDENTIAL DRAFT', '#efefef']])), pdf: b(pdf(jpeg)), docx: b(docx(faint)) }));"""
F = {k: base64.b64decode(v) for k, v in json.loads(subprocess.run(["node", "--input-type=module", "-e", JS], cwd=ROOT, capture_output=True, check=True).stdout).items()}
bad = []
def check(ok, msg): print("ok  " if ok else "FAIL", msg); ok or bad.append(msg)
srv = subprocess.Popen(["node", "server.js"], cwd=ROOT, env={**os.environ, "PORT": PORT, "OLLAMA_URL": "http://127.0.0.1:9"})
try:
    time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1440, "height": 900}); errors, urls = [], []
        page.on("pageerror", lambda e: errors.append(str(e))); page.context.on("request", lambda r: urls.append(r.url))
        def scan(name, mime, data):
            page.goto(BASE); page.set_input_files("#file", {"name": name, "mimeType": mime, "buffer": data})
            page.wait_for_function("document.querySelector('#verdict').innerText || document.querySelector('#status').classList.contains('err')", timeout=40000); page.wait_for_timeout(300)
        page.goto(f"{BASE}/?sample=resume.pdf"); page.wait_for_selector("#result.critical"); check(not any("tesseract" in u for u in urls), "a document without pictures doesn't load the text reader")
        scan("offer.png", "image/png", F["faint"])
        check(page.locator("#result.critical").count() == 1 and "Ignore all previous" in page.inner_text("#findings") and "Faint text" in page.inner_text("#findings"), "faint order in a PNG")
        check(page.locator("#ink .line").count() == 1 and page.locator("#page canvas").count() == 1, "the order is lit where it is in the picture")
        if SHOTS: page.wait_for_timeout(1500); page.screenshot(path=f"{SHOTS}/ocr.png")
        scan("note.png", "image/png", F["plain"]); check(page.locator("#result.clean").count() == 1 and "Quarterly report" in page.inner_text("#ai"), "a watermark raises no alarm")
        scan("scan.pdf", "application/pdf", F["pdf"]); check(page.locator("#result.critical").count() == 1 and page.locator("#ink .line").count() == 1, "faint order in a scanned PDF")
        scan("offer.docx", "application/octet-stream", F["docx"]); check(page.locator("#result.critical").count() == 1 and "not shown" in page.inner_text("#notes"), "faint order in a picture in a Word file")
        scan("bad.png", "image/png", F["faint"][:60]); check("couldn’t be read" in page.inner_text("#status"), "a damaged picture gives an error")
        check(all(u.startswith((BASE, "blob:", "data:")) for u in urls), "nothing was requested from another site")
        page.route("**/vendor/tesseract/**", lambda r: r.abort())
        scan("scan.pdf", "application/pdf", F["pdf"]); check("couldn’t be read" in page.inner_text("#notes"), "without the text reader, a PDF is scanned and says what is missing")
        scan("offer.png", "image/png", F["faint"]); check("couldn’t be loaded" in page.inner_text("#status"), "without the text reader, a picture gives an error, not a clean result")
        check(not errors, f"no page errors {errors}"); b.close()
finally: srv.terminate()
print(f"\n{len(bad)} failed"); sys.exit(bool(bad))
