import hashlib
import re
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Count, F, Prefetch, Q
from django.middleware.csrf import get_token
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import generics, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView
from .pagination import CommentPagination, OptionalPagination
from .models import AdPlacement, ArticleBook, Book, HomeSettings, Article, ArticleView, SavedArticle, Category, Comment, ContactMessage, NewsletterSubscriber, Theme
from .admin_api.security import TooManyAttempts, can_access_admin, clear_login_failures, login_retry_after, record_login_failure, revoke_presented_session, start_session
from . import ad_rules, ad_serving, user_sessions
from .recaptcha import ContactBurstThrottle, ContactThrottle, require_human
from .serializers import AdPlacementPublicSerializer, ArticleCompactSerializer, BookPublicSerializer, ArticleSerializer, CategorySerializer, CommentSerializer, ContactSerializer, LoginSerializer, NewsletterSerializer, RegisterSerializer, SavedArticleSerializer, ThemeSerializer, UserSerializer

User = get_user_model()

def send_activation_email(user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    activation_url = f"{settings.FRONTEND_URL.rstrip('/')}/ativar/{uid}/{token}"
    send_mail("Ative sua conta no Logos & História", f"Olá, {user.first_name}.\n\nConfirme seu cadastro acessando:\n{activation_url}\n\nSe você não fez este cadastro, ignore esta mensagem.", settings.DEFAULT_FROM_EMAIL, [user.email])
    return activation_url

def activation_response(detail, activation_url=None):
    payload = {"detail": detail}
    # Facilita o teste local sem expor tokens quando o site estiver em produção.
    if settings.DEBUG and activation_url:
        payload["activation_url"] = activation_url
    return payload

class RegisterView(APIView):
    permission_classes = [permissions.AllowAny]
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save(); activation_url = send_activation_email(user)
        return Response(activation_response("Cadastro realizado. Verifique seu e-mail para ativar a conta.", activation_url), status=status.HTTP_201_CREATED)

class ResendActivationView(APIView):
    permission_classes = [permissions.AllowAny]
    def post(self, request):
        email = str(request.data.get("email", "")).strip().lower()
        user = User.objects.filter(email__iexact=email, is_active=False).first()
        activation_url = send_activation_email(user) if user else None
        return Response(activation_response("Se existir uma conta pendente para este e-mail, um novo link de ativação foi enviado.", activation_url))

class ActivateView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    def post(self, request, uid, token):
        user_sessions.require_json(request)
        try: user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)))
        except (User.DoesNotExist, ValueError, TypeError, OverflowError): user = None
        if not user or not default_token_generator.check_token(user, token): return Response({"detail": "Link de ativação inválido ou expirado."}, status=status.HTTP_400_BAD_REQUEST)
        user.is_active = True; user.save(update_fields=["is_active"])
        response = Response({"user": UserSerializer(user).data})
        response.data["session"] = str(user_sessions.start(request, response, user).public_id)
        return response

def authenticate_by_email(request, email, password):
    """Autentica pelo campo email (independente do username).

    Contas inativas sao recusadas pelo backend de autenticacao. Se mais de uma conta
    ativa confere com o mesmo e-mail e senha, o login e recusado (ambiguidade).
    """
    matches = []
    for candidate in User.objects.filter(email__iexact=email).order_by("pk"):
        user = authenticate(request, username=candidate.get_username(), password=password)
        if user: matches.append(user)
    if not matches: User().set_password(password)  # custo de hash semelhante quando a conta nao existe
    return matches[0] if len(matches) == 1 else None

