"""Sanitização do conteúdo rico (lista de permissões) contra XSS.

Aplicada ao gravar pelo painel e também na leitura da API pública (protege o conteúdo legado sem alterá-lo no banco).
"""
import re
from urllib.parse import urlsplit

import nh3
from django.conf import settings

ALLOWED_TAGS = {
    "p", "br", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "sub", "sup", "mark", "code", "pre",
    "a", "ul", "ol", "li", "blockquote", "cite", "hr",
    "figure", "figcaption", "img", "span", "div", "iframe",
    "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
}
ALLOWED_ATTRIBUTES = {
    "a": {"href", "title", "target"},
    "img": {"src", "srcset", "sizes", "alt", "width", "height", "loading", "data-asset-id"},
    "iframe": {"src", "title", "allowfullscreen", "loading", "referrerpolicy"},
    "blockquote": {"data-ref"},  # "class" é controlado por ALLOWED_CLASSES (a biblioteca não permite declarar os dois)
    "th": {"colspan", "rowspan", "colwidth"}, "td": {"colspan", "rowspan", "colwidth"}, "col": {"span"},
    "ol": {"start"},
    # apresentação POR INSERÇÃO da imagem (a Biblioteca de mídia não muda)
    "figure": {"data-width", "data-align"},
    # citação acadêmica e nota de rodapé: só dados; a numeração e o link são gerados na leitura
    "span": {"data-ref-id", "data-mode", "data-page", "data-page-end", "data-locator"},
    "sup": {"data-note", "data-ref-id", "data-page", "data-page-end", "data-locator"},
}
ALLOWED_CLASSES = {
    "blockquote": {"quote-bible", "quote-history", "quote-long"},
    "div": {"callout", "callout-highlight", "callout-explain", "references", "video-embed"},
    "figure": {"figure"},
    "span": {"credit", "citation"},
    "sup": {"footnote"},
    "p": {"lead"},
    "ol": {"references-list"}, "ul": {"references-list"},
    "table": {"table"},
}
YOUTUBE_EMBED = re.compile(r"^https://www\.youtube(?:-nocookie)?\.com/embed/[A-Za-z0-9_-]{6,20}(?:\?[A-Za-z0-9_=&%.-]{0,120})?$")
EMPTY_IFRAME = re.compile(r"<iframe(?![^>]*\bsrc=)[^>]*>\s*</iframe>", re.I)


COLWIDTH = re.compile(r"\d{1,4}(,\d{1,4}){0,19}")


def _media_prefix():
    return settings.MEDIA_URL if settings.MEDIA_URL.startswith("/") else "/media/"


def _safe_media_src(value):
    """Imagens só da própria biblioteca (caminho relativo sob /media/), sem hosts externos."""
    value = value.strip()
    if not value.startswith(_media_prefix()) or "//" in value[1:] or ".." in value:
        return None
    parts = urlsplit(value)
    return value if not parts.scheme and not parts.netloc else None


def _attribute_filter(tag, attr, value):
    if tag == "img" and attr == "src":
        return _safe_media_src(value)
    if tag == "img" and attr == "srcset":
        ok = []
        for item in [i.strip() for i in value.split(",") if i.strip()]:
            pieces = item.split()
            if not pieces or _safe_media_src(pieces[0]) is None or (len(pieces) > 1 and not re.fullmatch(r"\d{2,5}w", pieces[1])):
                return None
            ok.append(item)
        return ", ".join(ok) or None
    if tag == "img" and attr in {"width", "height", "data-asset-id"}:
        return value if value.isdigit() else None
    if tag == "img" and attr == "loading":
        return "lazy"
    if tag == "iframe" and attr == "src":
        return value if YOUTUBE_EMBED.match(value.strip()) else None
    if tag == "iframe" and attr == "loading":
        return "lazy"
    if tag == "iframe" and attr == "referrerpolicy":
        return "strict-origin-when-cross-origin"
    if tag == "a" and attr == "target":
        return "_blank" if value == "_blank" else None
    if tag in {"th", "td"} and attr in {"colspan", "rowspan"}:
        return value if value.isdigit() and 0 < int(value) < 50 else None
    if tag == "col" and attr == "span":
        return value if value.isdigit() else None
    if tag == "blockquote" and attr == "data-ref":
        return value[:120]
    if tag in {"th", "td"} and attr == "colwidth":
        return value if COLWIDTH.fullmatch(value) else None
    if tag == "ol" and attr == "start":
        return value if value.isdigit() and 0 < int(value) < 10000 else None
    if tag == "figure" and attr == "data-width":
        return value if value.isdigit() and 20 <= int(value) <= 100 and int(value) % 5 == 0 else None
    if tag == "figure" and attr == "data-align":
        return value if value in {"left", "center", "right"} else None
    if attr == "data-ref-id":
        return value if value.isdigit() and len(value) < 10 else None
    if attr == "data-mode":
        return value if value in {"parenthetical", "narrative"} else None
    if attr in {"data-page", "data-page-end"}:
        return value[:20]
    if attr == "data-locator":
        return value[:80]
    if attr == "data-note":
        return value[:1000]
    return value


def sanitize_html(html):
    if not html:
        return ""
    cleaned = nh3.clean(
        html,
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRIBUTES,
        allowed_classes=ALLOWED_CLASSES,
        attribute_filter=_attribute_filter,
        url_schemes={"http", "https", "mailto"},
        link_rel="noopener noreferrer",
        strip_comments=True,
    )
    return EMPTY_IFRAME.sub("", cleaned)


def plain_text(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html or "")).strip()
