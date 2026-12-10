"""Painel de Publicidade: anunciantes, campanhas, peças, configurações, simulador e desempenho (estatísticas próprias do portal)."""
import os
import re
from datetime import date, timedelta
from html import unescape

from django.db.models import Count, Q, Sum
from django.db.models.deletion import ProtectedError
from django.db.models.functions import Lower
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from .. import ad_rules, ad_serving
from ..models import AdCampaign, AdCreative, AdMetricDaily, AdPlacement, AdSettings, Advertiser, Article, MediaAsset, default_inarticle_settings
from rest_framework.parsers import FormParser, MultiPartParser

from . import ad_media, audit
from .images import ImageRejected
from .serializers import media_url, srcset_for
from .views import AdminMixin, AdminPagination, conflict

WORDS = re.compile(r"[^\W_]+", re.UNICODE)
REFERENCES = re.compile(r'<div class="references">.*?</div>', re.S | re.I)


def editorial_words(html):
    """Palavras do conteúdo editorial: sem tags, sem a lista final de referências (notas ficam em atributo, não contam)."""
    text = re.sub(r"<[^>]+>", " ", REFERENCES.sub(" ", html or ""))
    return len(WORDS.findall(unescape(text)))


def _asset_info(asset):
    if not asset:
        return None
    return {"id": asset.pk, "url": media_url(asset.file.name), "srcset": srcset_for(asset), "width": asset.width, "height": asset.height,
            "animated": asset.animated, "poster": media_url(asset.poster) if asset.animated and asset.poster else "", "frames": asset.frames,
            "duration_ms": asset.duration_ms, "size_bytes": asset.size_bytes, "format": os.path.splitext(asset.file.name)[1].lstrip(".").upper().replace("JPG", "JPEG")}


# ---------------- serializers ----------------
# Contato obrigatório do anunciante (melhoria 31). O modelo continua aceitando vazio: registros antigos permanecem válidos no banco.
ADVERTISER_REQUIRED = {"name": "Informe o nome ou a razão social.", "contact_name": "Informe o responsável.",
                       "email": "Informe o e-mail de contato.", "phone": "Informe o telefone de contato."}


def _required(message, **extra):
    return {"required": True, "allow_blank": False, "error_messages": {"required": message, "blank": message, "null": message, **extra}}


class AdvertiserSerializer(serializers.ModelSerializer):
    campaigns_count = serializers.SerializerMethodField()

    class Meta:
        model = Advertiser
        fields = ("id", "name", "trade_name", "contact_name", "email", "phone", "website", "notes", "active", "campaigns_count", "created_at", "updated_at")
        read_only_fields = ("id", "campaigns_count", "created_at", "updated_at")
        extra_kwargs = {name: _required(message, **({"invalid": "Informe um e-mail válido (ex.: nome@dominio.com.br)."} if name == "email" else {}))
                        for name, message in ADVERTISER_REQUIRED.items()}

    def get_campaigns_count(self, obj):
        total = getattr(obj, "campaigns_total", None)  # anotado na listagem (sem N+1)
        return obj.campaigns.count() if total is None else total

    def validate(self, attrs):
        # Edição de registro antigo incompleto: exige completar o contato, exceto quando só se ativa/desativa.
        if self.instance and set(attrs) != {"active"}:
            missing = {name: message for name, message in ADVERTISER_REQUIRED.items()
                       if not str(attrs.get(name, getattr(self.instance, name)) or "").strip()}
            if missing:
                raise serializers.ValidationError(missing)
        return attrs

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Informe o nome ou a razão social.")
        return value

    def validate_phone(self, value):
        try:
            return ad_rules.clean_phone(value)
        except ValueError as error:
            raise serializers.ValidationError(str(error))

    def validate_website(self, value):
        value = value.strip()
        if value:
            try:
                ad_rules.clean_target_url(value)
            except ValueError as error:
                raise serializers.ValidationError(str(error))
            if value.startswith("/"):
                raise serializers.ValidationError("Informe o endereço completo do site (http ou https).")
        return value


