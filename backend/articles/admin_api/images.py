"""Processamento seguro de imagens: valida o tipo real, remove metadados e grava somente versões WebP."""
import hashlib
import io
import os
import uuid

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageOps, UnidentifiedImageError

from django.db.models import Q

from ..models import AdCreative, Article, Book, HistoricalPeriod, MediaAsset, Person, Theme

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_BYTES = getattr(settings, "MEDIA_UPLOAD_MAX_BYTES", 10 * 1024 * 1024)
MAX_SIDE = getattr(settings, "MEDIA_UPLOAD_MAX_SIDE", 6000)
MIN_SIDE = 16
MAIN_WIDTH = 1600
VARIANT_WIDTHS = (480, 768, 1200)
WEBP_QUALITY = 85


class ImageRejected(Exception):
    """Erro de validação com mensagem em português para o usuário."""


Image.MAX_IMAGE_PIXELS = MAX_SIDE * MAX_SIDE  # proteção contra "bombas de descompressão"


def _encode(img, width):
    if img.width > width:
        img = img.resize((width, max(1, round(img.height * width / img.width))), Image.LANCZOS)
    buffer = io.BytesIO()
    img.save(buffer, "WEBP", quality=WEBP_QUALITY, method=6)
    data = buffer.getvalue()
    check = Image.open(io.BytesIO(data))  # valida a conversão antes de gravar qualquer coisa
    check.verify()
    if abs(check.width / check.height - img.width / img.height) > 0.01:
        raise ImageRejected("Falha na conversão da imagem. Tente outro arquivo.")
    return data, img.width, img.height


def process(raw):
    """Devolve (digest, [(largura, altura, bytes)...]). Nada é gravado aqui."""
    if len(raw) > MAX_BYTES:
        raise ImageRejected(f"A imagem excede o limite de {MAX_BYTES // (1024 * 1024)} MB.")
    digest = hashlib.sha256(raw).hexdigest()
    try:
        Image.open(io.BytesIO(raw)).verify()
        img = Image.open(io.BytesIO(raw))
        fmt = img.format
        img.load()
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError, ValueError):
        raise ImageRejected("Arquivo de imagem inválido ou corrompido.")
    if fmt not in ALLOWED_FORMATS:
        raise ImageRejected("Formato não permitido. Envie JPEG, PNG ou WebP.")
    if getattr(img, "n_frames", 1) > 1 or getattr(img, "is_animated", False):
        raise ImageRejected("Imagens animadas não são aceitas.")
    if min(img.size) < MIN_SIDE or max(img.size) > MAX_SIDE:
        raise ImageRejected(f"As dimensões devem estar entre {MIN_SIDE} e {MAX_SIDE} pixels.")
    img = ImageOps.exif_transpose(img)  # respeita a orientação; ao regravar, EXIF/GPS são descartados
    has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
    img = img.convert("RGBA" if has_alpha else "RGB")
    main = min(img.width, MAIN_WIDTH)
    widths = sorted({main, *[w for w in VARIANT_WIDTHS if w < main]}, reverse=True)
    outputs = []
    for width in widths:
        data, out_w, out_h = _encode(img, width)
        outputs.append((out_w, out_h, data))
    return digest, outputs


def usage(asset):
    """Onde a imagem está em uso (capas e dentro de textos)."""
    return {
        "article_covers": Article.objects.filter(cover_asset=asset).count(),
        "theme_covers": Theme.objects.filter(cover_asset=asset).count(),
        "article_content": Article.objects.filter(content__contains=f'data-asset-id="{asset.pk}"').count(),
        "book_covers": Book.objects.filter(cover_asset=asset).count(),
        "person_portraits": Person.objects.filter(cover_asset=asset).count(),
        "period_images": HistoricalPeriod.objects.filter(cover_asset=asset).count(),
        "person_content": Person.objects.filter(_html_contains(Person.HTML_FIELDS, f'data-asset-id="{asset.pk}"')).count(),
        "ad_creatives": AdCreative.objects.filter(Q(image_desktop=asset) | Q(image_tablet=asset) | Q(image_mobile=asset)).count(),
    }


def _html_contains(fields, marker):
    query = Q()
    for name in fields:
        query |= Q(**{f"{name}__contains": marker})
    return query


def is_used(asset):
    return any(usage(asset).values())


@transaction.atomic
def create_asset(upload, user, alt="", caption="", credit="", source_url=""):
    digest, outputs = process(upload.read())
    existing = MediaAsset.objects.filter(sha256=digest).first()
    if existing:
        return existing, False
    folder = f"library/{timezone.now():%Y/%m}"
    stem = f"{digest[:12]}-{uuid.uuid4().hex[:6]}"
    saved, variants = [], {}
    try:
        main_w, main_h, main_data = outputs[0]
        for w, h, data in outputs:
            name = default_storage.save(f"{folder}/{stem}-{w}.webp", ContentFile(data))
            saved.append(name)
            variants[str(w)] = name
        asset = MediaAsset.objects.create(
            file=variants[str(main_w)], width=main_w, height=main_h, variants=variants, size_bytes=len(main_data), sha256=digest,
            original_name=os.path.basename(getattr(upload, "name", ""))[:200], alt_text=alt[:220], caption=caption[:300],
            credit=credit[:200], source_url=source_url, uploaded_by=user,
        )
    except Exception:
        for name in saved:
            default_storage.delete(name)
        raise
    return asset, True


def delete_files(asset):
    for name in set(list(asset.variants.values()) + [asset.file.name, getattr(asset, "poster", "")]):
        if name:
            default_storage.delete(name)
