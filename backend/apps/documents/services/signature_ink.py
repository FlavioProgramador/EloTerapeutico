"""Desenho da assinatura: do traço, do nome digitado ou da imagem enviada, sempre para um PNG próprio.

Nada do que chega vai direto para o PDF. Traço vira números conferidos e é desenhado aqui; imagem
é aberta, reduzida ao traço e gravada de novo, sem fundo nem metadados.
"""

from __future__ import annotations

import base64
import io
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Any

from django.core.exceptions import ValidationError

FONT_PATH = Path(__file__).resolve().parent.parent / "assets" / "fonts" / "Caveat.ttf"
INK_COLOR = (29, 47, 111)
LINE_COLOR = (31, 38, 51)
INK_BOX = (860, 250)  # px; o traço cabe aqui dentro
CANVAS = (900, 300)  # px da assinatura já sobre a linha
LINE_Y = 268
PEN = 7
MAX_STROKES = 200
MAX_POINTS = 4000
PAD_SIDE = (50, 4000)
UPLOAD_SIDE = 1200
MAX_FILLED = 0.25  # uma assinatura cobre perto de 5% do papel; uma foto qualquer, bem mais

EMPTY_DRAWING = "Desenhe a sua assinatura no quadro."
INVALID_DRAWING = "Não foi possível ler o desenho. Limpe o quadro e assine de novo."


def _number(value: Any) -> float:
    # bool é int em Python; NaN e infinito passam pelo JSON.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValidationError(INVALID_DRAWING)
    try:
        number = float(value)
    except OverflowError as exc:  # inteiro com centenas de dígitos
        raise ValidationError(INVALID_DRAWING) from exc
    if not math.isfinite(number):
        raise ValidationError(INVALID_DRAWING)
    return number


def _clean_strokes(data: Any) -> list[list[tuple[float, float]]]:
    if not isinstance(data, dict) or not isinstance(data.get("strokes"), list):
        raise ValidationError(INVALID_DRAWING)
    width, height = _number(data.get("width")), _number(data.get("height"))
    if not all(PAD_SIDE[0] <= side <= PAD_SIDE[1] for side in (width, height)):
        raise ValidationError(INVALID_DRAWING)
    raw = data["strokes"]
    if len(raw) > MAX_STROKES or sum(len(item) for item in raw if isinstance(item, list)) > MAX_POINTS:
        raise ValidationError("O desenho ficou grande demais. Limpe o quadro e assine de novo.")
    strokes = []
    for stroke in raw:
        if not isinstance(stroke, list):
            raise ValidationError(INVALID_DRAWING)
        points = []
        for point in stroke:
            if not isinstance(point, (list, tuple)) or len(point) != 2:
                raise ValidationError(INVALID_DRAWING)
            # O dedo pode sair do quadro no meio do traço.
            points.append((min(max(_number(point[0]), 0), width), min(max(_number(point[1]), 0), height)))
        if points:
            strokes.append(points)
    length = sum(math.dist(a, b) for points in strokes for a, b in zip(points, points[1:], strict=False))
    if length < width * 0.15:
        # Um toque sem querer não é assinatura.
        raise ValidationError(EMPTY_DRAWING)
    return strokes


