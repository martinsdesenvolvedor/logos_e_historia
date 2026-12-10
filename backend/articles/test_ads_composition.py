"""Pacote de melhorias da publicidade: composição por blocos, botão adicional (CTA) por peça, efeitos, upload seguro de peças estáticas/animadas
e regras de dimensões (campanhas e arquivos fictícios; só banco de teste)."""
import io
import os
import shutil
import tempfile
from collections import Counter
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from PIL import Image

from . import ad_rules, ad_serving
from .admin_api import ad_media
from .ad_positions import ensure_positions
from .models import AdCampaign, AdCreative, AdMetricDaily, AdPlacement, Advertiser, MediaAsset
from .test_ads_campaigns import AdTestBase, asset


def make_gif(frames=3, size=(200, 100), colors=None, duration=200):
    colors = colors or [(200, 30, 30), (30, 200, 30), (30, 30, 200)]
    images = [Image.new("RGB", size, colors[i % len(colors)]) for i in range(frames)]
    buffer = io.BytesIO()
    images[0].save(buffer, "GIF", save_all=True, append_images=images[1:], duration=duration, loop=0)
    return buffer.getvalue()


def make_png(size=(300, 250)):
    buffer = io.BytesIO()
    Image.new("RGB", size, (20, 90, 160)).save(buffer, "PNG")
    return buffer.getvalue()


def make_animated_webp():
    images = [Image.new("RGB", (120, 60), c) for c in ((250, 0, 0), (0, 250, 0))]
    buffer = io.BytesIO()
    images[0].save(buffer, "WEBP", save_all=True, append_images=images[1:], duration=300, loop=0)
    return buffer.getvalue()


class CompositionRulesTests(SimpleTestCase):
    def test_default_is_single_and_cleaning(self):
        self.assertEqual(ad_rules.clean_composition({}, "970x90"), {})
        self.assertEqual(ad_rules.clean_composition(None, "970x90"), {})
        self.assertEqual(ad_rules.clean_composition({"desktop": {"mode": "single"}}, "970x90"), {})
        out = ad_rules.clean_composition({"desktop": {"mode": "auto", "allowed": [3, 1, 2, 2]}, "tablet": {"mode": "double"}, "mobile": {"mode": "auto", "allowed": [1, 2]}}, "in-article")
        self.assertEqual(out, {"desktop": {"mode": "auto", "allowed": [1, 2, 3]}, "tablet": {"mode": "double", "allowed": [2]}, "mobile": {"mode": "auto", "allowed": [1, 2]}})

    def test_invalid_combinations(self):
        for data, fmt in [({"desktop": {"mode": "triple"}}, "970x90"), ({"desktop": {"mode": "double"}}, "160x600"), ({"desktop": {"mode": "double"}}, "in-feed"),
                          ({"mobile": {"mode": "triple"}}, "in-article"), ({"mobile": {"mode": "auto", "allowed": [1, 3]}}, "in-article"),
                          ({"desktop": {"mode": "auto", "allowed": [4]}}, "in-article"), ({"desktop": {"mode": "auto", "allowed": []}}, "in-article"),
                          ({"desktop": {"mode": "zzz"}}, "in-article"), ({"watch": {"mode": "double"}}, "in-article"), ("x", "in-article")]:
            with self.assertRaises(ValueError, msg=str(data)):
                ad_rules.clean_composition(data, fmt)
        with self.assertRaises(ValueError):
            ad_rules.clean_composition({"desktop": {"mode": "double"}}, "in-article", rail=True)

    def test_budget_is_conservative(self):
        row = {"enabled": True, "first": 400, "gap": 400, "max": 9}
        self.assertEqual(ad_rules.individual_budget(row), 9)  # padrão: não multiplica o limite atual
        self.assertEqual(ad_rules.individual_budget({**row, "max_ads": 14}), 14)
        cfg = {d: dict(row) for d in ad_rules.DEVICES}
        self.assertEqual(ad_rules.clean_inarticle(cfg)["desktop"], row)  # sem max_ads gravado
        cfg["tablet"]["max_ads"] = 12
        self.assertEqual(ad_rules.clean_inarticle(cfg)["tablet"]["max_ads"], 12)
        for bad in (0, 37, True, "9"):
            cfg["tablet"]["max_ads"] = bad
            with self.assertRaises(ValueError):
                ad_rules.clean_inarticle(cfg)

    def test_reserved_heights(self):
        self.assertEqual(ad_rules.check_reserved_heights("300x250", 250, 250), {})
        self.assertIn("min_height_tablet", ad_rules.check_reserved_heights("300x250", 90, 250))
        self.assertIn("min_height_mobile", ad_rules.check_reserved_heights("300x250", None, 100))
        self.assertEqual(ad_rules.check_reserved_heights("970x90", 90, 100), {})  # configuração homologada (saved-01)
        self.assertIn("min_height_mobile", ad_rules.check_reserved_heights("970x250", 250, 40))
        self.assertEqual(ad_rules.check_reserved_heights("responsive", 1, 1), {})


