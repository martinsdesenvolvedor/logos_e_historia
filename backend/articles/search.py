"""Pesquisa integrada (Etapa F) · API pública /api/search/ e /api/search/suggest/.

Pesquisa textual convencional (não é pesquisa semântica nem inteligência artificial):
- nível 1: título, nomes alternativos, títulos originais, sinônimos e autoria;
- nível 2: resumos e textos públicos integrais (inclusive transcrições/traduções AUTORIZADAS e acervos);
- nível 3: associações explícitas já cadastradas (um salto), identificadas como “por associação”.
Sem distinção de maiúsculas e acentos; cada palavra casa no início de palavra (“reforma” encontra “reformadores”).
Erros de digitação: somente quando a busca exata não encontra nada, por semelhança de trigramas (PostgreSQL/pg_trgm)
nos títulos e nomes, com limiar conservador; os resultados vêm marcados como aproximados.
Todo o conteúdo vem do índice derivado, que só contém registros públicos; antes de exibir, a situação pública de cada
resultado é conferida no registro original (prevalece sempre o original).
"""
import re
from collections import Counter
from datetime import date

from django.db import connection
from django.db.models import Case, Count, F, IntegerField, Q, Value, When
from django.db.models.functions import Greatest, StrIndex
from django.db.models.lookups import GreaterThan
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import search_index as idx
from .historical import roman
from .models import DocumentType, HistoricalPeriod, KnowledgeArea, Category, SearchDocument, Theme

K = idx.K
MAX_QUERY = 120
MAX_TOKENS = 8
PAGE_SIZE, MAX_PAGE_SIZE = 20, 50
FUZZY_MIN = 0.5
TABS = [("artigos", K.ARTICLE, "Artigos"), ("temas", K.THEME, "Temas"), ("categorias", K.CATEGORY, "Categorias"), ("personagens", K.PERSON, "Personagens"),
        ("eventos", K.EVENT, "Eventos"), ("linha-do-tempo", K.TIMELINE, "Linha do tempo"), ("documentos", K.DOCUMENT, "Documentos"),
        ("glossario", K.TERM, "Glossário"), ("livros", K.BOOK, "Livros"), ("referencias", K.REFERENCE, "Referências")]
KIND_BY_SLUG = {slug: kind for slug, kind, _ in TABS}
SLUG_BY_KIND = {kind: slug for slug, kind, _ in TABS}
KIND_LABEL = {kind: label for kind, label in K.choices}
DIRECT = ("title_norm", "names_norm", "synonyms_norm", "summary_norm", "words_norm")  # palavras: vocabulário do texto integral
# Níveis de relevância (auditados na Etapa F+): muito alta = título/nome exato ou assunto principal (tema/categoria);
# alta = título, nomes alternativos, subtítulo editorial, sinônimos; média-alta = resumo/definição breve, tema parcial;
# média = palavra significativa no texto (3+ ocorrências); baixa = menção isolada; complementar = relacionamentos.
WEIGHTS = {"title_norm": 60, "names_norm": 40, "synonyms_norm": 30, "summary_norm": 15, "words_norm": 3, "related_norm": 10}
SIGNIFICANT = 8  # palavra significativa no texto integral (a repetição além do limiar não soma mais nada)
SUBJECT_ALL, SUBJECT_EXACT, SUBJECT_TOKEN = 400, 600, 15
DIRECT_FLOOR = 100  # qualquer correspondência direta fica acima de qualquer resultado apenas por associação (complementar)
MAIN_FIELDS = ("title_norm", "names_norm", "synonyms_norm", "summary_norm")
EXACT_FIELDS = ("title_norm", "names_norm", "synonyms_norm", "summary_norm", "body_norm")
EXACT_WEIGHTS = {"title_norm": 300, "names_norm": 250, "synonyms_norm": 200, "summary_norm": 120, "body_norm": 60}
SCOPES = {"": "Todos os resultados", "principais": "Assuntos principais", "exata": "Expressão exata"}
SUBJECT_KINDS_EXCLUDED = (K.CATEGORY,)  # os temas de uma categoria não são o “assunto” dela
PHRASE_WEIGHTS = {"title_norm": 300, "names_norm": 250, "synonyms_norm": 200, "summary_norm": 120, "words_norm": 0, "body_norm": 60, "related_norm": 40}
ORDERS = {
    "recentes": [F("published_at").desc(nulls_last=True)], "antigos": [F("published_at").asc(nulls_last=True)],
    "az": ["sort_title"], "za": ["-sort_title"], "cronologica": [F("chrono_key").asc(nulls_last=True)],
}
# desempate entre resultados de mesma relevância: o registro original antes dos derivados (marcos, referências)
KIND_RANK = Case(*[When(kind=k, then=Value(i)) for i, k in enumerate([K.PERSON, K.EVENT, K.TERM, K.DOCUMENT, K.ARTICLE, K.THEME, K.CATEGORY, K.BOOK, K.TIMELINE, K.REFERENCE])],
                 default=Value(99), output_field=IntegerField())
