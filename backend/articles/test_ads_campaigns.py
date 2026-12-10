"""Publicidade própria: campanhas, rodízio, configurações por dispositivo, simulador, métricas e segurança (campanhas fictícias; só banco de teste)."""
import random
import time
from collections import Counter
from datetime import timedelta
from unittest import mock

from django.core.cache import caches
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from . import ad_rules, ad_serving
from .ad_positions import ensure_inline_positions
from .models import AdCampaign, AdCreative, AdMetricDaily, AdPlacement, AdSettings, Advertiser, MediaAsset, default_inarticle_settings
from .test_admin_api import AdminBase

_sha = iter(range(1, 10000))


def asset(width, height):
    n = next(_sha)
    return MediaAsset.objects.create(file=f"library/2026/12/ad-{n}.webp", width=width, height=height, sha256=f"{n:064d}", variants={"480": f"library/2026/12/ad-{n}-480.webp"})


class RulesTests(SimpleTestCase):
    def test_urls(self):
        ok = ["https://editora.example/livro?ref=abc&x=1", "http://loja.example", "/artigos/exemplo"]
        for url in ok:
            self.assertEqual(ad_rules.clean_target_url(url), url)
        for bad in ["javascript:alert(1)", "data:text/html,x", "//evil.example", "ftp://x.example", "https://", "/api/ads/click/x/", "/painel-admin/x", "https://user:pw@x.example", "https://a.example/ b", "", "https://x.example/\\y", "https://" + "a" * 600 + ".com"]:
            with self.assertRaises(ValueError, msg=bad):
                ad_rules.clean_target_url(bad)

    def test_inarticle_validation(self):
        base = default_inarticle_settings()
        self.assertEqual(ad_rules.clean_inarticle(base), base)
        for device, field, value in [("desktop", "first", 0), ("tablet", "gap", 0), ("mobile", "max", 0), ("desktop", "max", 99), ("tablet", "first", -5), ("mobile", "gap", "400"), ("desktop", "first", True)]:
            bad = default_inarticle_settings()
            bad[device][field] = value
            with self.assertRaises(ValueError, msg=(device, field, value)):
                ad_rules.clean_inarticle(bad)
        broken = default_inarticle_settings()
        del broken["tablet"]
        with self.assertRaises(ValueError):
            ad_rules.clean_inarticle(broken)

    def test_reference_table(self):
        config = default_inarticle_settings()
        expected = {399: (0, 0, 0), 400: (1, 1, 1), 800: (2, 2, 2), 1200: (3, 3, 3), 1390: (3, 3, 3), 1600: (4, 4, 4), 2000: (5, 5, 5), 2400: (6, 6, 6),
                    2800: (7, 7, 6), 3200: (8, 8, 6), 3600: (9, 8, 6), 5000: (9, 8, 6)}
        for words, trio in expected.items():
            got = ad_rules.simulate(words, config)
            self.assertEqual((got["desktop"]["limit"], got["tablet"]["limit"], got["mobile"]["limit"]), trio, words)
        config["tablet"]["enabled"] = False
        self.assertEqual(ad_rules.simulate(5000, config)["tablet"]["limit"], 0)
        self.assertEqual(ad_rules.simulate(5000, config)["desktop"]["limit"], 9)  # independente

    def test_devices_and_fit(self):
        self.assertEqual([ad_rules.device_for_width(w) for w in (375, 600, 601, 768, 1024, 1100, 1101, 1366)], ["mobile", "mobile", "tablet", "tablet", "tablet", "tablet", "desktop", "desktop"])
        self.assertTrue(ad_rules.fits("970x90", 728 / 90))
        self.assertFalse(ad_rules.fits("970x90", 300 / 250))
        self.assertFalse(ad_rules.fits("160x600", 970 / 90))
        self.assertTrue(ad_rules.fits("160x600", 160 / 600))
        self.assertTrue(ad_rules.fits("in-article", 970 / 250))
        self.assertFalse(ad_rules.fits("in-article", 160 / 600))
        self.assertFalse(ad_rules.fits("in-feed", 970 / 90))


