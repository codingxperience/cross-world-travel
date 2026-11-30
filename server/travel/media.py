import struct
from io import BytesIO

from django.http import HttpResponse
from PIL import Image, ImageOps
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from .api import Invalid


TYPES = {
    "photo": ("image/jpeg", "support-photo.jpg"),
    "voice": ("audio/wav", "voice-note.wav"),
    "pdf": ("application/pdf", "egypt-approval-document.pdf"),
}

MAX_APPROVAL_PDF_BYTES = 3 * 1024 * 1024
VOICE_RATE = 16000
VOICE_MAX_BYTES = VOICE_RATE * 45 * 2
WAV_HEADER = struct.Struct("<4sI4s4sIHHIIHH4sI")


def clean_image(source, *, max_edge=2000, min_edge=1, require_detail=False):
    try:
        with Image.open(source, formats=["JPEG", "PNG"]) as image:
            if image.width * image.height > 12_000_000 or getattr(image, "n_frames", 1) != 1:
                raise Invalid("Choose a single image of up to 12 megapixels.")
            if min(image.size) < min_edge:
                raise Invalid(f"Each document image must be at least {min_edge} pixels wide and tall.")
            image.load()
            cleaned = ImageOps.exif_transpose(image).convert("RGB")
            cleaned.thumbnail((max_edge, max_edge))
            if require_detail and all(high - low < 4 for low, high in cleaned.getextrema()):
                raise Invalid("Choose a clear photo or scan of the document. The image appears blank.")
            target = BytesIO()
            cleaned.save(target, "JPEG", quality=82)
    except (OSError, ValueError, Image.DecompressionBombError):
        raise Invalid("Choose a valid JPEG or PNG.") from None
    return target.getvalue()


def clean_voice(source):
    data = source.read()
    size = len(data) - WAV_HEADER.size
    if size < VOICE_RATE // 2 or size > VOICE_MAX_BYTES or size % 2:
        raise Invalid("Record a voice note between a quarter of a second and 45 seconds.")
    if WAV_HEADER.unpack_from(data) != (
        b"RIFF", len(data) - 8, b"WAVE", b"fmt ", 16, 1, 1,
        VOICE_RATE, VOICE_RATE * 2, 2, 16, b"data", size,
    ):
        raise Invalid("This voice note could not be read. Record it again.")
    return data


def read_approval_pdf(source):
    if source.size > MAX_APPROVAL_PDF_BYTES:
        raise Invalid("Choose a PDF up to 3 MB.", 413)
    content = source.read(MAX_APPROVAL_PDF_BYTES + 1)
    if not content.startswith(b"%PDF-") or len(content) > MAX_APPROVAL_PDF_BYTES:
        raise Invalid("Choose a valid PDF file.")
    try:
        with PdfReader(BytesIO(content), strict=True, xref_stream_maximum_entries=50_000) as reader:
            if reader.is_encrypted:
                raise Invalid("Remove the PDF password before uploading.")
            if not reader.pages:
                raise Invalid("The PDF must contain at least one page.")
    except (PdfReadError, ValueError, TypeError, IndexError, KeyError, AttributeError, OSError, RecursionError, OverflowError):
        raise Invalid("This PDF could not be read. Export a new copy and try again.") from None
    return content


def message_media_response(kind, content):
    content_type, filename = TYPES[kind]
    disposition = "attachment" if kind == "pdf" else "inline"
    return HttpResponse(
        bytes(content),
        content_type=content_type,
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": f'{disposition}; filename="{filename}"',
        },
    )