AVAILABILITY = {"integral": "Documento integral", "externa": "Consulta no acervo original", "comentado": "Documento comentado"}


STOPWORDS = {"a", "o", "as", "os", "de", "da", "do", "das", "dos", "e", "em", "no", "na", "nos", "nas", "um", "uma", "por", "para", "com", "ao", "aos", "que", "se"}


def words_of(text):
    return list(dict.fromkeys(w for w in idx.norm(text).split() if len(w) >= 2 or w.isdigit()))


def tokens_of(text):
    """Palavras significativas (sem artigos e preposições, que casariam com quase tudo)."""
    words = words_of(text)
    return ([w for w in words if w not in STOPWORDS] or words)[:MAX_TOKENS]


def word(token):
    """Início de palavra; expressões (várias palavras) toleram pontuação/espaços entre elas no texto original."""
    return r"(^| )" + r" +".join(re.escape(w) for w in token.split())


def has(field, token):
    """Início de palavra: os campos indexados começam com espaço e têm espaços simples entre as palavras.
    `contains` vira LIKE com escape (nada do usuário é interpretado como expressão) e usa o índice GIN de trigramas."""
    return Q(**{f"{field}__contains": f" {token}"})


def at(field, text):
    """Presença (strpos/instr) para a pontuação: mais rápida que LIKE em textos longos; o filtro continua com LIKE."""
    return GreaterThan(StrIndex(field, Value(f" {text}")), 0)


def any_at(token, fields):
    q = Q()
    for field in fields:
        q |= Q(at(field, token))
    return q


def any_field(token, fields):
    q = Q()
    for field in fields:
        q |= has(field, token)
    return q


def points(condition, value):
    return Case(When(condition, then=Value(value)), default=Value(0), output_field=IntegerField())


def century_range(c):
    return (100 * (c - 1) + 1, 100 * c) if c > 0 else (-100 * -c, -100 * (-c - 1) - 1)


def century_of(year):
    c = (abs(year) - 1) // 100 + 1
    return c if year > 0 else -c


def century_label(c):
    return f"Século {roman(abs(c))}" + (" a.C." if c < 0 else "")


def int_param(value, low=None, high=None):
    try:
        number = int(str(value).strip())
    except (TypeError, ValueError):
        return None
    if (low is not None and number < low) or (high is not None and number > high):
        return None
    return number


def date_param(value):
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        return None


def slug_id(model, slug):
    return model.objects.filter(slug=str(slug)[:200]).values_list("pk", flat=True).first() if slug else None


