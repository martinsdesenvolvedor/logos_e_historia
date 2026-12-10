from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient
from .ad_positions import ALL_NEW, NEW_POSITIONS, NEW_POSITIONS_R2, apply_refinements, ensure_positions
from .models import AdPlacement
from .testing import session_client


class AdPhase01Tests(TestCase):
    def test_migration_preserves_and_fills_existing(self):
        home = AdPlacement.objects.get(key="home-02")  # semeado pela 0009
        self.assertEqual((home.format, home.min_height_desktop, home.active), ("970x250", 250, False))

    def test_ensure_positions_is_idempotent(self):
        before = AdPlacement.objects.count()
        AdPlacement.objects.filter(key="home-01").update(active=True, min_height_desktop=120)
        created, _ = ensure_positions()
        self.assertEqual((len(NEW_POSITIONS), len(NEW_POSITIONS_R2), len(created)), (18, 25, 43))
        self.assertEqual(AdPlacement.objects.count(), before + 43)
        self.assertEqual(ensure_positions(), ([], []))
        self.assertFalse(AdPlacement.objects.filter(key__in=ALL_NEW, active=True).exists())
        home = AdPlacement.objects.get(key="home-01")
        self.assertEqual((home.active, home.min_height_desktop), (True, 120))

    def test_public_fields_and_global_pages(self):
        ensure_positions(activate={"article-02"})
        AdPlacement.objects.create(key="global-left", label="L", active=True, format="160x600", width=160, pages=["library"])
        c = APIClient(HTTP_HOST="localhost")
        art = c.get("/api/ads/?pagina=article").json()
        self.assertEqual([a["key"] for a in art], ["article-02"])
        self.assertEqual(art[0]["min_content"], 800)
        self.assertNotIn("pages", art[0])
        self.assertIn("global-left", [a["key"] for a in c.get("/api/ads/?pagina=library").json()])


class AdAdminValidationTests(TestCase):
    def setUp(self):
        ensure_positions()
        self.rail = AdPlacement.objects.create(key="global-right", label="R", format="160x600", width=160)
        user = get_user_model().objects.create_superuser("root.ads", "root.ads@example.com", "Senha-Forte-123!")
        self.c = session_client(user)
        r = self.c.post("/api/admin/session/", {"password": "Senha-Forte-123!"}, format="json")
        self.c.credentials(HTTP_X_ADMIN_SESSION=r.json()["admin_session"])

    def patch(self, key, data):
        return self.c.patch(f"/api/admin/ads/{AdPlacement.objects.get(key=key).pk}/", data, format="json")

    def test_validation_rules(self):
        self.assertEqual(self.patch("home-06", {"show_desktop": False, "show_tablet": False, "show_mobile": False}).status_code, 400)
        self.assertEqual(self.patch("home-06", {"format": "160x600"}).status_code, 400)  # vertical só nas laterais
        self.assertEqual(self.patch("home-06", {"pages": ["home"]}).status_code, 400)
        self.assertEqual(self.patch("home-06", {"priority": 0}).status_code, 400)
        self.assertEqual(self.patch("home-06", {"width": 2000}).status_code, 400)
        self.assertEqual(self.patch("global-right", {"format": "970x90"}).status_code, 400)
        self.assertEqual(self.patch("global-right", {"width": 400}).status_code, 400)
        self.assertEqual(self.patch("global-right", {"pages": ["login"]}).status_code, 400)

    def test_valid_update_and_activation(self):
        r = self.patch("global-right", {"format": "300x600", "width": 300, "min_height_desktop": 600, "pages": ["library", "home"], "min_viewport": 1800})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()["pages"], r.json()["key"]), (["home", "library"], "global-right"))
        r = self.patch("article-02", {"active": True, "key": "outra", "min_content": 900, "min_height_tablet": None})
        self.assertEqual((r.status_code, r.json()["key"], r.json()["active"]), (200, "article-02", True))
        self.assertEqual(self.c.delete(f"/api/admin/ads/{AdPlacement.objects.get(key='article-02').pk}/").status_code, 405)


class AdRefinementTests(TestCase):
    def setUp(self):
        ensure_positions()
        AdPlacement.objects.create(key="global-left", label="L", format="160x600", width=160, min_height_desktop=600, pages=["home", "library"])
        user = get_user_model().objects.create_superuser("root.ref", "root.ref@example.com", "Senha-Forte-123!")
        self.c = session_client(user)
        r = self.c.post("/api/admin/session/", {"password": "Senha-Forte-123!"}, format="json")
        self.c.credentials(HTTP_X_ADMIN_SESSION=r.json()["admin_session"])

    def patch(self, key, data):
        return self.c.patch(f"/api/admin/ads/{AdPlacement.objects.get(key=key).pk}/", data, format="json")

    def test_refinements_idempotent(self):
        AdPlacement.objects.filter(key="home-02").update(active=True)
        self.assertEqual(sorted(apply_refinements()), ["categories-03", "global-left", "home-02"])  # themes/library-02 não existem no teste
        home = AdPlacement.objects.get(key="home-02")
        self.assertEqual((home.format, home.min_height_desktop, home.min_height_mobile, home.active), ("970x90", 90, 100, True))
        self.assertEqual(AdPlacement.objects.get(key="global-left").pages, ["home", "library", "saved"])
        self.assertEqual(apply_refinements(), [])

    def test_rail_and_format_validation(self):
        apply_refinements()
        self.assertEqual(self.patch("home-rail-author-left", {"format": "120x240", "width": 160}).status_code, 400)  # sem distorção
        self.assertEqual(self.patch("home-rail-author-left", {"format": "970x90"}).status_code, 400)
        self.assertEqual(self.patch("home-rail-author-left", {"pages": ["home"]}).status_code, 400)  # páginas: só globais
        r = self.patch("home-rail-author-left", {"format": "300x250", "width": 300, "min_height_desktop": 250})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.patch("home-rail-author-left", {"format": "custom", "width": 200, "min_height_desktop": 333}).status_code, 200)
        self.assertEqual(self.patch("home-02", {"format": "970x250"}).status_code, 400)  # altura incompatível
        self.assertEqual(self.patch("home-02", {"format": "970x250", "min_height_desktop": 250}).status_code, 200)  # restaurável
        self.assertEqual(self.patch("home-02", {"format": "120x240"}).status_code, 400)  # vertical fora das laterais
        self.assertEqual(self.patch("saved-01", {"format": "custom", "width": None}).status_code, 400)

    def test_saved_page_ads(self):
        ensure_positions(activate={"saved-01", "saved-rail-mid-left"})
        AdPlacement.objects.filter(key="global-left").update(active=True)
        keys = [a["key"] for a in APIClient(HTTP_HOST="localhost").get("/api/ads/?pagina=saved").json()]
        self.assertEqual(sorted(keys), ["saved-01", "saved-rail-mid-left"])  # global-left não autorizada para "saved"
        apply_refinements()
        keys = [a["key"] for a in APIClient(HTTP_HOST="localhost").get("/api/ads/?pagina=saved").json()]
        self.assertIn("global-left", keys)
