"""Política de sessões independentes (UserSession). Substitui a auditoria do antigo token único por conta.

Tudo passa pelo login real da API, com cookie e CSRF exigidos (enforce_csrf_checks=True). Banco descartável.
"""
import hashlib
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from . import user_sessions
from .models import AdminSession, Article, Category, Comment, Theme, UserSession

User = get_user_model()
PW = "Senha-de-teste-9x!"
CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36"


class Device:
    """Um navegador: cookies próprios e CSRF exigido, como no portal."""

    def __init__(self, email=None, agent=CHROME_ANDROID):
        self.api = APIClient(enforce_csrf_checks=True, HTTP_USER_AGENT=agent)
        self.response = self.login(email) if email else None

    def login(self, email, password=PW):
        self.response = self.api.post("/api/auth/login/", {"email": email, "password": password}, format="json")
        return self.response

    @property
    def key(self):
        morsel = self.api.cookies.get(settings.USER_SESSION_COOKIE_NAME)
        return morsel.value if morsel else ""

    def csrf(self):
        morsel = self.api.cookies.get("csrftoken")
        return {"HTTP_X_CSRFTOKEN": morsel.value} if morsel else {}

    def get(self, path, **extra):
        return self.api.get(path, **extra)

    def post(self, path, data=None, **extra):
        return self.api.post(path, data or {}, format="json", **{**self.csrf(), **extra})

    def me(self):
        return self.get("/api/auth/me/").status_code

    def record(self):
        return UserSession.objects.get(key_hash=hashlib.sha256(self.key.encode()).hexdigest())


class Base(TestCase):
    def setUp(self):
        self.a = User.objects.create_user("a@t.test", "a@t.test", PW, first_name="Ana")
        self.b = User.objects.create_user("b@t.test", "b@t.test", PW, first_name="Bia")
        theme = Theme.objects.create(category=Category.objects.create(name="C", slug="c"), name="T", slug="t")
        self.article = Article.objects.create(theme=theme, title="A", slug="a", article_number=1, excerpt="e", content="<p>x</p>", status="published")
        self.comments = f"/api/articles/{self.article.slug}/comments/"


class IndependentSessionTests(Base):
    def test_same_account_two_devices_have_distinct_sessions_and_both_comment(self):
        one, two = Device("a@t.test"), Device("a@t.test")
        self.assertNotEqual(one.key, two.key)
        self.assertEqual((one.me(), two.me()), (200, 200))
        self.assertEqual(one.post(self.comments, {"content": "pela primeira"}).status_code, 201)
        self.assertEqual(two.post(self.comments, {"content": "pela segunda"}).status_code, 201)
        self.assertEqual(Comment.objects.filter(user=self.a).count(), 2)
        self.assertEqual(UserSession.objects.filter(user=self.a, revoked_at__isnull=True).count(), 2)

    def test_logout_revokes_only_that_device_and_replay_is_rejected(self):
        one, two = Device("a@t.test"), Device("a@t.test")
        stolen = one.key
        self.assertEqual(one.post("/api/auth/logout/").status_code, 204)
        self.assertEqual(one.key, "")  # cookie removido
        self.assertEqual(two.me(), 200)
        self.assertEqual(two.post(self.comments, {"content": "continuo conectada"}).status_code, 201)
        replay = Device()
        replay.api.cookies[settings.USER_SESSION_COOKIE_NAME] = stolen
        self.assertEqual(replay.me(), 401)
        self.assertEqual(replay.post(self.comments, {"content": "nao"}).status_code, 401)
        self.assertEqual(Comment.objects.count(), 1)

    def test_different_accounts_are_independent(self):
        one, two = Device("a@t.test"), Device("b@t.test")
        one.post("/api/auth/logout/")
        self.assertEqual(two.get("/api/auth/me/").json()["email"], "b@t.test")

    def test_new_login_in_same_browser_replaces_its_previous_session(self):
        device = Device("a@t.test")
        first = device.record()
        device.login("b@t.test")
        first.refresh_from_db()
        self.assertIsNotNone(first.revoked_at)
        self.assertEqual(device.get("/api/auth/me/").json()["email"], "b@t.test")