class AdCampaignSerializer(serializers.ModelSerializer):
    advertiser_name = serializers.SerializerMethodField()
    effective_state = serializers.SerializerMethodField()
    creatives_count = serializers.SerializerMethodField()
    placements = serializers.PrimaryKeyRelatedField(many=True, queryset=AdPlacement.objects.all(), required=False)

    class Meta:
        model = AdCampaign
        fields = ("id", "name", "advertiser", "advertiser_name", "kind", "description", "state", "effective_state", "starts_at", "ends_at", "priority", "weight",
                  "everywhere", "modules", "placements", "show_desktop", "show_tablet", "show_mobile", "notes", "creatives_count", "created_at", "updated_at")
        read_only_fields = ("id", "advertiser_name", "effective_state", "creatives_count", "created_at", "updated_at")
        extra_kwargs = {"priority": {"min_value": 1, "max_value": 5}, "weight": {"min_value": 1, "max_value": 100}}

    def get_advertiser_name(self, obj):
        return str(obj.advertiser) if obj.advertiser else ""

    def get_effective_state(self, obj):
        return obj.effective_state()

    def get_creatives_count(self, obj):
        creatives = list(obj.creatives.all())  # usa o prefetch da listagem (sem N+1)
        return {"total": len(creatives), "active": sum(1 for creative in creatives if creative.active)}

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Informe o nome da campanha.")
        return value

    def validate_modules(self, value):
        if not isinstance(value, list) or any(m not in ad_rules.PUBLIC_MODULES for m in value):
            raise serializers.ValidationError("Módulo inválido. Use somente módulos públicos do portal.")
        return sorted(set(value))

    def validate(self, attrs):
        inst = self.instance
        get = lambda name, default=None: attrs.get(name, getattr(inst, name, default) if inst else default)
        starts, ends = get("starts_at"), get("ends_at")
        if starts and ends and ends <= starts:
            raise serializers.ValidationError({"ends_at": "O encerramento deve ser posterior ao início."})
        if not (get("show_desktop", True) or get("show_tablet", True) or get("show_mobile", True)):
            raise serializers.ValidationError({"show_desktop": "Selecione ao menos um dispositivo."})
        if (not inst or {"kind", "advertiser"} & set(attrs)) and get("kind", AdCampaign.Kind.EXTERNAL) in ad_rules.KINDS_REQUIRING_ADVERTISER and not get("advertiser"):
            raise serializers.ValidationError({"advertiser": "Este tipo de campanha exige um anunciante. Selecione ou cadastre o anunciante (ou use um tipo próprio, como Produto próprio ou Institucional)."})
        state = get("state", AdCampaign.State.DRAFT)
        if state == AdCampaign.State.ACTIVE:
            if not inst or not inst.creatives.filter(active=True).exists():
                raise serializers.ValidationError({"state": "Cadastre ao menos uma peça ativa antes de ativar a campanha."})
            placements = attrs["placements"] if "placements" in attrs else list(inst.placements.all())
            if not (get("everywhere", False) or get("modules") or placements):
                raise serializers.ValidationError({"state": "Defina onde a campanha pode aparecer (todo o portal, módulos ou posições) antes de ativá-la."})
        return attrs


CTA_FIELDS = ("cta_enabled", "cta_text", "cta_bg", "cta_color", "cta_shape", "cta_size", "cta_position", "cta_align", "cta_url", "cta_effect")


