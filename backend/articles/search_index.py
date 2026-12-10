"""Pesquisa integrada (Etapa F) · construção e sincronização do índice derivado (SearchDocument).

O índice NUNCA é editado à mão: cada linha é calculada a partir do registro original e removida quando ele deixa de ser
público. Regras de publicidade (as mesmas das páginas públicas):
- artigos, personagens, eventos, termos e documentos: somente publicados;
- categorias e temas: somente com ao menos um artigo publicado;
- marcos da linha do tempo: marco autorizado (migration 0014) + registro original publicado + data conhecida;
- livros: somente ativos; referências acadêmicas: somente quando usadas em conteúdo publicado (a URL leva a esse conteúdo);
- documentos: textos (original, transcrição, tradução) e imagem só entram com direitos verificados (mesmos métodos do modelo).
Relacionamentos (nível 3): somente associações explícitas já cadastradas, um único salto, entre registros públicos.
"""
import hashlib
import json
import re
import unicodedata
from collections import Counter
from urllib.parse import quote

from django.db.models import Count, Q
from django.utils import timezone
from django.utils.html import strip_tags

from . import models as m
from .historical import date_payload

K = m.SearchKind
PUBLISHED = "published"
MAX_CONTENT = 60_000


# ---------------------------------------------------------------- normalização (mesmo comprimento do texto original)
def _fold_char(ch):
    base = "".join(c for c in unicodedata.normalize("NFKD", ch.lower()) if not unicodedata.combining(c))
    base = base[:1] or " "
    return base if base.isalnum() else " "


def norm(text):
    """Minúsculas, sem acentos e sem pontuação, preservando o comprimento (os trechos são recortados do original)."""
    return "".join(_fold_char(ch) for ch in str(text or ""))


def key(text):
    """Forma indexada: “ palavra palavra …” (espaço inicial = início de palavra; buscas com LIKE ' termo' usam o
    índice de trigramas, sem expressões regulares)."""
    return " " + " ".join(norm(text).split()) + " "


SIGNIFICANT_MIN = 3  # ocorrências a partir das quais a palavra é “significativa” no texto integral (acima disso não pesa mais)


def vocabulary(text):
    """Vocabulário distinto do texto integral (“ palavra palavra … ”) seguido das palavras significativas marcadas com “+”
    (“ +salvacao ”). A pesquisa distingue assim a menção isolada da correspondência significativa sem varrer o texto
    inteiro, e a repetição excessiva não pesa além do limiar. Campo derivado: sem alteração de esquema."""
    words = norm(text).split()
    counts = Counter(words)
    vocab = list(dict.fromkeys(words))
    return " " + " ".join([*vocab, *(f"+{w}" for w in vocab if counts[w] >= SIGNIFICANT_MIN)]) + " "


def plain(html):
    text = strip_tags(str(html or "")).replace("&nbsp;", " ")
    for entity, char in (("&amp;", "&"), ("&quot;", '"'), ("&#x27;", "'"), ("&#39;", "'"), ("&lt;", "<"), ("&gt;", ">")):
        text = text.replace(entity, char)
    return re.sub(r"\s+", " ", text).strip()


def lines(text):
    return [line.strip() for line in str(text or "").splitlines() if line.strip()]


def ids(values):
    values = sorted({int(v) for v in values if v})
    return f"|{'|'.join(map(str, values))}|" if values else ""


def thumb(asset, alt=""):
    if not asset:
        return None
    from .admin_api.serializers import media_url
    name = (asset.variants or {}).get("480") or asset.file.name
    return {"url": media_url(name), "alt": alt or asset.alt_text or ""}


def cover_thumb(obj, alt=""):
    if getattr(obj, "cover_asset_id", None):
        return thumb(obj.cover_asset, alt or getattr(obj, "cover_alt", ""))
    cover = getattr(obj, "cover", None)
    return {"url": cover.url, "alt": alt or getattr(obj, "cover_alt", "")} if cover else None


