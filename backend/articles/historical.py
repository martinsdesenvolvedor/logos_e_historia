"""Datas históricas e texto de busca normalizado, compartilhados pelos módulos da Enciclopédia.

Datas: o ano é histórico (sem ano zero; negativo = a.C.: -4 é 4 a.C.), mês e dia são opcionais e a precisão diz o que
é conhecido (dia, mês, ano, década, século, aproximado; vazio = desconhecida). `sort_key` é um inteiro (ano astronômico
× 10 000 + mês × 100 + dia) que ordena corretamente datas a.C. e d.C.; datas desconhecidas não têm chave e não entram
na cronologia. Nunca se usa DateField: ele não representa a.C. nem datas parciais.
"""
import unicodedata

from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
ROMAN = [(1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")]


class Precision(models.TextChoices):
    DAY = "day", "Dia exato"
    MONTH = "month", "Mês e ano"
    YEAR = "year", "Ano"
    DECADE = "decade", "Década"
    CENTURY = "century", "Século"


def fold(text):
    """Minúsculas e sem acentos (busca tolerante: “agostinho” encontra “Agostinho”, “tomas” encontra “Tomás”)."""
    return "".join(ch for ch in unicodedata.normalize("NFKD", str(text or "").casefold()) if not unicodedata.combining(ch))


def search_text(*parts):
    """Texto de busca normalizado (um registro por linha de partes não vazias), gravado no próprio registro ao salvar."""
    return fold(" \n".join(str(p) for p in parts if p))[:4000]


def roman(number):
    out = ""
    for value, letters in ROMAN:
        while number >= value:
            out, number = out + letters, number - value
    return out


def astronomical(year):
    """1 a.C. → 0, 2 a.C. → -1 (para cálculo e ordenação; nunca exibido)."""
    return year if year > 0 else year + 1


def is_leap(year):
    y = astronomical(year)
    return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)


def days_in(year, month):
    return [31, 29 if is_leap(year) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]


def date_fields(prefix, label):
    """Campos de uma data histórica, acrescentados ao modelo com `add_date_fields(Model, "birth", "Nascimento")`."""
    return {
        f"{prefix}_year": models.IntegerField(f"{label}: ano", null=True, blank=True, help_text="Sem ano zero. Use número negativo para a.C. (ex.: -4 = 4 a.C.)."),
        f"{prefix}_month": models.PositiveSmallIntegerField(f"{label}: mês", null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(12)]),
        f"{prefix}_day": models.PositiveSmallIntegerField(f"{label}: dia", null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(31)]),
        f"{prefix}_precision": models.CharField(f"{label}: precisão", max_length=8, choices=Precision.choices, blank=True, help_text="Vazio: data desconhecida."),
        f"{prefix}_approx": models.BooleanField(f"{label}: aproximada", default=False, help_text="Exibe “c.” (circa) antes da data."),
        f"{prefix}_label": models.CharField(f"{label}: texto livre", max_length=80, blank=True, help_text="Opcional: substitui o texto gerado (ex.: “primavera de 1517”)."),
        f"{prefix}_sort": models.BigIntegerField(f"{label}: chave cronológica", null=True, blank=True, editable=False, db_index=True),
    }


def add_date_fields(model, prefix, label):
    for name, field in date_fields(prefix, label).items():
        model.add_to_class(name, field)


def date_values(obj, prefix):
    return {k: getattr(obj, f"{prefix}_{k}") for k in ("year", "month", "day", "precision", "approx", "label")}


def validate_date(values, label):
    """Erros de uma data histórica: {campo: mensagem}. Combinações incoerentes são recusadas (nada é completado)."""
    y, m, d, p = values["year"], values["month"], values["day"], values["precision"]
    errors = {}
    if y == 0:
        errors["year"] = f"{label}: não existe ano zero na convenção a.C./d.C. Use 1 (d.C.) ou -1 (1 a.C.)."
    if d and not m:
        errors["day"] = f"{label}: informe o mês para registrar o dia."
    if (m or d) and not y:
        errors["month"] = f"{label}: informe o ano para registrar mês ou dia."
    if y and m and d and y != 0 and d > days_in(y, m):
        errors["day"] = f"{label}: {d} de {MONTHS[m - 1]} não existe nesse ano."
    if p and not y:
        errors["year"] = f"{label}: informe o ano (ou deixe a precisão vazia para data desconhecida)."
    if y and not p:
        errors["precision"] = f"{label}: informe a precisão da data."
    if p == Precision.DAY and not (m and d):
        errors["precision"] = f"{label}: a precisão “dia exato” exige dia e mês."
    if p == Precision.MONTH and (not m or d):
        errors["precision"] = f"{label}: a precisão “mês e ano” exige o mês e dispensa o dia."
    if p in (Precision.YEAR, Precision.DECADE, Precision.CENTURY) and (m or d):
        errors["precision"] = f"{label}: com essa precisão, deixe mês e dia em branco."
    return errors


