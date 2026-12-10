import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import IntegrityError, models, transaction
from django.db.models import Max, Q
from django.utils import timezone

from .admin_api.sanitizer import plain_text, sanitize_html

# Chaves de ícones Lucide aceitas em Category.icon (o frontend mapeia a chave para o componente).
CATEGORY_ICON_CHOICES = [
    ("book-open", "Livro aberto"),
    ("history", "História"),
    ("feather", "Pena"),
    ("clock", "Relógio"),
    ("landmark", "Instituição"),
    ("scroll", "Pergaminho"),
    ("library", "Biblioteca"),
    ("globe", "Mundo"),
    ("cross", "Cruz"),
]


class Category(models.Model):
    name = models.CharField("Nome", max_length=100, unique=True)
    slug = models.SlugField("Identificador na URL", unique=True)
    description = models.TextField("Descrição", blank=True)
    icon = models.CharField("Ícone", max_length=40, blank=True, choices=CATEGORY_ICON_CHOICES, help_text="Sem ícone escolhido, o site usa um ícone genérico.")
    order = models.PositiveSmallIntegerField("Ordem de exibição", default=0)

    class Meta:
        ordering = ["order", "name"]
        verbose_name = "categoria"
        verbose_name_plural = "categorias"

    def __str__(self):
        return self.name


class Theme(models.Model):
    category = models.ForeignKey(Category, verbose_name="Categoria", related_name="themes", on_delete=models.PROTECT)
    name = models.CharField("Nome", max_length=140)
    slug = models.SlugField("Identificador na URL", unique=True)
    description = models.TextField("Descrição", blank=True)
    cover = models.ImageField("Imagem de capa", upload_to="themes/", blank=True)
    featured = models.BooleanField("Em destaque", default=False)
    youtube_playlist_url = models.URLField("Playlist da série no YouTube", max_length=300, blank=True, help_text="Opcional. O tema equivale à série do canal.")
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Capa (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cover_alt = models.CharField("Texto alternativo da capa", max_length=220, blank=True)
    cover_credit = models.CharField("Crédito da capa", max_length=200, blank=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "tema"
        verbose_name_plural = "temas"

    def __str__(self):
        return self.name


class Article(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Rascunho"
        REVIEW = "review", "Em revisão"
        PUBLISHED = "published", "Publicado"

    theme = models.ForeignKey(Theme, verbose_name="Tema", related_name="articles", on_delete=models.PROTECT)
    title = models.CharField("Título", max_length=220)
    slug = models.SlugField("Identificador na URL", unique=True, max_length=240)
    author = models.CharField("Autor", max_length=120, default="W. Martins")
    article_number = models.PositiveIntegerField(
        "Número do artigo no tema", blank=True, validators=[MinValueValidator(1)],
        help_text="Posição do artigo dentro do tema. Deixe em branco para usar o próximo número disponível.",
    )
    subtitle = models.CharField("Subtítulo", max_length=240, blank=True)
    excerpt = models.TextField("Resumo", max_length=500)
    content = models.TextField("Conteúdo (HTML)")
    cover = models.ImageField("Imagem de capa", upload_to="articles/", blank=True)
    cover_alt = models.CharField("Texto alternativo da capa", max_length=220, blank=True)
    cover_credit = models.CharField("Crédito da capa", max_length=200, blank=True)
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Capa (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    youtube_url = models.URLField("URL do vídeo no YouTube", blank=True)
    video_duration = models.CharField("Duração do vídeo", max_length=20, blank=True)
    youtube_season = models.PositiveSmallIntegerField("Temporada no YouTube", null=True, blank=True, validators=[MinValueValidator(1)])
    youtube_episode = models.PositiveSmallIntegerField("Episódio no YouTube", null=True, blank=True, validators=[MinValueValidator(1)])
    references = models.TextField("Fontes e referências", blank=True)
    seo_title = models.CharField("Título para buscadores", max_length=60, blank=True)
    seo_description = models.CharField("Descrição para buscadores", max_length=160, blank=True)
    canonical_url = models.URLField("URL canônica", blank=True)
    tags = models.CharField("Etiquetas", max_length=300, blank=True)
    status = models.CharField("Situação", max_length=12, choices=Status.choices, default=Status.DRAFT)
    featured = models.BooleanField("Em destaque", default=False)
    allow_comments = models.BooleanField("Permitir comentários", default=True)
    published_at = models.DateTimeField("Publicado em", null=True, blank=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    reading_time = models.PositiveSmallIntegerField("Tempo de leitura (min)", default=5)
    views = models.PositiveIntegerField("Visualizações", default=0, editable=False)

    class Meta:
        ordering = ["-published_at"]
        verbose_name = "artigo"
        verbose_name_plural = "artigos"
        permissions = [("publish_article", "Pode publicar e despublicar artigos")]
        constraints = [
            models.UniqueConstraint(fields=["theme", "article_number"], name="unique_article_number_per_theme", violation_error_message="Já existe um artigo com este número neste tema."),
            models.CheckConstraint(condition=Q(article_number__gte=1), name="article_number_gte_1", violation_error_message="O número do artigo deve ser maior ou igual a 1."),
            models.CheckConstraint(condition=Q(youtube_season__isnull=True) | Q(youtube_season__gte=1), name="youtube_season_null_or_gte_1", violation_error_message="A temporada deve ser maior ou igual a 1."),
            models.CheckConstraint(condition=Q(youtube_episode__isnull=True) | Q(youtube_episode__gte=1), name="youtube_episode_null_or_gte_1", violation_error_message="O episódio deve ser maior ou igual a 1."),
        ]
        indexes = [models.Index(fields=["status", "-published_at"]), models.Index(fields=["theme", "article_number"], name="articles_ar_theme_number_idx")]

    def __str__(self):
        return f"{self.theme} nº {self.article_number} — {self.title}"

    @staticmethod
    def next_article_number(theme_id):
        """Próximo número disponível no tema: maior número existente (qualquer situação, inclusive rascunhos) + 1."""
        return (Article.objects.filter(theme_id=theme_id).aggregate(m=Max("article_number"))["m"] or 0) + 1

    def clean(self):
        super().clean()
        if self.theme_id is None:
            return
        if self.article_number is None:
            if self.pk:
                raise ValidationError({"article_number": "Informe o número do artigo no tema."})
            return  # em artigos novos, o próximo número é atribuído ao salvar
        clash = Article.objects.filter(theme_id=self.theme_id, article_number=self.article_number).exclude(pk=self.pk).exists()
        if clash:
            raise ValidationError({"article_number": f"Já existe o artigo nº {self.article_number} no tema “{self.theme}”. Próximo número disponível: {self.next_article_number(self.theme_id)}."})

    def save(self, *args, **kwargs):
        if self.status == self.Status.PUBLISHED and not self.published_at:
            self.published_at = timezone.now()
        self.content = sanitize_html(self.content)  # todo caminho de gravação (painel, Django Admin, comandos) passa pela sanitização
        self.reading_time = max(1, round(len(self.content.split()) / 220))
        if self.article_number is not None:
            return super().save(*args, **kwargs)
        # Atribuição automática: trava a linha do tema para serializar gravações concorrentes;
        # a constraint única do banco continua sendo a barreira final (uma nova tentativa em caso de corrida).
        for attempt in range(3):
            try:
                with transaction.atomic():
                    Theme.objects.select_for_update().get(pk=self.theme_id)
                    self.article_number = self.next_article_number(self.theme_id)
                    return super().save(*args, **kwargs)
            except IntegrityError:
                self.article_number = None
                if attempt == 2:
                    raise


class NewsletterSubscriber(models.Model):
    email = models.EmailField(unique=True)
    consent = models.BooleanField(default=False)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)


class ContactMessage(models.Model):
    name = models.CharField(max_length=120)
    email = models.EmailField()
    subject = models.CharField(max_length=180)
    message = models.TextField()
    privacy_consent = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    read = models.BooleanField(default=False)


class ArticleView(models.Model):
    article = models.ForeignKey(Article, related_name="unique_views", on_delete=models.CASCADE)
    visitor_hash = models.CharField(max_length=64)
    viewed_on = models.DateField(default=timezone.localdate)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["article", "visitor_hash", "viewed_on"], name="unique_daily_article_view")]
        indexes = [models.Index(fields=["article", "viewed_on"])]


class SavedArticle(models.Model):
    """Artigo salvo (favorito) por um leitor. Base da futura área "Artigos salvos"."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="saved_articles", on_delete=models.CASCADE)
    article = models.ForeignKey(Article, related_name="saved_by", on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "artigo salvo"
        verbose_name_plural = "artigos salvos"
        ordering = ["-created_at", "-id"]
        constraints = [models.UniqueConstraint(fields=["user", "article"], name="unique_saved_article_per_user")]

    def __str__(self):
        return f"{self.user_id} → {self.article_id}"


class Comment(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Aguardando moderação"
        APPROVED = "approved", "Aprovado"
        REJECTED = "rejected", "Rejeitado"

    article = models.ForeignKey(Article, related_name="comments", on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="article_comments", on_delete=models.CASCADE)
    parent = models.ForeignKey("self", related_name="replies", on_delete=models.CASCADE, null=True, blank=True)
    content = models.TextField(max_length=2000)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.user} — {self.article}"


class MediaAsset(models.Model):
    """Imagem da biblioteca: somente versões processadas em WebP (o arquivo enviado não é mantido)."""

    file = models.ImageField("Arquivo principal (WebP)", upload_to="library/%Y/%m/", max_length=200)
    width = models.PositiveIntegerField("Largura", default=0)
    height = models.PositiveIntegerField("Altura", default=0)
    variants = models.JSONField("Variantes", default=dict, blank=True)  # {"480": "library/2026/12/abc-480.webp", ...}
    size_bytes = models.PositiveIntegerField("Tamanho (bytes)", default=0)
    sha256 = models.CharField("Impressão digital do envio", max_length=64, unique=True)
    original_name = models.CharField("Nome original", max_length=200, blank=True)
    alt_text = models.CharField("Texto alternativo", max_length=220, blank=True)
    caption = models.CharField("Legenda", max_length=300, blank=True)
    credit = models.CharField("Crédito", max_length=200, blank=True)
    source_url = models.URLField("Fonte da imagem", blank=True)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="Enviada por", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField("Enviada em", auto_now_add=True)
    # Peças publicitárias animadas (GIF/WebP animado enviados pelo anunciante): arquivo original preservado + quadro estático (poster).
    animated = models.BooleanField("Animada", default=False)
    poster = models.CharField("Quadro estático (WebP)", max_length=200, blank=True)
    frames = models.PositiveSmallIntegerField("Quadros", default=1)
    duration_ms = models.PositiveIntegerField("Duração de um ciclo (ms)", default=0)

    class Meta:
        ordering = ["-created_at", "-id"]
        verbose_name = "imagem"
        verbose_name_plural = "imagens"

    def __str__(self):
        return self.original_name or self.file.name


class ArticleRevision(models.Model):
    """Versão anterior do artigo, guardada antes de cada alteração relevante (últimas 30 por artigo)."""

    class Kind(models.TextChoices):
        MANUAL = "manual", "Salvamento manual"
        AUTOSAVE = "autosave", "Salvamento automático"
        PUBLISH = "publish", "Publicação"
        RESTORE = "restore", "Antes de restaurar"

    article = models.ForeignKey(Article, related_name="revisions", on_delete=models.CASCADE)
    title = models.CharField(max_length=220)
    content = models.TextField()
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.MANUAL)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["article", "-created_at"])]


class AdminSession(models.Model):
    """Autorização administrativa do painel: duração máxima, inatividade e revogação validadas no backend.

    Independente da sessão do Django Admin e do token do site. Guarda apenas o hash da chave.
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="admin_sessions", on_delete=models.CASCADE)
    key_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    last_activity_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True, blank=True)
    ip = models.CharField(max_length=45, blank=True)
    user_agent = models.CharField(max_length=200, blank=True)

    class Meta:
        indexes = [models.Index(fields=["user", "revoked_at"])]