# ---------------------------------------------------------------- publicidade por tipo
def public_qs(kind):
    if kind == K.ARTICLE:
        return m.Article.objects.filter(status=PUBLISHED)
    if kind == K.CATEGORY:
        return m.Category.objects.annotate(n=Count("themes__articles", filter=Q(themes__articles__status=PUBLISHED))).filter(n__gt=0)
    if kind == K.THEME:
        return m.Theme.objects.annotate(n=Count("articles", filter=Q(articles__status=PUBLISHED))).filter(n__gt=0)
    if kind == K.BOOK:
        return m.Book.objects.filter(active=True)
    if kind == K.TIMELINE:
        return m.TimelineEntry.objects.filter(status=PUBLISHED).filter(
            Q(kind="event", event__status=PUBLISHED) & (Q(event__start_sort__isnull=False) | Q(event__end_sort__isnull=False))
            | Q(kind="birth", person__status=PUBLISHED, person__birth_sort__isnull=False)
            | Q(kind="death", person__status=PUBLISHED, person__death_sort__isnull=False)
            | Q(kind="life", person__status=PUBLISHED) & (Q(person__birth_sort__isnull=False) | Q(person__death_sort__isnull=False)))
    if kind == K.REFERENCE:
        used = (Q(person_links__person__status=PUBLISHED) | Q(event_links__event__status=PUBLISHED) | Q(glossary_links__term__status=PUBLISHED)
                | Q(document_links__document__status=PUBLISHED) | Q(transcribed_documents__status=PUBLISHED) | Q(translated_documents__status=PUBLISHED))
        return m.AcademicReference.objects.filter(pk__in=m.AcademicReference.objects.filter(used).values("pk"))
    return MODELS[kind].objects.filter(status=PUBLISHED)


MODELS = {K.ARTICLE: m.Article, K.CATEGORY: m.Category, K.THEME: m.Theme, K.PERSON: m.Person, K.EVENT: m.Event, K.TIMELINE: m.TimelineEntry,
          K.TERM: m.GlossaryTerm, K.DOCUMENT: m.HistoricalDocument, K.BOOK: m.Book, K.REFERENCE: m.AcademicReference}
KIND_OF = {model: kind for kind, model in MODELS.items()}


# ---------------------------------------------------------------- associações explícitas (arestas), usadas nos dois sentidos
EDGES = [
    (m.PersonArticle, "person_id", K.PERSON, "article_id", K.ARTICLE), (m.EventArticle, "event_id", K.EVENT, "article_id", K.ARTICLE),
    (m.GlossaryArticle, "term_id", K.TERM, "article_id", K.ARTICLE), (m.DocumentArticle, "document_id", K.DOCUMENT, "article_id", K.ARTICLE),
    (m.Article, "id", K.ARTICLE, "theme_id", K.THEME), (m.Theme, "id", K.THEME, "category_id", K.CATEGORY),
    (m.PersonTheme, "person_id", K.PERSON, "theme_id", K.THEME), (m.EventTheme, "event_id", K.EVENT, "theme_id", K.THEME),
    (m.GlossaryTheme, "term_id", K.TERM, "theme_id", K.THEME), (m.DocumentTheme, "document_id", K.DOCUMENT, "theme_id", K.THEME),
    (m.PersonRelation, "person_id", K.PERSON, "related_id", K.PERSON), (m.EventRelation, "event_id", K.EVENT, "related_id", K.EVENT),
    (m.GlossaryRelation, "term_id", K.TERM, "related_id", K.TERM), (m.DocumentRelation, "document_id", K.DOCUMENT, "related_id", K.DOCUMENT),
    (m.PersonBook, "person_id", K.PERSON, "book_id", K.BOOK), (m.EventBook, "event_id", K.EVENT, "book_id", K.BOOK),
    (m.GlossaryBook, "term_id", K.TERM, "book_id", K.BOOK), (m.DocumentBook, "document_id", K.DOCUMENT, "book_id", K.BOOK),
    (m.ArticleBook, "article_id", K.ARTICLE, "book_id", K.BOOK),
    (m.PersonReference, "person_id", K.PERSON, "reference_id", K.REFERENCE), (m.EventReference, "event_id", K.EVENT, "reference_id", K.REFERENCE),
    (m.GlossaryReference, "term_id", K.TERM, "reference_id", K.REFERENCE), (m.DocumentReference, "document_id", K.DOCUMENT, "reference_id", K.REFERENCE),
    (m.HistoricalDocument, "id", K.DOCUMENT, "transcription_reference_id", K.REFERENCE),
    (m.HistoricalDocument, "id", K.DOCUMENT, "translation_reference_id", K.REFERENCE),
    (m.EventPerson, "event_id", K.EVENT, "person_id", K.PERSON), (m.GlossaryPerson, "term_id", K.TERM, "person_id", K.PERSON),
    (m.GlossaryEvent, "term_id", K.TERM, "event_id", K.EVENT), (m.DocumentPerson, "document_id", K.DOCUMENT, "person_id", K.PERSON),
    (m.DocumentEvent, "document_id", K.DOCUMENT, "event_id", K.EVENT), (m.DocumentGlossary, "document_id", K.DOCUMENT, "term_id", K.TERM),
    (m.HistoricalDocument, "id", K.DOCUMENT, "author_person_id", K.PERSON), (m.HistoricalDocument, "id", K.DOCUMENT, "origin_event_id", K.EVENT),
    (m.TimelineEntry, "id", K.TIMELINE, "event_id", K.EVENT), (m.TimelineEntry, "id", K.TIMELINE, "person_id", K.PERSON),
]
# quais associações descrevem cada tipo na pesquisa por relacionamento (evita expansão indiscriminada)
RELATED_KINDS = {
    K.ARTICLE: {K.PERSON, K.EVENT, K.TERM, K.DOCUMENT, K.THEME, K.CATEGORY},
    K.CATEGORY: {K.THEME},
    K.THEME: {K.CATEGORY, K.PERSON, K.EVENT, K.TERM, K.DOCUMENT},
    K.PERSON: {K.PERSON, K.EVENT, K.TERM, K.DOCUMENT, K.THEME},
    K.EVENT: {K.PERSON, K.EVENT, K.TERM, K.DOCUMENT, K.THEME},
    K.TIMELINE: {K.PERSON, K.EVENT},
    K.TERM: {K.PERSON, K.EVENT, K.TERM, K.DOCUMENT, K.THEME},
    K.DOCUMENT: {K.PERSON, K.EVENT, K.TERM, K.DOCUMENT, K.THEME},
    K.BOOK: {K.PERSON, K.EVENT, K.TERM, K.DOCUMENT, K.ARTICLE},
    K.REFERENCE: {K.PERSON, K.EVENT, K.TERM, K.DOCUMENT},
}
EDGE_MODELS = {edge[0] for edge in EDGES if edge[1] != "id"}


