"""Photographs each sample in the app itself, in plain light and under the lamp. Needs the server."""
import io
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
OUT = Path(__file__).parent.parent / "public/samples/thumbs"; OUT.mkdir(exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={"width": 1560, "height": 1200}, device_scale_factor=2)
    page.route("**/api/analyse", lambda r: r.fulfill(status=503, json={"error": "off"}))  # use the recording
    for s in ["resume.pdf", "resume-clean.pdf", "cover-letter.pdf", "review.html", "proposal.docx"]:
        page.goto(f"http://localhost:4400/?sample={s}"); page.wait_for_selector("#result:not([hidden])"); page.wait_for_timeout(1500)
        page.add_style_tag(content=".pane{height:2600px!important}*{transition:none!important}")
        for lit in (False, True):
            page.evaluate("""(lit) => { const l = document.getElementById('lampbox'); l.hidden = !lit; l.style.setProperty('--y', '-900px'); l.querySelectorAll('.tint,.ink').forEach(e => e.style.setProperty('--beam', lit ? 'none' : '')); }""", lit)
            page.wait_for_timeout(250); box = page.locator("#stage").bounding_box(); w = box["width"]
            im = Image.open(io.BytesIO(page.screenshot(full_page=True, clip={"x": box["x"], "y": box["y"], "width": w, "height": min(w * 1.3, box["height"])}))).convert("RGB")
            full = Image.new("RGB", (im.width, round(im.width * 1.3)), im.getpixel((3, im.height - 3))); full.paste(im, (0, 0))
            k = 1200 if s == "resume.pdf" else 640
            full.resize((k, round(k * 1.3)), Image.LANCZOS).save(OUT / f"{s.split('.')[0]}{'-lit' if lit else ''}.webp", quality=86)
    b.close()
