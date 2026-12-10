"""Regras puras da publicidade própria (sem acesso ao banco): dispositivos, validações, simulador e compatibilidade de formato.

Faixas responsivas (as mesmas do site, ver frontend/src/lib/adPolicy.js `deviceFor`):
  celular  : largura da janela até 600 px
  tablet   : de 601 a 1100 px (inclui tablet vertical e o horizontal usual de 1024 px)
  computador: acima de 1100 px
A classificação usa só a largura da janela (nunca o User-Agent); dispositivos de largura semelhante caem na mesma faixa.
"""
import math
import re
from urllib.parse import urlsplit

DEVICES = ("desktop", "tablet", "mobile")
DEVICE_NAMES = {"desktop": "Computador", "tablet": "Tablet", "mobile": "Celular"}
BREAKPOINTS = {"mobile_max": 600, "tablet_max": 1100}
INARTICLE_LIMITS = {"first": (100, 20000), "gap": (100, 20000), "max": (1, 12)}
MAX_ADS_LIMIT = (1, 36)  # anúncios individuais por artigo (opcional; vazio = igual ao máximo de blocos)
MAX_URL = 500
# Páginas públicas onde posições publicitárias podem existir (nunca áreas privadas, autenticação ou painel).
PUBLIC_MODULES = ("home", "library", "article", "categories", "themes", "saved", "encyclopedia", "characters", "events", "timeline", "glossary", "documents", "bibliography", "search")


def device_for_width(width):
    return "mobile" if width <= BREAKPOINTS["mobile_max"] else "tablet" if width <= BREAKPOINTS["tablet_max"] else "desktop"


def clean_target_url(value):
    """Destino do anúncio: caminho interno ("/artigos/x") ou http(s) bem formado. Levanta ValueError com a mensagem em português."""
    url = (value or "").strip()
    if not url:
        raise ValueError("Informe o endereço de destino.")
    if len(url) > MAX_URL:
        raise ValueError(f"O endereço pode ter no máximo {MAX_URL} caracteres.")
    if any(ord(ch) < 33 or ord(ch) == 127 for ch in url) or "\\" in url:
        raise ValueError("O endereço não pode conter espaços, quebras de linha ou barras invertidas.")
    if url.startswith("/"):
        if url.startswith("//") or url.lower().startswith(("/api/", "/painel-admin")):
            raise ValueError("Use um caminho interno do site (como /artigos/exemplo) ou um endereço http/https completo.")
        return url
    parts = urlsplit(url)
    if parts.scheme.lower() not in ("http", "https"):
        raise ValueError("Só são aceitos endereços http, https ou caminhos internos do site.")
    if not parts.hostname or "." not in parts.hostname and parts.hostname != "localhost":
        raise ValueError("Endereço de destino inválido.")
    if parts.username or parts.password:
        raise ValueError("O endereço não pode conter usuário ou senha.")
    return url


def is_external(url):
    return not url.startswith("/")


def clean_inarticle(data):
    """Valida a publicidade interna por dispositivo. Levanta ValueError com a mensagem em português."""
    if not isinstance(data, dict):
        raise ValueError("Configuração inválida.")
    out = {}
    names = {"desktop": "Computador", "tablet": "Tablet", "mobile": "Celular"}
    for device in DEVICES:
        row = data.get(device)
        if not isinstance(row, dict):
            raise ValueError(f"Faltam as configurações de {names[device]}.")
        if not isinstance(row.get("enabled"), bool):
            raise ValueError(f"{names[device]}: informe se a publicidade interna está ativada.")
        clean = {"enabled": row["enabled"]}
        for field, (low, high) in INARTICLE_LIMITS.items():
            value = row.get(field)
            if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
                label = {"first": "Primeiro anúncio (palavras)", "gap": "Intervalo (palavras)", "max": "Máximo de blocos publicitários"}[field]
                raise ValueError(f"{names[device]} · {label}: use um número inteiro de {low} a {high}.")
            clean[field] = value
        # Limite de anúncios INDIVIDUAIS (peças) por artigo. Ausente = igual ao máximo de blocos (conservador: blocos com 2 ou 3 peças
        # consomem esse orçamento e nunca multiplicam o limite que já estava configurado).
        max_ads = row.get("max_ads")
        if max_ads is not None:
            low, high = MAX_ADS_LIMIT
            if isinstance(max_ads, bool) or not isinstance(max_ads, int) or not low <= max_ads <= high:
                raise ValueError(f"{names[device]} · Máximo de anúncios individuais: use um número inteiro de {low} a {high}.")
            clean["max_ads"] = max_ads
        out[device] = clean
    return out


