"""Seleção (rodízio), tokens e métricas da publicidade própria.

Princípios: contextual (posição, módulo, dispositivo, formato), sem cookies, sem IP gravado, sem perfil do leitor.
- Oportunidade de seleção ≠ impressão: a resposta da API NÃO conta nada. Só contam a impressão visível (≥50 % da área por ≥1 s,
  medida no navegador) e o clique, ambos via token assinado de uso único por (navegação, posição, peça).
- A seleção é determinística por navegação (semente `nav` gerada em memória pelo site a cada página): reabrir a mesma resposta
  (StrictMode, remontagem, redimensionamento) não troca o anúncio nem duplica contagem.
"""
import hashlib
import random
import secrets
import time
from collections import Counter

from django.core import signing
from django.core.cache import caches
from django.db import transaction
from django.db.models import F, Prefetch, Q
from django.utils import timezone

from . import ad_rules
from .models import AdCampaign, AdCreative, AdMetricDaily, AdSettings
from .recaptcha import _ClientThrottle

SALT = "logos.ads.v1"
TOKEN_MAX_AGE = 6 * 3600
MIN_VISIBLE_AGE = 1  # segundos entre a entrega e a primeira impressão aceitável
MAX_REPEAT = 2  # a mesma campanha, no máximo, 2 vezes por página (e nunca em posições consecutivas)


class AdServeThrottle(_ClientThrottle):
    scope = "ad_serve"


class AdEventThrottle(_ClientThrottle):
    scope = "ad_event"


# ---------------- probabilidades (funções puras, testadas) ----------------
def probabilities(entries, strategy, share):
    """entries: [(prioridade, peso)]. Retorna a probabilidade teórica de cada campanha (soma 1).

    balanced : igual para todas.
    weighted : proporcional ao peso.
    priority : a faixa de maior prioridade PRESENTE recebe `share` %; as demais faixas dividem o restante em proporção ao seu
               nível de prioridade; dentro de cada faixa, proporcional ao peso. Faixa vazia não desperdiça oportunidades.
    """
    n = len(entries)
    if not n:
        return []
    if strategy == "balanced":
        return [1 / n] * n
    weights = [max(1, w) for _, w in entries]
    if strategy == "weighted":
        total = sum(weights)
        return [w / total for w in weights]
    levels = sorted({p for p, _ in entries}, reverse=True)
    group_p = {levels[0]: 1.0}
    if len(levels) > 1:
        top = share / 100
        group_p = {levels[0]: top}
        rest = levels[1:]
        total = sum(rest)
        for level in rest:
            group_p[level] = (1 - top) * level / total
    group_weight = Counter()
    for (p, _), w in zip(entries, weights):
        group_weight[p] += w
    return [group_p[p] * w / group_weight[p] for (p, _), w in zip(entries, weights)]


def choose_index(probs, rng):
    r = rng.random()
    acc = 0.0
    for index, p in enumerate(probs):
        acc += p
        if r < acc:
            return index
    return len(probs) - 1


# ---------------- elegibilidade ----------------
def serving_campaigns(now=None):
    now = now or timezone.now()
    live = (Q(starts_at__isnull=True) | Q(starts_at__lte=now)) & (Q(ends_at__isnull=True) | Q(ends_at__gt=now))
    creatives = AdCreative.objects.filter(active=True).select_related("image_desktop", "image_tablet", "image_mobile")
    return list(AdCampaign.objects.filter(state=AdCampaign.State.ACTIVE).filter(live).filter(Q(advertiser__isnull=True) | Q(advertiser__active=True))
                .prefetch_related(Prefetch("creatives", queryset=creatives), "placements"))


def image_for(creative, device):
    order = {"desktop": ("image_desktop",), "tablet": ("image_tablet", "image_desktop"), "mobile": ("image_mobile", "image_tablet", "image_desktop")}[device]
    for name in order:
        asset = getattr(creative, name)
        if asset:
            return asset
    return None


def usable_creatives(campaign, placement, page, device):
    """Peças da campanha que podem ocupar a posição neste módulo/dispositivo (ou lista vazia)."""
    if not getattr(campaign, f"show_{device}", False) or not getattr(placement, f"show_{device}", True):
        return []
    in_scope = campaign.everywhere or page in (campaign.modules or []) or placement.pk in {p.pk for p in campaign.placements.all()}
    if not in_scope:
        return []
    out = []
    for creative in campaign.creatives.all():
        asset = image_for(creative, device)
        if asset and asset.width and asset.height and ad_rules.fits(placement.format, asset.width / asset.height):
            out.append(creative)
    return out


