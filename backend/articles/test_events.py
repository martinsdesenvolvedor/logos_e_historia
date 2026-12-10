"""Eventos históricos (Etapa B): datas e intervalos, painel (rascunho, publicação, permissões, relações), API pública,
integração com Personagens e catálogo publicitário idempotente. Dados descartáveis."""
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models.deletion import ProtectedError

from .historical import date_bounds, interval_error
from .models import (
    AcademicReference, AdPlacement, Article, Book, Event, EventArticle, EventBook, EventPerson, EventReference, EventRelation, Person,
)
from .test_people import CONFIRM, PeopleBase, person


def event(**kw):
    data = dict(title="Concílio de Niceia", slug=kw.pop("slug", "niceia"), summary="Primeiro concílio ecumênico.", historical_context="<p>Texto</p>",
                start_year=325, start_precision="year")
    data.update(kw)
    return Event.objects.create(**data)


def d(year, precision="year", month=None, day=None, approx=False):
    return {"year": year, "precision": precision, "month": month, "day": day, "approx": approx}


class EventDateTests(PeopleBase):
    def test_bounds_follow_precision_and_uncertainty(self):
        self.assertEqual(date_bounds(d(1550, "century")), (15010000, 16009999))  # século XVI inteiro
        self.assertEqual(date_bounds(d(1520, "decade")), (15200000, 15299999))
        self.assertEqual(date_bounds(d(-44, "year")), (-430000, -420001))  # 44 a.C. = ano astronômico -43
        self.assertEqual(date_bounds(d(325, approx=True))[0], 3150000)
        self.assertIsNone(date_bounds(d(None, "")))

    def test_interval_validation_considers_precision(self):
        self.assertTrue(interval_error(d(1517), d(1500)))
        self.assertFalse(interval_error(d(1550, "century"), d(1517)))  # século XVI contém 1517: não há contradição
        self.assertFalse(interval_error(d(1520, approx=True), d(1515)))  # “c. 1520” admite 1515
        self.assertTrue(interval_error(d(1, "year"), d(-1, "year")))  # 1 a.C. antes de 1 d.C. (sem ano zero)
        self.assertFalse(interval_error(d(None, ""), d(1500)))  # data desconhecida não é inventada nem bloqueia
        e = Event(title="X", slug="x", summary="s", start_year=1517, start_precision="year", end_year=1500, end_precision="year")
        with self.assertRaises(ValidationError) as ctx:
            e.full_clean()
        self.assertIn("end_year", ctx.exception.message_dict)

    def test_sort_keys_and_search_text(self):
        e = event(start_year=-44, start_precision="year", location="Roma", slug="cesar", title="Morte de César")
        self.assertEqual(e.start_sort, -430000)
        self.assertIn("roma", e.search_text)
        self.assertIsNone(event(slug="sem-data", start_year=None, start_precision="").start_sort)


class EventModelTests(PeopleBase):
    def test_no_self_relation_no_duplicates_and_protected_links(self):
        a, b = event(), event(title="Concílio de Éfeso", slug="efeso", start_year=431)
        with self.assertRaises(IntegrityError), transaction.atomic():
            EventRelation.objects.create(event=a, related=a)
        EventRelation.objects.create(event=a, related=b, kind="consequence")
        with self.assertRaises(IntegrityError), transaction.atomic():
            EventRelation.objects.create(event=a, related=b, kind="related")
        ref = AcademicReference.objects.create(authors="KELLY, J. N. D.", title="Early Christian Creeds")
        EventReference.objects.create(event=a, reference=ref)
        book = Book.objects.create(title="Livro", author="Autor", slug="livro", short_description="x", affiliate_url="https://x.test/a")
        EventBook.objects.create(event=a, book=book)
        p = person()
        EventPerson.objects.create(event=a, person=p, role="participante")
        for obj in (ref, book, p):
            with self.assertRaises(ProtectedError):
                obj.delete()
        a.period = self.period
        a.save()
        with self.assertRaises(ProtectedError):
            self.period.delete()
        a.delete()  # o evento leva consigo apenas os vínculos
        self.assertTrue(Book.objects.filter(pk=book.pk).exists())
        self.assertFalse(EventRelation.objects.exists())

    def test_events_ads_catalog_is_idempotent_and_disabled(self):
        from .ad_positions import ensure_module_positions
        ensure_module_positions()
        before = AdPlacement.objects.count()
        self.assertEqual(ensure_module_positions(), [])
        ads = AdPlacement.objects.filter(key__startswith="events-")
        self.assertEqual(sorted(ads.values_list("key", flat=True)), ["events-01", "events-02", "events-03"])
        self.assertFalse(ads.filter(active=True).exists())
        self.assertEqual(AdPlacement.objects.count(), before)
        AdPlacement.objects.filter(key="events-02").delete()
        self.assertEqual(ensure_module_positions(), ["events-02"])  # recria só o que falta


