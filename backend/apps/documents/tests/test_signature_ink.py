"""Desenho da assinatura: o que é aceito e como vira imagem (dados fictícios)."""

import base64
import io

import pytest
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image, ImageDraw

from apps.documents.services import signature_ink as ink

DRAWING = {"width": 320, "height": 160, "strokes": [[[20, 120], [60, 30], [90, 120], [150, 60]], [[40, 130], [280, 110]]]}


def opened(value: str) -> Image.Image:
    return Image.open(io.BytesIO(base64.b64decode(value)))


def picture(*, background=(236, 232, 224), draw=True, fmt="PNG", size=(800, 400), text=b"") -> SimpleUploadedFile:
    image = Image.new("RGB", size, background)
    if draw:
        ImageDraw.Draw(image).line([(100, 300), (250, 80), (380, 300), (700, 200)], fill=(20, 20, 90), width=9)
    output = io.BytesIO()
    image.save(output, format=fmt)
    return SimpleUploadedFile("assinatura.png", output.getvalue() + text, content_type="image/png")


def test_strokes_become_a_transparent_image():
    image = opened(ink.ink_from_strokes(DRAWING))
    assert image.format == "PNG" and image.mode == "RGBA"
    assert image.width <= ink.INK_BOX[0] and image.height <= ink.INK_BOX[1]
    assert image.getchannel("A").getextrema() == (0, 255)


@pytest.mark.parametrize(
    "data",
    [
        None,
        "texto",
        [],
        {},
        {**DRAWING, "strokes": "x"},
        {**DRAWING, "strokes": []},
        {**DRAWING, "strokes": [["x"]]},
        {**DRAWING, "strokes": [[[1, 2, 3]]]},
        {**DRAWING, "strokes": [[[1, "2"]]]},
        {**DRAWING, "strokes": [[[1, True]]]},
        {**DRAWING, "strokes": [[[1, float("nan")]]]},
        {**DRAWING, "strokes": [[[10, 10], [12, 11]]]},
        {**DRAWING, "width": 10**9},
        # Inteiro que não cabe em float: o JSON aceita, e a conta estouraria.
        {**DRAWING, "width": 10**400},
        {**DRAWING, "strokes": [[[1, -(10**400)]]]},
        {**DRAWING, "width": None},
        {**DRAWING, "strokes": [[[1, 1]]] * (ink.MAX_STROKES + 1)},
        {**DRAWING, "strokes": [[[1, 1]] * (ink.MAX_POINTS + 1)]},
    ],
)
def test_bad_drawings_are_refused(data):
    with pytest.raises(ValidationError):
        ink.ink_from_strokes(data)


def test_points_outside_the_pad_are_pulled_back():
    assert ink.ink_from_strokes({**DRAWING, "strokes": [[[-50, 20], [900, 90], [100, -10]]]})


@pytest.mark.parametrize(
    "name",
    ["Ana Fictícia", "Maria Antonieta Fictícia de Albuquerque Cavalcanti Montenegro e Silva", "Nome" * 60, "Žofie 王 Fictícia"],
)
def test_typed_names_always_fit(name):
    image = opened(ink.ink_from_name(name))
    assert image.width <= ink.INK_BOX[0] and image.height <= ink.INK_BOX[1]


def test_name_without_any_known_letter_leaves_the_line_blank():
    assert ink.ink_from_name("王 小明") == ""
    assert ink.on_the_line("").startswith("data:image/png;base64,")


def test_uploaded_photo_keeps_only_the_stroke():
    image = opened(ink.ink_from_upload(picture(text=b"conteudo-escondido")))
    alpha = image.getchannel("A")
    assert alpha.getpixel((2, 2)) == 0 and alpha.getextrema()[1] == 255
    assert image.info == {}


def test_uploaded_jpeg_is_accepted():
    assert ink.ink_from_upload(picture(fmt="JPEG"))


@pytest.mark.parametrize(
    "upload",
    [
        SimpleUploadedFile("a.png", b"<svg onload=alert(1)>", content_type="image/png"),
        SimpleUploadedFile("a.png", b"", content_type="image/png"),
        SimpleUploadedFile("a.png", b"0" * (2 * 1024 * 1024 + 1), content_type="image/png"),
        picture(fmt="GIF"),
        picture(draw=False),
        picture(size=(20, 20), draw=False),
    ],
)
def test_bad_uploads_are_refused(upload):
    with pytest.raises(ValidationError):
        ink.ink_from_upload(upload)


def test_dark_photo_is_not_a_signature():
    image = Image.effect_noise((600, 600), 120).convert("RGB")
    output = io.BytesIO()
    image.save(output, format="JPEG")
    with pytest.raises(ValidationError):
        ink.ink_from_upload(SimpleUploadedFile("foto.jpg", output.getvalue(), content_type="image/jpeg"))


def test_unknown_letters_never_become_boxes():
    assert ink._writable("Žofie  王 D’Ávila-Fictícia Ção") == "Žofie D’Ávila-Fictícia Ção"