def neighbor_ids(kind, pk, wanted=None):
    """{tipo: {ids}} dos registros explicitamente associados (um salto, nos dois sentidos)."""
    out = {}
    for model, a_field, a_kind, b_field, b_kind in EDGES:
        for mine, mine_kind, other, other_kind in ((a_field, a_kind, b_field, b_kind), (b_field, b_kind, a_field, a_kind)):
            if mine_kind != kind or (wanted and other_kind not in wanted):
                continue
            found = model.objects.filter(**{mine: pk}).exclude(**{f"{other}__isnull": True}).values_list(other, flat=True)
            out.setdefault(other_kind, set()).update(found)
    return out


def title_of(kind, obj):
    return {K.PERSON: lambda o: o.name, K.TERM: lambda o: o.term, K.CATEGORY: lambda o: o.name, K.THEME: lambda o: o.name}.get(kind, lambda o: o.title)(obj) if kind != K.TIMELINE else obj.display_title


def public_related(kind, pk):
    """Rótulos dos registros PÚBLICOS associados ao item (nível 3 da pesquisa), em ordem estável."""
    labels = []
    for other_kind, other_ids in sorted(neighbor_ids(kind, pk, RELATED_KINDS[kind]).items()):
        if not other_ids:
            continue
        for obj in public_qs(other_kind).filter(pk__in=other_ids).order_by("pk"):
            labels.append({"kind": other_kind, "id": obj.pk, "title": title_of(other_kind, obj)})
    return labels


# ---------------------------------------------------------------- dados de cada tipo
def dates(obj, start, end):
    a, b = date_payload(obj, start), date_payload(obj, end)
    label = " – ".join(dict.fromkeys(x["label"] for x in (a, b) if x))
    years = [x["year"] for x in (a, b) if x and x.get("year")]
    sort = getattr(obj, f"{start}_sort", None)
    if sort is None:
        sort = getattr(obj, f"{end}_sort", None)
    return {"start_year": years[0] if years else None, "end_year": years[-1] if years else None, "date_label": label, "chrono_key": sort}


