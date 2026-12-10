"""API administrativa: permissões, sessão administrativa, login limitado, sanitização, imagens, artigos e mídia.

Bancos e contas descartáveis; nenhum e-mail real.
"""
import io
import shutil
import tempfile
from datetime import timedelta

from django.contrib.admin.models import LogEntry
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from .admin_api.sanitizer import sanitize_html
from .models import AdminSession, Article, Category, Comment, LoginAttempt, MediaAsset, Theme
from .testing import session_client

User = get_user_model()
PW = "Sup3r-Senha-Teste!"
BG = {"HTTP_X_CLIENT_ACTIVITY": "background"}


def png_bytes(size=(200, 120), color=(180, 120, 20), mode="RGB", fmt="PNG"):
    buf = io.BytesIO()
    Image.new(mode, size, color).save(buf, fmt)
    return buf.getvalue()


class AdminBase(TestCase):
    def setUp(self):
        call_command("setup_admin_groups", verbosity=0)
        self.cat = Category.objects.create(name="Teologia", slug="teologia", icon="book-open")
        self.theme = Theme.objects.create(category=self.cat, name="Iniciantes", slug="iniciantes")
        self.root = User.objects.create_superuser("root", "root@example.com", PW, first_name="Raiz")

    def client_for(self, user, session=True):
        c = session_client(user)
        if session:
            r = c.post("/api/admin/session/", {"password": PW}, format="json")
            self.assertEqual(r.status_code, 201, r.content)
            c.credentials(HTTP_X_ADMIN_SESSION=r.json()["admin_session"])
        return c

    def staff(self, group, email="ed@example.com"):
        u = User.objects.create_user(email, email, PW, first_name="Editora", is_staff=True)
        u.groups.add(Group.objects.get(name=group))
        return User.objects.get(pk=u.pk)

    def article(self, **kw):
        data = dict(theme=self.theme, title="Artigo", slug=kw.pop("slug", "artigo"), excerpt="Resumo", content="<p>Texto</p>")
        data.update(kw)
        return Article.objects.create(**data)


class PermissionMatrixTests(AdminBase):
    def test_anonymous_reader_and_staff_without_permission(self):
        self.assertEqual(APIClient().get("/api/admin/articles/").status_code, 401)
        reader = User.objects.create_user("l@example.com", "l@example.com", PW, first_name="Leitor")
        c = session_client(reader)
        self.assertEqual(c.get("/api/admin/articles/").status_code, 403)  # leitor comum, chamada direta
        self.assertEqual(c.post("/api/admin/session/", {"password": PW}, format="json").status_code, 403)
        bare = User.objects.create_user("s@example.com", "s@example.com", PW, is_staff=True)  # staff sem nenhuma permissão
        c2 = self.client_for(bare, session=False)
        self.assertEqual(c2.post("/api/admin/session/", {"password": PW}, format="json").status_code, 403)

    def test_editor_can_edit_but_not_publish_or_delete(self):
        a = self.article()
        c = self.client_for(self.staff("Editor"))
        self.assertEqual(c.get("/api/admin/articles/").status_code, 200)
        self.assertEqual(c.patch(f"/api/admin/articles/{a.pk}/", {"title": "Novo"}, format="json").status_code, 200)
        self.assertEqual(c.post(f"/api/admin/articles/{a.pk}/publish/").status_code, 403)
        self.assertEqual(c.delete(f"/api/admin/articles/{a.pk}/").status_code, 403)
        self.assertEqual(c.get("/api/admin/users/").status_code, 403)
        self.assertEqual(c.get("/api/admin/audit/").status_code, 403)

    def test_publisher_and_moderator(self):
        a = self.article()
        pub = self.client_for(self.staff("Publicador", "p@example.com"))
        self.assertEqual(pub.post(f"/api/admin/articles/{a.pk}/publish/").status_code, 200)
        mod = self.client_for(self.staff("Moderador", "m@example.com"))
        self.assertEqual(mod.get("/api/admin/comments/").status_code, 200)
        self.assertEqual(mod.get("/api/admin/articles/").status_code, 403)

    def test_dashboard_only_shows_permitted_blocks(self):
        data = self.client_for(self.staff("Moderador")).get("/api/admin/dashboard/").json()
        self.assertIn("comments", data)
        self.assertNotIn("articles", data)
        full = self.client_for(self.root).get("/api/admin/dashboard/").json()
        self.assertEqual(full["articles"]["total"], 0)
        self.assertIn("users", full)