class Query:
    """Interpreta e valida os parâmetros (nada vai cru para o SQL: tudo passa pelo ORM)."""

    def __init__(self, params, light=False):
        self.light = light
        self.scope = "" if light or params.get("abrangencia") not in SCOPES else params.get("abrangencia")
        # sugestões e “assuntos principais”: sem texto integral
        self.fields = MAIN_FIELDS if light or self.scope == "principais" else DIRECT
        self.raw = str(params.get("q", ""))[:MAX_QUERY].strip()
        self.exact = " ".join(idx.norm(self.raw.replace('"', " ")).split())  # expressão exata: todas as palavras, na ordem
        quoted = re.findall(r'"([^"]+)"', self.raw)
        self.phrases = [" ".join(words_of(p)) for p in quoted if words_of(p)][:2]
        self.tokens = tokens_of(self.raw)
        self.phrase = " ".join(words_of(self.raw)[:MAX_TOKENS * 2])
        self.kind = KIND_BY_SLUG.get(params.get("tipo", ""))
        self.order = params.get("ordem") if params.get("ordem") in ORDERS else "relevancia"
        self.page = int_param(params.get("pagina", 1), 1, 10_000) or 1
        self.size = int_param(params.get("por_pagina", PAGE_SIZE), 1, MAX_PAGE_SIZE) or PAGE_SIZE
        self.params = params
        self.match_q = Q(pk__in=[])  # definido em base()

    def filters(self, skip=()):
        """Filtros combináveis; `skip` omite um grupo (contagens das opções do próprio grupo)."""
        p, q = ({k: self.params.get(k) for k in self.params.keys() if k not in skip} if skip else self.params), Q()
        for param, model, field in (("categoria", Category, "category_ids"), ("tema", Theme, "theme_ids"), ("area", KnowledgeArea, "area_ids")):
            if p.get(param):
                pk = slug_id(model, p[param])
                q &= Q(**{f"{field}__contains": f"|{pk}|"}) if pk else Q(pk__in=[])
        if p.get("periodo"):
            q &= Q(period_id=slug_id(HistoricalPeriod, p["periodo"]) or -1)
        if p.get("tipo_documento"):
            q &= Q(doc_type_id=slug_id(DocumentType, p["tipo_documento"]) or -1)
        if p.get("disponibilidade") in AVAILABILITY:
            q &= Q(availability__contains=f"|{p['disponibilidade']}|")
        if p.get("idioma"):
            q &= Q(language_key=idx.norm(p["idioma"]).strip()[:60])
        if p.get("autor"):
            for token in tokens_of(p["autor"])[:4]:
                q &= has("author_norm", token)
        century = int_param(p.get("seculo"), -40, 21)
        low, high = int_param(p.get("ano_de"), -5000, 2100), int_param(p.get("ano_ate"), -5000, 2100)
        if century:
            low, high = century_range(century) if not (low or high) else (max(low or -5000, century_range(century)[0]), min(high or 2100, century_range(century)[1]))
        if low is not None or high is not None:  # sobreposição com o intervalo histórico; sem data = fora do filtro
            q &= Q(start_year__isnull=False)
            if high is not None:
                q &= Q(start_year__lte=high)
            if low is not None:
                q &= Q(end_year__gte=low) | Q(end_year__isnull=True, start_year__gte=low)
        since, until = date_param(p.get("publicado_de", "")), date_param(p.get("publicado_ate", ""))
        if since:
            q &= Q(published_at__date__gte=since)
        if until:
            q &= Q(published_at__date__lte=until)
        return q

    def taxonomy(self):
        """Nomes normalizados de temas e categorias (tabelas pequenas; lidas uma vez por pesquisa)."""
        if not hasattr(self, "_taxonomy"):
            self._taxonomy = [("theme_ids", pk, idx.key(name)) for pk, name in Theme.objects.values_list("pk", "name")]
            self._taxonomy += [("category_ids", pk, idx.key(name)) for pk, name in Category.objects.values_list("pk", "name")]
        return self._taxonomy

    def subject_ids(self, test):
        found = {}
        for field, pk, name in self.taxonomy():
            if test(name):
                found.setdefault(field, []).append(pk)
        return found

    def subject_q(self, test):
        """Assunto principal: o tema ou a categoria do próprio registro corresponde à pesquisa (None se nenhum)."""
        if self.light or self.scope == "exata":
            return None
        q = Q(pk__in=[])
        found = self.subject_ids(test)
        for field, pks in found.items():
            q |= Q(**{f"{field}__regex": r"\|(%s)\|" % "|".join(str(pk) for pk in pks[:300])})
        return q & ~Q(kind__in=SUBJECT_KINDS_EXCLUDED) if found else None

    def subject_token(self, token):
        return self.subject_q(lambda name: f" {token}" in name)

    def matches(self, fuzzy=False):
        if fuzzy:
            return Q()
        if self.scope == "exata":  # mesma sequência de palavras, palavras inteiras; sem sinônimos, associações ou aproximações
            q = Q(pk__in=[])
            for field in EXACT_FIELDS[:-1]:
                q |= Q(**{f"{field}__contains": f" {self.exact} "})
            body = Q()  # texto integral: primeiro o vocabulário (curto), depois a sequência no texto
            for w in dict.fromkeys(self.exact.split()):
                body &= Q(words_norm__contains=f" {w} ")
            if len(self.exact.split()) == 1:  # uma palavra inteira: o vocabulário já equivale ao texto integral
                return q | body
            return q | (body & Q(body_norm__contains=f" {self.exact} "))
        extra = ("related_norm",) if self.scope == "" else ()  # relacionamentos só em “Todos os resultados”
        q = Q()
        for token in self.tokens:
            subject = self.subject_token(token)
            q &= any_field(token, (*self.fields, *extra)) | (subject if subject is not None else Q(pk__in=[]))
        for phrase in self.phrases:  # expressão entre aspas: palavras adjacentes (no texto integral só em “Todos”)
            body = ("body_norm",) if "words_norm" in self.fields else ()
            q &= any_field(phrase, (*[f for f in self.fields if f != "words_norm"], *body, *extra))
        return q

    def base(self):
        qs = SearchDocument.objects.filter(self.filters())
        if not self.tokens or not self.phrase or (self.scope == "exata" and not self.exact):
            return qs.none().annotate(score=Value(0), via=Value("direto"), kind_rank=KIND_RANK), False
        self.match_q = self.matches()
        strict = qs.filter(self.match_q)
        if self.scope == "exata":
            return self.annotate_exact(strict), False
        if strict.exists() or self.phrases or connection.vendor != "postgresql":  # expressão entre aspas: só exata
            return self.annotate(strict), False
        from django.contrib.postgres.search import TrigramWordSimilarity
        with connection.cursor() as cursor:  # tolerância moderada: limiar de semelhança por palavra (padrão do pg_trgm é 0,6)
            cursor.execute("SELECT set_config(%s, %s, false)", ["pg_trgm.word_similarity_threshold", str(FUZZY_MIN)])
        self.match_q = Q(title_norm__trigram_word_similar=self.phrase) | Q(names_norm__trigram_word_similar=self.phrase)
        fuzzy = qs.filter(self.match_q)
        fuzzy = fuzzy.annotate(similarity=Greatest(TrigramWordSimilarity(self.phrase, "title_norm"), TrigramWordSimilarity(self.phrase, "names_norm")))
        return fuzzy.annotate(score=F("similarity") * 100, via=Value("aproximado"), kind_rank=KIND_RANK), True

    def annotate_exact(self, qs):
        score = points(Q(sort_title=self.exact), 1000) + points(Q(sort_title__startswith=self.exact), 500)
        for field, weight in EXACT_WEIGHTS.items():  # só os campos curtos: no texto integral a presença já é garantida pelo filtro
            if field != "body_norm":
                score += points(Q(at(field, f"{self.exact} ")), weight)
        return qs.annotate(score=score, via=Value("direto"), kind_rank=KIND_RANK)

    def annotate(self, qs):
        """Relevância por níveis (ver WEIGHTS). Só presença: textos longos não ganham por tamanho, e a repetição de uma
        palavra não pesa além do limiar de “significativa”. Associações só pontuam quando não há correspondência
        direta (resultado “por associação”), e só em “Todos os resultados”."""
        fields = self.fields
        score = points(Q(sort_title=self.phrase), 1000) + points(Q(sort_title__startswith=self.phrase), 500)
        for field in fields:
            if field == "words_norm":  # texto integral: menção isolada (baixa) ou significativa (média)
                for token in self.tokens:
                    score += points(Q(at(field, token)), WEIGHTS[field]) + points(Q(at(field, f"+{token}")), SIGNIFICANT)
                if len(self.phrase.split()) > 1:  # a expressão (palavras adjacentes) é conferida no texto integral, uma única vez
                    score += points(Q(at("body_norm", self.phrase)), PHRASE_WEIGHTS["body_norm"])
                continue
            score += points(Q(at(field, self.phrase)), PHRASE_WEIGHTS[field])
            for token in self.tokens:
                score += points(Q(at(field, token)), WEIGHTS[field])
        subjects = [self.subject_token(token) for token in self.tokens]
        if subjects and all(s is not None for s in subjects):
            every = Q()
            for subject in subjects:
                every &= subject
            score += points(every, SUBJECT_ALL)
        exact_subject = self.subject_q(lambda name: name.strip() == self.phrase)
        if exact_subject is not None:
            score += points(exact_subject, SUBJECT_EXACT)
        for subject in subjects:
            if subject is not None:
                score += points(subject, SUBJECT_TOKEN)
        if self.scope != "":
            return qs.annotate(score=score, via=Value("direto"), kind_rank=KIND_RANK)
        related = points(Q(at("related_norm", self.phrase)), PHRASE_WEIGHTS["related_norm"])
        for token in self.tokens:
            related += points(Q(at("related_norm", token)), WEIGHTS["related_norm"])
        direct = Q()
        for token, subject in zip(self.tokens, subjects):
            direct &= any_at(token, fields) | (subject if subject is not None else Q(pk__in=[]))
        return qs.annotate(score=Case(When(direct, then=score + DIRECT_FLOOR), default=related, output_field=IntegerField()),
                           via=Case(When(direct, then=Value("direto")), default=Value("relacionamento")), kind_rank=KIND_RANK)

    def ordered(self, qs):
        tiebreak = ["kind_rank", "sort_title", "kind", "object_id"]
        if self.order == "relevancia":
            return qs.order_by("-score", *tiebreak)
        return qs.order_by(*ORDERS[self.order], "-score", *tiebreak)