def _article(a):
    theme = a.theme
    return dict(title=a.title, subtitle=f"{theme.name} · {theme.category.name}", names=[a.subtitle], summary=a.excerpt,
                content=" ".join([plain(a.content), a.tags.replace(",", " ")]), author=a.author, url=f"/artigos/{a.slug}", image=cover_thumb(a, a.title),
                category_ids=[theme.category_id], theme_ids=[a.theme_id], published_at=a.published_at)


def _category(c):
    themes = list(c.themes.annotate(n=Count("articles", filter=Q(articles__status=PUBLISHED))).filter(n__gt=0).values_list("id", flat=True))
    return dict(title=c.name, subtitle="Categoria da biblioteca", summary=c.description, url=f"/artigos?categoria={c.slug}", category_ids=[c.pk], theme_ids=themes)


def _theme(t):
    return dict(title=t.name, subtitle=f"Tema · {t.category.name}", summary=t.description, url=f"/artigos?tema={t.slug}", image=cover_thumb(t, t.name),
                category_ids=[t.category_id], theme_ids=[t.pk])


def _classification(obj, kind):
    themes = neighbor_ids(kind, obj.pk, {K.THEME}).get(K.THEME, set())
    cats = set(m.Theme.objects.filter(pk__in=themes).values_list("category_id", flat=True)) if themes else set()
    return dict(period_id=obj.period_id, area_ids=[a.pk for a in obj.areas.all()], theme_ids=themes, category_ids=cats)


def _person(p):
    content = " ".join([*(plain(getattr(p, f)) for f in m.Person.HTML_FIELDS), p.birth_place, p.death_place, p.geographic_context])
    return dict(title=p.name, subtitle=" · ".join(filter(None, ["Personagem histórico", p.period.name if p.period_id else ""])), names=lines(p.alternative_names),
                summary=p.summary, content=content, url=f"/personagens/{p.slug}", image=thumb(p.cover_asset, p.cover_alt or p.name),
                published_at=p.published_at, **dates(p, "birth", "death"), **_classification(p, K.PERSON))


def _event(e):
    content = " ".join([*(plain(getattr(e, f)) for f in m.Event.HTML_FIELDS), e.location, e.geographic_context])
    return dict(title=e.title, subtitle=" · ".join(filter(None, ["Evento histórico", e.get_kind_display(), e.period.name if e.period_id else ""])),
                summary=e.summary, content=content, url=f"/eventos/{e.slug}", image=thumb(e.cover_asset, e.cover_alt or e.title),
                published_at=e.published_at, **dates(e, "start", "end"), **_classification(e, K.EVENT))


def _timeline(t):
    src = t.source
    kind_label = t.get_kind_display()
    if t.kind == "event":
        when, focus = dates(src, "start", "end"), f"evento-{src.slug}"
    elif t.kind == "life":
        when, focus = dates(src, "birth", "death"), f"personagem-{src.slug}"
    else:
        when, focus = dates(src, t.kind, t.kind), f"personagem-{src.slug}"
    return dict(title=t.display_title, subtitle=f"Marco da linha do tempo · {kind_label}" + (f" · {when['date_label']}" if when["date_label"] else ""),
                summary=src.summary, url=f"/linha-do-tempo?foco={focus}", image=thumb(src.cover_asset, src.cover_alt or t.display_title),
                published_at=t.published_at, period_id=src.period_id, area_ids=[a.pk for a in src.areas.all()], **when)


def _term(g):
    return dict(title=g.term, subtitle=" · ".join(filter(None, ["Glossário", g.period.name if g.period_id else ""])), names=lines(g.alternative_names),
                synonyms=lines(g.synonyms), summary=g.summary, content=" ".join(plain(getattr(g, f)) for f in m.GlossaryTerm.HTML_FIELDS),
                url=f"/glossario/{g.slug}", image=thumb(g.cover_asset, g.cover_alt or g.term), published_at=g.published_at, **_classification(g, K.TERM))


def _document(d):
    from .documents import author_label, availability, document_image
    texts = [plain(getattr(d, f)) for f in m.HistoricalDocument.EDITORIAL_FIELDS]
    texts += [plain(d.original_text) if d.public_original() else "", plain(d.transcription) if d.public_transcription() else "",
              plain(d.translation) if d.public_translation() else ""]
    texts += [d.place_of_origin, d.repository, d.collection, d.consulted_edition]
    image = document_image(d)
    author = author_label(d)
    return dict(title=d.title, subtitle=" · ".join(filter(None, ["Documento histórico", d.doc_type.name if d.doc_type_id else "", d.period.name if d.period_id else ""])),
                names=[d.original_title, *lines(d.alternative_titles), d.author_name, d.author_person.name if d.author_person_id else ""],
                summary=d.summary, content=" ".join(texts), author=author or "", language=d.original_language, doc_type_id=d.doc_type_id,
                availability=availability(d), url=f"/documentos/{d.slug}", image={"url": image["url"], "alt": image.get("alt", "")} if image else None,
                published_at=d.published_at, **dates(d, "start", "end"), **_classification(d, K.DOCUMENT))