class CtaRulesTests(SimpleTestCase):
    base = dict(cta_enabled=True, cta_text="Comprar agora", cta_bg="#243b6b", cta_color="#ffffff", cta_shape="rounded", cta_size="md", cta_position="below",
                cta_align="center", cta_url="", cta_effect="none")

    def test_contrast(self):
        self.assertEqual(ad_rules.contrast_ratio("#000000", "#ffffff"), 21.0)
        clean, warnings = ad_rules.clean_cta(self.base)
        self.assertEqual((clean["cta_text"], warnings), ("Comprar agora", []))
        _, warnings = ad_rules.clean_cta({**self.base, "cta_bg": "#2e86c1"})  # entre 3:1 e 4.5:1 → aviso, não bloqueio
        self.assertEqual(len(warnings), 1)
        with self.assertRaises(ValueError) as caught:
            ad_rules.clean_cta({**self.base, "cta_bg": "#aaaaaa", "cta_color": "#bbbbbb"})
        self.assertIn("cta_color", caught.exception.args[0])

    def test_invalid_fields(self):
        for change, field in [({"cta_text": ""}, "cta_text"), ({"cta_text": "<b>x</b>"}, "cta_text"), ({"cta_text": "x" * 41}, "cta_text"),
                              ({"cta_bg": "red"}, "cta_bg"), ({"cta_color": "#12345"}, "cta_color"), ({"cta_url": "javascript:alert(1)"}, "cta_url"),
                              ({"cta_url": "data:text/html,x"}, "cta_url"), ({"cta_shape": "star"}, "cta_shape"), ({"cta_position": "fixed"}, "cta_position")]:
            with self.assertRaises(ValueError, msg=field) as caught:
                ad_rules.clean_cta({**self.base, **change})
            self.assertIn(field, caught.exception.args[0])