def sort_key(values):
    y = values["year"]
    if not y or not values["precision"]:
        return None
    a = astronomical(y)
    if values["precision"] == Precision.CENTURY:  # início do século, para ordenar
        century = (abs(y) - 1) // 100
        a = astronomical(-(century + 1) * 100) if y < 0 else century * 100 + 1
    return a * 10000 + (values["month"] or 0) * 100 + (values["day"] or 0)


APPROX_MARGIN = 10  # anos de tolerância para datas marcadas como aproximadas (“c.”)


def date_bounds(values):
    """Intervalo cronológico coberto pela data (chaves do mesmo formato de sort_key), considerando precisão e incerteza.
    Dia: o próprio dia; mês: o mês inteiro; ano: o ano inteiro; década e século: todo o intervalo; “c.”: ± APPROX_MARGIN anos."""
    y, p = values["year"], values["precision"]
    if not y or not p:
        return None
    n = abs(y)
    if p == Precision.CENTURY:
        c = (n - 1) // 100
        first, last = (c * 100 + 1, c * 100 + 100) if y > 0 else (-(c * 100 + 100), -(c * 100 + 1))
    elif p == Precision.DECADE:
        d0 = n - n % 10
        first, last = (max(1, d0), d0 + 9) if y > 0 else (-(d0 + 9), -max(1, d0))
    else:
        first = last = y
    low, high = astronomical(first), astronomical(last)
    if values.get("approx"):
        low, high = low - APPROX_MARGIN, high + APPROX_MARGIN
    if p == Precision.DAY:
        key = astronomical(y) * 10000 + values["month"] * 100 + values["day"]
        return (key - APPROX_MARGIN * 10000, key + APPROX_MARGIN * 10000) if values.get("approx") else (key, key)
    if p == Precision.MONTH and not values.get("approx"):
        base = astronomical(y) * 10000 + values["month"] * 100
        return base, base + 99
    return low * 10000, high * 10000 + 9999


def interval_error(start, end):
    """True se o término é certamente anterior ao início (o fim mais tardio possível vem antes do início mais cedo possível)."""
    a, b = date_bounds(start), date_bounds(end)
    return bool(a and b and b[1] < a[0])


def date_label(values, era_threshold=1000):
    """Texto da data: “12 de março de 1500”, “c. 354 d.C.”, “século IV a.C.”, “década de 1520”. Vazio se desconhecida."""
    if values.get("label"):
        return values["label"]
    y, p = values["year"], values["precision"]
    if not y or not p:
        return ""
    bc = y < 0
    n = abs(y)
    era = " a.C." if bc else (" d.C." if n < era_threshold else "")
    if p == Precision.CENTURY:
        text = f"século {roman((n - 1) // 100 + 1)}{era if bc or n < era_threshold else ''}"
    elif p == Precision.DECADE:
        text = f"década de {n - n % 10}{era}"
    elif p == Precision.MONTH:
        text = f"{MONTHS[values['month'] - 1]} de {n}{era}"
    elif p == Precision.DAY:
        text = f"{values['day']} de {MONTHS[values['month'] - 1]} de {n}{era}"
    else:
        text = f"{n}{era}"
    return f"c. {text}" if values.get("approx") else text


def date_payload(obj, prefix):
    """Representação pública de uma data histórica (None se desconhecida)."""
    values = date_values(obj, prefix)
    label = date_label(values)
    if not label:
        return None
    return {"label": label, "year": values["year"], "month": values["month"], "day": values["day"], "precision": values["precision"], "approx": values["approx"]}


def clean_dates(obj, prefixes):
    """Validação autoritativa (model.clean) e cálculo das chaves cronológicas."""
    errors = {}
    for prefix, label in prefixes:
        for field, message in validate_date(date_values(obj, prefix), label).items():
            errors[f"{prefix}_{field}"] = message
    if errors:
        raise ValidationError(errors)


def apply_sort_keys(obj, prefixes):
    for prefix, _ in prefixes:
        setattr(obj, f"{prefix}_sort", sort_key(date_values(obj, prefix)))