def _book(b):
    return dict(title=b.title, subtitle="Bibliografia recomendada", names=[b.subtitle, b.author], summary=b.short_description,
                content=" ".join([plain(b.description), b.publisher, str(b.year or "")]), author=b.author,
                url=f"/bibliografia?q={quote(b.title)}", image=thumb(b.cover_asset, b.cover_alt or b.title))


def _reference(r, related):
    usage = [x for x in related if x["kind"] in (K.PERSON, K.EVENT, K.TERM, K.DOCUMENT)]
    first = None
    for kind in (K.DOCUMENT, K.PERSON, K.EVENT, K.TERM):  # destino: primeiro conteúdo público em que a fonte foi utilizada
        found = neighbor_ids(K.REFERENCE, r.pk, {kind}).get(kind)
        obj = public_qs(kind).filter(pk__in=found).order_by("pk").first() if found else None
        if obj:
            first = BUILDERS[kind](obj)["url"]
            break
    return dict(title=r.title, subtitle=" · ".join(filter(None, ["Referência acadêmica", r.get_kind_display(), r.year])), names=[r.authors, r.container_title],
                summary="Utilizada em: " + "; ".join(x["title"] for x in usage[:4]) if usage else "",
                content=" ".join([r.publisher, r.place, r.edition, r.year]), author=r.authors, url=first or "")


BUILDERS = {K.ARTICLE: _article, K.CATEGORY: _category, K.THEME: _theme, K.PERSON: _person, K.EVENT: _event, K.TIMELINE: _timeline,
            K.TERM: _term, K.DOCUMENT: _document, K.BOOK: _book}
SELECT = {K.ARTICLE: ("theme__category", "cover_asset"), K.THEME: ("category", "cover_asset"), K.PERSON: ("period", "cover_asset"),
          K.EVENT: ("period", "cover_asset"), K.TERM: ("period", "cover_asset"), K.BOOK: ("cover_asset",),
          K.DOCUMENT: ("doc_type", "period", "cover_asset", "author_person"), K.TIMELINE: ("event__cover_asset", "person__cover_asset", "event__period", "person__period")}


def build(kind, obj):
    """Campos do índice para um registro público (ou None se não houver destino público)."""
    related = public_related(kind, obj.pk)
    data = _reference(obj, related) if kind == K.REFERENCE else BUILDERS[kind](obj)
    if not data.get("url"):
        return None
    names = [x for x in data.get("names", []) if x]
    synonyms = [x for x in data.get("synonyms", []) if x]
    content = re.sub(r"\s+", " ", data.get("content", "")).strip()[:MAX_CONTENT]
    summary = plain(data.get("summary", ""))[:1200]
    language = (data.get("language") or "").strip()
    row = {
        "title": data["title"][:300], "subtitle": data.get("subtitle", "")[:300], "summary": summary, "content": content, "url": data["url"][:500],
        "image": data.get("image"), "title_norm": key(data["title"])[:300], "names_norm": key(" | ".join(names)), "synonyms_norm": key(" | ".join(synonyms)),
        "summary_norm": key(summary), "body_norm": key(content), "words_norm": vocabulary(content), "related_norm": key(" | ".join(x["title"] for x in related)), "related": related,
        "author": (data.get("author") or "")[:300], "author_norm": key(data.get("author") or "")[:300], "language": language[:60], "language_key": norm(language).strip()[:60],
        "period_id": data.get("period_id"), "area_ids": ids(data.get("area_ids", [])), "category_ids": ids(data.get("category_ids", [])),
        "theme_ids": ids(data.get("theme_ids", [])), "doc_type_id": data.get("doc_type_id"), "availability": ids_text(data.get("availability", [])),
        "start_year": data.get("start_year"), "end_year": data.get("end_year"), "date_label": (data.get("date_label") or "")[:160],
        "chrono_key": data.get("chrono_key"), "published_at": data.get("published_at"), "sort_title": " ".join(norm(data["title"]).split())[:300],
    }
    row["digest"] = hashlib.sha1(json.dumps(row, sort_keys=True, default=str).encode()).hexdigest()
    return row