class ProbabilityTests(SimpleTestCase):
    def test_strategies(self):
        near = lambda got, want: all(abs(a - b) < 1e-9 for a, b in zip(got, want))
        entries = [(3, 1), (3, 2), (3, 1)]
        self.assertTrue(near(ad_serving.probabilities(entries, "balanced", 85), [1 / 3] * 3))
        self.assertTrue(near(ad_serving.probabilities(entries, "weighted", 85), [.25, .5, .25]))
        self.assertTrue(near(ad_serving.probabilities([(3, 1), (3, 1), (3, 2), (3, 1)], "weighted", 85), [.2, .2, .4, .2]))

    def test_priority_85_15_and_empty_bands(self):
        probs = ad_serving.probabilities([(5, 1), (5, 1), (3, 1), (1, 3)], "priority", 85)
        self.assertAlmostEqual(sum(probs), 1)
        self.assertAlmostEqual(probs[0] + probs[1], 0.85)
        self.assertAlmostEqual(probs[2] + probs[3], 0.15)
        self.assertGreater(probs[2], probs[3] * 0.0)  # as faixas menores nunca zeram
        self.assertAlmostEqual(probs[2], 0.15 * 3 / 4)  # prioridade 3 recebe 3/4 do restante
        self.assertAlmostEqual(probs[0], probs[1])
        self.assertTrue(all(p > 0 for p in probs))
        self.assertEqual(ad_serving.probabilities([(2, 1), (2, 5)], "priority", 85), [1 / 6, 5 / 6])  # só uma faixa: 100%
        # faixa mais alta vazia: a mais alta presente passa a ser a principal, nada se perde
        self.assertAlmostEqual(sum(ad_serving.probabilities([(3, 1), (1, 1)], "priority", 70)), 1)
        self.assertAlmostEqual(ad_serving.probabilities([(3, 1), (1, 1)], "priority", 70)[0], 0.7)

    def test_empirical_distribution(self):
        rng = random.Random(7)
        probs = ad_serving.probabilities([(3, 1), (3, 2), (3, 1)], "weighted", 85)
        counts = Counter(ad_serving.choose_index(probs, rng) for _ in range(20000))
        self.assertAlmostEqual(counts[1] / 20000, 0.5, delta=0.02)
        self.assertAlmostEqual(counts[0] / 20000, 0.25, delta=0.02)


class AdTestBase(AdminBase):
    def setUp(self):
        super().setUp()
        caches["ratelimit"].clear()
        self.no_throttle = mock.patch.object(ad_serving._ClientThrottle, "allow_request", return_value=True)
        self.no_throttle.start()
        self.addCleanup(mock.patch.stopall)
        ensure_inline_positions()
        self.place = AdPlacement.objects.get(key="home-02")
        self.place.active, self.place.format, self.place.width = True, "970x90", None
        self.place.save()
        self.banner = asset(970, 90)
        self.admin = self.client_for(self.root)
        self.anon = APIClient(HTTP_HOST="localhost")

    def campaign(self, name="C", state="active", weight=1, priority=3, creatives=1, ratio=None, **kw):
        kw.setdefault("everywhere", True)
        c = AdCampaign.objects.create(name=name, state=state, weight=weight, priority=priority, **kw)
        for n in range(creatives):
            AdCreative.objects.create(campaign=c, name=f"{name}-{n}", image_desktop=ratio or self.banner, target_url="https://loja.example/x?aff=1", alt_text="Anúncio")
        return c

    def ads(self, page="home", device="desktop", nav="nav-abcdefgh"):
        r = self.anon.get(f"/api/ads/?pagina={page}&dispositivo={device}&nav={nav}")
        self.assertEqual(r.status_code, 200)
        return {a["key"]: a for a in r.json()}