class EventAdminTests(PeopleBase):
    def payload(self, **kw):
        data = {"title": "Reforma Protestante", "summary": "Movimento religioso do século XVI.", "historical_context": "<p>Contexto</p>", "kind": "religious",
                "period": self.period.pk, "areas": [self.area.pk], "location": "Europa",
                "start_year": 1517, "start_precision": "year", "end_year": 1550, "end_precision": "century"}
        data.update(kw)
        return data

    def test_create_is_draft_with_slug_dates_and_interval_validation(self):
        r = self.admin.post("/api/admin/events/", self.payload(status="published"), format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()["status"], r.json()["slug"]), ("draft", "reforma-protestante"))
        r = self.admin.post("/api/admin/events/", self.payload(end_year=1500, end_precision="year"), format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("end_year", r.json())
        self.assertEqual(self.admin.post("/api/admin/events/", self.payload(start_year=0), format="json").status_code, 400)  # não há ano zero
        self.assertEqual(self.admin.post("/api/admin/events/", self.payload(title=""), format="json").status_code, 400)

    def test_publish_flow_and_published_edit_rules(self):
        eid = self.admin.post("/api/admin/events/", self.payload(historical_context=""), format="json").json()["id"]
        r = self.admin.post(f"/api/admin/events/{eid}/publish/")
        self.assertEqual(r.status_code, 400)  # exige ao menos uma seção de texto
        self.admin.patch(f"/api/admin/events/{eid}/", {"causes": "<p>Causas</p>"}, format="json")
        self.assertEqual(self.admin.post(f"/api/admin/events/{eid}/publish/").json()["status"], "published")
        self.assertEqual(self.admin.patch(f"/api/admin/events/{eid}/", {"summary": "Novo"}, format="json").json()["code"], "confirmation_required")
        self.assertEqual(self.admin.patch(f"/api/admin/events/{eid}/", {"summary": "Novo"}, format="json", **CONFIRM).status_code, 200)
        self.assertEqual(self.admin.delete(f"/api/admin/events/{eid}/").json()["code"], "unpublish_first")
        self.admin.post(f"/api/admin/events/{eid}/unpublish/")
        self.assertEqual(self.admin.delete(f"/api/admin/events/{eid}/").status_code, 204)

    def test_edit_conflict_revisions_and_preview(self):
        data = self.admin.post("/api/admin/events/", self.payload(), format="json").json()
        eid, stamp = data["id"], data["updated_at"]
        self.assertEqual(self.admin.patch(f"/api/admin/events/{eid}/", {"causes": "<p>V2</p>", "expected_updated_at": stamp}, format="json").status_code, 200)
        self.assertEqual(self.admin.patch(f"/api/admin/events/{eid}/", {"causes": "<p>V3</p>", "expected_updated_at": stamp}, format="json").json()["code"], "edit_conflict")
        self.assertEqual(len(self.admin.get(f"/api/admin/events/{eid}/revisions/").json()), 1)
        r = self.admin.post("/api/admin/events/preview/", {**self.payload(), "id": eid, "development": "<p onclick='x()'>Dev</p>"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["range"], "1517 – século XVI")
        self.assertNotIn("onclick", r.json()["development"])
        self.assertEqual(Event.objects.get(pk=eid).development, "")  # pré-visualização não grava

    def test_permissions_by_profile(self):
        editor = self.client_for(self.staff("Editor"))
        publisher = self.client_for(self.staff("Publicador", email="pub@example.com"))
        eid = editor.post("/api/admin/events/", self.payload(), format="json").json()["id"]
        self.assertEqual(editor.patch(f"/api/admin/events/{eid}/", {"summary": "Rascunho editado"}, format="json").status_code, 200)
        self.assertEqual(editor.put(f"/api/admin/events/{eid}/relations/people/", {"items": [{"target": person().pk, "role": "reformador"}]}, format="json").status_code, 200)
        self.assertEqual(editor.post(f"/api/admin/events/{eid}/publish/").status_code, 403)
        self.assertEqual(publisher.post(f"/api/admin/events/{eid}/publish/").status_code, 200)
        self.assertEqual(editor.patch(f"/api/admin/events/{eid}/", {"summary": "X"}, format="json", **CONFIRM).status_code, 403)
        self.assertEqual(publisher.post(f"/api/admin/events/{eid}/unpublish/").status_code, 200)
        for client in (editor, publisher):
            self.assertEqual(client.delete(f"/api/admin/events/{eid}/").status_code, 403)  # exclusão definitiva: só administrador
            self.assertEqual(client.post("/api/admin/books/", {"title": "T", "author": "A", "short_description": "x", "affiliate_url": "https://x.test/a"}, format="json").status_code, 403)
            self.assertEqual(client.get("/api/admin/lookup/events/?q=reforma").status_code, 200)
        reader = self.client_for(self.staff("Moderador", email="mod@example.com"))
        self.assertEqual(reader.get("/api/admin/events/").status_code, 403)
        self.assertEqual(reader.post("/api/admin/events/", self.payload(), format="json").status_code, 403)

    def test_relations_dedupe_self_roles_and_reciprocal_coherence(self):
        reforma = event(title="Reforma Protestante", slug="reforma", start_year=1517)
        trento = event(title="Concílio de Trento", slug="trento", start_year=1545)
        lutero = person(name="Martinho Lutero", slug="lutero")
        art = Article.objects.create(theme=self.theme, title="Artigo", slug="artigo", excerpt="R", content="<p>x</p>")
        base = f"/api/admin/events/{reforma.pk}/relations"
        self.assertEqual(self.admin.put(f"{base}/events/", {"items": [{"target": reforma.pk, "kind": "related"}]}, format="json").status_code, 400)
        r = self.admin.put(f"{base}/events/", {"items": [{"target": trento.pk, "kind": "consequence"}, {"target": trento.pk, "kind": "related"}]}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(len(r.json()), 1)
        self.assertEqual(self.admin.put(f"{base}/events/", {"items": [{"target": trento.pk, "kind": "invalido"}]}, format="json").status_code, 400)
        back = f"/api/admin/events/{trento.pk}/relations/events/"
        self.assertEqual(self.admin.put(back, {"items": [{"target": reforma.pk, "kind": "consequence"}]}, format="json").status_code, 400)  # incoerente
        self.assertEqual(self.admin.put(back, {"items": [{"target": reforma.pk, "kind": "antecedent"}]}, format="json").status_code, 200)
        r = self.admin.put(f"{base}/people/", {"items": [{"target": lutero.pk, "role": "reformador"}]}, format="json")
        self.assertEqual(r.json()[0]["role"], "reformador")
        self.admin.put(f"{base}/articles/", {"items": [{"target": art.pk}]}, format="json")
        self.assertEqual(EventArticle.objects.filter(event=reforma).count(), 1)
        self.assertEqual(self.admin.delete(f"/api/admin/events/{trento.pk}/").json()["code"], "in_use")  # Reforma aponta para Trento
        self.assertEqual(self.admin.delete(f"/api/admin/people/{lutero.pk}/").json()["code"], "in_use")  # personagem vinculado a evento


class EventPublicTests(PeopleBase):
    def test_list_only_published_search_filters_order_and_pagination(self):
        a = event(status="published", period=self.period, featured=True, kind="council", start_year=325)
        event(title="Reforma Protestante", slug="reforma", status="published", kind="religious", start_year=1517, location="Wittenberg")
        event(title="Concílio de Éfeso", slug="efeso", status="published", kind="council", start_year=431)
        event(title="Sem data", slug="sem-data", status="published", start_year=None, start_precision="")
        event(title="Rascunho", slug="rascunho")
        data = self.client.get("/api/events/").json()
        self.assertEqual(data["count"], 4)
        self.assertNotIn("Rascunho", [r["title"] for r in data["results"]])
        self.assertEqual(self.client.get("/api/events/?q=CONCILIO efeso").json()["count"], 1)  # sem acentos, todas as palavras
        self.assertEqual(self.client.get("/api/events/?q=wittenberg").json()["count"], 1)
        self.assertEqual(self.client.get("/api/events/?periodo=antiguidade-tardia").json()["count"], 1)
        self.assertEqual(self.client.get("/api/events/?tipo=council").json()["count"], 2)
        self.assertEqual(self.client.get("/api/events/?tipo=inexistente").json()["count"], 4)
        self.assertEqual(self.client.get("/api/events/?destaque=1").json()["results"][0]["id"], a.pk)
        chrono = [r["title"] for r in self.client.get("/api/events/?ordem=cronologia").json()["results"]]
        self.assertEqual(chrono, ["Concílio de Niceia", "Concílio de Éfeso", "Reforma Protestante", "Sem data"])  # desconhecidas ao final
        page = self.client.get("/api/events/?page_size=2&page=2").json()
        self.assertEqual((len(page["results"]), page["count"]), (2, 4))
        self.assertEqual(self.client.get("/api/events/rascunho/").status_code, 404)
        kinds = {k["value"]: k["count"] for k in self.client.get("/api/events/kinds/").json()}
        self.assertEqual(kinds.get("council"), 2)
        self.assertEqual(self.client.get("/api/periods/").json()[0]["events_count"], 1)

    def test_detail_shows_only_published_relations_with_inverse_kinds(self):
        reforma = event(title="Reforma Protestante", slug="reforma", status="published", start_year=1517)
        trento = event(title="Concílio de Trento", slug="trento", status="published", start_year=1545)
        draft = event(title="Rascunho", slug="rascunho")
        EventRelation.objects.create(event=trento, related=reforma, kind="antecedent")
        EventRelation.objects.create(event=reforma, related=draft, kind="related")
        lutero = person(name="Martinho Lutero", slug="lutero", status="published")
        oculto = person(name="Oculto", slug="oculto")
        EventPerson.objects.create(event=reforma, person=lutero, role="reformador")
        EventPerson.objects.create(event=reforma, person=oculto)
        book = Book.objects.create(title="Inativo", author="A", slug="inativo", short_description="x", affiliate_url="https://x.test/a", active=False)
        EventBook.objects.create(event=reforma, book=book)
        data = self.client.get("/api/events/reforma/").json()
        self.assertEqual([(e["title"], e["relation"]) for e in data["events"]], [("Concílio de Trento", "consequence")])  # inverso do antecedente
        self.assertEqual([(p["name"], p["role"]) for p in data["people"]], [("Martinho Lutero", "reformador")])
        self.assertEqual(data["books"], [])
        self.assertEqual(data["url"], "/eventos/reforma")

    def test_person_page_lists_published_events_only(self):
        lutero = person(name="Martinho Lutero", slug="lutero", status="published")
        EventPerson.objects.create(event=event(title="Reforma Protestante", slug="reforma", status="published", start_year=1517), person=lutero, role="reformador")
        EventPerson.objects.create(event=event(title="Rascunho", slug="rascunho"), person=lutero)
        data = self.client.get("/api/people/lutero/").json()
        self.assertEqual([(e["title"], e["role"], e["url"]) for e in data["events"]], [("Reforma Protestante", "reformador", "/eventos/reforma")])

    def test_home_feed_is_empty_without_published_events(self):
        event(title="Rascunho", slug="rascunho")
        self.assertEqual(self.client.get("/api/events/?page_size=6").json()["results"], [])  # a Home oculta a seção