class AdCreativeSerializer(serializers.ModelSerializer):
    images = serializers.SerializerMethodField()
    compatible = serializers.SerializerMethodField()
    warnings = serializers.SerializerMethodField()
    image_desktop = serializers.PrimaryKeyRelatedField(queryset=MediaAsset.objects.all())
    image_tablet = serializers.PrimaryKeyRelatedField(queryset=MediaAsset.objects.all(), allow_null=True, required=False)
    image_mobile = serializers.PrimaryKeyRelatedField(queryset=MediaAsset.objects.all(), allow_null=True, required=False)
    effect = serializers.ChoiceField(choices=list(ad_rules.EFFECTS), required=False)
    effect_speed = serializers.ChoiceField(choices=list(ad_rules.EFFECT_SPEEDS), required=False)
    effect_repeats = serializers.IntegerField(min_value=ad_rules.EFFECT_REPEATS[0], max_value=ad_rules.EFFECT_REPEATS[1], required=False)
    cta_shape = serializers.ChoiceField(choices=list(ad_rules.CTA_SHAPES), required=False)
    cta_size = serializers.ChoiceField(choices=list(ad_rules.CTA_SIZES), required=False)
    cta_position = serializers.ChoiceField(choices=list(ad_rules.CTA_POSITIONS), required=False)
    cta_align = serializers.ChoiceField(choices=list(ad_rules.CTA_ALIGNS), required=False)
    cta_effect = serializers.ChoiceField(choices=list(ad_rules.CTA_EFFECTS), required=False)
    cta_text = serializers.CharField(max_length=40, allow_blank=True, required=False)
    cta_url = serializers.CharField(max_length=500, allow_blank=True, required=False)

    class Meta:
        model = AdCreative
        fields = ("id", "campaign", "name", "image_desktop", "image_tablet", "image_mobile", "images", "compatible", "target_url", "alt_text", "title", "weight", "active",
                  "effect", "effect_speed", "effect_repeats", "animation_reviewed", *CTA_FIELDS, "warnings", "updated_at")
        read_only_fields = ("id", "images", "compatible", "warnings", "updated_at")
        extra_kwargs = {"weight": {"min_value": 1, "max_value": 100}}

    def get_images(self, obj):
        return {"desktop": _asset_info(obj.image_desktop), "tablet": _asset_info(obj.image_tablet), "mobile": _asset_info(obj.image_mobile)}

    def get_compatible(self, obj):
        """Formatos de posição compatíveis com a imagem usada em cada dispositivo."""
        out = {}
        for device in ad_rules.DEVICES:
            asset = ad_serving.image_for(obj, device)
            ratio = asset.width / asset.height if asset and asset.height else None
            out[device] = {"ratio": round(ratio, 2) if ratio else None, "formats": [key for key, _ in AdPlacement.Format.choices if ratio and ad_rules.fits(key, ratio)]}
        return out

    def get_warnings(self, obj):
        notes = []
        if obj.cta_enabled and ad_rules.HEX.fullmatch(obj.cta_bg or "") and ad_rules.HEX.fullmatch(obj.cta_color or ""):
            ratio = ad_rules.contrast_ratio(obj.cta_bg, obj.cta_color)
            if ratio < ad_rules.CTA_GOOD_CONTRAST:
                notes.append(f"Contraste do botão {ratio}:1, abaixo do recomendado ({ad_rules.CTA_GOOD_CONTRAST}:1).")
        for asset in (obj.image_desktop, obj.image_tablet, obj.image_mobile):
            if asset and asset.animated and not obj.animation_reviewed:
                notes.append("Peça animada ainda não revisada: confirme a revisão para poder ativá-la.")
                break
        return notes

    def validate_name(self, value):
        if not value.strip():
            raise serializers.ValidationError("Informe o nome da peça.")
        return value.strip()

    def validate_alt_text(self, value):
        if not value.strip():
            raise serializers.ValidationError("Informe o texto alternativo (acessibilidade).")
        return value.strip()

    def validate_target_url(self, value):
        try:
            return ad_rules.clean_target_url(value)
        except ValueError as error:
            raise serializers.ValidationError(str(error))

    def validate(self, attrs):
        inst = self.instance
        defaults = {"cta_enabled": False, "cta_text": "", "cta_bg": "#243b6b", "cta_color": "#ffffff", "cta_shape": "rounded", "cta_size": "md",
                    "cta_position": "below", "cta_align": "center", "cta_url": "", "cta_effect": "none"}
        get = lambda name: attrs.get(name, getattr(inst, name, defaults.get(name)) if inst else defaults.get(name))
        errors = {}
        if get("cta_enabled"):
            try:
                clean, _ = ad_rules.clean_cta({name: get(name) for name in CTA_FIELDS})
                attrs.update(clean)
            except ValueError as error:
                errors.update(error.args[0])
        else:  # botão desligado: mantém só valores válidos (URL do botão, se informada, também é verificada)
            if get("cta_url"):
                try:
                    attrs["cta_url"] = ad_rules.clean_target_url(get("cta_url"))
                except ValueError as error:
                    errors["cta_url"] = str(error)
        assets = [attrs[n] if n in attrs else getattr(inst, n, None) for n in ("image_desktop", "image_tablet", "image_mobile")]
        if attrs.get("active", inst.active if inst else True):
            if any(a and a.animated for a in assets) and not attrs.get("animation_reviewed", getattr(inst, "animation_reviewed", False)):
                errors["animation_reviewed"] = "Peça animada: assista à animação e confirme a revisão (sem flashes rápidos) para ativar a peça."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