class LoginView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    def post(self, request):
        user_sessions.require_json(request)
        serializer = LoginSerializer(data=request.data); serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip()
        wait = login_retry_after(request, email)
        if wait: raise TooManyAttempts(wait=wait)
        user = authenticate_by_email(request, email, serializer.validated_data["password"])
        if not user:
            record_login_failure(request, email)
            return Response({"detail": "Não foi possível entrar. Verifique o e-mail e a senha e confirme se a conta já foi ativada."}, status=status.HTTP_400_BAD_REQUEST)
        clear_login_failures(request, email)
        payload = {"user": UserSerializer(user).data}
        if can_access_admin(user): payload["admin_session"] = start_session(request, user)  # autorização do painel, independente do Django Admin
        response = Response(payload)
        response.data["session"] = str(user_sessions.start(request, response, user).public_id)  # id público; a credencial vai só no cookie HttpOnly
        return response

class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    def post(self, request):
        user_sessions.revoke(request.auth)  # somente a sessão deste dispositivo
        revoke_presented_session(request)
        response = Response(status=status.HTTP_204_NO_CONTENT)
        user_sessions.clear_cookie(response)
        return response

class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    def get(self, request):
        get_token(request)  # garante o cookie CSRF usado nas próximas alterações
        return Response(UserSerializer(request.user).data)

class ArticleViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ArticleSerializer; lookup_field = "slug"
    search_fields = ["title", "subtitle", "excerpt", "content", "author", "tags", "theme__name", "theme__category__name"]
    # Ordenações públicas da Biblioteca (?ordem=); sempre com critério secundário estável.
    ORDERS = {"sequencia": ("article_number", "pk"), "recentes": ("-published_at", "-pk"), "antigos": ("published_at", "pk"), "lidos": ("-views", "-published_at", "-pk"), "az": ("title", "pk"), "za": ("-title", "-pk")}
    ordering_fields = ["published_at", "article_number", "title"]
    filterset_fields = ["theme__slug", "theme__category__slug", "featured"]
    def get_queryset(self): return Article.objects.filter(status=Article.Status.PUBLISHED).select_related("theme", "theme__category")

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["neighbors"] = self.action == "retrieve"  # anterior/próximo só no detalhe
        return context

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        params = self.request.query_params
        # Explorando um tema: ordem crescente pelo número do artigo, salvo ordenação explícita.
        if self.action == "list" and params.get("ordem") in self.ORDERS:
            order = params["ordem"]
            if order == "sequencia" and not params.get("theme__slug"):
                order = "recentes"  # a sequência editorial só existe dentro de um tema
            return queryset.order_by(*self.ORDERS[order])
        if self.action == "list" and params.get("theme__slug") and not params.get("ordering"):
            queryset = queryset.order_by("article_number", "pk")
        return queryset

    @action(detail=True, methods=["post"], url_path="register-view", permission_classes=[permissions.AllowAny])
    def register_view(self, request, slug=None):
        article = self.get_object()
        identity = f"user:{request.user.pk}" if request.user.is_authenticated else f"visitor:{str(request.data.get('visitor_id', ''))[:100]}"
        if identity == "visitor:": return Response({"detail": "Identificador do visitante ausente."}, status=status.HTTP_400_BAD_REQUEST)
        visitor_hash = hashlib.sha256(f"{settings.SECRET_KEY}:{identity}".encode()).hexdigest()
        with transaction.atomic():
            _, created = ArticleView.objects.get_or_create(article=article, visitor_hash=visitor_hash)
            if created: Article.objects.filter(pk=article.pk).update(views=F("views") + 1)
        article.refresh_from_db(fields=["views"])
        return Response({"views": article.views, "counted": created})

    @action(detail=True, methods=["get", "post", "delete"], url_path="save", permission_classes=[permissions.IsAuthenticated])
    def saved_state(self, request, slug=None):
        """Salvar/remover dos favoritos do próprio leitor (idempotente; um registro por usuário e artigo)."""
        article = self.get_object()
        if request.method == "POST":
            SavedArticle.objects.get_or_create(user=request.user, article=article)
        elif request.method == "DELETE":
            SavedArticle.objects.filter(user=request.user, article=article).delete()
        return Response({"saved": SavedArticle.objects.filter(user=request.user, article=article).exists()})

    @action(detail=True, methods=["get", "post"], permission_classes=[permissions.AllowAny])
    def comments(self, request, slug=None):
        article = self.get_object()
        if request.method == "GET":
            comments = article.comments.filter(status=Comment.Status.APPROVED, parent__isnull=True).select_related("user").prefetch_related("replies__user").order_by("created_at", "pk")
            paginator = CommentPagination()
            page = paginator.paginate_queryset(comments, request, view=self)
            response = paginator.get_paginated_response(CommentSerializer(page, many=True, context={"request": request}).data)
            response.data["contributions"] = article.comments.filter(status=Comment.Status.APPROVED).count()  # principais + respostas
            return response
        if not request.user.is_authenticated: return Response({"detail": "Entre em sua conta para comentar."}, status=status.HTTP_401_UNAUTHORIZED)
        if not article.allow_comments: return Response({"detail": "Os comentários estão desativados neste artigo."}, status=status.HTTP_403_FORBIDDEN)
        serializer = CommentSerializer(data=request.data, context={"request": request}); serializer.is_valid(raise_exception=True)
        parent_id = serializer.validated_data.pop("parent_id", None)
        parent = None
        if parent_id:
            parent = article.comments.filter(pk=parent_id, status=Comment.Status.APPROVED).first()
            if not parent: return Response({"detail": "O comentário que você tentou responder não está mais disponível."}, status=status.HTTP_400_BAD_REQUEST)
            if parent.parent_id: parent = parent.parent
        comment = serializer.save(article=article, user=request.user, parent=parent)
        kind = "Resposta" if parent else "Comentário"
        return Response({"detail": f"{kind} enviada para moderação.", "comment": CommentSerializer(comment, context={"request": request}).data}, status=status.HTTP_201_CREATED)