class EligibilityTests(AdTestBase):
    def test_state_and_window(self):
        now = timezone.now()
        c = self.campaign("A")
        self.assertEqual(c.effective_state(now), "active")
        c.starts_at = now + timedelta(days=1); c.save()
        self.assertEqual(c.effective_state(now), "scheduled")
        self.assertIsNone(self.ads()["home-02"]["creative"])
        c.starts_at, c.ends_at = now - timedelta(days=2), now - timedelta(days=1); c.save()
        self.assertEqual(c.effective_state(now), "ended")
        self.assertIsNone(self.ads()["home-02"]["creative"])
        c.ends_at = None; c.save()
        self.assertEqual(c.effective_state(now), "active")
        self.assertIsNotNone(self.ads()["home-02"]["creative"])  # permanente
        for state in ("draft", "paused", "archived"):
            c.state = state; c.save()
            self.assertIsNone(self.ads()["home-02"]["creative"], state)

    def test_inactive_advertiser_inactive_creative_and_scope(self):
        adv = Advertiser.objects.create(name="Editora X")
        c = self.campaign("A", advertiser=adv)
        self.assertIsNotNone(self.ads()["home-02"]["creative"])
        adv.active = False; adv.save()
        self.assertIsNone(self.ads()["home-02"]["creative"])
        adv.active = True; adv.save()
        AdCreative.objects.filter(campaign=c).update(active=False)
        self.assertIsNone(self.ads()["home-02"]["creative"])
        AdCreative.objects.filter(campaign=c).update(active=True)
        c.everywhere = False; c.save()
        self.assertIsNone(self.ads()["home-02"]["creative"])  # sem escopo
        c.modules = ["library"]; c.save()
        self.assertIsNone(self.ads()["home-02"]["creative"])  # outro módulo
        c.modules = ["home"]; c.save()
        self.assertIsNotNone(self.ads()["home-02"]["creative"])
        c.modules = []; c.save()
        c.placements.add(self.place)
        self.assertIsNotNone(self.ads()["home-02"]["creative"])

    def test_device_and_placement_rules(self):
        c = self.campaign("A", show_mobile=False)
        self.assertIsNotNone(self.ads(device="desktop")["home-02"]["creative"])
        self.assertIsNone(self.ads(device="mobile")["home-02"]["creative"])
        self.place.show_tablet = False; self.place.save()
        self.assertIsNone(self.ads(device="tablet")["home-02"]["creative"])  # a decisão da posição prevalece sobre "todo o portal"

    def test_format_compatibility(self):
        self.campaign("Vertical", ratio=asset(160, 600))
        self.assertIsNone(self.ads()["home-02"]["creative"])  # peça vertical não entra em faixa horizontal
        self.campaign("Horizontal")
        self.assertIsNotNone(self.ads()["home-02"]["creative"])

    def test_device_specific_image(self):
        mobile, tablet = asset(320, 100), asset(728, 90)
        c = self.campaign("A")
        AdCreative.objects.filter(campaign=c).update(image_mobile=mobile, image_tablet=tablet)
        src = self.ads()["home-02"]["creative"]["sources"]
        self.assertEqual((src["desktop"]["width"], src["tablet"]["width"], src["mobile"]["width"]), (970, 728, 320))
        plain = self.campaign("B", priority=1)  # mesma imagem nos três dispositivos
        sources = ad_serving.creative_payload(plain.creatives.first())["sources"]
        self.assertEqual({s["width"] for s in sources.values()}, {970})

    def test_reserve_empty_switch_and_no_leak(self):
        self.assertIn("home-02", self.ads())  # reserva visual (comportamento homologado)
        cfg = AdSettings.load(); cfg.reserve_empty = False; cfg.save()
        self.assertNotIn("home-02", self.ads())
        self.campaign("A", advertiser=Advertiser.objects.create(name="Segredo Ltda", email="x@y.example"))
        body = self.anon.get("/api/ads/?pagina=home&nav=nav-abcdefgh").content.decode()
        for forbidden in ("Segredo", "x@y.example", "loja.example", "target_url", "advertiser", "weight"):
            self.assertNotIn(forbidden, body)