# ---------------- viewsets ----------------
class _Audited:
    def perform_create(self, serializer):
        obj = serializer.save()
        audit.log_added(self.request, obj)

    def perform_update(self, serializer):
        obj = serializer.save()
        audit.log_changed(self.request, obj, f"Campos alterados: {', '.join(sorted(serializer.validated_data)) or 'nenhum'}.")


class AdsPagination(AdminPagination):
    """Anunciantes e campanhas: 10 por página (page_size opcional, no máximo 50)."""
    page_size = 10
    max_page_size = 50


def effective_state_filter(value, now):
    """Mesma regra de AdCampaign.effective_state, em forma de consulta (a regra não muda). None = valor desconhecido."""
    state = AdCampaign.State
    if value in (state.DRAFT, state.PAUSED, state.ARCHIVED):
        return Q(state=value)
    started = Q(starts_at__isnull=True) | Q(starts_at__lte=now)
    if value == "scheduled":
        return Q(state=state.ACTIVE, starts_at__gt=now)
    if value == "ended":
        return Q(state=state.ACTIVE) & started & Q(ends_at__lte=now)
    if value == "active":
        return Q(state=state.ACTIVE) & started & (Q(ends_at__isnull=True) | Q(ends_at__gt=now))
    return None


class AdvertiserViewSet(AdminMixin, _Audited, viewsets.ModelViewSet):
    perm_model = ("articles", "advertiser")
    serializer_class = AdvertiserSerializer
    pagination_class = AdsPagination
    filter_backends = []  # busca, filtro e ordenação são próprios (get_queryset)
    http_method_names = ["get", "post", "patch", "head", "options"]  # sem exclusão: o histórico é preservado (desative)

    def get_queryset(self):
        qs = Advertiser.objects.annotate(campaigns_total=Count("campaigns")).order_by(Lower("name"), "id")
        q = self.request.query_params.get("q", "").strip()[:100]
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(trade_name__icontains=q) | Q(contact_name__icontains=q) | Q(email__icontains=q))
        active = self.request.query_params.get("active")
        if active in ("true", "false"):
            qs = qs.filter(active=active == "true")
        return qs

    @action(detail=False)
    def choices(self, request):
        """Lista mínima para seletores: sem contatos nem observações."""
        return Response(list(Advertiser.objects.order_by(Lower("name"), "id").values("id", "name", "trade_name", "active")))


class AdCampaignViewSet(AdminMixin, _Audited, viewsets.ModelViewSet):
    perm_model = ("articles", "adcampaign")
    serializer_class = AdCampaignSerializer
    pagination_class = AdsPagination
    filter_backends = []
    http_method_names = ["get", "post", "patch", "head", "options"]  # arquive em vez de excluir

    def get_queryset(self):
        qs = AdCampaign.objects.select_related("advertiser").prefetch_related("creatives", "placements").order_by(Lower("name"), "id")
        p = self.request.query_params
        q = p.get("q", "").strip()[:100]
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(advertiser__name__icontains=q) | Q(advertiser__trade_name__icontains=q))
        effective = effective_state_filter(p.get("effective"), timezone.now())
        if effective is not None:
            qs = qs.filter(effective)
        for param, field in (("state", "state"), ("kind", "kind")):
            if p.get(param):
                qs = qs.filter(**{field: p[param]})
        if p.get("advertiser", "").isdigit():
            qs = qs.filter(advertiser_id=p["advertiser"])
        return qs

    @action(detail=False)
    def choices(self, request):
        return Response(list(AdCampaign.objects.order_by(Lower("name"), "id").values("id", "name")))