def segments(text, tokens, limit=220):
    """Trecho do texto ORIGINAL ao redor da primeira ocorrência, com as palavras encontradas marcadas.
    Devolve [[texto, destacado], ...]: o frontend monta o destaque sem HTML (sem risco de XSS)."""
    if not text:
        return []
    folded = idx.norm(text)
    hits = []
    for token in tokens:
        for match in re.finditer(word(token), folded):
            start = match.start() + (1 if match.group(0).startswith(" ") else 0)
            hits.append((start, match.end()))
    first = min((h[0] for h in hits), default=0)
    begin = max(0, first - limit // 3)
    if begin:
        begin = text.find(" ", begin) + 1 or begin
    end = min(len(text), begin + limit)
    if end < len(text):
        end = text.rfind(" ", begin, end) if text.rfind(" ", begin, end) > begin else end
    merged = []
    for start, stop in sorted(h for h in hits if h[0] >= begin and h[1] <= end):
        if merged and start <= merged[-1][1] + 1 and not text[merged[-1][1]:start].strip():
            merged[-1] = (merged[-1][0], max(stop, merged[-1][1]))  # “Martinho Lutero” destacado como expressão
        else:
            merged.append((start, stop))
    out, cursor = [], begin
    for start, stop in merged:
        if start < cursor:
            continue
        if start > cursor:
            out.append([text[cursor:start], False])
        out.append([text[start:stop], True])
        cursor = stop
    if cursor < end:
        out.append([text[cursor:end], False])
    if begin:
        out.insert(0, ["… ", False])
    if end < len(text):
        out.append([" …", False])
    return out


def matched_associations(doc, tokens):
    return [r for r in doc.related if any(re.search(word(t), idx.norm(r["title"])) for t in tokens)]


NAME_LABEL = {K.ARTICLE: "Correspondência no subtítulo", K.BOOK: "Correspondência no subtítulo ou autoria", K.REFERENCE: "Correspondência na autoria"}
SUMMARY_LABEL = {K.TERM: "Correspondência na definição breve"}


def match_reason(doc, query, via):
    """Por que o resultado apareceu (rótulo discreto exibido no card)."""
    if via == "aproximado":
        return "Grafia semelhante"
    if via == "relacionamento":
        return "Encontrado por associação"
    found = (lambda value: f" {query.exact} " in value) if query.scope == "exata" else (lambda value: any(re.search(word(t), value) for t in query.tokens))
    if found(doc.title_norm):
        return "Correspondência no título"
    if found(doc.names_norm):
        return NAME_LABEL.get(doc.kind, "Correspondência no nome alternativo")
    if found(doc.synonyms_norm):
        return "Correspondência nos sinônimos"
    if query.scope != "exata" and doc.kind not in SUBJECT_KINDS_EXCLUDED:
        for token in query.tokens:
            for field, pks in query.subject_ids(lambda name: f" {token}" in name).items():
                if any(f"|{pk}|" in getattr(doc, field) for pk in pks):
                    return "Correspondência no tema" if field == "theme_ids" else "Correspondência na categoria"
    if found(doc.summary_norm):
        return SUMMARY_LABEL.get(doc.kind, "Correspondência no resumo")
    return "Encontrado no conteúdo"


def result_item(doc, query, alive_links):
    via = getattr(doc, "via", "direto")
    if query.scope == "exata":
        marks = [query.exact]
        in_summary = f" {query.exact} " in doc.summary_norm
        in_body = not in_summary and f" {query.exact} " in doc.body_norm
    else:
        marks = query.tokens
        in_summary = any(re.search(word(t), doc.summary_norm) for t in marks)
        in_body = query.scope == "" and any(re.search(word(t), doc.words_norm) for t in marks)
    text = doc.summary if in_summary or not in_body else doc.content
    associations = [r["title"] for r in matched_associations(doc, query.tokens) if (r["kind"], r.get("id")) in alive_links][:3] if via == "relacionamento" else []
    return {
        "kind": doc.kind, "kind_slug": SLUG_BY_KIND[doc.kind], "kind_label": KIND_LABEL[doc.kind], "title": doc.title, "subtitle": doc.subtitle,
        "snippet": segments(text, marks) if marks else segments(doc.summary, []), "url": doc.url, "image": doc.image,
        "date": doc.date_label, "published_at": doc.published_at, "via": via, "associations": associations, "match": match_reason(doc, query, via),
    }


def verify_public(rows, tokens=()):
    """Prevalece o registro original: descarta o que deixou de ser público (e corrige o índice). Resultados “por
    associação” só aparecem se o registro associado também continuar público. Devolve (linhas, descartadas, associações vivas)."""
    wanted = {}
    for row in rows:
        wanted.setdefault(row.kind, set()).add(row.object_id)
        if getattr(row, "via", "") == "relacionamento":
            for link in matched_associations(row, tokens):
                wanted.setdefault(link["kind"], set()).add(link.get("id"))
    alive = {(kind, pk) for kind, pks in wanted.items() for pk in idx.public_qs(kind).filter(pk__in=[p for p in pks if p]).values_list("pk", flat=True)}
    kept, dropped = [], 0
    for row in rows:
        ok = (row.kind, row.object_id) in alive
        if ok and getattr(row, "via", "") == "relacionamento":
            ok = any((link["kind"], link.get("id")) in alive for link in matched_associations(row, tokens))
        if ok:
            kept.append(row)
        else:
            dropped += 1
            idx.reindex(row.kind, row.object_id)  # recalcula (ou remove) a linha a partir do original
    return kept, dropped, alive


FACET_PARAMS = {
    "categories": ("categoria",), "themes": ("tema",), "areas": ("area",), "periods": ("periodo",), "doc_types": ("tipo_documento",),
    "centuries": ("seculo", "ano_de", "ano_ate"), "languages": ("idioma",), "availability": ("disponibilidade",),
    "has_author": ("autor",), "has_published": ("publicado_de", "publicado_ate"),
}


def facets(query):
    """Opções de filtro com contagens reais. Cada grupo é contado com os demais filtros aplicados, mas sem o seu
    próprio (assim as outras opções do grupo continuam visíveis e com a contagem que produziriam). Grupos sem
    nenhuma opção nos resultados não são exibidos (filtros inúteis ficam ocultos)."""
    def scope(group):
        qs = SearchDocument.objects.filter(query.match_q, query.filters(skip=FACET_PARAMS[group]))
        return qs.filter(kind=query.kind) if query.kind else qs

    def by_id(group, field, model):
        counts = Counter(scope(group).exclude(**{f"{field}__isnull": True}).values_list(field, flat=True))
        names = {o.pk: o for o in model.objects.filter(pk__in=counts)}
        return sorted(({"slug": names[pk].slug, "name": names[pk].name, "count": n} for pk, n in counts.items() if pk in names), key=lambda x: x["name"])

    def by_list(group, field, model):
        counts = Counter(int(x) for value in scope(group).exclude(**{field: ""}).values_list(field, flat=True) for x in value.strip("|").split("|") if x)
        names = {o.pk: o for o in model.objects.filter(pk__in=counts)}
        return sorted(({"slug": names[pk].slug, "name": names[pk].name, "count": n} for pk, n in counts.items() if pk in names), key=lambda x: (-x["count"], x["name"]))

    centuries = Counter(century_of(y) for y in scope("centuries").exclude(start_year__isnull=True).values_list("start_year", flat=True))
    languages = Counter(scope("languages").exclude(language_key="").values_list("language_key", "language"))
    availability = Counter(x for value in scope("availability").exclude(availability="").values_list("availability", flat=True) for x in value.strip("|").split("|") if x)
    merged = {}
    for (key, label), n in languages.items():
        item = merged.setdefault(key, {"slug": key, "name": label, "count": 0})
        item["count"] += n
    return {
        "categories": by_list("categories", "category_ids", Category), "themes": by_list("themes", "theme_ids", Theme), "areas": by_list("areas", "area_ids", KnowledgeArea),
        "periods": by_id("periods", "period_id", HistoricalPeriod), "doc_types": by_id("doc_types", "doc_type_id", DocumentType),
        "centuries": [{"slug": str(c), "name": century_label(c), "count": n} for c, n in sorted(centuries.items())],
        "languages": sorted(merged.values(), key=lambda x: x["name"]),
        "availability": [{"slug": k, "name": AVAILABILITY[k], "count": availability[k]} for k in AVAILABILITY if availability.get(k)],
        "has_author": scope("has_author").exclude(author="").exists(),
        "has_published": scope("has_published").filter(published_at__isnull=False).exists(),
    }


class SearchThrottle(ScopedRateThrottle):
    scope_attr = "throttle_scope"


class SearchView(APIView):
    """GET /api/search/?q=…&tipo=…&ordem=…&pagina=… — resultados de todo o portal, com abas, filtros e contagens reais."""
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [SearchThrottle]
    throttle_scope = "search"

    def get(self, request):
        query = Query(request.query_params)
        base, fuzzy = query.base()
        tabs = dict(base.order_by().values_list("kind").annotate(n=Count("id")))
        results = base.filter(kind=query.kind) if query.kind else base
        total = tabs.get(query.kind, 0) if query.kind else sum(tabs.values())
        start = (query.page - 1) * query.size
        rows, dropped, alive = verify_public(list(query.ordered(results)[start:start + query.size]), query.tokens)
        response = Response({
            "query": query.raw, "tokens": query.tokens, "approximate": fuzzy, "count": max(0, total - dropped), "page": query.page, "page_size": query.size,
            "pages": (max(0, total - dropped) + query.size - 1) // query.size, "order": query.order, "scope": query.scope, "scopes": [{"slug": k, "label": v} for k, v in SCOPES.items()],
            "tabs": [{"slug": slug, "label": label, "count": tabs.get(kind, 0)} for slug, kind, label in TABS],
            "results": [result_item(row, query, alive) for row in rows], "facets": facets(query) if total or query.filters() != Q() else {},
        })
        response["Cache-Control"] = "no-store"
        return response


class SuggestView(APIView):
    """GET /api/search/suggest/?q=… — até 8 sugestões (título e tipo) para o campo de pesquisa da navegação."""
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [SearchThrottle]
    throttle_scope = "search"

    def get(self, request):
        query = Query({"q": request.query_params.get("q", "")}, light=True)
        if len(query.phrase) < 2:
            return Response({"query": query.raw, "results": []})
        base, fuzzy = query.base()
        rows, _, _ = verify_public(list(query.ordered(base)[:8]), query.tokens)
        response = Response({"query": query.raw, "approximate": fuzzy, "results": [
            {"kind": r.kind, "kind_label": KIND_LABEL[r.kind], "title": r.title, "subtitle": r.subtitle, "url": r.url,
             "via": getattr(r, "via", "direto")} for r in rows]})
        response["Cache-Control"] = "no-store"
        return response