class SavedArticleList(generics.ListAPIView):
    """Biblioteca pessoal do leitor autenticado: sempre os favoritos do próprio usuário (não aceita id de terceiros).
    Artigos despublicados ficam ocultos, mas o vínculo é preservado e reaparece se o artigo voltar a ser publicado.
    Filtros: search, category (slug), theme (slug); ordering: recentes (padrão) | antigos | titulo. 12 por página."""
    serializer_class = SavedArticleSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = []
    ORDERINGS = {"recentes": ("-created_at", "-id"), "antigos": ("created_at", "id"), "titulo": ("article__title", "id")}

    def get_queryset(self):
        p = self.request.query_params
        qs = SavedArticle.objects.filter(user=self.request.user, article__status=Article.Status.PUBLISHED).select_related("article__theme__category", "article__cover_asset")
        term = p.get("search", "").strip()[:100]
        if term:
            qs = qs.filter(Q(article__title__icontains=term) | Q(article__subtitle__icontains=term) | Q(article__excerpt__icontains=term) | Q(article__tags__icontains=term))
        if p.get("category"):
            qs = qs.filter(article__theme__category__slug=p["category"])
        if p.get("theme"):
            qs = qs.filter(article__theme__slug=p["theme"])
        return qs.order_by(*self.ORDERINGS.get(p.get("ordering"), self.ORDERINGS["recentes"]))