class AdminSessionTests(AdminBase):
    def test_requires_session_header_and_wrong_password(self):
        c = session_client(self.root)
        r = c.get("/api/admin/articles/")
        self.assertEqual((r.status_code, r.json()["code"]), (401, "admin_session_required"))
        self.assertEqual(c.post("/api/admin/session/", {"password": "errada"}, format="json").status_code, 400)

    def test_login_creates_session_only_for_admins_and_hides_nothing_sensitive(self):
        reader = User.objects.create_user("l@example.com", "l@example.com", PW, first_name="Leitor")
        r = APIClient().post("/api/auth/login/", {"email": "l@example.com", "password": PW}, format="json").json()
        self.assertNotIn("admin_session", r)
        self.assertFalse(r["user"]["can_access_admin"])
        r = APIClient().post("/api/auth/login/", {"email": "root@example.com", "password": PW}, format="json").json()
        self.assertIn("admin_session", r)
        self.assertTrue(r["user"]["can_access_admin"])
        self.assertNotIn("is_staff", r["user"])

    def test_max_age_idle_revocation_and_background_activity(self):
        c = self.client_for(self.root)
        self.assertEqual(c.get("/api/admin/session/").status_code, 200)
        session = AdminSession.objects.get()
        # inatividade: 30 min sem atividade humana
        AdminSession.objects.filter(pk=session.pk).update(last_activity_at=timezone.now() - timedelta(minutes=31))
        r = c.get("/api/admin/articles/", **BG)  # requisição automática não conta como atividade
        self.assertEqual(r.json()["code"], "admin_session_idle")
        AdminSession.objects.filter(pk=session.pk).update(last_activity_at=timezone.now() - timedelta(minutes=10))
        self.assertEqual(c.get("/api/admin/articles/", **BG).status_code, 200)
        session.refresh_from_db()
        self.assertLess(timezone.now() - session.last_activity_at, timedelta(minutes=11))  # autosave não renovou (continua ~10 min)
        self.assertGreater(timezone.now() - session.last_activity_at, timedelta(minutes=9))
        self.assertEqual(c.get("/api/admin/articles/").status_code, 200)  # atividade humana renova
        session.refresh_from_db()
        self.assertLess(timezone.now() - session.last_activity_at, timedelta(seconds=30))
        # duração máxima
        AdminSession.objects.filter(pk=session.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(c.get("/api/admin/articles/").json()["code"], "admin_session_expired")
        # revogação
        c2 = self.client_for(self.root)
        AdminSession.objects.exclude(pk=session.pk).update(revoked_at=timezone.now())
        self.assertEqual(c2.get("/api/admin/articles/").json()["code"], "admin_session_revoked")

    @override_settings(ADMIN_SESSION_IDLE_TIMEOUT=60, ADMIN_SESSION_MAX_AGE=120)
    def test_parameters_are_configurable(self):
        c = self.client_for(self.root)
        s = AdminSession.objects.get()
        self.assertLessEqual((s.expires_at - s.created_at).total_seconds(), 120)
        AdminSession.objects.filter(pk=s.pk).update(last_activity_at=timezone.now() - timedelta(seconds=61))
        self.assertEqual(c.get("/api/admin/articles/").json()["code"], "admin_session_idle")

    def test_revoked_when_user_deactivated_or_loses_staff_and_logout_revokes(self):
        u = self.staff("Editor")
        c = self.client_for(u)
        self.assertEqual(c.get("/api/admin/articles/").status_code, 200)
        u.is_staff = False; u.save()
        self.assertEqual(c.get("/api/admin/articles/").status_code, 403)  # permissões validadas a cada requisição
        u.is_staff = True; u.save()
        c.post("/api/auth/logout/")  # logout do site
        self.assertEqual(AdminSession.objects.filter(user=u, revoked_at__isnull=True).count(), 0)

    def test_django_admin_session_is_independent(self):
        c = APIClient(); c.force_login(self.root)  # sessão do Django Admin
        self.assertEqual(c.get("/api/admin/articles/").status_code, 401)  # a sessão do Django não autoriza a API do painel


class LoginThrottleTests(AdminBase):
    def attempt(self, ip="10.0.0.1", email="root@example.com", pw="errada", **extra):
        return APIClient().post("/api/auth/login/", {"email": email, "password": pw}, format="json", HTTP_X_REAL_IP=ip, **extra)

    def test_five_failures_then_temporary_block_without_locking_other_ips(self):
        for _ in range(5):
            self.assertEqual(self.attempt().status_code, 400)
        r = self.attempt()
        self.assertEqual(r.status_code, 429)
        self.assertIn("Retry-After", r)
        self.assertIn("Muitas tentativas", r.json()["detail"])
        self.assertEqual(self.attempt(pw=PW).status_code, 429)  # mesmo com senha correta, durante o bloqueio
        self.assertEqual(self.attempt(ip="10.0.0.2", pw=PW).status_code, 200)  # outro IP não é bloqueado (sem bloqueio abusivo)

    def test_unknown_email_is_limited_too_and_success_clears_counter(self):
        for _ in range(4):
            self.attempt(email="ninguem@example.com")
        self.assertEqual(self.attempt(email="ninguem@example.com").status_code, 400)
        self.assertEqual(self.attempt(email="ninguem@example.com").status_code, 429)
        for _ in range(3):
            self.attempt()
        self.assertEqual(self.attempt(pw=PW).status_code, 200)
        self.assertEqual(LoginAttempt.objects.filter(ip="10.0.0.1").count(), 5)  # só as do e-mail inexistente
        self.assertEqual(self.attempt().status_code, 400)  # contador do e-mail válido recomeçou

    @override_settings(LOGIN_MAX_FAILURES=2)
    def test_configurable_limit_and_window(self):
        self.attempt(); self.attempt()
        self.assertEqual(self.attempt().status_code, 429)
        LoginAttempt.objects.update(created_at=timezone.now() - timedelta(minutes=16))  # janela de 15 min expirada
        self.assertEqual(self.attempt().status_code, 400)


class SanitizerTests(TestCase):
    CASES = [
        ('<script>alert(1)</script><p>ok</p>', "script"),
        ('<img src="x" onerror="alert(1)">', "onerror"),
        ('<a href="javascript:alert(1)">x</a>', "javascript:"),
        ('<p onclick="x()">a</p>', "onclick"),
        ('<iframe src="https://evil.example/x"></iframe>', "evil.example"),
        ('<img src="https://evil.example/a.png">', "evil.example"),
        ('<img src="data:image/svg+xml;base64,AAAA">', "data:"),
        ('<svg onload="x()"></svg>', "svg"),
        ('<style>body{display:none}</style><p style="color:red">x</p>', "style"),
        ('<div class="callout x-evil">a</div>', "x-evil"),
        ('<a href="https://ok.example" target="_blank">x</a>', None),
    ]

    def test_xss_corpus(self):
        for dirty, banned in self.CASES:
            clean = sanitize_html(dirty)
            if banned:
                self.assertNotIn(banned, clean.lower(), dirty)

    def test_keeps_legacy_and_editor_markup(self):
        html = ('<h2>Título</h2><p>Texto <strong>forte</strong> e <em>ênfase</em>.</p><ul><li>a</li></ul>'
                '<blockquote class="quote-bible" data-ref="João 3:16"><p>Porque Deus amou</p><cite>João 3:16</cite></blockquote>'
                '<div class="callout callout-highlight"><p>Destaque</p></div><table><tbody><tr><th colspan="2">x</th></tr></tbody></table>'
                '<figure class="figure"><img src="/media/library/2026/12/a-480.webp" alt="a" data-asset-id="3"><figcaption>Legenda <span class="credit">Foto</span></figcaption></figure>'
                '<div class="video-embed"><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" allowfullscreen></iframe></div>')
        clean = sanitize_html(html)
        for fragment in ("quote-bible", "João 3:16", "callout-highlight", "colspan", "/media/library/2026/12/a-480.webp", "youtube-nocookie.com/embed/dQw4w9WgXcQ", "<figcaption>"):
            self.assertIn(fragment, clean)
        self.assertIn('rel="noopener noreferrer"', sanitize_html('<a href="https://x.example" target="_blank">x</a>'))

    def test_public_api_sanitizes_legacy_content_without_changing_database(self):
        cat = Category.objects.create(name="C", slug="c"); theme = Theme.objects.create(category=cat, name="T", slug="t")
        a = Article.objects.create(theme=theme, title="x", slug="x", excerpt="e", content="<p>ok</p>", status="published")
        Article.objects.filter(pk=a.pk).update(content='<p>ok</p><script>alert(1)</script>')  # conteúdo legado gravado antes da sanitização
        data = APIClient().get("/api/articles/x/").json()
        self.assertNotIn("<script", data["content"])
        a.refresh_from_db()
        self.assertIn("<script", a.content)  # o banco permanece intacto


_TMP_MEDIA = tempfile.mkdtemp(prefix="logos-test-media-")


@override_settings(MEDIA_ROOT=_TMP_MEDIA)  # os testes nunca gravam no volume de mídia real
class ImageTests(AdminBase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(_TMP_MEDIA, ignore_errors=True)

    def upload(self, c, content, name="foto.png", ctype="image/png", **extra):
        return c.post("/api/admin/media/", {"file": SimpleUploadedFile(name, content, content_type=ctype), **extra}, format="multipart")

    def test_png_converted_to_webp_variants_metadata_and_dedupe(self):
        c = self.client_for(self.staff("Editor"))
        r = self.upload(c, png_bytes((2000, 1000)), alt_text="Mapa", caption="Legenda", credit="Fulano")
        self.assertEqual(r.status_code, 201, r.content)
        data = r.json()
        self.assertEqual((data["width"], data["height"]), (1600, 800))
        self.assertTrue(data["url"].endswith(".webp"))
        self.assertIn("480w", data["srcset"])
        asset = MediaAsset.objects.get()
        self.assertEqual({int(k) for k in asset.variants}, {480, 768, 1200, 1600})
        for path in asset.variants.values():
            with Image.open(asset.file.storage.path(path)) as im:
                self.assertEqual(im.format, "WEBP")
        self.assertEqual((asset.alt_text, asset.caption, asset.credit), ("Mapa", "Legenda", "Fulano"))
        again = self.upload(c, png_bytes((2000, 1000)))
        self.assertEqual((again.status_code, again.json()["duplicate"]), (200, True))
        self.assertEqual(MediaAsset.objects.count(), 1)

    def test_transparency_preserved_and_small_images_not_upscaled(self):
        c = self.client_for(self.staff("Editor"))
        r = self.upload(c, png_bytes((300, 200), (10, 20, 30, 0), "RGBA"))
        asset = MediaAsset.objects.get(pk=r.json()["id"])
        self.assertEqual((asset.width, asset.height), (300, 200))
        with Image.open(asset.file.storage.path(asset.file.name)) as im:
            self.assertIn("A", im.getbands())

    def test_rejections(self):
        c = self.client_for(self.staff("Editor"))
        self.assertEqual(self.upload(c, b"%PDF-1.4 nada", "x.png").status_code, 400)  # tipo real inválido, extensão enganosa
        self.assertEqual(self.upload(c, b'<svg xmlns="http://www.w3.org/2000/svg"/>', "x.svg", "image/svg+xml").status_code, 400)
        self.assertEqual(self.upload(c, png_bytes((200, 120), fmt="GIF"), "g.png").status_code, 400)  # formato não permitido
        self.assertEqual(self.upload(c, png_bytes((8, 8))).status_code, 400)  # pequena demais
        self.assertEqual(self.upload(c, png_bytes((200, 120))[:60], "t.png").status_code, 400)  # truncado
        self.assertEqual(MediaAsset.objects.count(), 0)
        self.assertEqual(c.post("/api/admin/media/", {}, format="multipart").status_code, 400)

    @override_settings(MEDIA_UPLOAD_MAX_BYTES=1000)
    def test_size_limit(self):
        from .admin_api import images
        images.MAX_BYTES = 1000
        try:
            c = self.client_for(self.staff("Editor"))
            self.assertEqual(self.upload(c, png_bytes((900, 900), (1, 2, 3))).status_code, 400)
        finally:
            images.MAX_BYTES = 10 * 1024 * 1024

    def test_exif_removed(self):
        buf = io.BytesIO()
        im = Image.new("RGB", (200, 120), (5, 5, 5))
        exif = Image.Exif(); exif[0x010E] = "SEGREDO-GPS"
        im.save(buf, "JPEG", exif=exif)
        c = self.client_for(self.staff("Editor"))
        r = self.upload(c, buf.getvalue(), "f.jpg", "image/jpeg")
        asset = MediaAsset.objects.get(pk=r.json()["id"])
        raw = open(asset.file.storage.path(asset.file.name), "rb").read()
        self.assertNotIn(b"SEGREDO-GPS", raw)

    def test_delete_blocked_when_in_use_and_files_removed_otherwise(self):
        c = self.client_for(self.staff("Editor"))
        asset_id = self.upload(c, png_bytes((600, 400))).json()["id"]
        a = self.article(cover_asset=MediaAsset.objects.get(pk=asset_id))
        root = self.client_for(self.root)
        r = root.delete(f"/api/admin/media/{asset_id}/")
        self.assertEqual((r.status_code, r.json()["code"]), (409, "in_use"))
        a.cover_asset = None; a.save()
        paths = list(MediaAsset.objects.get(pk=asset_id).variants.values())
        storage = MediaAsset.objects.get(pk=asset_id).file.storage
        self.assertEqual(root.delete(f"/api/admin/media/{asset_id}/").status_code, 204)
        self.assertFalse(any(storage.exists(p) for p in paths))


class ArticleAdminApiTests(AdminBase):
    def setUp(self):
        super().setUp()
        self.c = self.client_for(self.root)

    def create(self, **extra):
        data = {"theme": self.theme.pk, "title": "Meu artigo", "excerpt": "Resumo", "content": "<p>Corpo</p>", **extra}
        return self.c.post("/api/admin/articles/", data, format="json")

    def test_create_auto_number_slug_draft_and_sanitized_content(self):
        r = self.create(content='<p>ok</p><script>x()</script>')
        self.assertEqual(r.status_code, 201, r.content)
        d = r.json()
        self.assertEqual((d["status"], d["article_number"], d["slug"]), ("draft", 1, "meu-artigo"))
        self.assertNotIn("script", d["content"])
        self.assertEqual(self.create(title="Meu artigo").json()["slug"], "meu-artigo-2")
        self.assertEqual(self.create(title="Outro", article_number=10).json()["article_number"], 10)
        self.assertEqual(self.create(title="Mais um").json()["article_number"], 11)

    def test_number_validation_in_portuguese_and_next_number_includes_drafts(self):
        self.create()
        r = self.create(title="Dup", article_number=1)
        self.assertEqual(r.status_code, 400)
        self.assertIn("Já existe o artigo nº 1", r.json()["article_number"][0])
        self.assertEqual(self.create(title="Zero", article_number=0).status_code, 400)
        self.assertEqual(self.c.get(f"/api/admin/articles/next-number/?theme={self.theme.pk}").json()["next"], 2)

    def test_publish_requires_fields_confirmation_for_published_edits_and_no_autosave(self):
        a = self.article(excerpt="", content="")
        self.assertEqual(self.c.post(f"/api/admin/articles/{a.pk}/publish/").status_code, 400)
        a.excerpt, a.content = "R", "<p>c</p>"; a.save()
        self.assertEqual(self.c.post(f"/api/admin/articles/{a.pk}/publish/").json()["status"], "published")
        a.refresh_from_db()
        self.assertIsNotNone(a.published_at)
        r = self.c.patch(f"/api/admin/articles/{a.pk}/", {"title": "Alterado"}, format="json")
        self.assertEqual((r.status_code, r.json()["code"]), (409, "confirmation_required"))
        r = self.c.patch(f"/api/admin/articles/{a.pk}/", {"title": "Alterado"}, format="json", **BG)
        self.assertEqual(r.json()["code"], "autosave_not_allowed")
        a.refresh_from_db(); self.assertEqual(a.title, "Artigo")  # nada mudou no conteúdo público
        r = self.c.patch(f"/api/admin/articles/{a.pk}/", {"title": "Alterado"}, format="json", HTTP_X_CONFIRM_PUBLIC_UPDATE="true")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.c.post(f"/api/admin/articles/{a.pk}/unpublish/").json()["status"], "draft")
        self.assertEqual(self.c.delete(f"/api/admin/articles/{a.pk}/").status_code, 204)

    def test_cannot_delete_published_and_status_not_writable(self):
        a = self.article(status="published")
        self.assertEqual(self.c.delete(f"/api/admin/articles/{a.pk}/").json()["code"], "unpublish_first")
        d = self.create().json()
        self.c.patch(f"/api/admin/articles/{d['id']}/", {"status": "published"}, format="json")
        self.assertEqual(Article.objects.get(pk=d["id"]).status, "draft")

    def test_optimistic_locking_between_windows(self):
        d = self.create().json()
        first = self.c.patch(f"/api/admin/articles/{d['id']}/", {"subtitle": "A", "expected_updated_at": d["updated_at"]}, format="json")
        self.assertEqual(first.status_code, 200)
        stale = self.c.patch(f"/api/admin/articles/{d['id']}/", {"subtitle": "B", "expected_updated_at": d["updated_at"]}, format="json")
        self.assertEqual((stale.status_code, stale.json()["code"]), (409, "edit_conflict"))
        self.assertEqual(Article.objects.get(pk=d["id"]).subtitle, "A")

    def test_revisions_autosave_throttled_and_restore(self):
        d = self.create(content="<p>v1</p>").json()
        url = f"/api/admin/articles/{d['id']}/"
        self.c.patch(url, {"content": "<p>v2</p>"}, format="json")
        self.c.patch(url, {"content": "<p>v3</p>"}, format="json", **BG)   # autosave logo após revisão: não cria outra
        self.c.patch(url, {"content": "<p>v4</p>"}, format="json")
        revs = self.c.get(url + "revisions/").json()
        self.assertGreaterEqual(len(revs), 2)
        first = [r for r in revs if r["kind"] == "manual"][-1]
        self.assertEqual(self.c.post(url + f"revisions/{first['id']}/restore/").status_code, 200)
        self.assertIn("v1", Article.objects.get(pk=d["id"]).content)

    def test_filters_search_pagination_and_audit_history(self):
        for i in range(25):
            self.article(slug=f"a{i}", title=f"Texto {i}", article_number=i + 1, status="published" if i % 2 else "draft")
        r = self.c.get("/api/admin/articles/?page_size=10").json()
        self.assertEqual((r["count"], len(r["results"])), (25, 10))
        self.assertEqual(self.c.get("/api/admin/articles/?status=published").json()["count"], 12)
        self.assertEqual(self.c.get("/api/admin/articles/?search=Texto 24").json()["count"], 1)
        self.assertEqual(self.c.get(f"/api/admin/articles/?category={self.cat.pk}").json()["count"], 25)
        self.create(title="Auditado")
        log = self.c.get("/api/admin/audit/").json()["results"][0]
        self.assertEqual((log["action"], log["model"]), ("Criação", "artigos"))
        self.assertNotIn("Corpo", str(log))  # histórico não guarda o conteúdo

    def test_preview_is_unsaved_and_sanitized(self):
        before = Article.objects.count()
        r = self.c.post("/api/admin/articles/preview/", {"theme": self.theme.pk, "title": "P", "content": '<p>a</p><script>x</script>', "excerpt": "e"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("script", r.json()["content"])
        self.assertEqual(Article.objects.count(), before)

    def test_taxonomy_crud_and_protected_delete(self):
        c = self.c.post("/api/admin/categories/", {"name": "Cultura", "icon": "landmark", "order": 3}, format="json")
        self.assertEqual((c.status_code, c.json()["slug"]), (201, "cultura"))
        self.assertEqual(self.c.post("/api/admin/categories/", {"name": "X", "icon": "invalido"}, format="json").status_code, 400)
        t = self.c.post("/api/admin/themes/", {"category": c.json()["id"], "name": "Novo Tema"}, format="json")
        self.assertEqual(t.status_code, 201)
        self.assertEqual(self.c.post("/api/admin/themes/", {"category": c.json()["id"], "name": "Novo Tema", "youtube_playlist_url": "nao-url"}, format="json").status_code, 400)
        r = self.c.delete(f"/api/admin/categories/{c.json()['id']}/")
        self.assertEqual((r.status_code, r.json()["code"]), (409, "protected"))
        self.assertEqual(LogEntry.objects.filter(action_flag=3).count(), 0)  # exclusão recusada não deixa registro
        self.assertEqual(self.c.delete(f"/api/admin/themes/{t.json()['id']}/").status_code, 204)
        self.assertEqual(self.c.delete(f"/api/admin/categories/{c.json()['id']}/").status_code, 204)


class CommunityAdminTests(AdminBase):
    def test_comments_contacts_newsletter_users(self):
        author = User.objects.create_user("a@example.com", "a@example.com", PW, first_name="Autor")
        art = Article.objects.create(theme=self.theme, title="t", slug="t", excerpt="e", content="c", status="published")
        cm = Comment.objects.create(article=art, user=author, content="Oi")
        mod = self.client_for(self.staff("Moderador"))
        self.assertEqual(mod.post(f"/api/admin/comments/{cm.pk}/approve/").json()["status"], "approved")
        self.assertEqual(mod.post(f"/api/admin/comments/{cm.pk}/reject/").json()["status"], "rejected")
        self.assertNotIn("email", mod.get("/api/admin/comments/").json()["results"][0])
        from .models import ContactMessage, NewsletterSubscriber
        ct = ContactMessage.objects.create(name="n", email="n@example.com", subject="s", message="m")
        self.assertTrue(mod.patch(f"/api/admin/contacts/{ct.pk}/", {"read": True}, format="json").json()["read"])
        self.assertEqual(mod.patch(f"/api/admin/contacts/{ct.pk}/", {"message": "adulterada"}, format="json").json()["message"], "m")
        NewsletterSubscriber.objects.create(email="=cmd@example.com", consent=True)
        csv_ = mod.get("/api/admin/newsletter/export/")
        self.assertEqual(csv_.status_code, 200)
        self.assertIn("'=cmd@example.com", csv_.content.decode())  # injeção de fórmula neutralizada

    def test_user_management_guards(self):
        root = self.client_for(self.root)
        editor = self.staff("Editor")
        other_admin = User.objects.create_superuser("o", "o@example.com", PW)
        self.assertEqual(root.patch(f"/api/admin/users/{editor.pk}/", {"is_active": False}, format="json").json()["is_active"], False)
        self.assertEqual(root.patch(f"/api/admin/users/{self.root.pk}/", {"is_active": False}, format="json").status_code, 403)  # nunca a si mesmo
        other_admin.is_active = False; other_admin.save()
        self.assertEqual(root.patch(f"/api/admin/users/{self.root.pk}/", {"is_staff": False}, format="json").status_code, 403)
        # editor não pode mexer em perfis de acesso
        ed_client = self.client_for(self.staff("Publicador", "pub@example.com"))
        perm = Permission.objects.get(codename="view_user")
        u = User.objects.get(email="pub@example.com"); u.user_permissions.add(perm, Permission.objects.get(codename="change_user"))
        ed_client = self.client_for(User.objects.get(pk=u.pk))
        self.assertEqual(ed_client.patch(f"/api/admin/users/{editor.pk}/", {"is_staff": False}, format="json").status_code, 403)
        self.assertEqual(ed_client.patch(f"/api/admin/users/{self.root.pk}/", {"is_active": False}, format="json").status_code, 403)
        self.assertNotIn("password", root.get("/api/admin/users/").content.decode())

    def test_profile_and_revoke_other_sessions(self):
        c = self.client_for(self.root)
        self.client_for(self.root)  # outra autorização
        self.assertEqual(c.patch("/api/admin/profile/", {"name": "Novo Nome"}, format="json").status_code, 200)
        self.assertEqual(User.objects.get(pk=self.root.pk).first_name, "Novo Nome")
        self.assertEqual(c.post("/api/admin/profile/").json()["revoked"], 1)
        self.assertEqual(c.get("/api/admin/profile/").status_code, 200)


class WritePathAndGroupsTests(AdminBase):
    def test_every_write_path_sanitizes_content(self):
        dirty = '<p>ok</p><script>alert(1)</script><img src="x" onerror="y()">'
        a = Article.objects.create(theme=self.theme, title="m", slug="m", excerpt="e", content=dirty)  # modelo (comandos, seed)
        self.assertNotIn("script", a.content)
        self.assertNotIn("onerror", a.content)
        c = self.client_for(self.root)  # API do painel
        r = c.post("/api/admin/articles/", {"theme": self.theme.pk, "title": "api", "content": dirty}, format="json")
        self.assertNotIn("script", Article.objects.get(pk=r.json()["id"]).content)
        # Django Admin tradicional
        from django.test import Client
        d = Client(); d.force_login(self.root)
        post = {"theme": self.theme.pk, "title": "adm", "slug": "adm", "author": "W", "excerpt": "e", "content": dirty, "status": "draft", "allow_comments": "on", "article_number": ""}
        self.assertEqual(d.post("/admin/articles/article/add/", post).status_code, 302)
        saved = Article.objects.get(slug="adm").content
        self.assertNotIn("script", saved)
        self.assertNotIn("onerror", saved)

    def test_stolen_session_key_is_useless_for_other_users_and_readers(self):
        victim = self.client_for(self.root)
        key = victim._credentials["HTTP_X_ADMIN_SESSION"]
        editor = self.staff("Editor")
        thief = session_client(editor, HTTP_X_ADMIN_SESSION=key)
        self.assertEqual(thief.get("/api/admin/articles/").json()["code"], "admin_session_revoked")
        reader = User.objects.create_user("l@example.com", "l@example.com", PW)
        r = session_client(reader, HTTP_X_ADMIN_SESSION=key)
        for path in ("/api/admin/articles/", "/api/admin/users/", "/api/admin/media/", "/api/admin/audit/", "/api/admin/dashboard/"):
            self.assertEqual(r.get(path).status_code, 403, path)
        self.assertEqual(r.post("/api/admin/articles/", {}, format="json").status_code, 403)

    def test_setup_admin_groups_is_idempotent_additive_and_never_touches_users(self):
        user = User.objects.create_user("u@example.com", "u@example.com", PW, is_staff=True)
        custom = Permission.objects.get(codename="view_contactmessage")
        user.user_permissions.add(custom)
        editor = Group.objects.get(name="Editor")
        editor.permissions.add(Permission.objects.get(codename="delete_comment"))  # permissão extra concedida manualmente ao grupo
        before_groups = list(Group.objects.order_by("name").values_list("name", flat=True))
        before_perms = set(editor.permissions.values_list("codename", flat=True))
        call_command("setup_admin_groups", verbosity=0)
        call_command("setup_admin_groups", verbosity=0)
        self.assertEqual(list(Group.objects.order_by("name").values_list("name", flat=True)), before_groups)
        self.assertTrue(before_perms <= set(Group.objects.get(name="Editor").permissions.values_list("codename", flat=True)))  # nada removido
        user.refresh_from_db()
        self.assertEqual(list(user.user_permissions.values_list("codename", flat=True)), ["view_contactmessage"])
        self.assertEqual(user.groups.count(), 0)
        self.assertEqual(User.objects.get(pk=self.root.pk).groups.count(), 0)
