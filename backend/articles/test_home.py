"""Home: destaque escolhido no painel com reserva automática, temas e espaços publicitários."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from .models import AdPlacement, Article, Category, HomeSettings, Theme
from .testing import session_client

User = get_user_model()


class HomeTests(TestCase):
    def setUp(self):
        now = timezone.now()
        cat = Category.objects.create(name="Teologia", slug="teologia")
        self.t1 = Theme.objects.create(category=cat, name="Graça", slug="graca", featured=True)
        Theme.objects.create(category=cat, name="Vazio", slug="vazio", featured=True)  # sem artigos publicados: não aparece
        mk = lambda n, **kw: Article.objects.create(theme=self.t1, title=f"A{n}", slug=f"a{n}", excerpt="r", content="<p>t</p>", article_number=n, **kw)
        self.a1 = mk(1, status="published", published_at=now - timezone.timedelta(days=3))
        self.a2 = mk(2, status="published", published_at=now - timezone.timedelta(days=1))
        self.draft = mk(3, status="draft")

    def test_featured_fallback_and_choice(self):
        self.assertEqual(self.client.get("/api/home/").json()["featured"]["slug"], "a2")  # último publicado
        Article.objects.filter(pk=self.a1.pk).update(featured=True)
        self.assertEqual(self.client.get("/api/home/").json()["featured"]["slug"], "a1")  # marcado como destaque
        HomeSettings.objects.update_or_create(pk=1, defaults={"featured_article": self.a2})
        self.assertEqual(self.client.get("/api/home/").json()["featured"]["slug"], "a2")  # escolha do painel
        HomeSettings.objects.filter(pk=1).update(featured_article=self.draft)
        self.assertEqual(self.client.get("/api/home/").json()["featured"]["slug"], "a1")  # rascunho nunca aparece

    def test_themes_and_ads(self):
        data = self.client.get("/api/home/").json()
        self.assertEqual([t["slug"] for t in data["themes"]], ["graca"])
        self.assertEqual(data["themes"][0]["article_count"], 2)
        self.assertEqual(data["ads"], {})  # todos desativados por padrão
        self.assertEqual(AdPlacement.objects.count(), 3)
        AdPlacement.objects.filter(key="home-02").update(active=True)
        ads = self.client.get("/api/home/").json()["ads"]
        self.assertEqual(list(ads), ["home-02"])
        self.assertEqual(ads["home-02"]["min_height_desktop"], 250)

    def admin(self, user):
        c = session_client(user)
        r = c.post("/api/admin/session/", {"password": "Senha-Forte-123!"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        c.credentials(HTTP_X_ADMIN_SESSION=r.json()["admin_session"])
        return c

    def test_admin_permissions_and_validation(self):
        from django.contrib.auth.models import Permission
        staff = User.objects.create_user("ed@example.com", "ed@example.com", "Senha-Forte-123!", is_staff=True)
        staff.user_permissions.add(Permission.objects.get(codename="view_article"))  # editor comum, sem os módulos do site
        c = self.admin(staff)
        self.assertEqual(c.get("/api/admin/home/").status_code, 403)  # staff sem permissão do módulo
        self.assertEqual(c.get("/api/admin/ads/").status_code, 403)
        root = self.admin(User.objects.create_superuser("root", "root@example.com", "Senha-Forte-123!"))
        self.assertEqual(root.patch("/api/admin/home/", {"featured_article": self.draft.pk}, format="json").status_code, 400)
        r = root.patch("/api/admin/home/", {"featured_article": self.a1.pk}, format="json")
        self.assertEqual((r.status_code, r.json()["featured_detail"]["id"]), (200, self.a1.pk))
        self.assertEqual(self.client.get("/api/home/").json()["featured"]["slug"], "a1")
        self.assertEqual(root.patch("/api/admin/home/", {"featured_article": None}, format="json").status_code, 200)
        ads = root.get("/api/admin/ads/").json()
        self.assertEqual([a["key"] for a in ads], ["home-01", "home-02", "home-03"])
        ad = ads[0]
        r = root.patch(f"/api/admin/ads/{ad['id']}/", {"active": True, "key": "x", "min_height_mobile": 100}, format="json")
        self.assertEqual((r.status_code, r.json()["key"], r.json()["active"]), (200, "home-01", True))  # identificador não muda
        # regra de dimensões por formato (970 × 90): no celular, no máximo 100 px (versão 320 × 100)
        self.assertEqual(root.patch(f"/api/admin/ads/{ad['id']}/", {"min_height_mobile": 120}, format="json").status_code, 400)
        self.assertEqual(root.patch(f"/api/admin/ads/{ad['id']}/", {"min_height_desktop": 9999}, format="json").status_code, 400)
        self.assertEqual(root.delete(f"/api/admin/ads/{ad['id']}/").status_code, 405)
        self.assertEqual(APIClient().patch("/api/admin/home/", {}, format="json").status_code, 401)