class UserSession(models.Model):
    """Sessão de um usuário do portal em um dispositivo (ver articles/user_sessions.py). Guarda apenas o hash da chave."""

    public_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="user_sessions", on_delete=models.CASCADE)
    key_hash = models.CharField(max_length=64, unique=True)
    auth_hash = models.CharField(max_length=128)  # muda quando a senha muda
    created_at = models.DateTimeField(default=timezone.now)
    last_used_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    device = models.CharField(max_length=80, blank=True)

    class Meta:
        verbose_name = "Sessão de usuário"
        verbose_name_plural = "Sessões de usuários"


class LoginAttempt(models.Model):
    """Tentativas de login malsucedidas (somente hash do e-mail e IP) para limitação temporária."""

    email_hash = models.CharField(max_length=64, db_index=True)
    ip = models.CharField(max_length=45, db_index=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)


class HomeSettings(models.Model):
    """Configuração editorial da Home (registro único, pk=1)."""
    featured_article = models.ForeignKey(Article, verbose_name="Publicação em destaque", null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                                         help_text="Sem escolha (ou se o artigo deixar de estar publicado), a Home usa o artigo marcado como destaque mais recente ou o último publicado.")
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        verbose_name = "Configuração da página inicial"
        verbose_name_plural = "Configuração da página inicial"

    def __str__(self):
        return "Página inicial"

    @classmethod
    def load(cls):
        return cls.objects.get_or_create(pk=1)[0]


