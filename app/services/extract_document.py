"""Run PDFium in a separate process for each upload."""

import io
import json
import os
import subprocess
import sys

import pypdfium2 as pdfium
from PIL import Image, ImageOps


def ocr(image: Image.Image) -> str:
    if image.width * image.height > 20_000_000:
        raise ValueError
    image = ImageOps.exif_transpose(image)
    image.thumbnail((3000, 3000))
    stream = io.BytesIO()
    image.convert("L").save(stream, format="PNG")
    result = subprocess.run(
        [os.getenv("TESSERACT_CMD", "tesseract"), "stdin", "stdout", "-l", "rus+eng"],
        input=stream.getvalue(), capture_output=True, timeout=18, check=True,
    )
    return result.stdout.decode("utf-8").strip()


def extract(data: bytes, extension: str) -> list[str]:
    if extension == "txt":
        return [data.decode("utf-8-sig").strip()]
    if extension == "pdf" and data.startswith(b"%PDF-"):
        pages = []
        with pdfium.PdfDocument(data) as document:
            if not 1 <= len(document) <= 10:
                raise ValueError
            for page in document:
                text_page = page.get_textpage()
                text = text_page.get_text_bounded().strip()
                if not text:
                    scale = min(3, 2800 / max(page.get_size()))
                    text = ocr(page.render(scale=scale).to_pil())
                pages.append(text)
        return pages
    with Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]) as image:
        if image.format != {"jpg": "JPEG", "jpeg": "JPEG", "png": "PNG"}.get(extension):
            raise ValueError
        return [ocr(image)]


if __name__ == "__main__":
    try:
        pages = extract(sys.stdin.buffer.read(), sys.argv[1])
        if not any(pages) or any(len(page) > 60000 or "\x00" in page for page in pages):
            raise ValueError
        print(json.dumps(pages, ensure_ascii=True))
    except (FileNotFoundError, subprocess.CalledProcessError):
        sys.exit(2)
    except Exception:
        sys.exit(1)
