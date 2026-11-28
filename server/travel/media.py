import struct

from django.http import HttpResponse

from .api import Invalid


TYPES = {
    "photo": ("image/jpeg", "support-photo.jpg"),
    "voice": ("audio/wav", "voice-note.wav"),
}

VOICE_RATE = 16000
VOICE_MAX_BYTES = VOICE_RATE * 45 * 2
WAV_HEADER = struct.Struct("<4sI4s4sIHHIIHH4sI")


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


def message_media_response(kind, content):
    content_type, filename = TYPES[kind]
    return HttpResponse(
        bytes(content),
        content_type=content_type,
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": f'inline; filename="{filename}"',
        },
    )