class AdPlacement(models.Model):
    """Posição publicitária identificada. Nesta fase só existe a reserva visual: não há código de rede de anúncios."""
    key = models.SlugField("Identificador", max_length=40, unique=True)
    label = models.CharField("Nome", max_length=80)
    location = models.CharField("Localização", max_length=160, blank=True)
    active = models.BooleanField("Ativo", default=False, help_text="Desativado, o espaço não ocupa lugar na página.")
    desktop_size = models.CharField("Formato no computador", max_length=60, blank=True)
    mobile_size = models.CharField("Formato no celular", max_length=60, blank=True)
    min_height_desktop = models.PositiveSmallIntegerField("Altura reservada no computador (px)", default=90)
    min_height_mobile = models.PositiveSmallIntegerField("Altura reservada no celular (px)", default=100)
    order = models.PositiveSmallIntegerField("Ordem", default=0)
    # Fase 01 da infraestrutura publicitária (formato, dimensões, dispositivos e regras de exibição).
    class Format(models.TextChoices):
        LEADERBOARD_L = "970x90", "970 × 90"
        BILLBOARD = "970x250", "970 × 250"
        LEADERBOARD = "728x90", "728 × 90"
        SKYSCRAPER = "160x600", "160 × 600"
        HALF_PAGE = "300x600", "300 × 600"
        RECTANGLE = "300x250", "300 × 250"
        LARGE_RECTANGLE = "336x280", "336 × 280"
        MOBILE_BANNER = "320x50", "320 × 50"
        LARGE_MOBILE = "320x100", "320 × 100"
        RESPONSIVE = "responsive", "Responsivo"
        IN_FEED = "in-feed", "In-feed"
        IN_ARTICLE = "in-article", "In-article"
    format = models.CharField("Formato", max_length=16, choices=Format.choices, default=Format.RESPONSIVE)
    width = models.PositiveSmallIntegerField("Largura reservada (px)", null=True, blank=True, help_text="Vazio: ocupa a largura disponível, até o limite da posição.")
    min_height_tablet = models.PositiveSmallIntegerField("Altura reservada no tablet (px)", null=True, blank=True, help_text="Vazio: usa a altura do computador.")
    show_desktop = models.BooleanField("Exibir no computador", default=True)
    show_tablet = models.BooleanField("Exibir no tablet", default=True)
    show_mobile = models.BooleanField("Exibir no celular", default=True)
    min_viewport = models.PositiveSmallIntegerField("Largura mínima da tela (px)", default=0)
    pages = models.JSONField("Páginas autorizadas (posições globais)", default=list, blank=True)
    section = models.CharField("Seção", max_length=120, blank=True)
    priority = models.PositiveSmallIntegerField("Prioridade", default=50, help_text="1 a 100; maior prevalece quando duas posições disputam o mesmo ponto.")
    min_content = models.PositiveIntegerField("Conteúdo mínimo", default=0, help_text="Itens na listagem, ou palavras do artigo nas posições internas de leitura.")
    # Composição por dispositivo: {"desktop": {"mode": "single|double|triple|auto", "allowed": [1, 2, 3]}, ...}. Vazio = anúncio único (padrão).
    composition = models.JSONField("Composição por dispositivo", default=dict, blank=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        ordering = ["order", "key"]
        verbose_name = "Espaço publicitário"
        verbose_name_plural = "Espaços publicitários"

    def __str__(self):
        return self.label


def default_inarticle_settings():
    """Publicidade interna dos artigos por dispositivo (valores iniciais; editáveis no painel)."""
    return {
        "desktop": {"enabled": True, "first": 400, "gap": 400, "max": 9},
        "tablet": {"enabled": True, "first": 400, "gap": 400, "max": 8},
        "mobile": {"enabled": True, "first": 400, "gap": 400, "max": 6},
    }


class Advertiser(models.Model):
    """Anunciante ou responsável por campanhas. Dados administrativos: nunca expostos pelas APIs públicas."""
    name = models.CharField("Nome ou razão social", max_length=160)
    trade_name = models.CharField("Nome comercial", max_length=160, blank=True)
    contact_name = models.CharField("Responsável", max_length=120, blank=True)
    email = models.EmailField("E-mail de contato", blank=True)
    phone = models.CharField("Telefone de contato", max_length=40, blank=True)
    website = models.CharField("Site institucional", max_length=300, blank=True)
    notes = models.TextField("Observações administrativas", blank=True)
    active = models.BooleanField("Ativo", default=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        verbose_name = "anunciante"
        verbose_name_plural = "anunciantes"

    def __str__(self):
        return self.trade_name or self.name


class AdCampaign(models.Model):
    """Campanha publicitária própria. `state` é a decisão manual; a situação efetiva também depende das datas (ver effective_state)."""

    class Kind(models.TextChoices):
        EXTERNAL = "external", "Anunciante externo"
        BOOK = "book", "Divulgação de livro"
        PUBLISHER = "publisher", "Editora"
        BOOKSTORE = "bookstore", "Livraria"
        COURSE = "course", "Curso ou produto educacional"
        OWN = "own", "Produto próprio"
        EBOOK = "ebook", "E-book"
        AFFILIATE = "affiliate", "Link de afiliado"
        INSTITUTIONAL = "institutional", "Institucional"

    class State(models.TextChoices):
        DRAFT = "draft", "Rascunho"
        ACTIVE = "active", "Ativa"
        PAUSED = "paused", "Pausada"
        ARCHIVED = "archived", "Arquivada"

    name = models.CharField("Nome", max_length=160)
    advertiser = models.ForeignKey(Advertiser, verbose_name="Anunciante", null=True, blank=True, on_delete=models.PROTECT, related_name="campaigns")
    kind = models.CharField("Tipo", max_length=14, choices=Kind.choices, default=Kind.EXTERNAL)
    description = models.TextField("Descrição administrativa", blank=True)
    state = models.CharField("Situação manual", max_length=10, choices=State.choices, default=State.DRAFT)
    starts_at = models.DateTimeField("Início", null=True, blank=True, help_text="Vazio: sem data de início.")
    ends_at = models.DateTimeField("Encerramento", null=True, blank=True, help_text="Vazio: campanha permanente.")
    priority = models.PositiveSmallIntegerField("Prioridade", default=3, help_text="1 (menor) a 5 (maior): define a faixa no rodízio por prioridade.")
    weight = models.PositiveSmallIntegerField("Peso no rodízio", default=1, help_text="1 a 100: proporção relativa de seleção.")
    everywhere = models.BooleanField("Exibir em todo o portal", default=False)
    modules = models.JSONField("Módulos autorizados", default=list, blank=True)
    placements = models.ManyToManyField(AdPlacement, verbose_name="Posições autorizadas", blank=True, related_name="campaigns")
    show_desktop = models.BooleanField("Computador", default=True)
    show_tablet = models.BooleanField("Tablet", default=True)
    show_mobile = models.BooleanField("Celular", default=True)
    notes = models.TextField("Observações internas", blank=True)
    created_at = models.DateTimeField("Criada em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizada em", auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        verbose_name = "campanha publicitária"
        verbose_name_plural = "campanhas publicitárias"
        constraints = [
            models.CheckConstraint(condition=models.Q(ends_at__isnull=True) | models.Q(starts_at__isnull=True) | models.Q(ends_at__gt=models.F("starts_at")), name="adcampaign_ends_after_starts"),
            models.CheckConstraint(condition=models.Q(weight__gte=1, weight__lte=100), name="adcampaign_weight_1_100"),
            models.CheckConstraint(condition=models.Q(priority__gte=1, priority__lte=5), name="adcampaign_priority_1_5"),
        ]
        indexes = [models.Index(fields=["state", "starts_at", "ends_at"], name="adcampaign_window_idx")]

    def __str__(self):
        return self.name

    def effective_state(self, now=None):
        """draft/paused/archived (manual) ou scheduled/active/ended (pela data). Sem tarefa agendada."""
        now = now or timezone.now()
        if self.state != self.State.ACTIVE:
            return self.state
        if self.starts_at and now < self.starts_at:
            return "scheduled"
        if self.ends_at and now >= self.ends_at:
            return "ended"
        return "active"


class AdCreative(models.Model):
    """Peça publicitária (banner) de uma campanha. As imagens vêm da biblioteca de mídia (sem binários no banco)."""
    campaign = models.ForeignKey(AdCampaign, on_delete=models.PROTECT, related_name="creatives")
    name = models.CharField("Nome da peça", max_length=160)
    image_desktop = models.ForeignKey(MediaAsset, verbose_name="Imagem para computador", on_delete=models.PROTECT, related_name="+")
    image_tablet = models.ForeignKey(MediaAsset, verbose_name="Imagem para tablet", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    image_mobile = models.ForeignKey(MediaAsset, verbose_name="Imagem para celular", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    target_url = models.CharField("Destino", max_length=500)
    alt_text = models.CharField("Texto alternativo", max_length=220)
    title = models.CharField("Título acessível", max_length=160, blank=True)
    weight = models.PositiveSmallIntegerField("Peso", default=1)
    active = models.BooleanField("Ativa", default=True)
    # Efeito adicional opcional (CSS seguro; desligado por padrão). Nunca infinito: no máximo 3 repetições.
    effect = models.CharField("Efeito adicional", max_length=10, default="none")
    effect_speed = models.CharField("Velocidade do efeito", max_length=8, default="slow")
    effect_repeats = models.PositiveSmallIntegerField("Repetições do efeito", default=2)
    animation_reviewed = models.BooleanField("Animação revisada", default=False, help_text="O administrador confirma que a peça animada foi vista e não tem flashes rápidos.")
    # Botão adicional (CTA) INDIVIDUAL da peça: desligado por padrão; o banner inteiro continua clicável.
    cta_enabled = models.BooleanField("Botão adicional", default=False)
    cta_text = models.CharField("Texto do botão", max_length=40, blank=True)
    cta_bg = models.CharField("Cor de fundo do botão", max_length=7, default="#243b6b")
    cta_color = models.CharField("Cor do texto do botão", max_length=7, default="#ffffff")
    cta_shape = models.CharField("Formato do botão", max_length=8, default="rounded")
    cta_size = models.CharField("Tamanho do botão", max_length=2, default="md")
    cta_position = models.CharField("Posição do botão", max_length=14, default="below")
    cta_align = models.CharField("Alinhamento do botão", max_length=6, default="center")
    cta_url = models.CharField("Destino do botão", max_length=500, blank=True, help_text="Vazio: usa o destino da peça.")
    cta_effect = models.CharField("Efeito do botão", max_length=8, default="none")
    created_at = models.DateTimeField("Criada em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizada em", auto_now=True)

    class Meta:
        ordering = ["campaign_id", "id"]
        verbose_name = "peça publicitária"
        verbose_name_plural = "peças publicitárias"
        constraints = [models.CheckConstraint(condition=models.Q(weight__gte=1, weight__lte=100), name="adcreative_weight_1_100")]

    def __str__(self):
        return self.name


class AdSettings(models.Model):
    """Configuração da publicidade (registro único, pk=1): internos por dispositivo, estratégia do rodízio e métricas."""

    class Strategy(models.TextChoices):
        BALANCED = "balanced", "Rodízio equilibrado"
        WEIGHTED = "weighted", "Rodízio por peso"
        PRIORITY = "priority", "Rodízio por prioridade e peso"

    inarticle = models.JSONField("Publicidade interna dos artigos", default=default_inarticle_settings)
    strategy = models.CharField("Estratégia do rodízio", max_length=10, choices=Strategy.choices, default=Strategy.PRIORITY)
    priority_share = models.PositiveSmallIntegerField("Parcela da faixa de maior prioridade (%)", default=85)
    reserve_empty = models.BooleanField("Reservar espaço quando não há campanha elegível", default=True,
                                        help_text="Modo de diagramação: o espaço aparece como “Publicidade / Espaço reservado”. Desligado, posições sem campanha não ocupam lugar.")
    metrics_enabled = models.BooleanField("Registrar métricas próprias", default=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        verbose_name = "configuração da publicidade"
        verbose_name_plural = "configuração da publicidade"
        constraints = [
            models.CheckConstraint(condition=models.Q(pk=1), name="adsettings_singleton"),
            models.CheckConstraint(condition=models.Q(priority_share__gte=1, priority_share__lte=99), name="adsettings_share_1_99"),
        ]

    @classmethod
    def load(cls):
        return cls.objects.get_or_create(pk=1)[0]


class AdMetricDaily(models.Model):
    """Estatística própria e agregada por dia (sem IP, cookie ou identificador de visitante). Só impressões visíveis e cliques."""
    date = models.DateField("Dia")
    campaign = models.ForeignKey(AdCampaign, on_delete=models.PROTECT, related_name="metrics")
    creative = models.ForeignKey(AdCreative, on_delete=models.PROTECT, related_name="metrics")
    placement_key = models.SlugField("Posição", max_length=40)
    module = models.SlugField("Módulo", max_length=30)
    device = models.CharField("Dispositivo", max_length=8)
    visible_impressions = models.PositiveIntegerField("Impressões visíveis", default=0)
    clicks = models.PositiveIntegerField("Cliques", default=0)

    class Meta:
        verbose_name = "métrica publicitária diária"
        verbose_name_plural = "métricas publicitárias diárias"
        constraints = [models.UniqueConstraint(fields=["date", "creative", "placement_key", "device"], name="admetric_unique_day")]
        indexes = [models.Index(fields=["date", "campaign"], name="admetric_date_campaign_idx")]


class Book(models.Model):
    """Livro da Bibliografia recomendada: referência acadêmica + vitrine de afiliado, reutilizável em vários artigos."""
    title = models.CharField("Título", max_length=220)
    subtitle = models.CharField("Subtítulo", max_length=240, blank=True)
    author = models.CharField("Autor(es)", max_length=200)
    slug = models.SlugField("Identificador na URL", unique=True, max_length=240)
    short_description = models.CharField("Descrição curta", max_length=280, help_text="Até 2 linhas no card (cerca de 140 a 180 caracteres).")
    description = models.TextField("Descrição completa", blank=True)
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Capa (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cover_alt = models.CharField("Texto alternativo da capa", max_length=220, blank=True)
    affiliate_url = models.URLField("Link de afiliado", max_length=600, help_text="Destino do botão “Saiba mais”.")
    publisher = models.CharField("Editora", max_length=160, blank=True)
    year = models.PositiveSmallIntegerField("Ano", null=True, blank=True, validators=[MinValueValidator(1)])
    isbn = models.CharField("ISBN", max_length=20, blank=True)
    rating = models.DecimalField("Avaliação (0 a 5)", max_digits=2, decimal_places=1, null=True, blank=True, validators=[MinValueValidator(0)])
    rating_count = models.PositiveIntegerField("Quantidade de avaliações", null=True, blank=True)
    featured = models.BooleanField("Em destaque na Bibliografia", default=False)
    active = models.BooleanField("Ativo", default=True, help_text="Inativo, o livro deixa de aparecer no site (as associações são mantidas).")
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        ordering = ["title", "id"]
        verbose_name = "livro"
        verbose_name_plural = "livros"
        constraints = [
            models.CheckConstraint(condition=Q(rating__isnull=True) | (Q(rating__gte=0) & Q(rating__lte=5)), name="book_rating_0_5", violation_error_message="A avaliação deve estar entre 0 e 5."),
        ]
        indexes = [models.Index(fields=["active", "title"], name="articles_book_active_idx")]

    def __str__(self):
        return f"{self.title} — {self.author}"


class ArticleBook(models.Model):
    """Livro recomendado em um artigo (sem limite de quantidade), com ordem e nota opcional."""
    article = models.ForeignKey(Article, verbose_name="Artigo", related_name="book_links", on_delete=models.CASCADE)
    book = models.ForeignKey(Book, verbose_name="Livro", related_name="article_links", on_delete=models.PROTECT)
    note = models.CharField("Nota", max_length=80, blank=True, help_text="Ex.: obra introdutória, referência principal, leitura complementar.")
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        verbose_name = "referência recomendada"
        verbose_name_plural = "referências recomendadas"
        constraints = [models.UniqueConstraint(fields=["article", "book"], name="unique_book_per_article")]

    def __str__(self):
        return f"{self.article_id} → {self.book}"


# =====================================================================================================================
# Enciclopédia · base compartilhada (períodos, áreas, referências acadêmicas, histórico) e Personagens históricos
# =====================================================================================================================
from .historical import add_date_fields, apply_sort_keys, clean_dates, date_values, interval_error, search_text, sort_key  # noqa: E402


class EditorialStatus(models.TextChoices):
    DRAFT = "draft", "Rascunho"
    REVIEW = "review", "Em revisão"
    PUBLISHED = "published", "Publicado"


class HistoricalPeriod(models.Model):
    """Período histórico (Antiguidade, Idade Média, Reforma…): classifica personagens, eventos e documentos."""
    name = models.CharField("Nome", max_length=120, unique=True)
    slug = models.SlugField("Identificador na URL", unique=True, max_length=140)
    eyebrow = models.CharField("Rótulo curto", max_length=60, blank=True, help_text="Ex.: ANTIGUIDADE (aparece acima do nome).")
    description = models.CharField("Descrição", max_length=280, blank=True)
    start_year = models.IntegerField("Ano inicial", null=True, blank=True, help_text="Negativo para a.C. Sem ano zero.")
    end_year = models.IntegerField("Ano final", null=True, blank=True)
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Imagem (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "start_year", "name"]
        verbose_name = "período histórico"
        verbose_name_plural = "períodos históricos"

    def clean(self):
        if self.start_year == 0 or self.end_year == 0:
            raise ValidationError("Não existe ano zero na convenção a.C./d.C.")
        if self.start_year is not None and self.end_year is not None and self.end_year < self.start_year:
            raise ValidationError({"end_year": "O ano final não pode ser anterior ao inicial."})

    def __str__(self):
        return self.name


class KnowledgeArea(models.Model):
    """Área de atuação ou de conhecimento (Teologia, Filosofia, História da Igreja…)."""
    name = models.CharField("Nome", max_length=120, unique=True)
    slug = models.SlugField("Identificador na URL", unique=True, max_length=140)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "name"]
        verbose_name = "área de atuação"
        verbose_name_plural = "áreas de atuação"

    def __str__(self):
        return self.name


class AcademicReference(models.Model):
    """Fonte acadêmica formal, cadastrada uma vez e reutilizada em vários conteúdos. Não é o livro comercial (Book)."""
    class Kind(models.TextChoices):
        BOOK = "book", "Livro"
        CHAPTER = "chapter", "Capítulo de livro"
        ARTICLE = "article", "Artigo acadêmico"
        PRIMARY = "primary", "Fonte primária"
        DOCUMENT = "document", "Documento"
        WEB = "web", "Página eletrônica"
        OTHER = "other", "Outro"

    kind = models.CharField("Tipo", max_length=10, choices=Kind.choices, default=Kind.BOOK)
    authors = models.CharField("Autoria", max_length=300, help_text="Como na norma adotada (ex.: AGOSTINHO, Santo; LUTERO, Martinho).")
    title = models.CharField("Título", max_length=300)
    container_title = models.CharField("Obra, periódico ou coletânea", max_length=300, blank=True, help_text="Para capítulos e artigos.")
    edition = models.CharField("Edição", max_length=60, blank=True)
    publisher = models.CharField("Editora", max_length=160, blank=True)
    place = models.CharField("Local", max_length=120, blank=True)
    year = models.CharField("Ano", max_length=20, blank=True, help_text="Texto livre: 1999, 1520 [1983], s.d.")
    volume = models.CharField("Volume", max_length=40, blank=True)
    pages = models.CharField("Páginas", max_length=60, blank=True)
    doi = models.CharField("DOI", max_length=200, blank=True)
    url = models.URLField("Endereço eletrônico", max_length=600, blank=True)
    accessed_on = models.DateField("Data de acesso", null=True, blank=True)
    is_primary_source = models.BooleanField("Fonte primária", default=False)
    notes = models.TextField("Informações complementares", blank=True)
    search_text = models.TextField(editable=False, blank=True, default="")
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        ordering = ["authors", "title", "id"]
        verbose_name = "referência acadêmica"
        verbose_name_plural = "referências acadêmicas"

    def save(self, *args, **kwargs):
        self.search_text = search_text(self.authors, self.title, self.container_title, self.publisher, self.year)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.authors}. {self.title}"[:200]


class ContentRevision(models.Model):
    """Histórico de versões dos módulos editoriais (instantâneo JSON dos campos de texto), sem tocar em ArticleRevision."""
    class Kind(models.TextChoices):
        MANUAL = "manual", "Salvamento manual"
        AUTOSAVE = "autosave", "Salvamento automático"
        PUBLISH = "publish", "Publicação"
        RESTORE = "restore", "Antes de restaurar"

    content_type = models.ForeignKey("contenttypes.ContentType", on_delete=models.CASCADE, related_name="+")
    object_id = models.PositiveIntegerField()
    title = models.CharField("Título", max_length=240)
    data = models.JSONField("Conteúdo")
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.MANUAL)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["content_type", "object_id", "-created_at"], name="articles_crev_obj_idx")]
        verbose_name = "versão de conteúdo"
        verbose_name_plural = "versões de conteúdo"


class Person(models.Model):
    """Personagem histórico. Datas aceitam a.C., precisão parcial e incerteza; nada é preenchido por suposição."""
    HTML_FIELDS = ("biography", "historical_context", "thought", "contributions", "works", "legacy")
    DATE_FIELDS = (("birth", "Nascimento"), ("death", "Falecimento"))

    class ImageKind(models.TextChoices):
        DOCUMENTED = "documented", "Retrato histórico documentado"
        ARTISTIC = "artistic", "Representação artística"
        ILLUSTRATIVE = "illustrative", "Ilustração contextual"

    name = models.CharField("Nome principal", max_length=160)
    alternative_names = models.TextField("Nomes alternativos", blank=True, help_text="Um por linha (ex.: Aurelius Augustinus, Santo Agostinho).")
    slug = models.SlugField("Identificador na URL", unique=True, max_length=180)
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Retrato (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cover_alt = models.CharField("Texto alternativo do retrato", max_length=220, blank=True)
    cover_credit = models.CharField("Crédito e procedência do retrato", max_length=240, blank=True)
    image_kind = models.CharField("Natureza da imagem", max_length=14, choices=ImageKind.choices, default=ImageKind.ARTISTIC)
    summary = models.TextField("Breve apresentação", max_length=500, blank=True)
    biography = models.TextField("Biografia", blank=True)
    historical_context = models.TextField("Contexto histórico", blank=True)
    thought = models.TextField("Pensamento", blank=True)
    contributions = models.TextField("Principais contribuições", blank=True)
    works = models.TextField("Obras", blank=True)
    legacy = models.TextField("Legado", blank=True)
    birth_place = models.CharField("Local de nascimento", max_length=160, blank=True)
    death_place = models.CharField("Local de falecimento", max_length=160, blank=True)
    geographic_context = models.CharField("Nacionalidade ou contexto geográfico", max_length=160, blank=True)
    period = models.ForeignKey(HistoricalPeriod, verbose_name="Período histórico", null=True, blank=True, on_delete=models.PROTECT, related_name="people")
    areas = models.ManyToManyField(KnowledgeArea, verbose_name="Áreas de atuação", blank=True, related_name="people")
    status = models.CharField("Situação", max_length=12, choices=EditorialStatus.choices, default=EditorialStatus.DRAFT)
    featured = models.BooleanField("Em destaque", default=False)
    seo_title = models.CharField("Título para buscadores", max_length=60, blank=True)
    seo_description = models.CharField("Descrição para buscadores", max_length=160, blank=True)
    published_at = models.DateTimeField("Publicado em", null=True, blank=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)
    search_text = models.TextField(editable=False, blank=True, default="")

    class Meta:
        ordering = ["name", "id"]
        verbose_name = "personagem histórico"
        verbose_name_plural = "personagens históricos"
        permissions = [("publish_person", "Pode publicar e despublicar personagens históricos")]
        indexes = [
            models.Index(fields=["status", "name"], name="articles_person_status_idx"),
            models.Index(fields=["status", "-published_at"], name="articles_person_pub_idx"),
        ]

    def clean(self):
        clean_dates(self, self.DATE_FIELDS)
        birth, death = sort_key(date_values(self, "birth")), sort_key(date_values(self, "death"))
        if birth is not None and death is not None and death < birth:
            raise ValidationError({"death_year": "O falecimento não pode ser anterior ao nascimento."})

    def save(self, *args, **kwargs):
        for name in self.HTML_FIELDS:
            setattr(self, name, sanitize_html(getattr(self, name) or ""))
        apply_sort_keys(self, self.DATE_FIELDS)
        if self.status == EditorialStatus.PUBLISHED and not self.published_at:
            self.published_at = timezone.now()
        self.search_text = search_text(self.name, self.alternative_names, self.summary, self.geographic_context, self.birth_place, self.death_place)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


for _prefix, _label in Person.DATE_FIELDS:
    add_date_fields(Person, _prefix, _label)


class PersonArticle(models.Model):
    person = models.ForeignKey(Person, related_name="article_links", on_delete=models.CASCADE)
    article = models.ForeignKey(Article, related_name="person_links", on_delete=models.CASCADE)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["person", "article"], name="unique_article_per_person")]


class PersonTheme(models.Model):
    person = models.ForeignKey(Person, related_name="theme_links", on_delete=models.CASCADE)
    theme = models.ForeignKey(Theme, related_name="person_links", on_delete=models.CASCADE)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["person", "theme"], name="unique_theme_per_person")]