class UploadTests(AdTestBase):
    def setUp(self):
        super().setUp()
        self.media_root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media_root, True)
        override = override_settings(MEDIA_ROOT=self.media_root)
        override.enable()
        self.addCleanup(override.disable)

    def send(self, data, name="peca.gif", content_type="image/gif"):
        return self.admin.post("/api/admin/ad-creative-upload/", {"file": SimpleUploadedFile(name, data, content_type=content_type)}, format="multipart")

    def test_animated_gif_is_preserved(self):
        raw = make_gif()
        r = self.send(raw)
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertTrue(body["animated"] and body["frames"] == 3 and (body["width"], body["height"]) == (200, 100))
        stored = MediaAsset.objects.get(pk=body["id"])
        with open(os.path.join(self.media_root, stored.file.name), "rb") as handle:
            self.assertEqual(handle.read(), raw)  # arquivo original, sem conversão
        self.assertTrue(body["poster"].endswith("-poster.webp"))
        self.assertEqual(self.send(raw).json()["duplicate"], True)

    def test_animated_webp_and_static_png(self):
        r = self.send(make_animated_webp(), "x.webp", "image/webp")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertTrue(r.json()["animated"])
        png = self.send(make_png(), "banner.png", "image/png")
        self.assertEqual(png.status_code, 201, png.content)
        self.assertFalse(png.json()["animated"])
        self.assertEqual((png.json()["width"], png.json()["height"]), (300, 250))
        single = self.send(make_gif(frames=1), "um.gif")
        self.assertEqual(single.status_code, 201)
        self.assertFalse(single.json()["animated"])

    def test_rejects_unsafe_files(self):
        for data, name, mime in [(b"<html><script>alert(1)</script></html>", "x.gif", "image/gif"), (b'<svg xmlns="http://www.w3.org/2000/svg"/>', "x.svg", "image/svg+xml"),
                                 (b"GIF89a" + b"\x00" * 20, "quebrado.gif", "image/gif"), (b"MZ\x90\x00", "x.png", "image/png"), (b"", "vazio.png", "image/png")]:
            r = self.send(data, name, mime)
            self.assertEqual(r.status_code, 400, name)
        self.assertFalse(MediaAsset.objects.filter(animated=True).exists())
        self.assertEqual(self.admin.post("/api/admin/ad-creative-upload/", {}, format="multipart").status_code, 400)

    def test_extension_is_not_trusted(self):
        r = self.send(make_png(), "disfarce.gif", "image/gif")  # PNG real com nome .gif: tratado como o que realmente é
        self.assertEqual(r.status_code, 201, r.content)
        self.assertFalse(r.json()["animated"])

    def test_limits(self):
        with self.assertRaises(ad_media.ImageRejected):
            ad_media.inspect(make_gif(frames=ad_media.MAX_FRAMES + 1, size=(20, 20)))
        with self.assertRaises(ad_media.ImageRejected):
            ad_media.inspect(make_gif(frames=2, size=(ad_media.MAX_SIDE + 1, 20)))
        with self.assertRaises(ad_media.ImageRejected):
            ad_media.inspect(b"GIF89a" + os.urandom(ad_media.MAX_BYTES))  # tamanho
        with self.assertRaises(ad_media.ImageRejected):  # ciclo longo demais
            ad_media.inspect(make_gif(frames=2, size=(20, 20), duration=20000))

    def test_flashing_is_rejected(self):
        flashing = make_gif(frames=40, size=(40, 40), colors=[(0, 0, 0), (255, 255, 255)], duration=60)
        with self.assertRaises(ad_media.ImageRejected) as caught:
            ad_media.inspect(flashing)
        self.assertIn("flashes", str(caught.exception))
        calm = make_gif(frames=4, size=(40, 40), colors=[(0, 0, 0), (255, 255, 255)], duration=700)
        self.assertTrue(ad_media.inspect(calm)["animated"])

    def test_library_hides_animated_by_default(self):
        body = self.send(make_gif()).json()
        ids = lambda url: {a["id"] for a in self.admin.get(url).json()["results"]}
        self.assertNotIn(body["id"], ids("/api/admin/media/"))
        self.assertIn(body["id"], ids("/api/admin/media/?ads=1"))

    def test_animated_creative_requires_review_to_activate(self):
        gif = self.send(make_gif(size=(300, 250))).json()
        c = AdCampaign.objects.create(name="A", state="draft")
        data = {"campaign": c.pk, "name": "Peça", "image_desktop": gif["id"], "target_url": "https://loja.example/x", "alt_text": "Anúncio", "active": True}
        r = self.admin.post("/api/admin/ad-creatives/", data, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("animation_reviewed", r.json())
        ok = self.admin.post("/api/admin/ad-creatives/", {**data, "animation_reviewed": True}, format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        self.assertTrue(ok.json()["images"]["desktop"]["animated"])
        inactive = self.admin.post("/api/admin/ad-creatives/", {**data, "active": False}, format="json")  # inativa: pode salvar sem revisar
        self.assertEqual(inactive.status_code, 201)


class CreativeFeaturesTests(AdTestBase):
    def creative_data(self, campaign, **extra):
        return {"campaign": campaign.pk, "name": "P", "image_desktop": self.banner.pk, "target_url": "https://loja.example/x", "alt_text": "Anúncio", **extra}

    def cta_data(self, campaign, **extra):
        return self.creative_data(campaign, **{"cta_enabled": True, "cta_text": "Ir", **extra})

    def test_defaults_are_off(self):
        c = self.campaign("A")
        creative = c.creatives.first()
        self.assertEqual((creative.effect, creative.cta_enabled, creative.animation_reviewed), ("none", False, False))
        payload = ad_serving.creative_payload(creative, "tok", None)
        self.assertEqual((payload["effect"], payload["cta"]), (None, None))

    def test_cta_is_per_creative(self):
        c = AdCampaign.objects.create(name="A", state="draft")
        a = self.admin.post("/api/admin/ad-creatives/", self.creative_data(c, name="A", cta_enabled=True, cta_text="Conheça nossa coleção"), format="json")
        b = self.admin.post("/api/admin/ad-creatives/", self.creative_data(c, name="B", cta_enabled=True, cta_text="Comprar agora", cta_bg="#7a1f2b", cta_shape="pill", cta_position="overlay-bottom", cta_align="right"), format="json")
        d = self.admin.post("/api/admin/ad-creatives/", self.creative_data(c, name="D"), format="json")
        self.assertEqual([x.status_code for x in (a, b, d)], [201, 201, 201], [a.content, b.content, d.content])
        creatives = {x.name: x for x in c.creatives.all()}
        self.assertEqual((creatives["A"].cta_text, creatives["B"].cta_text, creatives["D"].cta_enabled), ("Conheça nossa coleção", "Comprar agora", False))
        self.assertEqual((creatives["B"].cta_shape, creatives["B"].cta_position, creatives["B"].cta_align, creatives["A"].cta_shape), ("pill", "overlay-bottom", "right", "rounded"))

    def test_cta_validation_over_api(self):
        c = AdCampaign.objects.create(name="A", state="draft")
        for change, field in [({"cta_text": ""}, "cta_text"), ({"cta_bg": "#abc"}, "cta_bg"), ({"cta_url": "javascript:alert(1)"}, "cta_url"),
                              ({"cta_bg": "#999999", "cta_color": "#aaaaaa"}, "cta_color"), ({"cta_shape": "x"}, "cta_shape"), ({"effect": "blink"}, "effect"), ({"effect_repeats": 9}, "effect_repeats"),
                              ({"effect_repeats": 0}, "effect_repeats"), ({"effect_speed": "fast"}, "effect_speed")]:
            r = self.admin.post("/api/admin/ad-creatives/", self.cta_data(c, **change), format="json")
            self.assertEqual(r.status_code, 400, (change, r.content))
            self.assertIn(field, r.json())
        ok = self.admin.post("/api/admin/ad-creatives/", self.creative_data(c, cta_enabled=True, cta_text="Ir", effect="pulse", effect_speed="slow", effect_repeats=3), format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        warn = self.admin.post("/api/admin/ad-creatives/", self.creative_data(c, cta_enabled=True, cta_text="Ir", cta_bg="#2e86c1"), format="json")
        self.assertEqual(warn.status_code, 201)
        self.assertTrue(warn.json()["warnings"])
        self.assertEqual(AdCreative.objects.get(pk=ok.json()["id"]).effect_repeats, 3)

    def test_cta_click_counts_once_and_uses_its_destination(self):
        c = self.campaign("A")
        AdCreative.objects.filter(campaign=c).update(cta_enabled=True, cta_text="Comprar", cta_url="https://loja.example/oferta")
        item = self.ads()["home-02"]
        banner, cta = item["creative"]["href"], item["creative"]["cta"]["href"]
        self.assertNotEqual(banner, cta)
        self.assertTrue(cta.startswith("/api/ads/click/"))
        self.assertEqual(self.anon.get(banner).headers["Location"], "https://loja.example/x?aff=1")
        self.assertEqual(self.anon.get(cta).headers["Location"], "https://loja.example/oferta")
        self.assertEqual(AdMetricDaily.objects.get().clicks, 1)  # banner + botão da mesma exibição: um clique
        self.anon.get(cta)
        self.assertEqual(AdMetricDaily.objects.get().clicks, 1)
        other = self.ads(nav="outra-navegacao")["home-02"]["creative"]["cta"]["href"]
        self.anon.get(other)
        self.assertEqual(AdMetricDaily.objects.get().clicks, 2)  # outra navegação conta de novo

    def test_cta_without_own_url_falls_back_and_is_public_safe(self):
        c = self.campaign("A")
        AdCreative.objects.filter(campaign=c).update(cta_enabled=True, cta_text="Saiba mais", cta_url="")
        cta = self.ads()["home-02"]["creative"]["cta"]
        self.assertEqual(self.anon.get(cta["href"]).headers["Location"], "https://loja.example/x?aff=1")
        self.assertEqual(set(cta), {"text", "bg", "color", "shape", "size", "position", "align", "effect", "href", "external"})
        self.assertNotIn("loja.example", str(self.ads()["home-02"]))

    def test_disabled_cta_not_published(self):
        c = self.campaign("A")
        AdCreative.objects.filter(campaign=c).update(cta_enabled=False, cta_text="Escondido")
        self.assertIsNone(self.ads()["home-02"]["creative"]["cta"])


class CompositionServingTests(AdTestBase):
    def setUp(self):
        super().setUp()
        ensure_positions()
        AdPlacement.objects.filter(key="article-02").update(active=True)
        self.slot = AdPlacement.objects.get(key="article-02")
        self.square = asset(300, 250)

    def compose(self, desktop=None, **extra):
        self.slot.composition = {"desktop": desktop} if desktop else {}
        self.slot.composition.update(extra)
        self.slot.save()

    def campaigns(self, n, **kw):
        return [self.campaign(f"C{i}", ratio=self.square, **kw) for i in range(n)]

    def block(self, nav="nav-abcdefgh", device="desktop"):
        return self.ads(page="article", device=device, nav=nav)["article-02"]

    def test_single_by_default(self):
        self.campaigns(3)
        item = self.block()
        self.assertEqual((len(item["creatives"]), item["block"]), (1, {"requested": 1, "count": 1}))
        self.assertEqual(item["creative"], item["creatives"][0])

    def test_double_and_triple_use_distinct_campaigns(self):
        self.campaigns(4)
        for mode, n in (("double", 2), ("triple", 3)):
            self.compose({"mode": mode, "allowed": [n]})
            for nav in ("nav-aaaaaaaa", "nav-bbbbbbbb", "nav-cccccccc"):
                item = self.block(nav)
                tokens = [ad_serving.read_token(c["token"])["c"] for c in item["creatives"]]
                campaigns = [AdCreative.objects.get(pk=t).campaign_id for t in tokens]
                self.assertEqual((len(tokens), len(set(campaigns))), (n, n))

    def test_partial_fill_reduces_without_weakening_rules(self):
        self.campaigns(2)
        self.compose({"mode": "triple", "allowed": [3]})
        item = self.block()
        self.assertEqual(item["block"], {"requested": 3, "count": 2})
        self.assertEqual(len(item["creatives"]), 2)
        AdCampaign.objects.update(state="paused")
        empty = self.block()
        self.assertEqual((empty["creatives"], empty["creative"], empty["block"]["count"]), ([], None, 0))  # espaço reservado, sem peças
        cfg = AdPlacement.objects.get(key="article-02")
        self.assertTrue(cfg.active)

    def test_prefers_different_advertisers(self):
        a, b = Advertiser.objects.create(name="A"), Advertiser.objects.create(name="B")
        c1 = self.campaign("A1", ratio=self.square, advertiser=a)
        c2 = self.campaign("A2", ratio=self.square, advertiser=a)
        c3 = self.campaign("B1", ratio=self.square, advertiser=b)
        self.compose({"mode": "double", "allowed": [2]})
        for n in range(12):
            item = self.block(f"navegacao-{n:03d}")
            owners = {AdCreative.objects.get(pk=ad_serving.read_token(c["token"])["c"]).campaign.advertiser_id for c in item["creatives"]}
            self.assertEqual(len(owners), 2, item["block"])  # havendo alternativa, nunca o mesmo anunciante no mesmo grupo

    def test_never_repeats_creative_or_campaign_side_by_side(self):
        self.campaign("Único", ratio=self.square, creatives=3)
        self.compose({"mode": "triple", "allowed": [3]})
        item = self.block()
        self.assertEqual(item["block"]["count"], 1)  # uma campanha só: bloco reduz, não duplica

    def test_auto_varies_and_is_stable_per_visit(self):
        self.campaigns(6)
        self.compose({"mode": "auto", "allowed": [1, 2, 3]})
        sizes = Counter(self.block(f"navegacao-{n:03d}")["block"]["count"] for n in range(60))
        self.assertGreaterEqual(len(sizes), 3)  # as três composições aparecem ao longo das visitas
        first = self.block("nav-estavel1")
        again = self.block("nav-estavel1")
        picked = lambda item: [ad_serving.read_token(c["token"])["c"] for c in item["creatives"]]
        self.assertEqual(picked(first), picked(again))  # mesma navegação: mesmas peças, na mesma ordem
        self.assertEqual(first["block"], again["block"])

    def test_variety_between_consecutive_blocks(self):
        self.campaigns(8)
        AdPlacement.objects.filter(key__in=["article-03", "article-04"]).update(active=True, format="in-article")
        comp = {"desktop": {"mode": "auto", "allowed": [1, 2, 3]}}
        AdPlacement.objects.filter(key__in=["article-02", "article-03", "article-04"]).update(composition=comp)
        repeats = 0
        for n in range(40):
            ads = self.ads(page="article", nav=f"navegacao-{n:03d}")
            sizes = [ads[k]["block"]["count"] for k in ("article-02", "article-03", "article-04")]
            repeats += sizes[0] == sizes[1]
        self.assertLess(repeats, 12)  # favorece variedade (sem exigir sequência rígida)

    def test_each_creative_has_its_own_token_and_metrics(self):
        patcher = mock.patch.object(ad_serving, "MIN_VISIBLE_AGE", 0)  # sem esperar 1 s entre a entrega e a impressão
        patcher.start()
        self.addCleanup(patcher.stop)
        self.campaigns(3)
        self.compose({"mode": "triple", "allowed": [3]})
        item = self.block()
        tokens = [c["token"] for c in item["creatives"]]
        self.assertEqual(len(set(tokens)), 3)
        for token in tokens:
            self.anon.post("/api/ads/impression/", {"token": token, "device": "desktop"}, format="json")
        self.anon.post("/api/ads/impression/", {"token": tokens[0], "device": "desktop"}, format="json")  # repetição (re-renderização)
        rows = AdMetricDaily.objects.filter(placement_key="article-02")
        self.assertEqual((rows.count(), sum(r.visible_impressions for r in rows)), (3, 3))  # uma por peça, sem duplicidade
        self.assertEqual({r.visible_impressions for r in rows}, {1})

    def test_placeholders_never_count(self):
        self.compose({"mode": "double", "allowed": [2]})
        item = self.block()
        self.assertEqual(item["creatives"], [])
        self.assertEqual(AdMetricDaily.objects.count(), 0)

    def test_device_specific_composition(self):
        self.campaigns(4)
        self.compose({"mode": "triple", "allowed": [3]}, mobile={"mode": "single", "allowed": [1]})
        self.assertEqual(self.block(device="desktop")["block"]["count"], 3)
        self.assertEqual(self.block(device="mobile")["block"]["count"], 1)
        self.assertEqual(self.block(device="tablet")["block"]["count"], 1)

    def test_admin_api_composition(self):
        pk = self.slot.pk
        r = self.admin.patch(f"/api/admin/ads/{pk}/", {"composition": {"desktop": {"mode": "auto", "allowed": [1, 2, 3]}, "mobile": {"mode": "double"}}}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["composition"]["mobile"], {"mode": "double", "allowed": [2]})
        bad = self.admin.patch(f"/api/admin/ads/{pk}/", {"composition": {"mobile": {"mode": "triple"}}}, format="json")
        self.assertEqual(bad.status_code, 400)
        banner = AdPlacement.objects.get(key="home-02")
        self.assertEqual(self.admin.patch(f"/api/admin/ads/{banner.pk}/", {"composition": {"desktop": {"mode": "double"}}}, format="json").status_code, 400)
        # trocar para um formato que não admite composição, com composição gravada, é recusado (sem enfraquecer em silêncio)
        slot_bad = self.admin.patch(f"/api/admin/ads/{pk}/", {"format": "970x90", "min_height_desktop": 90, "width": None}, format="json")
        self.assertEqual(slot_bad.status_code, 400)

    def test_legacy_placement_still_toggles(self):
        saved = AdPlacement.objects.get(key="saved-01")
        self.assertEqual((saved.format, saved.min_height_mobile), ("970x90", 100))
        r = self.admin.patch(f"/api/admin/ads/{saved.pk}/", {"active": True}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.admin.patch(f"/api/admin/ads/{saved.pk}/", {"active": False}, format="json").status_code, 200)

    def test_format_dimension_coherence_over_api(self):
        saved = AdPlacement.objects.get(key="saved-01")
        bad = self.admin.patch(f"/api/admin/ads/{saved.pk}/", {"format": "300x250", "width": 300, "min_height_desktop": 250, "min_height_tablet": 90, "min_height_mobile": 100}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertIn("min_height_tablet", bad.json())
        ok = self.admin.patch(f"/api/admin/ads/{saved.pk}/", {"format": "300x250", "width": 300, "min_height_desktop": 250, "min_height_tablet": 250, "min_height_mobile": 250}, format="json")
        self.assertEqual(ok.status_code, 200, ok.content)
        free = self.admin.patch(f"/api/admin/ads/{saved.pk}/", {"format": "responsive", "width": None, "min_height_desktop": 120, "min_height_tablet": 120, "min_height_mobile": 80}, format="json")
        self.assertEqual(free.status_code, 200, free.content)


class PhoneAndCampaignTests(AdTestBase):
    def test_phone_normalization(self):
        cases = {"47999990000": "(47) 99999-0000", "4733341234": "(47) 3334-1234", "(47) 99999-0000": "(47) 99999-0000", "47 9 9999-0000": "(47) 99999-0000",
                 "+55 47 99999-0000": "(47) 99999-0000", "5547999990000": "(47) 99999-0000", "": "", "  ": "", "+1 415 555 2671": "+14155552671",
                 "+351 912 345 678": "+351912345678", "00351912345678": "+351912345678"}
        for raw, expected in cases.items():
            self.assertEqual(ad_rules.clean_phone(raw), expected, raw)
        for bad in ("123", "47899990000", "(00) 99999-0000", "(47) 29999-0000", "abc", "47-9999-0000x", "+12", "+1234567890123456", "(47) 03334-1234"):
            with self.assertRaises(ValueError, msg=bad):
                ad_rules.clean_phone(bad)

    def test_phone_over_api_and_edit_of_existing(self):
        r = self.admin.post("/api/admin/ad-advertisers/", {"name": "Editora", "contact_name": "Ana", "email": "a@a.example", "phone": "47999990000"}, format="json")
        self.assertEqual((r.status_code, r.json()["phone"]), (201, "(47) 99999-0000"), r.content)
        pk = r.json()["id"]
        self.assertEqual(self.admin.patch(f"/api/admin/ad-advertisers/{pk}/", {"phone": "+44 20 7946 0958"}, format="json").json()["phone"], "+442079460958")
        self.assertEqual(self.admin.patch(f"/api/admin/ad-advertisers/{pk}/", {"phone": "12"}, format="json").status_code, 400)
        self.assertEqual(self.admin.post("/api/admin/ad-advertisers/", {"name": "Sem telefone", "contact_name": "Ana", "email": "a@a.example"}, format="json").status_code, 400)

    def test_campaign_kind_requires_advertiser(self):
        base = {"name": "Camp", "priority": 3, "weight": 1}
        for kind in ad_rules.KINDS_REQUIRING_ADVERTISER:
            r = self.admin.post("/api/admin/ad-campaigns/", {**base, "kind": kind}, format="json")
            self.assertEqual(r.status_code, 400, kind)
            self.assertIn("advertiser", r.json())
        for kind in ("own", "institutional", "book", "ebook", "course"):
            self.assertEqual(self.admin.post("/api/admin/ad-campaigns/", {**base, "kind": kind}, format="json").status_code, 201, kind)
        adv = Advertiser.objects.create(name="Editora")
        ok = self.admin.post("/api/admin/ad-campaigns/", {**base, "kind": "external", "advertiser": adv.pk}, format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        pk = ok.json()["id"]
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{pk}/", {"advertiser": None}, format="json").status_code, 400)
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{pk}/", {"kind": "own", "advertiser": None}, format="json").status_code, 200)
        self.assertEqual(self.admin.patch(f"/api/admin/ad-campaigns/{pk}/", {"state": "paused"}, format="json").status_code, 200)