# ---------------- tokens ----------------
def make_token(creative, placement_key, page, device, nonce, kind="b"):
    """kind: "b" = banner (destino da peça) · "c" = botão adicional (destino do botão). Os dois compartilham o `nonce`: um clique por exibição."""
    return signing.dumps({"c": creative.pk, "p": placement_key, "m": page, "d": device, "n": nonce, "t": int(time.time()), "k": kind}, salt=SALT, compress=True)


def read_token(token):
    try:
        data = signing.loads(token, salt=SALT, max_age=TOKEN_MAX_AGE)
    except signing.BadSignature:
        return None
    return data if isinstance(data, dict) and {"c", "p", "m", "d", "n", "t"} <= set(data) else None


def cta_destination(creative):
    return creative.cta_url or creative.target_url


def creative_payload(creative, token=None, cta_token=None):
    """Dados públicos da peça. `token` None = pré-visualização administrativa (links diretos, nada é contabilizado)."""
    from .admin_api.serializers import media_url, srcset_for

    def src(asset):
        return {"url": media_url(asset.file.name), "srcset": srcset_for(asset), "width": asset.width, "height": asset.height,
                "animated": asset.animated, "poster": media_url(asset.poster) if asset.animated and asset.poster else "",
                "duration_ms": asset.duration_ms if asset.animated else 0}

    sources = {device: src(image_for(creative, device)) for device in ad_rules.DEVICES}
    cta = None
    if creative.cta_enabled and creative.cta_text:
        destination = cta_destination(creative)
        cta = {"text": creative.cta_text, "bg": creative.cta_bg, "color": creative.cta_color, "shape": creative.cta_shape, "size": creative.cta_size,
               "position": creative.cta_position, "align": creative.cta_align, "effect": creative.cta_effect,
               "href": f"/api/ads/click/{cta_token}/" if cta_token else destination, "external": ad_rules.is_external(destination)}
    effect = {"name": creative.effect, "speed": creative.effect_speed, "repeats": creative.effect_repeats} if creative.effect != "none" else None
    return {
        "token": token, "alt": creative.alt_text, "title": creative.title, "sources": sources, "effect": effect, "cta": cta,
        "href": f"/api/ads/click/{token}/" if token else creative.target_url,
        "external": ad_rules.is_external(creative.target_url), "preview": token is None,
    }


# ---------------- resposta pública ----------------
def _pick(options, used, used_creatives, cfg, rng):
    """Escolhe (campanha, peça) entre as opções elegíveis, com as regras e probabilidades do rodízio. Não altera os contadores."""
    probs = probabilities([(c.priority, c.weight) for c, _ in options], cfg.strategy, cfg.priority_share)
    campaign, creatives = options[choose_index(probs, rng)]
    fresh = [c for c in creatives if c.pk not in used_creatives] or creatives
    if cfg.strategy == AdSettings.Strategy.BALANCED:
        creative = fresh[rng.randrange(len(fresh))]
    else:
        creative = fresh[choose_index(probabilities([(1, c.weight) for c in fresh], "weighted", 0), rng)]
    return campaign, creative


def block_size(allowed, previous, rng):
    """Quantidade de peças do bloco. Composição variável: sorteia entre as permitidas, evitando repetir a do bloco anterior."""
    if len(allowed) == 1:
        return allowed[0]
    options = [n for n in allowed if n != previous] or list(allowed)
    return options[rng.randrange(len(options))]