class AdCreativeViewSet(AdminMixin, _Audited, viewsets.ModelViewSet):
    perm_model = ("articles", "adcreative")
    serializer_class = AdCreativeSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = AdCreative.objects.select_related("image_desktop", "image_tablet", "image_mobile", "campaign")
        if self.request.query_params.get("campaign"):
            qs = qs.filter(campaign_id=self.request.query_params["campaign"])
        return qs

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        try:
            obj.delete()
        except ProtectedError:
            return conflict("creative_has_metrics", "Esta peça tem estatísticas registradas e não pode ser excluída. Desative-a para preservar o histórico.")
        audit.log_deleted(request, obj)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdCreativeUploadView(AdminMixin, APIView):
    """Envio do arquivo da peça (JPG, PNG, WebP, GIF ou WebP animado). Valida o conteúdo real; não cria a peça, só o arquivo."""
    perm_model = ("articles", "adcreative")
    parser_classes = [MultiPartParser, FormParser]
    action = "upload"
    action_perms = {"upload": ["articles.add_adcreative"]}

    def get_throttles(self):
        from .views import UploadThrottle
        return [UploadThrottle()]

    def post(self, request):
        upload = request.FILES.get("file")
        if not upload:
            return Response({"detail": "Selecione o arquivo da peça."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            asset, created, warning = ad_media.create_creative_asset(upload, request.user, alt=str(request.data.get("alt_text", "")))
        except ImageRejected as error:
            return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        if created:
            audit.log_added(request, asset, f"Arquivo de peça publicitária enviado ({asset.width}×{asset.height}, {asset.size_bytes // 1024} KB{', animado' if asset.animated else ''}).")
        return Response({**_asset_info(asset), "alt_text": asset.alt_text, "duplicate": not created, "warning": warning}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


# ---------------- configurações, simulador e desempenho ----------------
def settings_payload(cfg):
    return {"inarticle": cfg.inarticle, "defaults": default_inarticle_settings(), "strategy": cfg.strategy, "strategies": [{"value": v, "label": l} for v, l in AdSettings.Strategy.choices],
            "priority_share": cfg.priority_share, "reserve_empty": cfg.reserve_empty, "metrics_enabled": cfg.metrics_enabled,
            "breakpoints": ad_rules.BREAKPOINTS, "updated_at": cfg.updated_at}


class AdSettingsView(AdminMixin, APIView):
    perm_model = ("articles", "adsettings")

    def get(self, request):
        return Response(settings_payload(AdSettings.load()))

    def patch(self, request):
        cfg, data = AdSettings.load(), request.data
        errors = {}
        if "inarticle" in data:
            try:
                cfg.inarticle = ad_rules.clean_inarticle(data["inarticle"])
            except ValueError as error:
                errors["inarticle"] = str(error)
        if "strategy" in data:
            if data["strategy"] not in AdSettings.Strategy.values:
                errors["strategy"] = "Estratégia inválida."
            else:
                cfg.strategy = data["strategy"]
        if "priority_share" in data:
            share = data["priority_share"]
            if isinstance(share, bool) or not isinstance(share, int) or not 1 <= share <= 99:
                errors["priority_share"] = "Use um número inteiro de 1 a 99."
            else:
                cfg.priority_share = share
        for flag in ("reserve_empty", "metrics_enabled"):
            if flag in data:
                if not isinstance(data[flag], bool):
                    errors[flag] = "Valor inválido."
                else:
                    setattr(cfg, flag, data[flag])
        if errors:
            return Response(errors, status=status.HTTP_400_BAD_REQUEST)
        cfg.save()
        audit.log_changed(request, cfg, "Configurações de publicidade alteradas.")
        return Response(settings_payload(cfg))


class AdSettingsRestoreView(AdminMixin, APIView):
    """Restaura só a publicidade interna dos artigos aos valores padrão. Não toca em campanhas, anunciantes ou posições."""
    perm_model = ("articles", "adsettings")
    action = "restore"
    action_perms = {"restore": ["articles.change_adsettings"]}

    def post(self, request):
        cfg = AdSettings.load()
        cfg.inarticle = default_inarticle_settings()
        cfg.save(update_fields=["inarticle", "updated_at"])
        audit.log_changed(request, cfg, "Publicidade interna dos artigos restaurada aos valores padrão.")
        return Response(settings_payload(cfg))


class AdSimulateView(AdminMixin, APIView):
    """Estimativa dos máximos por dispositivo com os valores informados (mesmo não salvos). Não grava nada nem gera impressões."""
    perm_model = ("articles", "adsettings")
    action = "simulate"
    action_perms = {"simulate": ["articles.view_adsettings"]}  # só cálculo: basta poder consultar as configurações

    def post(self, request):
        data = request.data
        try:
            config = ad_rules.clean_inarticle(data["inarticle"]) if data.get("inarticle") else AdSettings.load().inarticle
        except ValueError as error:
            return Response({"inarticle": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        article = None
        if data.get("article"):
            article = Article.objects.filter(pk=data["article"]).first()
            if not article:
                return Response({"article": "Artigo não encontrado."}, status=status.HTTP_400_BAD_REQUEST)
            words = editorial_words(article.content)
        else:
            words = data.get("words")
            if isinstance(words, bool) or not isinstance(words, int) or not 0 <= words <= 200000:
                return Response({"words": "Informe a quantidade de palavras (0 a 200.000)."}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"words": words, "article": article.title if article else None, "result": ad_rules.simulate(words, config),
                         "note": "Valores máximos. A quantidade efetiva depende das posições ativas, das campanhas elegíveis e dos pontos adequados de inserção."})


def _day(value, default):
    try:
        return date.fromisoformat(value) if value else default
    except ValueError:
        return default


class AdReportView(AdminMixin, APIView):
    """Desempenho: impressões visíveis, cliques e CTR (estatísticas próprias, não certificadas). Só dados reais registrados."""
    perm_model = ("articles", "admetricdaily")

    def get(self, request):
        p = request.query_params
        until = _day(p.get("until"), timezone.localdate())
        since = _day(p.get("since"), until - timedelta(days=29))
        if since > until or (until - since).days > 366:
            return Response({"detail": "Período inválido (máximo de 366 dias)."}, status=status.HTTP_400_BAD_REQUEST)
        qs = AdMetricDaily.objects.filter(date__gte=since, date__lte=until)
        for param, field in (("campaign", "campaign_id"), ("advertiser", "campaign__advertiser_id"), ("creative", "creative_id"), ("placement", "placement_key"), ("module", "module"), ("device", "device")):
            if p.get(param):
                qs = qs.filter(**{field: p[param]})

        def rows(*fields):
            out = []
            for row in qs.values(*fields).annotate(impressions=Sum("visible_impressions"), clicks=Sum("clicks")).order_by(*fields):
                row["ctr"] = round(row["clicks"] / row["impressions"] * 100, 2) if row["impressions"] else None
                out.append(row)
            return out

        totals = qs.aggregate(impressions=Sum("visible_impressions"), clicks=Sum("clicks"))
        impressions, clicks = totals["impressions"] or 0, totals["clicks"] or 0
        by_campaign = rows("campaign_id", "campaign__name")
        names = {c.pk: c.name for c in AdCreative.objects.filter(pk__in={r["creative_id"] for r in qs.values("creative_id")})}
        by_creative = [{**r, "creative_name": names.get(r["creative_id"], "")} for r in rows("creative_id")]
        now = timezone.now()
        campaigns = list(AdCampaign.objects.all())
        counts = {}
        for c in campaigns:
            counts[c.effective_state(now)] = counts.get(c.effective_state(now), 0) + 1
        return Response({
            "period": {"since": since, "until": until},
            "summary": {"advertisers": Advertiser.objects.count(), "campaigns": counts, "impressions": impressions, "clicks": clicks,
                        "ctr": round(clicks / impressions * 100, 2) if impressions else None},
            "by_campaign": by_campaign, "by_creative": by_creative, "by_placement": rows("placement_key"), "by_module": rows("module"),
            "by_device": rows("device"), "by_day": rows("date"),
            "criteria": "Impressão visível: pelo menos 50% da área do anúncio visível por 1 segundo contínuo, com a aba em primeiro plano. Estatística própria do portal, não certificada por terceiros. Sem valores de receita.",
        })