class PersonRelation(models.Model):
    """Personagem relacionado (direcional, na ordem definida pelo editor). Nunca o próprio personagem."""
    person = models.ForeignKey(Person, related_name="relation_links", on_delete=models.CASCADE)
    related = models.ForeignKey(Person, related_name="related_from", on_delete=models.CASCADE)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["person", "related"], name="unique_related_person"),
            models.CheckConstraint(condition=~Q(person=models.F("related")), name="person_not_related_to_self", violation_error_message="Um personagem não pode ser relacionado a si mesmo."),
        ]


class PersonBook(models.Model):
    person = models.ForeignKey(Person, related_name="book_links", on_delete=models.CASCADE)
    book = models.ForeignKey(Book, related_name="person_links", on_delete=models.PROTECT)
    note = models.CharField("Nota", max_length=80, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["person", "book"], name="unique_book_per_person")]


class ReferenceRole(models.TextChoices):
    CITED = "cited", "Fonte citada"
    PRIMARY = "primary", "Fonte primária consultada"
    FURTHER = "further", "Leitura complementar"


class PersonReference(models.Model):
    """Fonte acadêmica usada no perfil: o papel, a página e a nota ficam aqui; a fonte é cadastrada uma única vez."""
    person = models.ForeignKey(Person, related_name="reference_links", on_delete=models.CASCADE)
    reference = models.ForeignKey(AcademicReference, related_name="person_links", on_delete=models.PROTECT)
    role = models.CharField("Uso", max_length=8, choices=ReferenceRole.choices, default=ReferenceRole.CITED)
    locator = models.CharField("Página ou trecho", max_length=120, blank=True)
    note = models.CharField("Nota", max_length=240, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["person", "reference", "role"], name="unique_reference_role_per_person")]


class EventKind(models.TextChoices):
    CONTEXT = "context", "Contexto histórico"
    COUNCIL = "council", "Concílio ou sínodo"
    RELIGIOUS = "religious", "Movimento religioso"
    POLITICAL = "political", "Acontecimento político"
    CONFLICT = "conflict", "Conflito ou guerra"
    CULTURAL = "cultural", "Transformação cultural ou intelectual"
    OTHER = "other", "Outro"