class StorageAndTransportTests(Base):
    def test_only_the_hash_is_stored_and_the_key_never_reaches_the_response_body(self):
        device = Device("a@t.test")
        self.assertNotIn("token", device.response.json())
        self.assertNotIn(device.key, device.response.content.decode())
        record = device.record()
        stored = " ".join(str(value) for value in UserSession.objects.values_list().get(pk=record.pk))
        self.assertNotIn(device.key, stored)
        self.assertEqual(record.device, "Chrome · Android")
        self.assertEqual(device.response.json()["session"], str(record.public_id))
        self.assertGreaterEqual(len(device.key), 43)

    def test_cookie_flags(self):
        morsel = Device("a@t.test").response.cookies[settings.USER_SESSION_COOKIE_NAME]
        self.assertTrue(morsel["httponly"])
        self.assertEqual((morsel["samesite"], morsel["path"]), ("Lax", "/api/"))
        self.assertEqual(bool(morsel["secure"]), settings.USER_SESSION_COOKIE_SECURE)

    def test_changes_require_csrf_token_and_same_origin(self):
        device = Device("a@t.test")
        data = {"content": "x"}
        self.assertEqual(device.api.post(self.comments, data, format="json").status_code, 403)
        self.assertEqual(device.post(self.comments, data, HTTP_ORIGIN="http://outro.example").status_code, 403)
        self.assertEqual(device.api.post("/api/auth/logout/").status_code, 403)
        self.assertEqual(device.me(), 200)  # 403 não encerra a sessão
        self.assertEqual(Comment.objects.count(), 0)

    def test_login_and_activation_accept_only_json(self):
        client = APIClient()
        body = {"email": "a@t.test", "password": PW}
        self.assertEqual(client.post("/api/auth/login/", body, format="multipart").status_code, 415)
        self.assertEqual(client.post("/api/auth/login/", "{}", content_type="text/plain").status_code, 415)
        self.assertEqual(client.post("/api/auth/activate/x/y/", {}, format="multipart").status_code, 415)
        self.assertFalse(UserSession.objects.exists())

    def test_legacy_shared_token_is_no_longer_accepted_nor_issued(self):
        legacy = Token.objects.create(user=self.a)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Token {legacy.key}")
        self.assertEqual(client.get("/api/auth/me/").status_code, 401)
        self.assertEqual(client.post(self.comments, {"content": "x"}, format="json").status_code, 401)
        Device("b@t.test")
        self.assertEqual(Token.objects.count(), 1)  # nada novo no modelo antigo

    def test_stale_cookie_does_not_block_public_content(self):
        device = Device("a@t.test")
        UserSession.objects.update(revoked_at=timezone.now())
        for path in ("/api/categories/", "/api/articles/", self.comments):
            self.assertEqual(device.get(path).status_code, 200, path)
        self.assertEqual(device.me(), 401)