class HomeView(APIView):
    """Dados editoriais da Home: destaque (escolhido no painel, com reserva automática), temas e espaços publicitários ativos."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        published = Article.objects.filter(status=Article.Status.PUBLISHED).select_related("theme", "theme__category", "cover_asset")
        chosen = HomeSettings.objects.filter(pk=1).values_list("featured_article_id", flat=True).first()
        featured = (published.filter(pk=chosen).first() if chosen else None) or published.filter(featured=True).order_by("-published_at", "-pk").first() or published.order_by("-published_at", "-pk").first()
        themes = Theme.objects.select_related("category", "cover_asset").annotate(article_count=Count("articles", filter=Q(articles__status="published"))).filter(article_count__gt=0)
        picked = list(themes.filter(featured=True).order_by("category__order", "name")[:2]) or list(themes.order_by("-article_count", "name")[:2])
        ctx = {"request": request}
        return Response({
            "featured": ArticleSerializer(featured, context=ctx).data if featured else None,
            "themes": ThemeSerializer(picked, many=True, context=ctx).data,
            "ads": {ad["key"]: ad for ad in AdPlacementPublicSerializer(public_ads_for("home"), many=True).data},
        })


class CategoryList(generics.ListAPIView):
    serializer_class=CategorySerializer; pagination_class=None; queryset=Category.objects.annotate(article_count=Count("themes__articles",filter=Q(themes__articles__status="published")))
# Páginas que podem receber espaços publicitários; a chave do espaço começa pelo prefixo da página (ex.: categories-01).
# Para uma nova seção, acrescente o prefixo aqui e cadastre o espaço (desativado) no banco.
AD_PAGES = {"home", "saved", "categories", "themes", "library", "article", "encyclopedia", "characters", "events", "timeline", "glossary", "documents", "bibliography", "search"}
# Páginas que exibem as laterais globais (global-left / global-right). Para uma nova página, acrescente-a aqui.
GLOBAL_AD_PAGES = {"home", "categories", "themes", "library", "article", "saved"}  # "saved": somente Meus artigos salvos entre as áreas pessoais


class PublicAdsView(APIView):
    """Espaços publicitários ativos de uma página: /api/ads/?pagina=categories&dispositivo=desktop&nav=<semente>. Expõe só o necessário à apresentação."""
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ad_serving.AdServeThrottle]

    def get(self, request):
        page = request.query_params.get("pagina", "").strip()
        if page not in AD_PAGES:
            return Response({"detail": "Página inválida."}, status=status.HTTP_400_BAD_REQUEST)
        device = request.query_params.get("dispositivo", "desktop")
        if device not in ad_rules.DEVICES:
            device = "desktop"
        nav = request.query_params.get("nav", "")
        nav = nav if re.fullmatch(r"[A-Za-z0-9_-]{8,64}", nav) else ""
        return Response(ad_serving.public_ads(public_ads_for(page), page, device, nav))


def public_ads_for(page):
    """Posições ativas da página e laterais globais autorizadas para ela (campo `pages`; vazio = páginas padrão)."""
    ads = AdPlacement.objects.filter(Q(key__startswith=f"{page}-") | Q(key__startswith="global-"), active=True)
    return [ad for ad in ads if not ad.key.startswith("global-") or page in (ad.pages or GLOBAL_AD_PAGES)]


class ThemeList(generics.ListAPIView):
    serializer_class=ThemeSerializer; pagination_class=OptionalPagination; queryset=Theme.objects.select_related("category").annotate(article_count=Count("articles",filter=Q(articles__status="published")))
    def get_queryset(self):
        qs=super().get_queryset(); q=self.request.query_params.get("q","").strip(); cat=self.request.query_params.get("categoria","").strip()
        if q: qs=qs.filter(Q(name__icontains=q)|Q(description__icontains=q))
        if cat: qs=qs.filter(category__slug=cat)
        return qs
class BookList(generics.ListAPIView):
    """Bibliografia recomendada: livros ativos (destaques primeiro), com até 3 artigos publicados que os indicam."""
    serializer_class = BookPublicSerializer
    pagination_class = OptionalPagination

    def get_queryset(self):
        links = ArticleBook.objects.filter(article__status=Article.Status.PUBLISHED).select_related("article").only("id", "book_id", "article__id", "article__title", "article__slug", "article__published_at").order_by("-article__published_at", "-article__pk")
        qs = Book.objects.filter(active=True).select_related("cover_asset").prefetch_related(
            Prefetch("article_links", queryset=links, to_attr="published_links")).order_by("-featured", "title", "id")
        q = " ".join(self.request.query_params.get("q", "").split())[:80]
        for word in q.split(" ") if q else []:
            qs = qs.filter(Q(title__icontains=word) | Q(subtitle__icontains=word) | Q(author__icontains=word))
        return qs

    def get_serializer(self, *args, **kwargs):
        items = args[0] if args else None
        for book in (items or []):
            if isinstance(book, Book):
                book.published_articles = [link.article for link in getattr(book, "published_links", [])]
        return super().get_serializer(*args, **kwargs)


class NewsletterCreate(generics.CreateAPIView): queryset=NewsletterSubscriber.objects.all(); serializer_class=NewsletterSerializer
class ContactCreate(generics.CreateAPIView):
    queryset = ContactMessage.objects.all()
    serializer_class = ContactSerializer
    throttle_classes = [ContactBurstThrottle, ContactThrottle]  # antes de tudo: bloqueados não chegam ao Google

    def perform_create(self, serializer):  # só roda com os campos já validados
        require_human(self.request.data.get("recaptcha_token"), settings.RECAPTCHA_EXPECTED_ACTION)
        serializer.save()  # um futuro envio de e-mail (SES) deve ficar aqui: só mensagens aprovadas chegam


class EditorialView(APIView):
    """
    Módulos editoriais (Home, leitura e descoberta): últimos publicados e mais lidos em uma única requisição.
    Somente artigos publicados; ordenação estável; sem o corpo do texto; consultas fixas (sem N+1).
    "Mais lidos" usa apenas visualizações reais (views > 0).
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        try:
            limit = max(1, min(int(request.query_params.get("limit", 12)), 24))
        except ValueError:
            limit = 12
        published = Article.objects.filter(status=Article.Status.PUBLISHED, published_at__isnull=False).select_related("theme", "theme__category", "cover_asset")
        latest = list(published.order_by("-published_at", "-pk")[:limit])
        most_read = list(published.filter(views__gt=0).order_by("-views", "-published_at", "-pk")[:5])
        user = request.user
        ids = {a.pk for a in latest + most_read}
        saved_ids = set(SavedArticle.objects.filter(user=user, article_id__in=ids).values_list("article_id", flat=True)) if user.is_authenticated else set()
        ctx = {"request": request, "saved_ids": saved_ids}
        return Response({"latest": ArticleCompactSerializer(latest, many=True, context=ctx).data, "most_read": ArticleCompactSerializer(most_read, many=True, context=ctx).data})


