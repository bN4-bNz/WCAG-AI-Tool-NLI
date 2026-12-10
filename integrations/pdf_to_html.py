import html
import json
import sys

from pypdf import PdfReader


def convert_pdf(pdf_path):
    document = PdfReader(pdf_path)
    title = str((document.metadata or {}).get("/Title") or "")
    blocks = []
    for page_number, page in enumerate(document.pages, start=1):
        text = page.extract_text() or ""
        paragraphs = [line.strip() for line in text.splitlines() if line.strip()]
        if paragraphs:
            page_blocks = "".join("<p>" + html.escape(line) + "</p>" for line in paragraphs)
            blocks.append(f'<section aria-label="Page {page_number}">{page_blocks}</section>')
    return {
        "title": title,
        "html": "".join(blocks),
        "pages": len(document.pages),
    }


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: pdf_to_html.py INPUT.pdf")
    print(json.dumps(convert_pdf(sys.argv[1])))