class ExpiryTests(Base):
    def test_idle_expiry(self):
        device = Device("a@t.test")
        UserSession.objects.update(last_used_at=timezone.now() - timedelta(seconds=settings.USER_SESSION_IDLE_TIMEOUT + 1))
        self.assertEqual(device.me(), 401)
        self.assertIsNotNone(device.record().revoked_at)

    def test_absolute_expiry_even_with_recent_activity(self):
        device = Device("a@t.test")
        UserSession.objects.update(expires_at=timezone.now() - timedelta(seconds=1), last_used_at=timezone.now())
        self.assertEqual(device.me(), 401)

    def test_use_renews_idle_window_but_background_requests_do_not(self):
        device = Device("a@t.test")
        old = timezone.now() - timedelta(days=3)
        UserSession.objects.update(last_used_at=old)
        self.assertEqual(device.get("/api/auth/me/", HTTP_X_CLIENT_ACTIVITY="background").status_code, 200)
        self.assertEqual(device.record().last_used_at, old)
        self.assertEqual(device.me(), 200)
        self.assertGreater(device.record().last_used_at, old)

    @override_settings(USER_SESSION_IDLE_TIMEOUT=60, USER_SESSION_MAX_AGE=120)
    def test_limits_are_configurable(self):
        device = Device("a@t.test")
        record = device.record()
        self.assertEqual(record.expires_at - record.created_at, timedelta(seconds=120))
        UserSession.objects.update(last_used_at=timezone.now() - timedelta(seconds=61))
        self.assertEqual(device.me(), 401)


class SecurityEventTests(Base):
    def test_password_change_or_reset_ends_every_session(self):
        one, two, other = Device("a@t.test"), Device("a@t.test"), Device("b@t.test")
        self.a.set_password("Outra-Senha-Valida-8y!")  # mesmo caminho da alteração e da redefinição do Django
        self.a.save()
        self.assertEqual((one.me(), two.me(), other.me()), (401, 401, 200))

    def test_deactivated_account_loses_access_and_reactivation_does_not_revive(self):
        device = Device("a@t.test")
        self.a.is_active = False
        self.a.save()
        self.assertEqual(device.me(), 401)
        self.assertEqual(device.post(self.comments, {"content": "x"}).status_code, 401)
        self.a.is_active = True
        self.a.save()
        self.assertEqual(device.me(), 401)

    def test_deactivation_by_bulk_update_is_also_refused(self):
        device = Device("a@t.test")
        User.objects.filter(pk=self.a.pk).update(is_active=False)
        self.assertEqual(device.me(), 401)

    def test_deleted_account_removes_its_sessions(self):
        device = Device("a@t.test")
        self.a.delete()
        self.assertEqual(device.me(), 401)
        self.assertFalse(UserSession.objects.exists())

    def test_single_session_revocation_and_revoke_all(self):
        one, two = Device("a@t.test"), Device("a@t.test")
        user_sessions.revoke(one.record())
        self.assertEqual((one.me(), two.me()), (401, 200))
        user_sessions.revoke_all(self.a)
        self.assertEqual(two.me(), 401)


class AdminIsolationTests(Base):
    def setUp(self):
        super().setUp()
        User.objects.create_superuser("root", "root@t.test", PW)

    def admin_headers(self, device):
        return {"HTTP_X_ADMIN_SESSION": device.response.json()["admin_session"]}

    def test_reader_session_never_opens_the_panel(self):
        reader = Device("a@t.test")
        self.assertNotIn("admin_session", reader.response.json())
        self.assertEqual(reader.get("/api/admin/articles/").status_code, 403)
        thief_key = Device("root@t.test").response.json()["admin_session"]
        self.assertEqual(reader.get("/api/admin/articles/", HTTP_X_ADMIN_SESSION=thief_key).status_code, 403)

    def test_site_session_alone_is_not_enough_for_staff(self):
        staff = Device("root@t.test")
        r = staff.get("/api/admin/articles/")
        self.assertEqual((r.status_code, r.json()["code"]), (401, "admin_session_required"))
        anonymous = APIClient()
        self.assertEqual(anonymous.get("/api/admin/articles/", **self.admin_headers(staff)).status_code, 401)

    def test_logout_ends_only_this_devices_panel_authorization(self):
        one, two = Device("root@t.test"), Device("root@t.test")
        first, second = self.admin_headers(one), self.admin_headers(two)
        self.assertEqual(one.post("/api/auth/logout/", **first).status_code, 204)
        self.assertEqual(two.get("/api/admin/articles/", **second).status_code, 200)
        self.assertEqual(AdminSession.objects.filter(revoked_at__isnull=True).count(), 1)
