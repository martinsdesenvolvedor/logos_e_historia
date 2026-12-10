from datetime import timedelta
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from .models import Article, Category, Theme


class LibraryOrderTests(TestCase):
    def setUp(self):
        cat = Category.objects.create(name="Alfa", slug="alfa")
        other = Category.objects.create(name="Beta Igreja", slug="beta")
        t1 = Theme.objects.create(category=cat, name="T1", slug="t1")
        t2 = Theme.objects.create(category=other, name="T2", slug="t2")
        now = timezone.now()
        def mk(n, title, theme, days, views, status="published"):
            return Article.objects.create(theme=theme, article_number=n, title=title, slug=f"a{n}{theme.slug}", excerpt="x", content="<p>x</p>", status=status, published_at=now - timedelta(days=days), views=views)
        mk(1, "Banana", t1, 3, 10); mk(2, "abacaxi", t1, 1, 50); mk(3, "Caju", t2, 2, 10); mk(4, "Rascunho", t1, 0, 99, status="draft")
        self.c = APIClient(HTTP_HOST="localhost")

    def titles(self, qs):
        data = self.c.get(f"/api/articles/?{qs}").json()
        return [a["title"] for a in data.get("results", data)]

    def test_orders(self):
        self.assertEqual(self.titles("ordem=recentes"), ["abacaxi", "Caju", "Banana"])
        self.assertEqual(self.titles("ordem=antigos"), ["Banana", "Caju", "abacaxi"])
        self.assertEqual(self.titles("ordem=lidos"), ["abacaxi", "Caju", "Banana"])
        self.assertEqual(self.titles("ordem=recentes&theme__slug=t1"), ["abacaxi", "Banana"])
        self.assertNotIn("Rascunho", self.titles("ordem=az"))
        self.assertEqual(self.titles("ordem=sequencia&theme__slug=t1"), ["Banana", "abacaxi"])
        self.assertEqual(self.titles("ordem=sequencia"), ["abacaxi", "Caju", "Banana"])  # sem tema: mais recentes
        self.assertEqual(self.titles("ordem=sequencia&theme__slug=t1&search=banana"), ["Banana"])

    def test_filters_and_search(self):
        self.assertEqual(self.titles("ordem=recentes&theme__category__slug=beta"), ["Caju"])
        self.assertEqual(self.titles("ordem=recentes&search=igreja"), ["Caju"])
        self.assertEqual(self.titles("ordem=recentes&theme__category__slug=alfa&theme__slug=t2"), [])