class Event(models.Model):
    """Evento histórico. Datas de início e término com precisão e incerteza; nada é preenchido por suposição.
    As chaves cronológicas (start_sort, end_sort) servem à futura Linha do tempo."""
    HTML_FIELDS = ("historical_context", "causes", "development", "consequences", "significance")
    DATE_FIELDS = (("start", "Início"), ("end", "Término"))

    title = models.CharField("Título", max_length=200)
    slug = models.SlugField("Identificador na URL", unique=True, max_length=200)
    kind = models.CharField("Tipo de acontecimento", max_length=12, choices=EventKind.choices, default=EventKind.OTHER)
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Imagem (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cover_alt = models.CharField("Texto alternativo da imagem", max_length=220, blank=True)
    cover_credit = models.CharField("Crédito e procedência da imagem", max_length=240, blank=True)
    image_kind = models.CharField("Natureza da imagem", max_length=14, choices=Person.ImageKind.choices, default=Person.ImageKind.ILLUSTRATIVE)
    summary = models.TextField("Apresentação breve", max_length=500, blank=True)
    historical_context = models.TextField("Contexto histórico", blank=True)
    causes = models.TextField("Causas", blank=True)
    development = models.TextField("Desenvolvimento", blank=True)
    consequences = models.TextField("Consequências", blank=True)
    significance = models.TextField("Relevância histórica", blank=True)
    location = models.CharField("Localização histórica", max_length=160, blank=True)
    geographic_context = models.CharField("Contexto geográfico", max_length=160, blank=True)
    period = models.ForeignKey(HistoricalPeriod, verbose_name="Período histórico", null=True, blank=True, on_delete=models.PROTECT, related_name="events")
    areas = models.ManyToManyField(KnowledgeArea, verbose_name="Áreas de conhecimento", blank=True, related_name="events")
    status = models.CharField("Situação", max_length=12, choices=EditorialStatus.choices, default=EditorialStatus.DRAFT)
    featured = models.BooleanField("Em destaque", default=False)
    seo_title = models.CharField("Título para buscadores", max_length=60, blank=True)
    seo_description = models.CharField("Descrição para buscadores", max_length=160, blank=True)
    published_at = models.DateTimeField("Publicado em", null=True, blank=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)
    search_text = models.TextField(editable=False, blank=True, default="")

    class Meta:
        ordering = ["title", "id"]
        verbose_name = "evento histórico"
        verbose_name_plural = "eventos históricos"
        permissions = [("publish_event", "Pode publicar e despublicar eventos históricos")]
        indexes = [
            models.Index(fields=["status", "title"], name="articles_event_status_idx"),
            models.Index(fields=["status", "-published_at"], name="articles_event_pub_idx"),
        ]

    def clean(self):
        clean_dates(self, self.DATE_FIELDS)
        if interval_error(date_values(self, "start"), date_values(self, "end")):
            raise ValidationError({"end_year": "O término não pode ser anterior ao início (considerando a precisão das datas)."})

    def save(self, *args, **kwargs):
        for name in self.HTML_FIELDS:
            setattr(self, name, sanitize_html(getattr(self, name) or ""))
        apply_sort_keys(self, self.DATE_FIELDS)
        if self.status == EditorialStatus.PUBLISHED and not self.published_at:
            self.published_at = timezone.now()
        self.search_text = search_text(self.title, self.summary, self.location, self.geographic_context, self.get_kind_display(), self.period.name if self.period_id else "")
        super().save(*args, **kwargs)

    def __str__(self):
        return self.title


for _prefix, _label in Event.DATE_FIELDS:
    add_date_fields(Event, _prefix, _label)


class EventPerson(models.Model):
    """Personagem envolvido no evento; o papel desempenhado fica na associação (o personagem não é recadastrado)."""
    event = models.ForeignKey(Event, related_name="person_links", on_delete=models.CASCADE)
    person = models.ForeignKey(Person, related_name="event_links", on_delete=models.PROTECT)
    role = models.CharField("Papel no acontecimento", max_length=120, blank=True)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["event", "person"], name="unique_person_per_event")]


class EventArticle(models.Model):
    event = models.ForeignKey(Event, related_name="article_links", on_delete=models.CASCADE)
    article = models.ForeignKey(Article, related_name="event_links", on_delete=models.CASCADE)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["event", "article"], name="unique_article_per_event")]


class EventTheme(models.Model):
    event = models.ForeignKey(Event, related_name="theme_links", on_delete=models.CASCADE)
    theme = models.ForeignKey(Theme, related_name="event_links", on_delete=models.CASCADE)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["event", "theme"], name="unique_theme_per_event")]


class EventRelationKind(models.TextChoices):
    ANTECEDENT = "antecedent", "Antecedente"
    CONSEQUENCE = "consequence", "Consequência"
    RELATED = "related", "Evento relacionado"


EVENT_RELATION_INVERSE = {"antecedent": "consequence", "consequence": "antecedent", "related": "related"}


class EventRelation(models.Model):
    """`related` é antecedente/consequência/relacionado de `event`. A página pública mostra também o sentido inverso."""
    event = models.ForeignKey(Event, related_name="relation_links", on_delete=models.CASCADE)
    related = models.ForeignKey(Event, related_name="related_from", on_delete=models.CASCADE)
    kind = models.CharField("Tipo de relação", max_length=12, choices=EventRelationKind.choices, default=EventRelationKind.RELATED)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["event", "related"], name="unique_related_event"),
            models.CheckConstraint(condition=~Q(event=models.F("related")), name="event_not_related_to_self", violation_error_message="Um evento não pode ser relacionado a si mesmo."),
        ]


class EventBook(models.Model):
    event = models.ForeignKey(Event, related_name="book_links", on_delete=models.CASCADE)
    book = models.ForeignKey(Book, related_name="event_links", on_delete=models.PROTECT)
    note = models.CharField("Nota", max_length=80, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["event", "book"], name="unique_book_per_event")]


class EventReference(models.Model):
    event = models.ForeignKey(Event, related_name="reference_links", on_delete=models.CASCADE)
    reference = models.ForeignKey(AcademicReference, related_name="event_links", on_delete=models.PROTECT)
    role = models.CharField("Uso", max_length=8, choices=ReferenceRole.choices, default=ReferenceRole.CITED)
    locator = models.CharField("Página ou trecho", max_length=120, blank=True)
    note = models.CharField("Nota", max_length=240, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["event", "reference", "role"], name="unique_reference_role_per_event")]


class TimelineEntry(models.Model):
    """Marco editorial da Linha do tempo (Etapa C, migration 0014). Aponta para o registro original (evento ou personagem)
    e nunca copia nem altera suas datas: a posição cronológica vem sempre do registro. Aparece publicamente somente quando
    o marco está autorizado (publicado), o registro original está publicado e a data correspondente é conhecida.
    Um personagem pode ter marcos distintos de nascimento, falecimento e vida; um evento, um único marco."""

    class Kind(models.TextChoices):
        EVENT = "event", "Evento"
        BIRTH = "birth", "Nascimento"
        DEATH = "death", "Falecimento"
        LIFE = "life", "Vida (nascimento a falecimento)"

    PERSON_KINDS = (Kind.BIRTH, Kind.DEATH, Kind.LIFE)

    kind = models.CharField("Tipo de marco", max_length=10, choices=Kind.choices)
    event = models.ForeignKey(Event, verbose_name="Evento", null=True, blank=True, related_name="timeline_entries", on_delete=models.PROTECT)
    person = models.ForeignKey(Person, verbose_name="Personagem", null=True, blank=True, related_name="timeline_entries", on_delete=models.PROTECT)
    status = models.CharField("Apresentação", max_length=12, choices=EditorialStatus.choices, default=EditorialStatus.DRAFT, db_index=True)
    featured = models.BooleanField("Destaque cronológico", default=False)
    priority = models.PositiveSmallIntegerField("Prioridade do destaque", default=0, help_text="0 a 9; maior = mais relevante. Não altera a ordem cronológica.")
    published_at = models.DateTimeField("Autorizado em", null=True, blank=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)

    class Meta:
        verbose_name = "Marco da linha do tempo"
        verbose_name_plural = "Marcos da linha do tempo"
        ordering = ["-updated_at"]
        permissions = [
            ("publish_timelineentry", "Pode autorizar e retirar marcos da apresentação pública"),
            ("feature_timelineentry", "Pode gerenciar destaques e prioridades da linha do tempo"),
        ]
        indexes = [models.Index(fields=["status", "featured"], name="articles_tl_status_idx")]
        constraints = [
            models.CheckConstraint(
                condition=(models.Q(kind="event", event__isnull=False, person__isnull=True)
                           | models.Q(kind__in=["birth", "death", "life"], person__isnull=False, event__isnull=True)),
                name="timeline_entry_target_matches_kind",
            ),
            models.UniqueConstraint(fields=["event"], condition=models.Q(event__isnull=False), name="unique_timeline_event"),
            models.UniqueConstraint(fields=["person", "kind"], condition=models.Q(person__isnull=False), name="unique_timeline_person_kind"),
            models.CheckConstraint(condition=models.Q(priority__lte=9), name="timeline_priority_range"),
        ]

    def __str__(self):
        return f"{self.get_kind_display()}: {self.display_title}"

    @property
    def source(self):
        return self.event if self.kind == self.Kind.EVENT else self.person

    @property
    def display_title(self):
        src = self.source
        return (src.title if self.kind == self.Kind.EVENT else src.name) if src else ""

    def date_known(self):
        src = self.source
        if not src:
            return False
        if self.kind == self.Kind.EVENT:
            return src.start_sort is not None or src.end_sort is not None
        if self.kind == self.Kind.BIRTH:
            return src.birth_sort is not None
        if self.kind == self.Kind.DEATH:
            return src.death_sort is not None
        return src.birth_sort is not None or src.death_sort is not None

    def save(self, *args, **kwargs):
        if self.status == EditorialStatus.PUBLISHED and not self.published_at:
            self.published_at = timezone.now()
        super().save(*args, **kwargs)


# ---------------------------------------------------------------- Glossário (Etapa D, migration 0015)
class GlossaryImageKind(models.TextChoices):
    DOCUMENTED = "documented", "Imagem histórica documentada"
    ARTISTIC = "artistic", "Representação artística"
    CONCEPTUAL = "conceptual", "Ilustração conceitual"


def glossary_initial(term):
    """Letra do índice A–Z em português: acentos ignorados (Ágape → A, Êxodo → E); demais caracteres → “#”."""
    from .historical import fold
    first = fold(term).strip()[:1].upper()
    return first if "A" <= first <= "Z" else "#"