class AdSettingsPublicView(APIView):
    """Parâmetros públicos da publicidade interna dos artigos (limites por dispositivo e faixas responsivas)."""
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ad_serving.AdServeThrottle]

    def get(self, request):
        from .models import AdSettings
        cfg = AdSettings.load()
        return Response({"inarticle": cfg.inarticle, "breakpoints": ad_rules.BREAKPOINTS})


class AdImpressionView(APIView):
    """Impressão visível (≥50 % por ≥1 s, medida no navegador). Sempre 204: não revela se contou nem aceita dados do leitor."""
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ad_serving.AdEventThrottle]

    def post(self, request):
        token = request.data.get("token") if isinstance(request.data, dict) else None
        device = request.data.get("device") if isinstance(request.data, dict) else None
        if isinstance(token, str) and len(token) < 600:
            ad_serving.register_impression(token, device if isinstance(device, str) else None)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdClickView(APIView):
    """Clique: conta uma vez por token e redireciona SOMENTE ao destino cadastrado para a peça (nunca a parâmetros externos)."""
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ad_serving.AdEventThrottle]

    def get(self, request, token):
        from django.http import HttpResponseRedirect
        target = ad_serving.register_click(token) if len(token) < 600 else None
        if not target:
            return Response({"detail": "Anúncio não encontrado."}, status=status.HTTP_404_NOT_FOUND)
        response = HttpResponseRedirect(target)
        response["Cache-Control"] = "no-store"
        return response
