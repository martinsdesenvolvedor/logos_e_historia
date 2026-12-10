"""Melhorias 31 (contato obrigatório do anunciante) e 32 (pesquisa, filtros e paginação de anunciantes e campanhas)."""
from datetime import timedelta

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from .models import AdCampaign, Advertiser
from .test_ads_campaigns import AdTestBase

URL = "/api/admin/ad-advertisers/"
CAMPAIGNS = "/api/admin/ad-campaigns/"
FULL = {"name": "Editora Aurora", "contact_name": "Ana Lima", "email": "ana@aurora.example", "phone": "47999990000"}
REQUIRED = ("name", "contact_name", "email", "phone")


class AdvertiserRequiredFieldsTests(AdTestBase):
    def post(self, **changes):
        return self.admin.post(URL, {**FULL, **changes}, format="json")

    def test_complete_without_optional_fields(self):
        r = self.post()
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()["phone"], r.json()["trade_name"], r.json()["website"], r.json()["notes"]), ("(47) 99999-0000", "", "", ""))

    def test_each_required_field_missing_blank_or_spaces(self):
        for field in REQUIRED:
            for label, body in (("ausente", {k: v for k, v in FULL.items() if k != field}), ("vazio", {**FULL, field: ""}),
                                ("espaços", {**FULL, field: "   "}), ("nulo", {**FULL, field: None})):
                r = self.admin.post(URL, body, format="json")
                self.assertEqual(r.status_code, 400, f"{field} {label}")
                self.assertEqual(list(r.json()), [field], f"{field} {label}: {r.json()}")
        self.assertEqual(Advertiser.objects.count(), 0)

    def test_all_errors_at_once(self):
        r = self.admin.post(URL, {}, format="json")
        self.assertEqual(sorted(r.json()), sorted(REQUIRED))

    def test_invalid_email_phone_and_international(self):
        for bad in ("ana", "ana@", "ana@dominio", "a b@x.com"):
            self.assertEqual(list(self.post(email=bad).json()), ["email"], bad)
        for bad in ("12", "abc", "(00) 99999-0000", "(47) 89999-0000", "()"):
            self.assertEqual(list(self.post(phone=bad).json()), ["phone"], bad)
        self.assertEqual(self.post(phone="+44 20 7946 0958").json()["phone"], "+442079460958")
        self.assertEqual(self.post(phone="4733341234").json()["phone"], "(47) 3334-1234")

    def test_edit(self):
        pk = self.post().json()["id"]
        self.assertEqual(self.admin.patch(f"{URL}{pk}/", {"contact_name": "Bia"}, format="json").status_code, 200)
        for field in REQUIRED:
            r = self.admin.patch(f"{URL}{pk}/", {field: "  "}, format="json")
            self.assertEqual((r.status_code, list(r.json())), (400, [field]))
        self.assertEqual(Advertiser.objects.get(pk=pk).contact_name, "Bia")

    def test_legacy_incomplete_record(self):
        old = Advertiser.objects.create(name="Antigo")
        # continua listado e pode ser desativado/reativado sem inventar dados
        self.assertEqual(self.admin.get(URL).json()["results"][0]["name"], "Antigo")
        self.assertEqual(self.admin.patch(f"{URL}{old.pk}/", {"active": False}, format="json").status_code, 200)
        # qualquer outra alteração exige completar o contato
        r = self.admin.patch(f"{URL}{old.pk}/", {"trade_name": "Novo"}, format="json")
        self.assertEqual((r.status_code, sorted(r.json())), (400, ["contact_name", "email", "phone"]))
        old.refresh_from_db()
        self.assertEqual((old.trade_name, old.email, old.active), ("", "", False))
        r = self.admin.patch(f"{URL}{old.pk}/", {"trade_name": "Novo", "contact_name": "C", "email": "c@c.example", "phone": "47999990000"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)


class AdvertiserListingTests(AdTestBase):
    def make(self, n, prefix="Anunciante", **kwargs):
        Advertiser.objects.bulk_create([Advertiser(name=f"{prefix} {i:03d}", **kwargs) for i in range(n)])

    def get(self, query=""):
        return self.admin.get(URL + query)

    def test_sizes_and_totals(self):
        for total in (0, 1, 10, 11, 25, 53):
            Advertiser.objects.all().delete()
            self.make(total)
            data = self.get().json()
            self.assertEqual((data["count"], len(data["results"]), data["next"] is not None), (total, min(total, 10), total > 10), total)
            for size in (10, 25, 50):
                self.assertEqual(len(self.get(f"?page_size={size}").json()["results"]), min(total, size))

    def test_pages_are_stable_without_duplicates(self):
        self.make(30)
        self.make(25, prefix="Repetido")
        Advertiser.objects.filter(name__startswith="Repetido").update(name="mesmo nome")  # desempate por id
        seen = []
        for page in range(1, 7):
            seen += [row["id"] for row in self.get(f"?page={page}").json()["results"]]
        self.assertEqual((len(seen), len(set(seen))), (55, 55))
        names = [row["name"] for row in self.get("?page_size=50").json()["results"]]
        self.assertEqual(names, sorted(names, key=str.lower))

    def test_search_whole_base_and_status_filter(self):
        self.make(40)
        Advertiser.objects.create(name="Zeta Razão", trade_name="Marca Única", contact_name="Pessoa Rara", email="raro@zeta.example", active=False)
        for term in ("zeta", "marca única", "pessoa rara", "raro@zeta"):
            self.assertEqual([r["name"] for r in self.get(f"?q={term}").json()["results"]], ["Zeta Razão"], term)
        self.assertEqual(self.get("?q=inexistente").json()["count"], 0)
        self.assertEqual((self.get("?active=true").json()["count"], self.get("?active=false").json()["count"], self.get("?active=x").json()["count"]), (40, 1, 41))
        self.assertEqual((self.get("?q=zeta&active=true").json()["count"], self.get("?q=zeta&active=false").json()["count"]), (0, 1))

    def test_invalid_parameters(self):
        self.make(60)
        for size in ("abc", "0", "-5", ""):
            self.assertEqual(len(self.get(f"?page_size={size}").json()["results"]), 10, size)
        self.assertEqual(len(self.get("?page_size=100000").json()["results"]), 50)
        for page in ("0", "-1", "abc", "999"):
            self.assertEqual(self.get(f"?page={page}").status_code, 404, page)

    def test_constant_queries_and_choices(self):
        self.make(3)
        with CaptureQueriesContext(connection) as few:
            self.get("?page_size=50")
        self.make(40, prefix="Mais")
        with CaptureQueriesContext(connection) as many:
            self.get("?page_size=50")
        self.assertEqual(len(few), len(many))
        rows = self.admin.get(URL + "choices/").json()
        self.assertEqual((len(rows), sorted(rows[0])), (43, ["active", "id", "name", "trade_name"]))

    def test_permissions(self):
        editor = self.client_for(self.staff("Editor"))
        for url in (URL + "choices/", URL + "?page=1", CAMPAIGNS + "choices/", CAMPAIGNS + "?effective=active"):
            self.assertEqual(editor.get(url).status_code, 403, url)
            self.assertIn(self.anon.get(url).status_code, (401, 403), url)


class CampaignListingTests(AdTestBase):
    def get(self, query=""):
        return self.admin.get(CAMPAIGNS + query)

    def test_effective_state_filter_matches_model(self):
        now = timezone.now()
        day = timedelta(days=1)
        cases = [("draft", {}), ("paused", {}), ("archived", {}), ("active", {}), ("active", {"starts_at": now + day}),
                 ("active", {"ends_at": now - day}), ("active", {"starts_at": now - day, "ends_at": now + day}),
                 ("paused", {"ends_at": now - day})]
        for i, (state, window) in enumerate(cases):
            AdCampaign.objects.create(name=f"C{i}", kind="own", state=state, **window)
        total = 0
        for value in ("draft", "scheduled", "active", "paused", "ended", "archived"):
            expected = sorted(c.pk for c in AdCampaign.objects.all() if c.effective_state() == value)
            rows = self.get(f"?effective={value}&page_size=50").json()["results"]
            self.assertEqual(sorted(r["id"] for r in rows), expected, value)
            self.assertTrue(all(r["effective_state"] == value for r in rows))
            total += len(rows)
        self.assertEqual((total, self.get("?effective=qualquer").json()["count"]), (len(cases), len(cases)))

    def test_pagination_search_and_order(self):
        adv = Advertiser.objects.create(name="Razão Social Ltda", trade_name="Selo Boreal")
        AdCampaign.objects.bulk_create([AdCampaign(name=f"Campanha {i:03d}", kind="own") for i in range(55)])
        AdCampaign.objects.create(name="Zênite", advertiser=adv, kind="external", state="paused")
        data = self.get().json()
        self.assertEqual((data["count"], len(data["results"]), data["results"][0]["name"]), (56, 10, "Campanha 000"))
        seen = []
        for page in range(1, 7):
            seen += [row["id"] for row in self.get(f"?page={page}").json()["results"]]
        self.assertEqual((len(seen), len(set(seen))), (56, 56))
        for term in ("zênite", "razão social", "selo boreal"):
            self.assertEqual([r["name"] for r in self.get(f"?q={term}").json()["results"]], ["Zênite"], term)
        self.assertEqual((self.get("?q=zênite&effective=paused").json()["count"], self.get("?q=zênite&effective=draft").json()["count"]), (1, 0))
        self.assertEqual(self.get("?q=nada").json()["count"], 0)
        self.assertEqual(self.get("?page=99").status_code, 404)
        self.assertEqual(len(self.get("?page_size=999").json()["results"]), 50)
        self.assertEqual(self.get("?advertiser=abc").status_code, 200)

    def test_constant_queries(self):
        self.campaign("A")
        with CaptureQueriesContext(connection) as few:
            self.get("?page_size=50")
        for i in range(8):
            self.campaign(f"B{i}")
        with CaptureQueriesContext(connection) as many:
            self.get("?page_size=50")
        self.assertEqual(len(few), len(many), [q["sql"][:80] for q in many.captured_queries])
        row = self.get("?q=A").json()["results"][0]
        self.assertEqual(row["creatives_count"], {"total": 1, "active": 1})
