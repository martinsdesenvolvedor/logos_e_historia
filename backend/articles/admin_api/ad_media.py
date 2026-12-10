"""Envio seguro de peças publicitárias fornecidas pelo anunciante: imagens estáticas (JPEG, PNG, WebP) e animadas (GIF, WebP animado).

- O tipo real vem do conteúdo (Pillow), nunca da extensão ou do MIME informado. HTML, SVG, scripts e qualquer outro formato são recusados.
- Peças animadas preservam a animação ORIGINAL (o arquivo validado é guardado como veio) e ganham um quadro estático (poster) para
  usuários que preferem movimento reduzido e para o botão de pausa. Nada é convertido em silêncio.
- Limites: tamanho do arquivo, lado máximo, quantidade de quadros, duração do ciclo, orçamento total de pixels decodificados
  (proteção contra "bombas de descompressão") e heurística de flashes rápidos (mais de 3 por segundo).
"""
import hashlib
import io
import os
import re
import uuid

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageSequence, UnidentifiedImageError

from ..models import MediaAsset
from .images import ImageRejected, create_asset

MAX_BYTES = 3 * 1024 * 1024  # peças animadas: até 3 MB (as estáticas seguem o limite da biblioteca)
MAX_SIDE, MIN_SIDE = 1600, 16
MAX_FRAMES = 150
MAX_CYCLE_MS = 30_000
MAX_DECODED_PIXELS = 90_000_000  # quadros × largura × altura
FLASH_DELTA = 25  # variação de luminância (0-255) que conta como mudança relevante
MAX_FLASH_CHANGES_PER_SECOND = 6  # 3 flashes = 6 mudanças opostas (limite das diretrizes WCAG 2.3.1)
KINDS = {"GIF": "gif", "WEBP": "webp"}


def _frame_ms(img):
    value = int(img.info.get("duration") or 0)
    return value if value >= 20 else 100  # os navegadores tratam 0-10 ms como 100 ms


def _flash_problem(samples):
    """samples: [(instante_ms, luminância média)]. Retorna True se houver mais de 3 flashes em qualquer janela de 1 s."""
    changes = []
    for (_, previous), (time, current) in zip(samples, samples[1:]):
        if abs(current - previous) >= FLASH_DELTA:
            changes.append(time)
    start = 0
    for end, time in enumerate(changes):
        while time - changes[start] >= 1000:
            start += 1
        if end - start + 1 > MAX_FLASH_CHANGES_PER_SECOND:
            return True
    return False


def inspect(raw):
    """Valida a peça e devolve um dicionário com os metadados. Levanta ImageRejected com mensagem em português."""
    if len(raw) > MAX_BYTES:
        raise ImageRejected(f"A peça animada excede o limite de {MAX_BYTES // (1024 * 1024)} MB.")
    try:
        probe = Image.open(io.BytesIO(raw))
        fmt, size = probe.format, probe.size
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError, ValueError):
        raise ImageRejected("Arquivo inválido ou corrompido. Envie JPG, PNG, WebP ou GIF.")
    if fmt not in KINDS:
        raise ImageRejected("Formato não permitido. Envie JPG, PNG, WebP (estático ou animado) ou GIF.")
    width, height = size
    if min(size) < MIN_SIDE or max(size) > MAX_SIDE:
        raise ImageRejected(f"As dimensões devem estar entre {MIN_SIDE} e {MAX_SIDE} pixels.")
    frames = int(getattr(probe, "n_frames", 1) or 1)
    if frames > MAX_FRAMES:
        raise ImageRejected(f"A animação tem {frames} quadros; o limite é {MAX_FRAMES}.")
    if frames * width * height > MAX_DECODED_PIXELS:
        raise ImageRejected("A animação é grande demais para ser processada com segurança (reduza as dimensões ou a quantidade de quadros).")
    samples, elapsed, poster, durations = [], 0, None, []
    try:
        probe = Image.open(io.BytesIO(raw))
        for index, frame in enumerate(ImageSequence.Iterator(probe)):
            ms = _frame_ms(frame)
            durations.append(ms)
            gray = frame.convert("L").resize((16, 16))
            samples.append((elapsed, sum(gray.getdata()) / 256))
            if index == 0:
                poster = frame.convert("RGBA")
            elapsed += ms
    except (OSError, SyntaxError, ValueError, EOFError, Image.DecompressionBombError):
        raise ImageRejected("A animação está corrompida ou malformada.")
    if len(samples) != frames:
        frames = len(samples)
    if elapsed > MAX_CYCLE_MS:
        raise ImageRejected(f"Um ciclo da animação dura {elapsed / 1000:.0f} s; o limite é {MAX_CYCLE_MS // 1000} s.")
    if frames > 1 and _flash_problem(samples):
        raise ImageRejected("A animação parece ter mais de 3 flashes por segundo (risco à acessibilidade). Peça ao anunciante uma versão mais suave.")
    return {"format": fmt, "ext": KINDS[fmt], "width": width, "height": height, "frames": frames, "duration_ms": elapsed, "poster": poster,
            "animated": frames > 1, "loop": probe.info.get("loop")}


