from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
import re


@dataclass
class ParsedPage:
    page_no: int
    text: str


@dataclass
class ParsedDocument:
    source_type: str
    pages: list[ParsedPage]


_SRT_INDEX_RE = re.compile(r"^\d+\s*$")
_SRT_TIME_RE = re.compile(r"^\d{2}:\d{2}:\d{2}[,\.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,\.]\d{3}")
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _decode_text(content: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    return content.decode("utf-8", errors="replace")


def _clean_whitespace(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _parse_pdf(content: bytes) -> ParsedDocument:
    import pymupdf

    pages: list[ParsedPage] = []
    with pymupdf.open(stream=content, filetype="pdf") as doc:
        for idx, page in enumerate(doc, start=1):
            blocks = page.get_text("blocks")
            # Sort blocks roughly top-to-bottom, left-to-right for cleaner reading order
            text_blocks = [
                b[4].strip()
                for b in sorted(blocks, key=lambda b: (round(b[1] / 20), b[0]))
                if len(b) >= 5 and isinstance(b[4], str) and b[4].strip()
            ]
            joined = _clean_whitespace("\n".join(text_blocks))
            if joined:
                pages.append(ParsedPage(page_no=idx, text=joined))

    if not pages:
        raise ValueError(
            "Không trích xuất được văn bản từ file PDF này (có thể đây là PDF dạng ảnh scan chưa OCR)."
        )
    return ParsedDocument(source_type="pdf", pages=pages)


def _parse_docx(content: bytes) -> ParsedDocument:
    from docx import Document as DocxDocument

    doc = DocxDocument(BytesIO(content))
    chunks: list[str] = []
    for para in doc.paragraphs:
        txt = para.text.strip()
        if txt:
            chunks.append(txt)
    for table in doc.tables:
        for row in table.rows:
            row_cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if row_cells:
                chunks.append(" ".join(row_cells))

    joined = _clean_whitespace("\n".join(chunks))
    if not joined:
        raise ValueError("File DOCX không có nội dung văn bản.")
    return ParsedDocument(source_type="docx", pages=[ParsedPage(page_no=1, text=joined)])


def _parse_srt(content: bytes) -> ParsedDocument:
    raw = _decode_text(content)
    lines: list[str] = []
    for raw_line in raw.splitlines():
        line = raw_line.strip()
        if not line or _SRT_INDEX_RE.match(line) or _SRT_TIME_RE.match(line):
            continue
        cleaned = _HTML_TAG_RE.sub("", line).strip()
        if cleaned:
            lines.append(cleaned)

    joined = _clean_whitespace(" ".join(lines))
    if not joined:
        raise ValueError("File phụ đề SRT không có nội dung lời thoại.")
    return ParsedDocument(source_type="srt", pages=[ParsedPage(page_no=1, text=joined)])


def parse_document(filename: str, content: bytes) -> ParsedDocument:
    """Parse PDF, DOCX, SRT, or plain-text documents into cleaned pages."""
    ext = Path(filename).suffix.lower()
    if ext == ".pdf":
        return _parse_pdf(content)
    if ext == ".docx":
        return _parse_docx(content)
    if ext == ".srt":
        return _parse_srt(content)
    if ext in {".txt", ".md", ""}:
        text = _clean_whitespace(_decode_text(content))
        if not text:
            raise ValueError("Tài liệu văn bản trống.")
        return ParsedDocument(source_type="txt", pages=[ParsedPage(page_no=1, text=text)])
    raise ValueError(f"Định dạng '{ext}' chưa được hỗ trợ. Hỗ trợ: .pdf, .docx, .srt, .txt, .md")