class GlossaryTerm(models.Model):
    """Conceito do Glossário. Campos complementares são opcionais e nunca preenchidos por suposição.
    `sort_key` (minúsculas, sem acentos) dá a ordem alfabética do português; `initial` alimenta a navegação A–Z."""
    HTML_FIELDS = ("explanation", "etymology", "context", "application", "examples")

    term = models.CharField("Termo principal", max_length=160)
    slug = models.SlugField("Identificador na URL", unique=True, max_length=180)
    alternative_names = models.TextField("Nomes alternativos", blank=True, help_text="Um por linha.")
    synonyms = models.TextField("Variantes e sinônimos", blank=True, help_text="Um por linha.")
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Imagem ilustrativa (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cover_alt = models.CharField("Texto alternativo da imagem", max_length=220, blank=True)
    cover_credit = models.CharField("Crédito e procedência da imagem", max_length=240, blank=True)
    image_kind = models.CharField("Natureza da imagem", max_length=14, choices=GlossaryImageKind.choices, default=GlossaryImageKind.CONCEPTUAL)
    summary = models.TextField("Definição breve", max_length=500, blank=True)
    explanation = models.TextField("Explicação completa", blank=True)
    etymology = models.TextField("Etimologia", blank=True)
    context = models.TextField("Contexto histórico ou teológico", blank=True)
    application = models.TextField("Aplicação do conceito", blank=True)
    examples = models.TextField("Exemplos", blank=True)
    period = models.ForeignKey(HistoricalPeriod, verbose_name="Período histórico", null=True, blank=True, on_delete=models.PROTECT, related_name="glossary_terms")
    areas = models.ManyToManyField(KnowledgeArea, verbose_name="Áreas de conhecimento", blank=True, related_name="glossary_terms")
    status = models.CharField("Situação", max_length=12, choices=EditorialStatus.choices, default=EditorialStatus.DRAFT)
    featured = models.BooleanField("Em destaque", default=False)
    seo_title = models.CharField("Título para buscadores", max_length=60, blank=True)
    seo_description = models.CharField("Descrição para buscadores", max_length=160, blank=True)
    published_at = models.DateTimeField("Publicado em", null=True, blank=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)
    sort_key = models.CharField(max_length=160, editable=False, blank=True, default="")
    initial = models.CharField(max_length=1, editable=False, blank=True, default="")
    search_text = models.TextField(editable=False, blank=True, default="")

    class Meta:
        ordering = ["sort_key", "id"]
        verbose_name = "termo do glossário"
        verbose_name_plural = "termos do glossário"
        permissions = [("publish_glossaryterm", "Pode publicar e despublicar termos do glossário")]
        indexes = [
            models.Index(fields=["status", "sort_key"], name="articles_gloss_status_idx"),
            models.Index(fields=["status", "initial"], name="articles_gloss_initial_idx"),
        ]

    def names(self):
        return [n.strip() for n in f"{self.alternative_names}\n{self.synonyms}".splitlines() if n.strip()]

    def save(self, *args, **kwargs):
        from .historical import fold, search_text
        for name in self.HTML_FIELDS:
            setattr(self, name, sanitize_html(getattr(self, name) or ""))
        self.sort_key = fold(self.term).strip()[:160]
        self.initial = glossary_initial(self.term)
        if self.status == EditorialStatus.PUBLISHED and not self.published_at:
            self.published_at = timezone.now()
        # termo, nomes alternativos, sinônimos e definição primeiro; depois o conteúdo (limitado pelo próprio search_text)
        self.search_text = search_text(self.term, *self.names(), self.summary, plain_text(self.explanation))
        super().save(*args, **kwargs)

    def __str__(self):
        return self.term


class GlossaryRelation(models.Model):
    term = models.ForeignKey(GlossaryTerm, related_name="relation_links", on_delete=models.CASCADE)
    related = models.ForeignKey(GlossaryTerm, related_name="related_from", on_delete=models.CASCADE)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["term", "related"], name="unique_related_term"),
            models.CheckConstraint(condition=~Q(term=models.F("related")), name="term_not_related_to_self", violation_error_message="Um termo não pode ser relacionado a si mesmo."),
        ]


def _glossary_link(name, target, target_model, on_delete, note_length=120):
    """Associação termo → registro existente (sem recadastro), com nota e ordem; sem duplicidade."""
    attrs = {
        "__module__": __name__,
        "term": models.ForeignKey(GlossaryTerm, related_name=f"{target}_links", on_delete=models.CASCADE),
        target: models.ForeignKey(target_model, related_name="glossary_links", on_delete=on_delete),
        "note": models.CharField("Nota", max_length=note_length, blank=True),
        "order": models.PositiveSmallIntegerField("Ordem", default=0),
        "Meta": type("Meta", (), {"ordering": ["order", "id"], "constraints": [models.UniqueConstraint(fields=["term", target], name=f"unique_{target}_per_term")]}),
    }
    return type(name, (models.Model,), attrs)


GlossaryArticle = _glossary_link("GlossaryArticle", "article", Article, models.CASCADE)
GlossaryTheme = _glossary_link("GlossaryTheme", "theme", Theme, models.CASCADE)
GlossaryPerson = _glossary_link("GlossaryPerson", "person", Person, models.PROTECT)
GlossaryEvent = _glossary_link("GlossaryEvent", "event", Event, models.PROTECT)
GlossaryBook = _glossary_link("GlossaryBook", "book", Book, models.PROTECT, note_length=80)


class GlossaryReference(models.Model):
    """Fonte acadêmica do cadastro centralizado: uso (citada, primária, complementar), página/trecho e nota.
    Arquitetura pronta para o futuro padrão acadêmico do TipTap (citações e notas apontarão para estas associações)."""
    term = models.ForeignKey(GlossaryTerm, related_name="reference_links", on_delete=models.CASCADE)
    reference = models.ForeignKey(AcademicReference, related_name="glossary_links", on_delete=models.PROTECT)
    role = models.CharField("Uso", max_length=8, choices=ReferenceRole.choices, default=ReferenceRole.CITED)
    locator = models.CharField("Página ou trecho", max_length=120, blank=True)
    note = models.CharField("Nota", max_length=240, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["term", "reference", "role"], name="unique_reference_role_per_term")]


# ---------------------------------------------------------------- Documentos históricos (Etapa E, migration 0016)
from django.core.files.storage import FileSystemStorage  # noqa: E402


class PrivateDocumentStorage(FileSystemStorage):
    """Arquivos de documentos (PDF) fora de MEDIA_ROOT e de qualquer pasta servida pelo nginx.
    Não existe URL direta: o acesso passa sempre pela API, que confere publicação, direitos e habilitação."""

    @property
    def base_location(self):  # lido a cada uso (testes e ambientes podem trocar a pasta pela configuração)
        return settings.DOCUMENT_FILES_ROOT

    @property
    def location(self):
        import os
        return os.path.abspath(self.base_location)

    def url(self, name):
        raise ValueError("Arquivo privado: use a rota autorizada da API.")


def private_document_storage():
    return PrivateDocumentStorage()


def document_file_path(instance, filename):
    import uuid
    return f"documentos/{uuid.uuid4().hex}.pdf"  # nome aleatório: nada do nome enviado chega ao disco


class DocumentType(models.Model):
    """Tipo de documento (carta, credo, cânon conciliar…): cadastro administrável, sem lista fixa no código."""
    name = models.CharField("Nome", max_length=80, unique=True)
    slug = models.SlugField("Identificador na URL", unique=True, max_length=90)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "name"]
        verbose_name = "tipo de documento"
        verbose_name_plural = "tipos de documento"

    def __str__(self):
        return self.name


class RightsStatus(models.TextChoices):
    UNVERIFIED = "unverified", "Direitos ainda não verificados"
    PUBLIC_DOMAIN = "public_domain", "Domínio público verificado"
    CC0 = "cc0", "CC0"
    CC_BY = "cc_by", "Creative Commons BY"
    CC_BY_SA = "cc_by_sa", "Creative Commons BY-SA"
    NON_COMMERCIAL = "non_commercial", "Licença não comercial"
    PERMISSION = "permission", "Autorização expressa"
    OWN = "own", "Produção própria do portal"
    RESTRICTED = "restricted", "Reprodução restrita"
    EXTERNAL_ONLY = "external_only", "Somente consulta externa"


# O portal tem publicidade e links de afiliado: licenças não comerciais são incompatíveis com o uso pretendido.
RIGHTS_ALLOWED = {RightsStatus.PUBLIC_DOMAIN, RightsStatus.CC0, RightsStatus.CC_BY, RightsStatus.CC_BY_SA, RightsStatus.PERMISSION, RightsStatus.OWN}
RIGHTS_ATTRIBUTION = {RightsStatus.CC_BY, RightsStatus.CC_BY_SA}


def rights_fields(prefix, label):
    return {
        f"{prefix}_rights": models.CharField(f"{label}: situação dos direitos", max_length=16, choices=RightsStatus.choices, default=RightsStatus.UNVERIFIED),
        f"{prefix}_license": models.CharField(f"{label}: licença (nome e versão)", max_length=120, blank=True),
        f"{prefix}_license_url": models.URLField(f"{label}: condições da licença", max_length=600, blank=True),
        f"{prefix}_credit": models.CharField(f"{label}: crédito exigido", max_length=300, blank=True),
        f"{prefix}_evidence": models.TextField(f"{label}: evidência ou observação sobre a autorização", blank=True),
        f"{prefix}_verified_on": models.DateField(f"{label}: data da verificação", null=True, blank=True),
    }


def rights_problems(obj, prefix):
    """Por que um aspecto (original, imagem, transcrição, tradução, arquivo) NÃO pode ser exibido publicamente.
    O seletor de licença sozinho não basta: exige data de verificação e evidência (ou condições publicadas da licença)."""
    status = getattr(obj, f"{prefix}_rights")
    if status not in RIGHTS_ALLOWED:
        return ["situação dos direitos não autoriza a exibição pública"]
    problems = []
    if not getattr(obj, f"{prefix}_verified_on"):
        problems.append("data da verificação")
    if status != RightsStatus.OWN and not (getattr(obj, f"{prefix}_evidence").strip() or getattr(obj, f"{prefix}_license_url")):
        problems.append("evidência da autorização ou link das condições da licença")
    if status in RIGHTS_ATTRIBUTION and not getattr(obj, f"{prefix}_credit").strip():
        problems.append("crédito exigido pela licença")
    if status in RIGHTS_ATTRIBUTION and not getattr(obj, f"{prefix}_license_url"):
        problems.append("link das condições da licença")
    return problems


