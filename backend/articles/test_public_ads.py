from django.test import TestCase
from rest_framework.test import APIClient
from .models import AdPlacement


class PublicAdsTests(TestCase):
    def setUp(self):
        AdPlacement.objects.create(key="categories-01", label="C", active=True, min_height_desktop=90, min_height_mobile=100)
        AdPlacement.objects.create(key="themes-01", label="T", active=False)
        self.c = APIClient(HTTP_HOST="localhost")

    def test_only_active_of_page_with_public_fields(self):
        data = self.c.get("/api/ads/?pagina=categories").json()
        self.assertEqual([a["key"] for a in data], ["categories-01"])
        self.assertEqual(set(data[0]), {"key", "label", "format", "width", "min_height_desktop", "min_height_tablet", "min_height_mobile", "show_desktop", "show_tablet", "show_mobile", "min_viewport", "priority", "min_content", "creative", "creatives", "block"})  # sem localização, páginas ou datas; creative é nulo sem campanha elegível
        self.assertEqual(self.c.get("/api/ads/?pagina=themes").json(), [])

    def test_global_rails_only_on_authorized_pages(self):
        AdPlacement.objects.create(key="global-left", label="L", active=True, min_height_desktop=600)
        AdPlacement.objects.create(key="global-right", label="R", active=False, min_height_desktop=600)
        self.assertEqual(sorted(a["key"] for a in self.c.get("/api/ads/?pagina=categories").json()), ["categories-01", "global-left"])
        self.assertEqual([a["key"] for a in self.c.get("/api/ads/?pagina=glossary").json()], [])

    def test_unknown_page(self):
        self.assertEqual(self.c.get("/api/ads/?pagina=xyz").status_code, 400)
