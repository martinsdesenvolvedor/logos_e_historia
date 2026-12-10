from django.test import TestCase
from rest_framework.test import APIClient
from .models import Category, Theme


class ThemeFilterTests(TestCase):
    def setUp(self):
        a = Category.objects.create(name="Alfa", slug="alfa")
        b = Category.objects.create(name="Beta", slug="beta")
        Theme.objects.create(category=a, name="Reforma", slug="reforma", description="Lutero e Calvino")
        Theme.objects.create(category=b, name="Roma", slug="roma", description="Império")
        self.c = APIClient(HTTP_HOST="localhost")

    def names(self, qs):
        data = self.c.get(f"/api/themes/{qs}").json()
        return sorted(t["slug"] for t in data.get("results", data))

    def test_filters(self):
        self.assertEqual(self.names("?page=1"), ["reforma", "roma"])
        self.assertEqual(self.names("?page=1&q=calvino"), ["reforma"])
        self.assertEqual(self.names("?page=1&categoria=beta"), ["roma"])
        self.assertEqual(self.names("?page=1&q=roma&categoria=alfa"), [])