def rights_clear(obj, prefix):
    return not rights_problems(obj, prefix)


class HistoricalDocument(models.Model):
    """Documento histórico: ficha acadêmica, procedência, direitos por aspecto, textos (original, transcrição, tradução),
    contexto editorial e arquivo PDF opcional. Nada é preenchido por suposição; o que depende de direitos só aparece
    publicamente quando os direitos do aspecto estão verificados (regra aplicada no backend)."""
    HTML_FIELDS = ("introduction", "historical_context", "structure", "significance", "reception", "commentary", "notes",
                   "original_text", "transcription", "translation", "translation_notes")
    EDITORIAL_FIELDS = ("introduction", "historical_context", "structure", "significance", "reception", "commentary", "notes")
    DATE_FIELDS = (("start", "Data"), ("end", "Fim do intervalo"))
    RIGHTS_ASPECTS = (("original", "Documento original"), ("image", "Imagem ou fac-símile"), ("transcription", "Transcrição"),
                      ("translation", "Tradução"), ("file", "Arquivo para download"))

    class Authorship(models.TextChoices):
        KNOWN = "known", "Conhecida"
        ATTRIBUTED = "attributed", "Atribuída"
        COLLECTIVE = "collective", "Coletiva ou institucional"
        UNKNOWN = "unknown", "Desconhecida"

    class ImageKind(models.TextChoices):
        ORIGINAL = "original", "Documento original"
        REPRODUCTION = "reproduction", "Reprodução digital"
        FACSIMILE = "facsimile", "Fac-símile"
        ARTISTIC = "artistic", "Representação artística"
        CONTEXTUAL = "contextual", "Ilustração contextual"

    class RepositoryKind(models.TextChoices):
        LIBRARY = "library", "Biblioteca"
        ARCHIVE = "archive", "Arquivo"
        MUSEUM = "museum", "Museu"
        UNIVERSITY = "university", "Universidade"
        OTHER = "other", "Outra instituição"

    class TranslationKind(models.TextChoices):
        HISTORICAL = "historical", "Tradução histórica"
        MODERN = "modern", "Tradução moderna"
        OWN = "own", "Tradução própria do portal"

    class Numbering(models.TextChoices):
        ORIGINAL = "original", "Numeração original preservada"
        EDITORIAL = "editorial", "Numeração editorial acrescentada"
        MIXED = "mixed", "Original, com acréscimos editoriais identificados"

    class Locator(models.TextChoices):
        PAGE = "page", "Página"
        FOLIO = "folio", "Fólio"
        CHAPTER = "chapter", "Capítulo"
        SECTION = "section", "Seção"
        PARAGRAPH = "paragraph", "Parágrafo"
        ARTICLE = "article", "Artigo"
        CANON = "canon", "Cânon"

    # identificação
    title = models.CharField("Título", max_length=220)
    original_title = models.CharField("Título original", max_length=300, blank=True)
    alternative_titles = models.TextField("Títulos alternativos", blank=True, help_text="Um por linha.")
    slug = models.SlugField("Identificador na URL", unique=True, max_length=220)
    doc_type = models.ForeignKey(DocumentType, verbose_name="Tipo de documento", null=True, blank=True, on_delete=models.PROTECT, related_name="documents")
    original_language = models.CharField("Idioma original", max_length=60, blank=True)
    authorship = models.CharField("Autoria", max_length=12, choices=Authorship.choices, blank=True)
    author_name = models.CharField("Autoria (como registrada)", max_length=200, blank=True, help_text="Ex.: Martinho Lutero; Concílio de Niceia. Vazio se desconhecida.")
    author_person = models.ForeignKey("Person", verbose_name="Personagem autor", null=True, blank=True, on_delete=models.PROTECT, related_name="authored_documents")
    # classificação
    period = models.ForeignKey(HistoricalPeriod, verbose_name="Período histórico", null=True, blank=True, on_delete=models.PROTECT, related_name="documents")
    areas = models.ManyToManyField(KnowledgeArea, verbose_name="Áreas de conhecimento", blank=True, related_name="documents")
    place_of_origin = models.CharField("Local de origem", max_length=160, blank=True)
    origin_event = models.ForeignKey("Event", verbose_name="Evento de origem", null=True, blank=True, on_delete=models.PROTECT, related_name="origin_documents")
    citation_unit = models.CharField("Unidade de citação do documento", max_length=10, choices=Locator.choices, blank=True, help_text="Prepara o futuro sistema de citações.")
    numbering = models.CharField("Numeração dos textos", max_length=10, choices=Numbering.choices, blank=True)
    # conteúdo editorial
    summary = models.TextField("Resumo", max_length=600, blank=True)
    introduction = models.TextField("Introdução", blank=True)
    historical_context = models.TextField("Contextualização histórica", blank=True)
    structure = models.TextField("Conteúdo e estrutura", blank=True)
    significance = models.TextField("Importância histórica", blank=True)
    reception = models.TextField("Recepção histórica", blank=True)
    commentary = models.TextField("Comentários editoriais", blank=True)
    notes = models.TextField("Notas explicativas", blank=True)
    # procedência e acervo
    repository = models.CharField("Instituição responsável pelo acervo", max_length=200, blank=True)
    repository_kind = models.CharField("Tipo de instituição", max_length=12, choices=RepositoryKind.choices, blank=True)
    collection = models.CharField("Coleção", max_length=200, blank=True)
    shelfmark = models.CharField("Código no acervo", max_length=120, blank=True)
    source_url = models.URLField("Página oficial do documento", max_length=600, blank=True)
    rights_page_url = models.URLField("Página de direitos e permissões", max_length=600, blank=True)
    accessed_on = models.DateField("Data de acesso", null=True, blank=True)
    consulted_edition = models.CharField("Edição efetivamente consultada", max_length=300, blank=True)
    required_credit = models.CharField("Crédito obrigatório do acervo", max_length=300, blank=True)
    provenance_notes = models.TextField("Observações sobre a procedência", blank=True)
    # textos (cada um com identificação própria)
    original_text = models.TextField("Texto no idioma original", blank=True)
    transcription = models.TextField("Transcrição", blank=True)
    transcription_author = models.CharField("Transcrição: responsável", max_length=200, blank=True)
    transcription_edition = models.CharField("Transcrição: edição utilizada", max_length=300, blank=True)
    transcription_institution = models.CharField("Transcrição: instituição de origem", max_length=200, blank=True)
    transcription_reference = models.ForeignKey(AcademicReference, verbose_name="Transcrição: referência bibliográfica", null=True, blank=True, on_delete=models.PROTECT, related_name="transcribed_documents")
    transcription_version = models.CharField("Transcrição: data ou versão", max_length=80, blank=True)
    translation = models.TextField("Tradução em português", blank=True)
    translation_kind = models.CharField("Tradução: natureza", max_length=10, choices=TranslationKind.choices, blank=True)
    translation_author = models.CharField("Tradução: tradutor", max_length=200, blank=True)
    translation_edition = models.CharField("Tradução: edição utilizada", max_length=300, blank=True)
    translation_institution = models.CharField("Tradução: instituição de origem", max_length=200, blank=True)
    translation_reference = models.ForeignKey(AcademicReference, verbose_name="Tradução: referência bibliográfica", null=True, blank=True, on_delete=models.PROTECT, related_name="translated_documents")
    translation_version = models.CharField("Tradução: data ou versão", max_length=80, blank=True)
    translation_notes = models.TextField("Notas do tradutor", blank=True)
    # arquivo (PDF) opcional, privado por padrão
    file = models.FileField("Arquivo PDF", storage=private_document_storage, upload_to=document_file_path, max_length=200, blank=True)
    file_name = models.CharField("Nome do arquivo", max_length=160, blank=True)
    file_size = models.PositiveIntegerField("Tamanho do arquivo (bytes)", default=0)
    file_sha256 = models.CharField("Impressão digital do arquivo", max_length=64, blank=True)
    file_enabled = models.BooleanField("Disponibilizar visualização e download", default=False, help_text="Só tem efeito com o documento publicado e os direitos do arquivo verificados.")
    # publicação
    cover_asset = models.ForeignKey("MediaAsset", verbose_name="Imagem de apresentação (biblioteca de mídia)", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    cover_alt = models.CharField("Texto alternativo da imagem", max_length=220, blank=True)
    cover_credit = models.CharField("Crédito da imagem", max_length=240, blank=True)
    cover_source = models.CharField("Procedência da imagem", max_length=300, blank=True)
    image_kind = models.CharField("Natureza da imagem", max_length=14, choices=ImageKind.choices, default=ImageKind.CONTEXTUAL)
    status = models.CharField("Situação", max_length=12, choices=EditorialStatus.choices, default=EditorialStatus.DRAFT)
    featured = models.BooleanField("Em destaque", default=False)
    seo_title = models.CharField("Título para buscadores", max_length=60, blank=True)
    seo_description = models.CharField("Descrição para buscadores", max_length=160, blank=True)
    published_at = models.DateTimeField("Publicado em", null=True, blank=True)
    created_at = models.DateTimeField("Criado em", auto_now_add=True)
    updated_at = models.DateTimeField("Atualizado em", auto_now=True)
    # derivados (gravados ao salvar; servem a filtros, ordenação e à futura pesquisa integrada)
    sort_key = models.CharField(max_length=220, editable=False, blank=True, default="")
    language_key = models.CharField(max_length=60, editable=False, blank=True, default="")
    has_full_text = models.BooleanField(editable=False, default=False)
    has_external = models.BooleanField(editable=False, default=False)
    has_commentary = models.BooleanField(editable=False, default=False)
    search_text = models.TextField(editable=False, blank=True, default="")

    class Meta:
        ordering = ["sort_key", "id"]
        verbose_name = "documento histórico"
        verbose_name_plural = "documentos históricos"
        permissions = [("publish_historicaldocument", "Pode publicar e despublicar documentos históricos")]
        indexes = [
            models.Index(fields=["status", "sort_key"], name="articles_doc_status_idx"),
            models.Index(fields=["status", "-published_at"], name="articles_doc_pub_idx"),
        ]

    def clean(self):
        clean_dates(self, self.DATE_FIELDS)
        if interval_error(date_values(self, "start"), date_values(self, "end")):
            raise ValidationError({"end_year": "O fim do intervalo não pode ser anterior à data inicial (considerando a precisão)."})

    def titles(self):
        return [t.strip() for t in (self.alternative_titles or "").splitlines() if t.strip()]

    # ---- o que pode ser exibido publicamente (regra única para API, pré-visualização e pesquisa)
    def public_original(self):
        return bool(plain_text(self.original_text)) and rights_clear(self, "original")

    def public_transcription(self):
        return bool(plain_text(self.transcription)) and rights_clear(self, "transcription")

    def public_translation(self):
        return bool(plain_text(self.translation)) and rights_clear(self, "translation")

    def image_is_reproduction(self):
        return self.image_kind in (self.ImageKind.ORIGINAL, self.ImageKind.REPRODUCTION, self.ImageKind.FACSIMILE)

    def public_image(self):
        return bool(self.cover_asset_id) and (not self.image_is_reproduction() or rights_clear(self, "image"))

    def public_file(self):
        return bool(self.file) and self.file_enabled and rights_clear(self, "file")

    def save(self, *args, **kwargs):
        from .historical import fold
        for name in self.HTML_FIELDS:
            setattr(self, name, sanitize_html(getattr(self, name) or ""))
        apply_sort_keys(self, self.DATE_FIELDS)
        self.sort_key = fold(self.title).strip()[:220]
        self.language_key = fold(self.original_language).strip()[:60]
        if self.status == EditorialStatus.PUBLISHED and not self.published_at:
            self.published_at = timezone.now()
        self.has_full_text = self.public_file() or self.public_transcription() or self.public_translation() or self.public_original()
        self.has_external = bool(self.source_url)
        self.has_commentary = any(plain_text(getattr(self, f)) for f in ("commentary", "notes", "structure", "significance"))
        # Somente texto autorizado entra na pesquisa: transcrição e tradução só com direitos verificados.
        self.search_text = search_text(
            self.title, self.original_title, *self.titles(), self.author_name, self.summary, self.repository, self.collection,
            self.doc_type.name if self.doc_type_id else "", self.original_language, self.place_of_origin,
            plain_text(self.introduction), plain_text(self.historical_context),
            plain_text(self.translation)[:1500] if self.public_translation() else "",
            plain_text(self.transcription)[:800] if self.public_transcription() else "",
        )
        super().save(*args, **kwargs)

    def __str__(self):
        return self.title


for _prefix, _label in HistoricalDocument.DATE_FIELDS:
    add_date_fields(HistoricalDocument, _prefix, _label)
for _prefix, _label in HistoricalDocument.RIGHTS_ASPECTS:
    for _name, _field in rights_fields(_prefix, _label).items():
        HistoricalDocument.add_to_class(_name, _field)


class DocumentRelation(models.Model):
    document = models.ForeignKey(HistoricalDocument, related_name="relation_links", on_delete=models.CASCADE)
    related = models.ForeignKey(HistoricalDocument, related_name="related_from", on_delete=models.CASCADE)
    note = models.CharField("Nota", max_length=120, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["document", "related"], name="unique_related_document"),
            models.CheckConstraint(condition=~Q(document=models.F("related")), name="document_not_related_to_self", violation_error_message="Um documento não pode ser relacionado a si mesmo."),
        ]