def _poster_bytes(image):
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=88, method=6)
    Image.open(io.BytesIO(buffer.getvalue())).verify()
    return buffer.getvalue()


def _safe_name(name):
    base = os.path.basename(name or "")
    return re.sub(r"[^\w.\- ]", "", base, flags=re.UNICODE)[:120]


def _sniff(raw):
    """(formato real, quantidade de quadros) sem decodificar a animação; (None, 0) se não for imagem."""
    try:
        probe = Image.open(io.BytesIO(raw))
        return probe.format, int(getattr(probe, "n_frames", 1) or 1)
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError, ValueError):
        return None, 0


@transaction.atomic
def create_creative_asset(upload, user, alt=""):
    """Cria (ou reaproveita) o arquivo da peça. Retorna (asset, criado, aviso|None).

    JPEG/PNG/WebP estáticos passam pelo processamento normal da biblioteca (WebP, sem metadados). GIF e WebP animados mantêm o arquivo
    original (validado quadro a quadro). GIF de um quadro vira imagem estática.
    """
    raw = upload.read()
    name = _safe_name(getattr(upload, "name", ""))
    fmt, frames = _sniff(raw)
    if fmt is None or fmt not in ("JPEG", "PNG", "WEBP", "GIF"):
        raise ImageRejected("Formato não permitido. Envie JPG, PNG, WebP (estático ou animado) ou GIF.")
    if fmt in ("JPEG", "PNG") or (fmt == "WEBP" and frames == 1):
        asset, created = create_asset(ContentFile(raw, name=name or "peca"), user, alt=alt)
        return asset, created, None
    info = inspect(raw)
    if not info["animated"]:  # GIF de um quadro: segue como imagem estática
        buffer = io.BytesIO()
        info["poster"].save(buffer, "PNG")
        asset, created = create_asset(ContentFile(buffer.getvalue(), name=(name or "peca") + ".png"), user, alt=alt)
        return asset, created, None
    digest = hashlib.sha256(raw).hexdigest()
    existing = MediaAsset.objects.filter(sha256=digest).first()
    if existing:
        return existing, False, None
    folder = f"library/ads/{timezone.now():%Y/%m}"
    stem = f"{digest[:12]}-{uuid.uuid4().hex[:6]}"
    saved = []
    try:
        stored = default_storage.save(f"{folder}/{stem}.{info['ext']}", ContentFile(raw))
        saved.append(stored)
        poster = default_storage.save(f"{folder}/{stem}-poster.webp", ContentFile(_poster_bytes(info["poster"])))
        saved.append(poster)
        asset = MediaAsset.objects.create(
            file=stored, width=info["width"], height=info["height"], variants={}, size_bytes=len(raw), sha256=digest,
            original_name=name, alt_text=alt[:220], uploaded_by=user, animated=True, poster=poster, frames=info["frames"], duration_ms=info["duration_ms"])
    except Exception:
        for path in saved:
            default_storage.delete(path)
        raise
    warning = None
    if info["duration_ms"] > 15_000 or info["loop"] == 0:
        warning = "A animação repete em ciclos. No site ela para sozinha após 20 s e o leitor pode pausá-la; revise antes de ativar a peça."
    return asset, True, warning


def delete_creative_files(asset):
    if asset.poster:
        default_storage.delete(asset.poster)
