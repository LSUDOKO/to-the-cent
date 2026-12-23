"""Turn the Kingsport Power tariff PDF into one text entry per page.

usage: python3 -I kingsport_book.py tariff.pdf data/kingsport/book.json
"""
import hashlib, json, re, subprocess, sys

SOURCE = "https://www.appalachianpower.com/lib/docs/ratesandtariffs/Tennessee/KGPT_Tariff-Nov_1_2026_FPPAR_Update.pdf"
SHA256 = "0f7ac28642de325dd191479f610fc1d81a13cf07dd5bd04b33a9c92c690e1540"

pdf, out = sys.argv[1:3]
digest = hashlib.sha256(open(pdf, "rb").read()).hexdigest()
if digest != SHA256:
    sys.exit(f"This is not the tariff revision the project was built on: {digest}")
text = subprocess.run(["pdftotext", "-layout", pdf, "-"], check=True, capture_output=True, text=True).stdout


def tidy(page: str) -> str:
    # Keep three spaces between table columns, drop the rest of the layout padding.
    lines = [re.sub(r" {3,}", "   ", line.rstrip()) for line in page.splitlines()]
    return re.sub(r"\n{2,}", "\n", "\n".join(lines)).strip("\n")


pages = [{"page": n, "text": tidy(p)} for n, p in enumerate(text.split("\f"), 1) if p.strip()]
json.dump(
    {"id": "kingsport-2026-11", "title": "Kingsport Power Company, T.P.U.C. Tariff Number 3, effective November 1, 2026",
     "source": SOURCE, "sha256": SHA256, "pages": pages},
    open(out, "w"), ensure_ascii=False, indent=1)
print(len(pages), "pages")