def _document_link(name, target, target_model, on_delete, note_length=120):
    """Associação documento → registro existente (sem recadastro), com nota e ordem; sem duplicidade."""
    attrs = {
        "__module__": __name__,
        "document": models.ForeignKey(HistoricalDocument, related_name=f"{target}_links", on_delete=models.CASCADE),
        target: models.ForeignKey(target_model, related_name="document_links", on_delete=on_delete),
        "note": models.CharField("Nota", max_length=note_length, blank=True),
        "order": models.PositiveSmallIntegerField("Ordem", default=0),
        "Meta": type("Meta", (), {"ordering": ["order", "id"], "constraints": [models.UniqueConstraint(fields=["document", target], name=f"unique_{target}_per_document")]}),
    }
    return type(name, (models.Model,), attrs)


DocumentArticle = _document_link("DocumentArticle", "article", Article, models.CASCADE)
DocumentTheme = _document_link("DocumentTheme", "theme", Theme, models.CASCADE)
DocumentPerson = _document_link("DocumentPerson", "person", Person, models.PROTECT)
DocumentEvent = _document_link("DocumentEvent", "event", Event, models.PROTECT)
DocumentGlossary = _document_link("DocumentGlossary", "term", GlossaryTerm, models.PROTECT)
DocumentBook = _document_link("DocumentBook", "book", Book, models.PROTECT, note_length=80)


class DocumentReferenceRole(models.TextChoices):
    STUDIED = "studied", "Documento histórico estudado"
    PRIMARY = "primary", "Fonte primária"
    CITED = "cited", "Obra citada e consultada"
    EDITION = "edition", "Edição ou tradução utilizada"
    FURTHER = "further", "Leitura complementar"


class DocumentReference(models.Model):
    """Fonte acadêmica do cadastro centralizado, com uso, tipo de localizador (página, fólio, cânon…), localizador e nota.
    Prepara o futuro padrão de citações (ABNT, notas de rodapé), sem implementá-lo agora."""
    document = models.ForeignKey(HistoricalDocument, related_name="reference_links", on_delete=models.CASCADE)
    reference = models.ForeignKey(AcademicReference, related_name="document_links", on_delete=models.PROTECT)
    role = models.CharField("Uso", max_length=8, choices=DocumentReferenceRole.choices, default=DocumentReferenceRole.CITED)
    locator_kind = models.CharField("Tipo de localizador", max_length=10, choices=HistoricalDocument.Locator.choices, blank=True)
    locator = models.CharField("Localizador", max_length=120, blank=True)
    note = models.CharField("Nota", max_length=240, blank=True)
    order = models.PositiveSmallIntegerField("Ordem", default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["document", "reference", "role"], name="unique_reference_role_per_document")]


# ---------------------------------------------------------------- Pesquisa integrada (Etapa F, migration 0017)
class SearchKind(models.TextChoices):
    ARTICLE = "article", "Artigo"
    CATEGORY = "category", "Categoria"
    THEME = "theme", "Tema"
    PERSON = "person", "Personagem"
    EVENT = "event", "Evento"
    TIMELINE = "timeline", "Linha do tempo"
    TERM = "term", "Glossário"
    DOCUMENT = "document", "Documento"
    BOOK = "book", "Livro"
    REFERENCE = "reference", "Referência acadêmica"


class SearchDocument(models.Model):
    """Índice DERIVADO da pesquisa integrada: não é cadastro editorial. Cada linha é reconstruída a partir do registro
    original (fonte autoritativa) e só existe enquanto o registro é público. Textos *_norm: minúsculas, sem acentos,
    pontuação trocada por espaço (mesmo comprimento do original, para os trechos destacados)."""
    kind = models.CharField("Tipo de conteúdo", max_length=12, choices=SearchKind.choices)
    object_id = models.PositiveBigIntegerField("Registro original")
    title = models.CharField("Título", max_length=300)
    subtitle = models.CharField("Classificação", max_length=300, blank=True)
    summary = models.TextField("Resumo", blank=True)
    content = models.TextField("Texto público", blank=True)
    url = models.CharField("Endereço público", max_length=500)
    image = models.JSONField("Miniatura", null=True, blank=True)
    title_norm = models.CharField(max_length=300, blank=True)
    names_norm = models.TextField(blank=True)
    synonyms_norm = models.TextField(blank=True)
    summary_norm = models.TextField(blank=True)
    body_norm = models.TextField(blank=True)
    words_norm = models.TextField(blank=True)  # vocabulário distinto do texto integral (presença de palavras sem varrer o texto todo)
    related_norm = models.TextField(blank=True)
    related = models.JSONField("Associações explícitas", default=list, blank=True)
    author = models.CharField("Autoria", max_length=300, blank=True)
    author_norm = models.CharField(max_length=300, blank=True)
    language = models.CharField("Idioma", max_length=60, blank=True)
    language_key = models.CharField(max_length=60, blank=True)
    period_id = models.PositiveBigIntegerField(null=True, blank=True)
    area_ids = models.CharField(max_length=400, blank=True)
    category_ids = models.CharField(max_length=400, blank=True)
    theme_ids = models.CharField(max_length=600, blank=True)
    doc_type_id = models.PositiveBigIntegerField(null=True, blank=True)
    availability = models.CharField(max_length=60, blank=True)
    start_year = models.IntegerField(null=True, blank=True)
    end_year = models.IntegerField(null=True, blank=True)
    date_label = models.CharField(max_length=160, blank=True)
    chrono_key = models.BigIntegerField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    sort_title = models.CharField(max_length=300, blank=True)
    digest = models.CharField(max_length=40, blank=True)
    indexed_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "registro do índice de pesquisa"
        verbose_name_plural = "índice de pesquisa"
        constraints = [models.UniqueConstraint(fields=["kind", "object_id"], name="unique_search_document")]
        indexes = [models.Index(fields=["kind", "sort_title"], name="articles_search_kind_idx"),
                   models.Index(fields=["published_at"], name="articles_search_pub_idx"),
                   models.Index(fields=["chrono_key"], name="articles_search_chrono_idx")]

    def __str__(self):
        return f"{self.get_kind_display()}: {self.title}"


class SearchIndexRun(models.Model):
    """Registro das reconstruções e verificações do índice (diagnóstico do painel; sem histórico de pesquisas de visitantes)."""
    mode = models.CharField("Operação", max_length=10, choices=[("rebuild", "Reconstrução"), ("check", "Verificação")])
    started_at = models.DateTimeField("Início", auto_now_add=True)
    finished_at = models.DateTimeField("Término", null=True, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, verbose_name="Executada por", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    total = models.PositiveIntegerField("Registros públicos", default=0)
    created = models.PositiveIntegerField("Incluídos", default=0)
    updated = models.PositiveIntegerField("Atualizados", default=0)
    removed = models.PositiveIntegerField("Removidos", default=0)
    problems = models.JSONField("Inconsistências", default=list, blank=True)

    class Meta:
        ordering = ["-started_at", "-id"]
        verbose_name = "operação do índice de pesquisa"
        verbose_name_plural = "operações do índice de pesquisa"

    def __str__(self):
        return f"{self.get_mode_display()} em {self.started_at:%d/%m/%Y %H:%M}"
