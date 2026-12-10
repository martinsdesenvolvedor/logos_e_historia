"""Referências efetivamente citadas no texto de um artigo.

O vínculo fica no próprio conteúdo (``data-ref-id`` na citação ou na nota de rodapé), sem tabela nova.
A apresentação segue a ABNT NBR 6023:2025 apenas com os campos cadastrados: nada é inventado.
"""
import re

from .models import AcademicReference, Article
from .reference_matching import normalized_key

CITED_ID = re.compile(r'<(?:span|sup)\b[^>]*?\bdata-ref-id="(\d{1,9})"')
MONTHS = ("jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez.")
MAX_CITED = 300


def cited_ids(html):
    """Ids citados, sem repetição, na ordem em que aparecem no texto."""
    return list(dict.fromkeys(int(value) for value in CITED_ID.findall(html or "")))[:MAX_CITED]


def articles_citing(reference_id):
    return Article.objects.filter(content__contains=f'data-ref-id="{int(reference_id)}"')


def _clean(value):
    return (value or "").strip().rstrip(".,;:").strip()


def _sentence(*parts):
    return " ".join(f"{part}." if not part.endswith((".", "?", "!")) else part for part in parts if part)


def abnt_reference(ref):
    """Divide a referência em (antes, destaque, depois): o destaque tipográfico muda conforme o tipo de obra."""
    authors, title, container = _clean(ref.authors), _clean(ref.title), _clean(ref.container_title)
    main, _, subtitle = title.partition(":")
    subtitle = f": {subtitle.strip()}" if subtitle.strip() else ""
    imprint = ", ".join(p for p in [": ".join(x for x in [_clean(ref.place), _clean(ref.publisher)] if x), _clean(ref.year)] if p)
    volume = f"v. {_clean(ref.volume)}" if ref.volume else ""
    pages = f"p. {_clean(ref.pages)}" if ref.pages else ""
    edition = (ref.edition or "").strip()
    before = _sentence(authors)

    if ref.kind == "article" and container:
        before = _sentence(authors, title)
        highlight = container
        tail = ", ".join(p for p in [_clean(ref.place), volume, pages, _clean(ref.year)] if p)
        after = f", {tail}." if tail else "."
    elif container:  # capítulo ou parte de obra maior
        before = f"{_sentence(authors, title)} In:"
        highlight = container
        after = "." + "".join(f" {part}" for part in [_sentence(edition, imprint, volume, pages)] if part)
    else:
        highlight = main.strip()
        rest = _sentence(edition, imprint, volume, pages)
        after = f"{subtitle}." + (f" {rest}" if rest else "")

    link = ""
    if ref.doi:
        link = ref.doi if ref.doi.startswith("http") else f"https://doi.org/{ref.doi}"
        after += f" DOI: {link}."
    if ref.url:
        after += " Disponível em:"
        link = ref.url
    accessed = ""
    if ref.url and ref.accessed_on:
        accessed = f"Acesso em: {ref.accessed_on.day} {MONTHS[ref.accessed_on.month - 1]} {ref.accessed_on.year}."
    return {"before": before, "highlight": highlight, "after": after, "url": ref.url or "", "accessed": accessed}


def cited_references(html):
    ids = cited_ids(html)
    if not ids:
        return []
    found = sorted(AcademicReference.objects.filter(pk__in=ids), key=lambda r: ((r.authors or r.title).casefold(), r.year, r.title.casefold(), r.pk))
    # Registros distintos com exatamente os mesmos dados bibliográficos (cadastro em duplicidade) aparecem uma só vez na lista;
    # "ids" guarda todos os registros representados, para as chamadas do texto apontarem para a entrada única. Edições, traduções
    # e volumes diferentes têm dados diferentes e continuam separados. Nada é alterado no cadastro.
    groups = {}
    for ref in found:
        groups.setdefault(normalized_key(ref), []).append(ref)
    # "notes" é anotação interna da redação e nunca sai por aqui
    return [{"id": refs[0].pk, "ids": [r.pk for r in refs], "authors": refs[0].authors, "title": refs[0].title, "year": refs[0].year, **abnt_reference(refs[0])}
            for refs in groups.values()]