def ids_text(values):
    return f"|{'|'.join(values)}|" if values else ""


def load(kind, pks):
    qs = public_qs(kind).filter(pk__in=pks)
    if SELECT.get(kind):
        qs = qs.select_related(*SELECT[kind])
    if kind in (K.PERSON, K.EVENT, K.TERM, K.DOCUMENT):
        qs = qs.prefetch_related("areas")
    if kind == K.TIMELINE:
        qs = qs.prefetch_related("event__areas", "person__areas")
    return qs


# ---------------------------------------------------------------- sincronização
def reindex(kind, pk):
    """Recalcula UMA linha do índice a partir do registro original; remove-a se ele não for (mais) público."""
    obj = load(kind, [pk]).first()
    row = build(kind, obj) if obj else None
    if row is None:
        return m.SearchDocument.objects.filter(kind=kind, object_id=pk).delete()[0] and "removed"
    current = m.SearchDocument.objects.filter(kind=kind, object_id=pk).only("digest").first()
    if current and current.digest == row["digest"]:
        return None
    m.SearchDocument.objects.update_or_create(kind=kind, object_id=pk, defaults=row)
    return "updated" if current else "created"


def refresh(kind, pk, deleted=False):
    """Registro alterado ou excluído: atualiza o próprio registro e os associados cujo índice depende dele."""
    if deleted:
        m.SearchDocument.objects.filter(kind=kind, object_id=pk).delete()
    else:
        reindex(kind, pk)
    touched = neighbor_ids(kind, pk)
    if kind == K.ARTICLE:  # visibilidade de temas e categorias depende dos artigos publicados
        theme = m.Article.objects.filter(pk=pk).values_list("theme_id", "theme__category_id").first()
        if theme:
            touched.setdefault(K.THEME, set()).add(theme[0])
            touched.setdefault(K.CATEGORY, set()).add(theme[1])
    for other_kind, other_ids in touched.items():
        for other in other_ids:
            reindex(other_kind, other)


def refresh_edge(instance, deleted=False):
    """Associação criada/alterada/removida: atualiza as duas pontas."""
    for model, a_field, a_kind, b_field, b_kind in EDGES:
        if isinstance(instance, model) and a_field != "id":
            for field, kind in ((a_field, a_kind), (b_field, b_kind)):
                pk = getattr(instance, field, None)
                if pk:
                    refresh(kind, pk)


def rebuild(user=None, check_only=False):
    """Reconstrução idempotente (ou só verificação): compara o índice com os registros públicos e corrige/relata."""
    run = m.SearchIndexRun.objects.create(mode="check" if check_only else "rebuild", user=user)
    problems, created, updated, removed, total = [], 0, 0, 0, 0
    for kind in K.values:
        public_ids = set(public_qs(kind).values_list("pk", flat=True))
        indexed = dict(m.SearchDocument.objects.filter(kind=kind).values_list("object_id", "digest"))
        for obj in load(kind, public_ids).iterator(chunk_size=200):
            row = build(kind, obj)
            if row is None:
                continue
            total += 1
            if obj.pk not in indexed:
                problems.append({"kind": kind, "id": obj.pk, "problem": "ausente do índice"})
                if not check_only:
                    m.SearchDocument.objects.update_or_create(kind=kind, object_id=obj.pk, defaults=row)
                    created += 1
            elif indexed[obj.pk] != row["digest"]:
                problems.append({"kind": kind, "id": obj.pk, "problem": "desatualizado"})
                if not check_only:
                    m.SearchDocument.objects.filter(kind=kind, object_id=obj.pk).update(**row, indexed_at=timezone.now())
                    updated += 1
            public_ids.discard(obj.pk)
            indexed.pop(obj.pk, None)
        for stale in indexed:  # no índice, mas não público (ou sem destino público)
            problems.append({"kind": kind, "id": stale, "problem": "não é mais público"})
            if not check_only:
                removed += m.SearchDocument.objects.filter(kind=kind, object_id=stale).delete()[0]
    run.total, run.created, run.updated, run.removed, run.problems, run.finished_at = total, created, updated, removed, problems[:500], timezone.now()
    run.save()
    return run
