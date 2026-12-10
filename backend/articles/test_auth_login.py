"""Login do frontend por e-mail e coexistencia com a sessao do Django Admin.

Bancos e contas sao descartaveis (runner de testes); nenhum e-mail real e enviado.
"""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from rest_framework.test import APIClient

from .models import UserSession

User = get_user_model()
PW = "Sup3r-Senha-Teste!"
OTHER = "Outra-Senha-Valida-9!"
LOGIN = "/api/auth/login/"


def post_login(client, email, password):
    return client.post(LOGIN, {"email": email, "password": password}, format="json")


class EmailLoginTests(TestCase):
    def test_regular_active_user_by_email(self):
        User.objects.create_user("leitor@example.com", "leitor@example.com", PW, first_name="Leitor")
        r = post_login(APIClient(), "Leitor@Example.com", PW)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.json()["user"]), {"id", "name", "email", "can_access_admin"})
        self.assertFalse(r.json()["user"]["can_access_admin"])

    def test_superuser_with_different_username_logs_in_by_email(self):
        User.objects.create_superuser("admin", "admin@example.com", PW)
        r = post_login(APIClient(), "admin@example.com", PW)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["user"]["email"], "admin@example.com")

    def test_username_is_not_accepted_as_email(self):
        User.objects.create_superuser("admin", "admin@example.com", PW)
        self.assertEqual(post_login(APIClient(), "admin", PW).status_code, 400)

    def test_wrong_password_and_unknown_email_share_same_message(self):
        User.objects.create_user("a@example.com", "a@example.com", PW)
        wrong = post_login(APIClient(), "a@example.com", "errada-123")
        unknown = post_login(APIClient(), "nao-existe@example.com", PW)
        self.assertEqual((wrong.status_code, unknown.status_code), (400, 400))
        self.assertEqual(wrong.json(), unknown.json())
        self.assertFalse(UserSession.objects.exists())

    def test_inactive_user_rejected(self):
        User.objects.create_user("i@example.com", "i@example.com", PW, is_active=False)
        r = post_login(APIClient(), "i@example.com", PW)
        self.assertEqual(r.status_code, 400)
        self.assertFalse(UserSession.objects.exists())

    def test_duplicate_emails_never_authenticate_arbitrarily(self):
        a = User.objects.create_user("conta-a", "dup@example.com", PW)
        User.objects.create_user("conta-b", "DUP@example.com", OTHER)
        ok = post_login(APIClient(), "dup@example.com", PW)  # so uma conta confere
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["user"]["id"], a.id)
        self.assertEqual(post_login(APIClient(), "dup@example.com", "nenhuma-123").status_code, 400)

    def test_duplicate_emails_with_same_password_are_rejected_as_ambiguous(self):
        User.objects.create_user("conta-a", "dup@example.com", PW)
        User.objects.create_user("conta-b", "dup@example.com", PW)
        r = post_login(APIClient(), "dup@example.com", PW)
        self.assertEqual(r.status_code, 400)
        self.assertFalse(UserSession.objects.exists())

    def test_inactive_duplicate_does_not_block_the_active_account(self):
        active = User.objects.create_user("ativa", "x@example.com", PW)
        User.objects.create_user("inativa", "x@example.com", PW, is_active=False)
        r = post_login(APIClient(), "x@example.com", PW)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["user"]["id"], active.id)

    def test_login_grants_no_extra_privileges(self):
        User.objects.create_user("c@example.com", "c@example.com", PW)
        client = APIClient()
        r = post_login(client, "c@example.com", PW)
        self.assertNotIn("sessionid", r.cookies)
        self.assertNotIn("token", r.json())  # a credencial vai só no cookie HttpOnly
        admin = client.get("/admin/")
        self.assertEqual(admin.status_code, 302)
        self.assertIn("/admin/login/", admin["Location"])


class AdminSessionCoexistenceTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser("admin", "admin@example.com", PW)

    def test_frontend_login_works_while_admin_session_is_open_with_csrf_enforced(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.admin)  # sessao do admin no mesmo navegador
        r = post_login(client, "admin@example.com", PW)
        self.assertEqual(r.status_code, 200)  # antes da correcao: 403 "CSRF Failed"

    def test_api_ignores_admin_session_cookie(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.admin)
        self.assertEqual(client.get("/api/auth/me/").status_code, 401)
        c = client.post("/api/articles/x/comments/", {"content": "oi"}, format="json")
        self.assertIn(c.status_code, (401, 404))

    def test_independent_logouts(self):
        browser = Client(enforce_csrf_checks=False)
        browser.force_login(self.admin)
        api = APIClient(); post_login(api, "admin@example.com", PW)
        # logout do frontend nao encerra a sessao do admin
        self.assertEqual(api.post("/api/auth/logout/").status_code, 204)
        self.assertEqual(browser.get("/admin/").status_code, 200)
        # logout do admin nao invalida a sessao do portal
        post_login(api, "admin@example.com", PW)
        browser.post("/admin/logout/")
        self.assertEqual(browser.get("/admin/").status_code, 302)
        self.assertEqual(api.get("/api/auth/me/").status_code, 200)

    def test_admin_csrf_protection_preserved(self):
        strict = Client(enforce_csrf_checks=True)
        r = strict.post("/admin/login/", {"username": "admin", "password": PW, "next": "/admin/"})
        self.assertEqual(r.status_code, 403)