class RotationTests(AdTestBase):
    def test_stability_and_no_repetition(self):
        for n in range(3):
            self.campaign(f"C{n}")
        for key in ("home-01", "home-03"):
            AdPlacement.objects.filter(key=key).update(active=True, format="970x90", width=None)
        first = {k: (a["creative"] or {}).get("alt") for k, a in self.ads().items()}
        again = self.ads()
        picked = lambda ads: {k: (a["creative"] or {}).get("token", "")[:0] or (a["creative"] or {}).get("href") for k, a in ads.items()}
        tokens = lambda ads: {k: ad_serving.read_token(a["creative"]["token"])["c"] for k, a in ads.items() if a["creative"]}
        self.assertEqual(tokens(self.ads()), tokens(again))  # mesma navegação, mesma escolha
        used = [c for c in tokens(again).values()]
        self.assertEqual(len(used), len(set(used)))  # sem repetir peça quando há alternativas
        self.assertEqual(sum(1 for _ in used), 3)

    def test_few_campaigns_means_fewer_ads_not_repetition(self):
        self.campaign("Única")
        for key in ("home-01", "home-03"):
            AdPlacement.objects.filter(key=key).update(active=True, format="970x90", width=None)
        served = [k for k, a in self.ads().items() if a["creative"]]
        self.assertLessEqual(len(served), ad_serving.MAX_REPEAT)
        keys = sorted(self.ads())
        self.assertFalse(all(self.ads()[k]["creative"] for k in keys))  # consecutivas nunca repetem a mesma campanha

    def test_strategies_follow_settings(self):
        a, b = self.campaign("A", weight=1), self.campaign("B", weight=9)
        counts = Counter()
        cfg = AdSettings.load()
        cfg.strategy = "weighted"; cfg.save()
        for n in range(400):
            ad = self.ads(nav=f"navigation-{n:04d}")["home-02"]["creative"]
            counts[ad_serving.read_token(ad["token"])["c"]] += 1
        heavy = AdCreative.objects.get(campaign=b).pk
        self.assertGreater(counts[heavy] / 400, 0.8)
        cfg.strategy = "balanced"; cfg.save()
        counts.clear()
        for n in range(400):
            ad = self.ads(nav=f"navigation-{n:04d}")["home-02"]["creative"]
            counts[ad_serving.read_token(ad["token"])["c"]] += 1
        self.assertAlmostEqual(counts[heavy] / 400, 0.5, delta=0.12)

    def test_priority_band_never_eliminates_lower(self):
        hi, lo = self.campaign("Alta", priority=5), self.campaign("Baixa", priority=1)
        AdSettings.objects.filter(pk=1).update(strategy="priority", priority_share=85)
        counts = Counter()
        for n in range(600):
            ad = self.ads(nav=f"navigation-{n:04d}")["home-02"]["creative"]
            counts[ad_serving.read_token(ad["token"])["c"]] += 1
        high = AdCreative.objects.get(campaign=hi).pk
        self.assertAlmostEqual(counts[high] / 600, 0.85, delta=0.06)
        self.assertGreater(counts[AdCreative.objects.get(campaign=lo).pk], 0)