def individual_budget(row):
    """Orçamento de anúncios individuais (peças) do artigo no dispositivo: `max_ads` ou, se ausente, o máximo de blocos."""
    return row.get("max_ads") or row["max"]


def inarticle_limit(words, row):
    """Máximo teórico de anúncios internos para um artigo de `words` palavras (limite, não obrigação)."""
    if not row.get("enabled") or words < row["first"]:
        return 0
    return min(row["max"], 1 + (words - row["first"]) // row["gap"])


def simulate(words, config):
    """Máximo estimado nos três dispositivos e a palavra em que cada anúncio passa a ser permitido."""
    result = {}
    for device in DEVICES:
        row = config[device]
        limit = inarticle_limit(words, row)
        thresholds = [row["first"] + n * row["gap"] for n in range(row["max"])] if row["enabled"] else []
        result[device] = {"enabled": row["enabled"], "limit": limit, "thresholds": thresholds,
                          "individual_budget": individual_budget(row) if row["enabled"] else 0}
    return result


# ---- compatibilidade de formato (proporção da peça × posição) ----
def _fixed_ratio(fmt):
    try:
        w, h = fmt.split("x")
        return int(w) / int(h)
    except (ValueError, AttributeError):
        return None


FLEX_RANGES = {"in-article": (1.0, 8.0), "in-feed": (0.75, 2.0), "responsive": (0.4, 12.0), "custom": (0.4, 12.0)}


def fits(placement_format, image_ratio, tolerance=1.6):
    """Peça vertical não entra em posição horizontal (e vice-versa): compara a proporção da imagem com a da posição."""
    if not image_ratio:
        return False
    fixed = _fixed_ratio(placement_format)
    if fixed:
        return abs(math.log(image_ratio / fixed)) <= math.log(tolerance)
    low, high = FLEX_RANGES.get(placement_format, (0.4, 12.0))
    return low <= image_ratio <= high


# ---- composição de blocos (vários anúncios lado a lado numa posição) ----
COMPOSITION_MODES = {"single": 1, "double": 2, "triple": 3}
# Formatos que admitem 2 ou 3 peças lado a lado (nunca as faixas largas de 970 px, os formatos verticais nem a grade in-feed).
COMPOSABLE_FORMATS = {"in-article", "responsive", "300x250", "336x280", "320x50", "320x100", "728x90"}
MAX_COLUMNS = {"desktop": 3, "tablet": 3, "mobile": 2}  # tetos por dispositivo; a quantidade real depende da largura do contêiner


def clean_composition(data, fmt, rail=False):
    """Valida a composição por dispositivo. Vazio ({}) = anúncio único em todos os dispositivos (padrão retrocompatível)."""
    if data in (None, {}, ""):
        return {}
    if not isinstance(data, dict) or set(data) - set(DEVICES):
        raise ValueError("Composição inválida.")
    out = {}
    for device, row in data.items():
        if not isinstance(row, dict) or row.get("mode") not in (*COMPOSITION_MODES, "auto"):
            raise ValueError(f"{DEVICE_NAMES[device]}: escolha única, dupla, tripla ou variável automática.")
        mode = row["mode"]
        if mode == "single":
            continue  # padrão: não precisa ser gravado
        if rail or fmt not in COMPOSABLE_FORMATS:
            raise ValueError(f"{DEVICE_NAMES[device]}: o formato escolhido não admite vários anúncios lado a lado.")
        cap = MAX_COLUMNS[device]
        allowed = row.get("allowed", [1, 2, 3] if mode == "auto" else [COMPOSITION_MODES[mode]])
        if (not isinstance(allowed, list) or not allowed or any(isinstance(n, bool) or n not in (1, 2, 3) for n in allowed)):
            raise ValueError(f"{DEVICE_NAMES[device]}: informe as quantidades permitidas (1, 2 e/ou 3).")
        allowed = sorted(set(allowed))
        if mode in ("double", "triple"):
            allowed = [COMPOSITION_MODES[mode]]
        if max(allowed) > cap:
            raise ValueError(f"{DEVICE_NAMES[device]}: admite no máximo {cap} anúncios lado a lado.")
        out[device] = {"mode": mode, "allowed": allowed}
    return out


def composition_for(placement, device):
    """Quantidades permitidas pela composição da posição no dispositivo ([1] = anúncio único)."""
    row = (placement.composition or {}).get(device) or {}
    mode = row.get("mode")
    if mode == "double":
        return [2]
    if mode == "triple":
        return [3]
    return row.get("allowed") if mode == "auto" and row.get("allowed") else [1]


# ---- efeitos opcionais e botão adicional (CTA) por peça ----
EFFECTS = {"none": "Sem efeito", "pulse": "Pulsação suave", "shine": "Brilho deslizante", "fade": "Transição suave de luminosidade", "zoom": "Ampliação discreta"}
EFFECT_SPEEDS = {"slow": "Lenta", "normal": "Normal"}  # nunca rápida: evita piscadas
EFFECT_REPEATS = (1, 3)
CTA_SHAPES = {"rect": "Retangular", "rounded": "Arredondado", "pill": "Oval"}
CTA_SIZES = {"sm": "Pequeno", "md": "Médio", "lg": "Grande"}
CTA_POSITIONS = {"below": "Abaixo da imagem", "overlay-bottom": "Sobre a imagem (rodapé)", "overlay-top": "Sobre a imagem (topo)"}
CTA_ALIGNS = {"left": "Esquerda", "center": "Centro", "right": "Direita"}
CTA_EFFECTS = {"none": "Sem efeito", "pulse": "Pulsação suave"}
CTA_MIN_CONTRAST, CTA_GOOD_CONTRAST = 3.0, 4.5
HEX = re.compile(r"#[0-9a-fA-F]{6}")


def contrast_ratio(a, b):
    """Razão de contraste WCAG entre duas cores #RRGGBB."""
    def lum(color):
        channels = [int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        r, g, b = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return round((hi + 0.05) / (lo + 0.05), 2)


def clean_cta(values):
    """Valida o botão adicional (dict com cta_*). Retorna (campos limpos, avisos). Levanta ValueError({campo: mensagem})."""
    errors, clean, warnings = {}, {}, []
    choices = {"cta_shape": CTA_SHAPES, "cta_size": CTA_SIZES, "cta_position": CTA_POSITIONS, "cta_align": CTA_ALIGNS, "cta_effect": CTA_EFFECTS}
    for field, options in choices.items():
        if values[field] not in options:
            errors[field] = "Opção inválida."
        clean[field] = values[field]
    text = " ".join(str(values["cta_text"] or "").split())
    if not text:
        errors["cta_text"] = "Informe o texto do botão."
    elif len(text) > 40 or "<" in text or ">" in text:
        errors["cta_text"] = "Use até 40 caracteres, sem marcação."
    clean["cta_text"] = text
    for field in ("cta_bg", "cta_color"):
        value = str(values[field] or "")
        if not HEX.fullmatch(value):
            errors[field] = "Use um código hexadecimal válido, como #243b6b."
        clean[field] = value.lower()
    if "cta_bg" not in errors and "cta_color" not in errors:
        ratio = contrast_ratio(clean["cta_bg"], clean["cta_color"])
        if ratio < CTA_MIN_CONTRAST:
            errors["cta_color"] = f"Contraste insuficiente ({ratio}:1). O mínimo aceito é {CTA_MIN_CONTRAST}:1; o recomendado é {CTA_GOOD_CONTRAST}:1."
        elif ratio < CTA_GOOD_CONTRAST:
            warnings.append(f"Contraste do botão {ratio}:1, abaixo do recomendado ({CTA_GOOD_CONTRAST}:1): a leitura pode ficar difícil.")
    url = (values["cta_url"] or "").strip()
    if url:
        try:
            url = clean_target_url(url)
        except ValueError as error:
            errors["cta_url"] = str(error)
    clean["cta_url"] = url
    if errors:
        raise ValueError(errors)
    return clean, warnings


# ---- formatos padronizados: dimensões coerentes por dispositivo (usado na validação e espelhado no painel) ----
def standard_size(fmt):
    try:
        w, h = fmt.split("x")
        return int(w), int(h)
    except (ValueError, AttributeError):
        return None


def check_reserved_heights(fmt, tablet, mobile):
    """Altura reservada incompatível com o formato padronizado (retorna {campo: mensagem}). Formatos estreitos não são comprimidos."""
    size = standard_size(fmt)
    if not size:
        return {}
    w, h = size
    errors = {}
    label = f"{w} × {h}"
    if w <= 336:  # a peça cabe em qualquer tela: altura idêntica em todos os dispositivos
        if tablet is not None and tablet != h:
            errors["min_height_tablet"] = f"O formato {label} mantém a altura de {h} px no tablet (ou deixe vazio)."
        if mobile is not None and mobile != h:
            errors["min_height_mobile"] = f"O formato {label} mantém a altura de {h} px no celular."
    else:  # faixa larga: adapta-se à largura; reserva entre 50 px e a altura nominal (celular admite a versão 320 × 100)
        if tablet is not None and not 50 <= tablet <= h:
            errors["min_height_tablet"] = f"No tablet use de 50 a {h} px para o formato {label}."
        if mobile is not None and not 50 <= mobile <= max(h, 100):
            errors["min_height_mobile"] = f"No celular use de 50 a {max(h, 100)} px para o formato {label}."
    return errors


# ---- telefone do anunciante ----
def clean_phone(value):
    """Normaliza o telefone: Brasil → "(DD) NNNNN-NNNN" / "(DD) NNNN-NNNN"; internacional ("+" e código do país) → "+" e dígitos.

    Levanta ValueError com a mensagem em português. Vazio é aceito (campo opcional)."""
    raw = (value or "").strip()
    if not raw:
        return ""
    if re.search(r"[^\d\s()+.\-]", raw):
        raise ValueError("Use apenas números, espaços, parênteses, + e hífen.")
    digits = re.sub(r"\D", "", raw)
    international = raw.startswith("+") or raw.startswith("00")
    if raw.startswith("00"):
        digits = digits[2:]
    if international and not digits.startswith("55"):
        if not 8 <= len(digits) <= 15:
            raise ValueError("Telefone internacional: informe o código do país e de 8 a 15 dígitos.")
        return f"+{digits}"
    if international or (len(digits) in (12, 13) and digits.startswith("55")):
        digits = digits[2:] if digits.startswith("55") else digits
    if len(digits) not in (10, 11):
        raise ValueError("Telefone nacional: informe o DDD e o número (10 ou 11 dígitos).")
    ddd, number = digits[:2], digits[2:]
    if not 11 <= int(ddd) <= 99 or ddd[1] == "0":
        raise ValueError("DDD inválido.")
    if len(number) == 9 and number[0] != "9":
        raise ValueError("Celulares têm 9 dígitos e começam com 9.")
    if len(number) == 8 and number[0] in "01":
        raise ValueError("Número de telefone fixo inválido.")
    return f"({ddd}) {number[:-4]}-{number[-4:]}"


# Tipos de campanha que exigem um anunciante cadastrado (os demais admitem campanha própria, sem anunciante).
KINDS_REQUIRING_ADVERTISER = ("external", "publisher", "bookstore", "affiliate")