def public_ads(placements, page, device, nav, now=None):
    """Lista de posições (dados públicos) com o BLOCO de peças escolhido (`creatives`, na ordem de exibição; `creative` = a primeira) ou vazio.

    Cada peça é escolhida individualmente, com as mesmas regras de elegibilidade e rodízio de sempre. Dentro de um bloco nunca se repete a
    campanha (nem a peça) e se prefere anunciantes diferentes; se faltarem peças elegíveis, o bloco reduz (nunca enfraquece as restrições).
    """
    from .serializers import AdPlacementPublicSerializer

    cfg = AdSettings.load()
    placements = sorted(placements, key=lambda p: (p.order, p.key))
    rng = random.Random(f"{nav}|{page}") if nav else random.Random()
    campaigns = serving_campaigns(now)
    used, used_creatives, previous, previous_block, previous_size = Counter(), set(), None, set(), None
    rows = []
    for placement, data in zip(placements, AdPlacementPublicSerializer(placements, many=True).data):
        wanted = block_size(ad_rules.composition_for(placement, device), previous_size, rng)
        block, block_campaigns, block_advertisers = [], set(), set()
        for _ in range(wanted):
            options = []
            for campaign in campaigns:
                if used[campaign.pk] >= MAX_REPEAT or campaign.pk in block_campaigns or (not block and campaign.pk == previous):
                    continue
                creatives = usable_creatives(campaign, placement, page, device)
                if creatives:
                    options.append((campaign, creatives))
            options = [o for o in options if used[o[0].pk] == 0] or options  # prefere campanhas ainda não exibidas na página
            options = [o for o in options if o[0].advertiser_id is None or o[0].advertiser_id not in block_advertisers] or options  # e anunciantes diferentes
            options = [o for o in options if o[0].pk not in previous_block] or options  # e que não estavam no bloco anterior
            if not options:
                break
            campaign, creative = _pick(options, used, used_creatives, cfg, rng)
            used[campaign.pk] += 1
            used_creatives.add(creative.pk)
            block.append(creative)
            block_campaigns.add(campaign.pk)
            if campaign.advertiser_id is not None:
                block_advertisers.add(campaign.advertiser_id)
        item = dict(data)
        item["creatives"] = []
        for creative in block:
            nonce = hashlib.sha256(f"{nav}|{page}|{placement.key}|{creative.pk}".encode()).hexdigest()[:20] if nav else secrets.token_hex(10)
            item["creatives"].append(creative_payload(creative, make_token(creative, placement.key, page, device, nonce, "b"),
                                                      make_token(creative, placement.key, page, device, nonce, "c") if creative.cta_enabled and creative.cta_text else None))
        item["creative"] = item["creatives"][0] if block else None
        item["block"] = {"requested": wanted, "count": len(block)}
        if block:
            previous, previous_block, previous_size = block[-1].campaign_id, block_campaigns, len(block)
        else:
            previous, previous_block = None, set()
            if not cfg.reserve_empty:
                continue  # sem campanha elegível e sem reserva de espaço: a posição não ocupa lugar
        rows.append(item)
    return rows


# ---------------- métricas ----------------
def _count_once(prefix, nonce):
    """Idempotência por token em cache de arquivo compartilhado (temporário, sem tabela nem identificador de leitor)."""
    return caches["ratelimit"].add(f"{prefix}:{nonce}", 1, TOKEN_MAX_AGE)


def record(field, creative, placement_key, module, device):
    with transaction.atomic():
        row, _ = AdMetricDaily.objects.get_or_create(
            date=timezone.localdate(), creative=creative, placement_key=placement_key, device=device,
            defaults={"campaign_id": creative.campaign_id, "module": module})
        AdMetricDaily.objects.filter(pk=row.pk).update(**{field: F(field) + 1})


def register_impression(token, device=None, now=None):
    """True se contabilizou. Ignora silenciosamente token inválido, repetido, cedo demais ou com métricas desligadas."""
    data = read_token(token)
    if not data or int(time.time()) - int(data["t"]) < MIN_VISIBLE_AGE or not AdSettings.load().metrics_enabled:
        return False
    creative = AdCreative.objects.filter(pk=data["c"]).first()
    if not creative or not _count_once("adimp", data["n"]):
        return False
    record("visible_impressions", creative, data["p"], data["m"], device if device in ad_rules.DEVICES else data["d"])
    return True


def register_click(token):
    """Retorna o destino cadastrado (ou None). Conta no máximo um clique por token, sem alterar o destino."""
    data = read_token(token)
    if not data:
        return None
    creative = AdCreative.objects.filter(pk=data["c"]).first()
    if not creative:
        return None
    if AdSettings.load().metrics_enabled and _count_once("adclk", data["n"]):  # banner e botão compartilham o nonce: um clique por exibição
        record("clicks", creative, data["p"], data["m"], data["d"])
    return cta_destination(creative) if data.get("k") == "c" and creative.cta_enabled else creative.target_url