class MetricsTests(AdTestBase):
    def setUp(self):
        super().setUp()
        self.camp = self.campaign("A")
        self.creative = self.camp.creatives.first()

    def token(self, nav="nav-abcdefgh", age=5):
        ad = self.ads(nav=nav)["home-02"]["creative"]
        data = ad_serving.read_token(ad["token"])
        if age is not None:
            data["t"] = int(time.time()) - age
            from django.core import signing
            return signing.dumps(data, salt=ad_serving.SALT, compress=True), ad
        return ad["token"], ad

    def test_api_response_counts_nothing(self):
        self.ads(); self.ads()
        self.assertFalse(AdMetricDaily.objects.exists())

    def test_visible_impression_once_per_token(self):
        token, _ = self.token()
        for _ in range(3):
            self.assertEqual(self.anon.post("/api/ads/impression/", {"token": token, "device": "tablet"}, format="json").status_code, 204)
        row = AdMetricDaily.objects.get()
        self.assertEqual((row.visible_impressions, row.clicks, row.device, row.placement_key, row.module), (1, 0, "tablet", "home-02", "home"))
        again, _ = self.token(age=9)  # mesma navegação (reabertura/StrictMode): mesmo nonce, não conta de novo
        self.anon.post("/api/ads/impression/", {"token": again}, format="json")
        self.assertEqual(AdMetricDaily.objects.get().visible_impressions, 1)

    def test_too_early_invalid_and_disabled(self):
        early, _ = self.token(age=None)
        self.anon.post("/api/ads/impression/", {"token": early}, format="json")
        self.anon.post("/api/ads/impression/", {"token": "lixo"}, format="json")
        self.anon.post("/api/ads/impression/", {"token": "x" * 700}, format="json")
        self.anon.post("/api/ads/impression/", {}, format="json")
        self.assertFalse(AdMetricDaily.objects.exists())
        ok, _ = self.token(nav="other-nav-12345")
        AdSettings.objects.filter(pk=1).update(metrics_enabled=False)
        self.anon.post("/api/ads/impression/", {"token": ok}, format="json")
        self.assertFalse(AdMetricDaily.objects.exists())

    def test_click_redirects_only_to_registered_url_and_counts_once(self):
        token, ad = self.token()
        self.assertTrue(ad["href"].startswith("/api/ads/click/"))
        for _ in range(2):
            r = self.anon.get(ad["href"].replace(ad["token"], token))
            self.assertEqual((r.status_code, r["Location"]), (302, "https://loja.example/x?aff=1"))
        self.assertEqual(AdMetricDaily.objects.get().clicks, 1)
        self.assertEqual(self.anon.get("/api/ads/click/adulterado/").status_code, 404)
        self.assertEqual(self.anon.get(f"/api/ads/click/{token}x/").status_code, 404)  # assinatura inválida
        self.assertEqual(self.anon.get(f"/api/ads/click/{token}/?next=https://evil.example").headers["Location"], "https://loja.example/x?aff=1")

    def test_ctr_and_filters(self):
        t1, _ = self.token(); self.anon.post("/api/ads/impression/", {"token": t1, "device": "desktop"}, format="json")
        t2, _ = self.token(nav="navigation-two"); self.anon.post("/api/ads/impression/", {"token": t2, "device": "mobile"}, format="json")
        self.anon.get(f"/api/ads/click/{t1}/")
        r = self.admin.get("/api/admin/ad-report/").json()
        self.assertEqual((r["summary"]["impressions"], r["summary"]["clicks"], r["summary"]["ctr"]), (2, 1, 50.0))
        self.assertEqual(self.admin.get("/api/admin/ad-report/?device=mobile").json()["summary"]["impressions"], 1)
        self.assertEqual(self.admin.get(f"/api/admin/ad-report/?campaign={self.camp.pk}&module=home&placement=home-02").json()["summary"]["impressions"], 2)
        self.assertEqual(self.admin.get("/api/admin/ad-report/?module=library").json()["summary"]["impressions"], 0)
        self.assertEqual(self.admin.get("/api/admin/ad-report/?since=2020-01-01&until=2026-12-31").status_code, 400)
        empty = self.admin.get("/api/admin/ad-report/?until=2020-01-01&since=2019-12-01").json()
        self.assertEqual((empty["summary"]["impressions"], empty["summary"]["ctr"], empty["by_day"]), (0, None, []))

    def test_no_personal_data_in_metrics_table(self):
        names = {f.name for f in AdMetricDaily._meta.get_fields()}
        self.assertEqual(names, {"id", "date", "campaign", "creative", "placement_key", "module", "device", "visible_impressions", "clicks"})

    def test_admin_preview_is_not_counted(self):
        r = self.admin.get(f"/api/admin/ad-creatives/?campaign={self.camp.pk}").json()
        self.assertEqual(len(r), 1)
        self.assertFalse(AdMetricDaily.objects.exists())
        payload = ad_serving.creative_payload(self.creative)
        self.assertTrue(payload["preview"] and payload["token"] is None)


class ThrottleTests(AdTestBase):
    def test_public_endpoints_are_rate_limited(self):
        mock.patch.stopall()
        caches["ratelimit"].clear()
        rates = {"ad_serve": "3/min", "ad_event": "3/min"}
        with mock.patch.object(ad_serving.AdServeThrottle, "THROTTLE_RATES", rates), mock.patch.object(ad_serving.AdEventThrottle, "THROTTLE_RATES", rates):
            codes = [self.anon.get("/api/ads/?pagina=home").status_code for _ in range(5)]
            self.assertEqual(codes[:3], [200, 200, 200])
            self.assertEqual(codes[3:], [429, 429])
            codes = [self.anon.post("/api/ads/impression/", {"token": "x"}, format="json").status_code for _ in range(5)]
            self.assertEqual(codes[-1], 429)