def _smooth(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Curvas quadráticas pelos pontos médios: tira os cantos de um traço rápido."""

    if len(points) < 3:
        return points
    result = [points[0]]
    start = points[0]
    for index in range(1, len(points) - 1):
        control, after = points[index], points[index + 1]
        end = after if index == len(points) - 2 else ((control[0] + after[0]) / 2, (control[1] + after[1]) / 2)
        for step in range(1, 7):
            t = step / 6
            result.append(
                (
                    (1 - t) ** 2 * start[0] + 2 * (1 - t) * t * control[0] + t**2 * end[0],
                    (1 - t) ** 2 * start[1] + 2 * (1 - t) * t * control[1] + t**2 * end[1],
                )
            )
        start = end
    return result


def _encode(mask) -> str:
    """PNG transparente só com o traço, na cor da caneta."""

    from PIL import Image

    box = mask.getbbox()
    if box is None:
        return ""
    mask = mask.crop(box)
    mask.thumbnail(INK_BOX)
    image = Image.new("RGBA", mask.size, (*INK_COLOR, 0))
    image.putalpha(mask)
    output = io.BytesIO()
    image.save(output, format="PNG", optimize=True)
    return base64.b64encode(output.getvalue()).decode()


def ink_from_strokes(data: Any) -> str:
    from PIL import Image, ImageDraw

    strokes = _clean_strokes(data)
    xs = [x for points in strokes for x, _ in points]
    ys = [y for points in strokes for _, y in points]
    # Desenha no dobro do tamanho e reduz: bordas suaves.
    room = [side * 2 - PEN * 4 for side in INK_BOX]
    scale = min(room[0] / max(max(xs) - min(xs), 1), room[1] / max(max(ys) - min(ys), 1))
    mask = Image.new("L", (INK_BOX[0] * 2, INK_BOX[1] * 2), 0)
    draw = ImageDraw.Draw(mask)
    for points in strokes:
        line = [((x - min(xs)) * scale + PEN * 2, (y - min(ys)) * scale + PEN * 2) for x, y in _smooth(points)]
        if len(line) > 1:
            draw.line(line, fill=255, width=PEN * 2, joint="curve")
        for x, y in (line[0], line[-1]):
            draw.ellipse((x - PEN, y - PEN, x + PEN, y + PEN), fill=255)
    return _encode(mask)


@lru_cache(maxsize=1024)
def _has_glyph(char: str) -> bool:
    """Compara com o desenho de um código que nunca existe: o quadradinho de letra desconhecida."""

    from PIL import ImageFont

    font = ImageFont.truetype(str(FONT_PATH), 40)
    return char == " " or bytes(font.getmask(char)) not in (b"", bytes(font.getmask("\uffff")))


def _writable(name: str) -> str:
    """Só o que a fonte tem; uma letra rara perde o acento em vez de virar um quadradinho."""

    result = []
    for char in unicodedata.normalize("NFC", " ".join(name.split())):
        if _has_glyph(char):
            result.append(char)
        else:
            result += [part for part in unicodedata.normalize("NFKD", char) if _has_glyph(part)]
    return " ".join("".join(result).split())


def _fit(text: str):
    from PIL import ImageFont

    size = 200
    while size > 24:
        font = ImageFont.truetype(str(FONT_PATH), size)
        left, top, right, bottom = font.getbbox(text)
        if right - left <= INK_BOX[0] and bottom - top <= INK_BOX[1]:
            break
        size -= 8
    return ImageFont.truetype(str(FONT_PATH), size), size


def ink_from_name(name: str) -> str:
    """Nome em letra cursiva. Vazio se a fonte não tiver nenhuma letra dele: a linha sai em branco."""

    from PIL import Image, ImageDraw

    text = _writable(name)
    if not text:
        return ""
    lines = [text]
    font, size = _fit(text)
    words = text.split()
    if size < 90 and len(words) > 1:
        # Nome longo: duas linhas, quebrando perto do meio.
        cut = min(range(1, len(words)), key=lambda i: abs(len(" ".join(words[:i])) - len(text) / 2))
        lines = [" ".join(words[:cut]), " ".join(words[cut:])]
        font, size = _fit(max(lines, key=len))
        size = min(size, 105)
        font = font.font_variant(size=size)
    step = int(size * 0.95)
    mask = Image.new("L", (INK_BOX[0] * 2, step * len(lines) + size), 0)
    draw = ImageDraw.Draw(mask)
    for index, line in enumerate(lines):
        draw.text((mask.width // 2, index * step), line, font=font, fill=255, anchor="ma")
    return _encode(mask)


def ink_from_upload(upload) -> str:
    """Foto ou arquivo da assinatura: tira o fundo claro e fica só com o traço."""

    from PIL import Image, ImageChops, ImageFilter, ImageOps

    from apps.users.services.settings import MAX_LOGO_BYTES, validate_image_upload

    try:
        validate_image_upload(upload, max_bytes=MAX_LOGO_BYTES)
        with Image.open(upload) as opened:
            opened.thumbnail((UPLOAD_SIDE, UPLOAD_SIDE))
            picture = ImageOps.exif_transpose(opened).convert("RGBA")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValidationError("Arquivo de imagem inválido.") from exc
    paper = Image.new("RGBA", picture.size, (255, 255, 255, 255))
    gray = Image.alpha_composite(paper, picture).convert("L")
    # O papel de uma foto tem sombra: compara cada ponto com o claro em volta dele.
    small = gray.resize((max(1, gray.width // 8), max(1, gray.height // 8)))
    light = small.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(4)).resize(gray.size)
    dark = ImageChops.subtract(light, gray)
    strongest = dark.getextrema()[1]
    if strongest < 50:
        raise ValidationError("Não encontrei o traço na imagem. Use uma foto nítida, em papel claro e sem pauta.")
    low, high = strongest * 0.3, strongest * 0.7
    mask = dark.point([round(255 * min(max((value - low) / (high - low), 0), 1)) for value in range(256)])
    filled = sum(mask.histogram()[128:]) / (mask.width * mask.height)
    box = mask.getbbox()
    if box is None or filled > MAX_FILLED:
        raise ValidationError("A imagem não parece uma assinatura. Envie só o traço, em papel claro.")
    return _encode(mask)


def on_the_line(ink: str) -> str:
    """Data URI da linha com a assinatura por cima. Sem assinatura, só a linha."""

    from PIL import Image, ImageDraw

    canvas = Image.new("RGB", CANVAS, (255, 255, 255))
    ImageDraw.Draw(canvas).rectangle((0, LINE_Y, CANVAS[0], LINE_Y + 2), fill=LINE_COLOR)
    if ink:
        with Image.open(io.BytesIO(base64.b64decode(ink))) as image:
            image.load()
            bottom = LINE_Y + min(CANVAS[1] - LINE_Y, round(image.height * 0.1))
            canvas.paste(image, ((CANVAS[0] - image.width) // 2, bottom - image.height), image)
    output = io.BytesIO()
    canvas.save(output, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode()


def data_uri(ink: str) -> str:
    return f"data:image/png;base64,{ink}" if re.fullmatch(r"[A-Za-z0-9+/=]+", ink or "") else ""
