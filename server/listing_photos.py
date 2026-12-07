"""Validate uploaded photos and encode only the decoded pixels for storage."""

import base64
import binascii
from io import BytesIO

from PIL import Image


MAX_BYTES = 400 * 1024
MAX_ENCODED_LENGTH = 4 * ((MAX_BYTES + 2) // 3)
MAX_DIMENSION = 1280


def prepare_photo(encoded):
    if not isinstance(encoded, str) or not 0 < len(encoded) <= MAX_ENCODED_LENGTH:
        raise ValueError("400KB以内のJPEG画像を選んでください。")

    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("写真を読み込めませんでした。JPEG画像を選び直してください。") from exc
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("400KB以内のJPEG画像を選んでください。")

    try:
        with Image.open(BytesIO(raw), formats=("JPEG",)) as image:
            if max(image.size) > MAX_DIMENSION:
                raise ValueError("写真の縦横はそれぞれ1280ピクセル以内にしてください。")
            with image.convert("RGB") as pixels:
                pixels.info.clear()
                with BytesIO() as output:
                    pixels.save(output, "JPEG", quality=82)
                    if output.tell() > MAX_BYTES:
                        output.seek(0)
                        output.truncate()
                        pixels.save(output, "JPEG", quality=65)
                    if output.tell() > MAX_BYTES:
                        raise ValueError("400KB以内に収まる画像を選んでください。")
                    return output.getvalue()
    except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("写真を読み込めませんでした。JPEG画像を選び直してください。") from exc