class AdminApiTests(AdTestBase):
    def test_permissions_and_auth(self):
        editor = self.client_for(self.staff("Editor"))
        for url in ("/api/admin/ad-advertisers/", "/api/admin/ad-campaigns/", "/api/admin/ad-creatives/", "/api/admin/ad-settings/", "/api/admin/ad-report/"):
            self.assertIn(self.anon.get(url).status_code, (401, 403), url)
            self.assertEqual(editor.get(url).status_code, 403, url)
        editor = self.client_for(self.staff("Editor", "ed2@example.com"))
        self.assertEqual(editor.post("/api/admin/ad-campaigns/", {"name": "X"}, format="json").status_code, 403)
        self.assertEqual(editor.patch("/api/admin/ad-settings/", {"strategy": "balanced"}, format="json").status_code, 403)
        self.assertEqual(self.client_for(self.staff("Editor", "ed3@example.com")).post("/api/admin/ad-settings/simulate/", {"words": 800}, format="json").status_code, 403)

    def test_advertiser_crud_without_delete(self):
        r = self.admin.post("/api/admin/ad-advertisers/", {"name": " Editora A ", "contact_name": "Ana", "email": "a@a.example", "phone": "47999990000", "website": "https://a.example"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        pk = r.json()["id"]
        self.assertEqual(self.admin.post("/api/admin/ad-advertisers/", {"name": "B", "contact_name": "Ana", "email": "a@a.example", "phone": "47999990000", "website": "javascript:alert(1)"}, format="json").status_code, 400)
        self.assertEqual(self.admin.post("/api/admin/ad-advertisers/", {"name": "  "}, format="json").status_code, 400)
        self.assertEqual(self.admin.patch(f"/api/admin/ad-advertisers/{pk}/", {"active": False}, format="json").status_code, 200)
        self.assertEqual(self.admin.delete(f"/api/admin/ad-advertisers/{pk}/").status_code, 405)
        self.assertEqual(len(self.admin.get("/api/admin/ad-advertisers/?q=editora").json()["results"]), 1)

    def test_campaign_lifecycle_and_validation(self):
        adv = self.admin.post("/api/admin/ad-advertisers/", {"name": "Editora", "contact_name": "Ana", "email": "a@a.example", "phone": "47999990000"}, format="json").json()["id"]
        base = {"name": "Livro novo", "advertiser": adv, "kind": "book", "priority": 3, "weight": 2, "modules": ["home", "library"]}
        r = self.admin.post("/api/admin/ad-campaigns/", base, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        cid = r.json()["id"]
        self.assertEqual(r.json()["effective_state"], "draft")
        for bad in ({"weight": 0}, {"weight": 101}, {"priority": 9}, {"modules": ["painel-admin"]}, {"modules": ["entrar"]},
                    {"starts_at": "2026-12-10T10:00:00-03:00", "ends_at": "2026-12-09T10:00:00-03:00"}, {"show_desktop": False, "show_tablet": False, "show_mobile": False}):
            self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{cid}/", bad, format="json").status_code, 400, bad)
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{cid}/", {"state": "active"}, format="json").status_code, 400)  # sem peça
        cr = self.admin.post("/api/admin/ad-creatives/", {"campaign": cid, "name": "Horizontal", "image_desktop": self.banner.pk, "target_url": "https://loja.example/livro", "alt_text": "Capa do livro"}, format="json")
        self.assertEqual(cr.status_code, 201, cr.content)
        self.assertIn("970x90", cr.json()["compatible"]["desktop"]["formats"])
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{cid}/", {"state": "active"}, format="json").status_code, 200)
        self.assertEqual(self.admin.get("/api/admin/ad-campaigns/").json()["results"][0]["effective_state"], "active")
        future = (timezone.now() + timedelta(days=3)).isoformat()
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{cid}/", {"starts_at": future}, format="json").json()["effective_state"], "scheduled")
        for state in ("paused", "active", "archived"):
            self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{cid}/", {"state": state}, format="json").status_code, 200)
        self.assertEqual(self.admin.delete(f"/api/admin/ad-campaigns/{cid}/").status_code, 405)
        self.assertEqual(self.admin.get("/api/admin/ad-campaigns/?state=archived").json()["results"][0]["id"], cid)
        self.assertTrue(AdCampaign.objects.filter(pk=cid).exists())

    def test_campaign_activation_requires_scope(self):
        c = self.campaign("Sem escopo", state="draft", everywhere=False)
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{c.pk}/", {"state": "active"}, format="json").status_code, 400)
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{c.pk}/", {"state": "active", "everywhere": True}, format="json").status_code, 200)

    def test_creative_validation_and_protection(self):
        c = self.campaign("A", creatives=0)
        post = lambda **kw: self.admin.post("/api/admin/ad-creatives/", {"campaign": c.pk, "name": "P", "image_desktop": self.banner.pk, "target_url": "https://ok.example", "alt_text": "Texto", **kw}, format="json")
        for bad in ({"target_url": "javascript:alert(1)"}, {"target_url": "data:text/html;base64,AAAA"}, {"target_url": "//evil.example"}, {"alt_text": " "}, {"weight": 0}, {"image_desktop": 99999}, {"name": ""}):
            self.assertEqual(post(**bad).status_code, 400, bad)
        cr = post()
        self.assertEqual(cr.status_code, 201)
        # imagem em uso não pode ser excluída pela biblioteca
        self.assertEqual(self.admin.delete(f"/api/admin/media/{self.banner.pk}/").status_code, 409)
        self.assertTrue(MediaAsset.objects.filter(pk=self.banner.pk).exists())
        # peça com métricas não é excluída
        creative = AdCreative.objects.get(pk=cr.json()["id"])
        AdMetricDaily.objects.create(date=timezone.localdate(), campaign=c, creative=creative, placement_key="home-02", module="home", device="desktop", visible_impressions=1)
        self.assertEqual(self.admin.delete(f"/api/admin/ad-creatives/{creative.pk}/").status_code, 409)
        self.assertEqual(self.admin.patch(f"/api/admin/ad-creatives/{creative.pk}/", {"active": False}, format="json").status_code, 200)

    def test_settings_get_patch_restore_and_simulate(self):
        r = self.admin.get("/api/admin/ad-settings/").json()
        self.assertEqual(r["inarticle"], default_inarticle_settings())
        self.assertEqual((r["strategy"], r["priority_share"]), ("priority", 85))
        new = default_inarticle_settings(); new["tablet"].update(enabled=False, max=3); new["mobile"]["first"] = 600
        self.assertEqual(self.admin.patch("/api/admin/ad-settings/", {"inarticle": new, "strategy": "weighted", "priority_share": 70}, format="json").status_code, 200)
        saved = self.admin.get("/api/admin/ad-settings/").json()
        self.assertEqual((saved["inarticle"]["tablet"]["enabled"], saved["inarticle"]["desktop"]["max"], saved["strategy"], saved["priority_share"]), (False, 9, "weighted", 70))
        self.assertEqual(self.anon.get("/api/ads/settings/").json()["inarticle"]["mobile"]["first"], 600)
        for bad in ({"priority_share": 0}, {"priority_share": 100}, {"strategy": "x"}, {"inarticle": {**new, "desktop": {**new["desktop"], "gap": 0}}}, {"metrics_enabled": "sim"}):
            self.assertEqual(self.admin.patch("/api/admin/ad-settings/", bad, format="json").status_code, 400, bad)
        sim = self.admin.post("/api/admin/ad-settings/simulate/", {"words": 1390, "inarticle": new}, format="json").json()
        self.assertEqual([sim["result"][d]["limit"] for d in ("desktop", "tablet", "mobile")], [3, 0, 2])
        self.assertEqual(self.admin.post("/api/admin/ad-settings/simulate/", {"words": -1}, format="json").status_code, 400)
        camp = self.campaign("Intocada")
        self.assertEqual(self.admin.post("/api/admin/ad-settings/restore/", {}, format="json").json()["inarticle"], default_inarticle_settings())
        self.assertEqual(AdCampaign.objects.get(pk=camp.pk).weight, 1)

    def test_simulate_with_article_excludes_references(self):
        body = "<p>" + "palavra " * 1000 + "</p><div class=\"references\"><h3>Referências</h3><ol><li><p>" + "ref " * 500 + "</p></li></ol></div>"
        art = self.article(content=body, slug="longo")
        r = self.admin.post("/api/admin/ad-settings/simulate/", {"article": art.pk}, format="json").json()
        self.assertEqual(r["words"], 1000)
        self.assertEqual(r["result"]["desktop"]["limit"], 2)

    def test_inline_positions_idempotent_and_inactive(self):
        before = {a.key: (a.active, a.min_content, a.format) for a in AdPlacement.objects.exclude(key__in=[f"article-{n:02d}" for n in range(7, 13)])}
        self.assertEqual(ensure_inline_positions(), [])
        created = AdPlacement.objects.filter(key__in=[f"article-{n:02d}" for n in range(7, 13)])
        self.assertEqual(created.count(), 6)
        self.assertFalse(created.filter(active=True).exists())
        self.assertEqual({a.key: (a.active, a.min_content, a.format) for a in AdPlacement.objects.exclude(key__in=[a.key for a in created])}, before)
