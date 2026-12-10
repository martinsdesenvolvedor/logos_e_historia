"""Linha do tempo · gerenciamento editorial (Etapa C, migration 0014): esquema aditivo, restrições, permissões por perfil,
visibilidade pública (autorização + original publicado + data conhecida), nascimento e falecimento, duplicidade, destaques
sem alterar a ordem, pré-visualização, integração com a Home e integridade referencial."""
from django.db import IntegrityError, transaction
from django.db.migrations.loader import MigrationLoader
from django.db.migrations.operations import CreateModel
from django.db.models.deletion import ProtectedError

from .models import Event, TimelineEntry
from .test_events import event
from .test_people import PeopleBase, person

URL = "/api/timeline/"
ADMIN = "/api/admin/timeline/"


def titles(data):
    return [r["title"] for r in data["results"]]


class TimelineEditorialTests(PeopleBase):
    def add(self, client, **body):
        return client.post(ADMIN, body, format="json")

    def test_migration_0014_is_purely_additive(self):
        migration = MigrationLoader(None, ignore_no_migrations=True).get_migration("articles", "0014_encyclopedia_timeline")
        self.assertEqual([type(op) for op in migration.operations], [CreateModel])
        self.assertEqual(migration.operations[0].name, "TimelineEntry")
        self.assertEqual(migration.dependencies, [("articles", "0013_encyclopedia_events")])

    def test_database_constraints_and_referential_integrity(self):
        ev, p = event(), person()
        with transaction.atomic(), self.assertRaises(IntegrityError):
            TimelineEntry.objects.create(kind="event", person=p)  # tipo incompatível com o registro
        TimelineEntry.objects.create(kind="event", event=ev)
        with transaction.atomic(), self.assertRaises(IntegrityError):
            TimelineEntry.objects.create(kind="event", event=ev)  # evento duplicado
        TimelineEntry.objects.create(kind="birth", person=p)
        TimelineEntry.objects.create(kind="death", person=p)  # mesma pessoa: dois marcos distintos
        with transaction.atomic(), self.assertRaises(IntegrityError):
            TimelineEntry.objects.create(kind="birth", person=p)
        with transaction.atomic(), self.assertRaises(IntegrityError):
            TimelineEntry.objects.create(kind="event", event=event(slug="outro"), priority=10)
        with self.assertRaises(ProtectedError):
            Event.objects.filter(pk=ev.pk).delete()  # PROTECT: o original não some deixando marcos órfãos
        self.assertEqual(self.admin.delete(f"/api/admin/events/{ev.pk}/").json()["code"], "in_use")
        self.assertEqual(self.admin.delete(f"/api/admin/people/{p.pk}/").json()["code"], "in_use")

    def test_permissions_by_profile(self):
        ev = event(status="published")
        editor = self.client_for(self.staff("Editor"))
        publisher = self.client_for(self.staff("Publicador", email="pub@example.com"))
        r = self.add(editor, kind="event", event=ev.pk, featured=True)
        self.assertEqual(r.status_code, 403)  # destaque: somente administrador
        r = self.add(editor, kind="event", event=ev.pk)
        self.assertEqual(r.status_code, 201, r.content)
        entry = r.json()
        self.assertEqual((entry["status"], entry["public"]), ("draft", False))  # sempre rascunho
        eid = entry["id"]
        self.assertEqual(editor.post(f"{ADMIN}{eid}/publish/").status_code, 403)
        self.assertEqual(editor.patch(f"{ADMIN}{eid}/", {"featured": True}, format="json").status_code, 403)
        self.assertEqual(publisher.post(f"{ADMIN}{eid}/publish/").status_code, 200)
        self.assertEqual(publisher.patch(f"{ADMIN}{eid}/", {"priority": 5}, format="json").status_code, 403)
        self.assertEqual(publisher.delete(f"{ADMIN}{eid}/").json()["code"], "unpublish_first")
        self.assertEqual(self.admin.patch(f"{ADMIN}{eid}/", {"featured": True, "priority": 9}, format="json").status_code, 200)
        self.assertEqual(self.admin.patch(f"{ADMIN}{eid}/", {"priority": 12}, format="json").status_code, 400)
        self.assertEqual(self.admin.patch(f"{ADMIN}{eid}/", {"event": event(slug="b").pk}, format="json").status_code, 400)  # alvo imutável
        self.assertEqual(publisher.post(f"{ADMIN}{eid}/unpublish/").status_code, 200)
        self.assertEqual(editor.delete(f"{ADMIN}{eid}/").status_code, 204)  # remove só o marco; o evento permanece
        self.assertTrue(Event.objects.filter(pk=ev.pk).exists())
        self.assertTrue(editor.get("/api/admin/session/").json()["modules"]["timeline"])
        reader = self.client_for(self.staff("Moderador", email="mod@example.com"))
        self.assertEqual(reader.get(ADMIN).status_code, 403)
        self.assertEqual(self.add(reader, kind="event", event=ev.pk).status_code, 403)

    def test_public_visibility_requires_authorization_published_source_and_known_date(self):
        ev = event(status="published")
        self.assertEqual(self.client.get(URL).json()["count"], 0)  # nada é promovido automaticamente
        self.assertIsNone(self.client.get(f"/api/events/{ev.slug}/").json()["timeline"])  # sem marco: o perfil não oferece o link
        eid = self.add(self.admin, kind="event", event=ev.pk).json()["id"]
        self.assertEqual(self.client.get(URL).json()["count"], 0)  # rascunho
        self.admin.post(f"{ADMIN}{eid}/publish/")
        self.assertEqual(titles(self.client.get(URL).json()), ["Concílio de Niceia"])
        self.assertEqual(self.client.get(f"/api/events/{ev.slug}/").json()["timeline"]["label"], "325 d.C.")  # “Ver na linha do tempo”
        self.assertEqual(self.client.get(f"{URL}scale/").json()["total"], 1)  # Home: chamada visível
        self.admin.post(f"/api/admin/events/{ev.pk}/unpublish/")  # despublicar o original oculta o marco
        self.assertEqual(self.client.get(URL).json()["count"], 0)
        self.assertEqual(self.client.get(f"{URL}scale/").json()["total"], 0)  # Home oculta a chamada
        self.assertEqual(self.admin.get(f"{ADMIN}{eid}/").json()["issues"], ["O registro original não está publicado."])
        self.admin.post(f"{ADMIN}{eid}/unpublish/")
        r = self.admin.post(f"{ADMIN}{eid}/publish/")
        self.assertEqual((r.status_code, r.json()["code"]), (400, "incomplete"))  # não autoriza original não publicado
        draft = person(slug="rascunho-p", birth_year=354, birth_precision="year")
        rid = self.add(self.admin, kind="birth", person=draft.pk).json()["id"]  # associar rascunho é permitido...
        self.assertEqual(self.admin.post(f"{ADMIN}{rid}/publish/").status_code, 400)  # ...autorizar, não

    def test_unknown_dates_are_rejected_and_never_public(self):
        sem = event(slug="sem-data", status="published", start_year=None, start_precision="")
        r = self.add(self.admin, kind="event", event=sem.pk)
        self.assertEqual(r.status_code, 400)
        self.assertIn("undated", r.json())
        p = person(status="published", birth_year=354, birth_precision="year")
        self.assertEqual(self.add(self.admin, kind="death", person=p.pk).status_code, 400)  # falecimento desconhecido
        entry = TimelineEntry.objects.create(kind="event", event=sem, status="published")  # se a data sumir depois do cadastro
        self.assertEqual(self.client.get(URL).json()["count"], 0)
        self.assertEqual(self.client.get(f"{URL}scale/").json()["undated"], 1)
        self.assertEqual(self.admin.get(f"{ADMIN}{entry.pk}/").json()["public"], False)

    def test_birth_and_death_are_distinct_markers_and_duplicates_are_blocked(self):
        p = person(name="Agostinho de Hipona", status="published", birth_year=354, birth_precision="year", death_year=430, death_precision="year")
        ev = event(status="published", start_year=400, kind="council")
        for body in ({"kind": "death", "person": p.pk}, {"kind": "birth", "person": p.pk}, {"kind": "event", "event": ev.pk}):
            r = self.add(self.admin, **body)
            self.assertEqual(r.status_code, 201, r.content)
            self.admin.post(f"{ADMIN}{r.json()['id']}/publish/")
        dup = self.add(self.admin, kind="birth", person=p.pk)
        self.assertEqual(dup.status_code, 400)
        self.assertIn("nascimento", dup.json()["duplicate"][0])
        self.assertEqual(self.add(self.admin, kind="event", event=ev.pk).status_code, 400)
        self.assertEqual(self.add(self.admin, kind="event", person=p.pk).status_code, 400)  # tipo incompatível
        rows = self.client.get(URL).json()["results"]
        self.assertEqual([(r["title"], r["type_label"], r["date"]["label"]) for r in rows],
                         [("Agostinho de Hipona", "Nascimento", "354 d.C."), ("Concílio de Niceia", "Concílio ou sínodo", "400 d.C."), ("Agostinho de Hipona", "Falecimento", "430 d.C.")])
        self.assertEqual(len({r["entry"] for r in rows}), 3)
        self.assertEqual({r["id"] for r in rows if r["type"] == "person"}, {p.pk})  # o mesmo registro original
        self.assertEqual(titles(self.client.get(f"{URL}?tipo=falecimento").json()), ["Agostinho de Hipona"])
        self.assertEqual(self.client.get(f"{URL}?tipo=personagem").json()["count"], 2)
        found = self.admin.get(f"/api/admin/lookup/people/?q=agostinho&timeline=1").json()[0]["timeline"]
        self.assertEqual((found["available"], sorted(found["existing"])), ({"birth": True, "death": True, "life": True}, ["birth", "death"]))

    def test_highlights_and_priority_do_not_change_chronological_order(self):
        first, later = event(slug="a", title="Primeiro", status="published", start_year=100), event(slug="b", title="Depois", status="published", start_year=900)
        ids = [self.add(self.admin, kind="event", event=e.pk).json()["id"] for e in (first, later)]
        for pk in ids:
            self.admin.post(f"{ADMIN}{pk}/publish/")
        self.admin.patch(f"{ADMIN}{ids[1]}/", {"featured": True, "priority": 9}, format="json")
        rows = self.client.get(URL).json()["results"]
        self.assertEqual([(r["title"], r["featured"], r["priority"]) for r in rows], [("Primeiro", False, 0), ("Depois", True, 9)])
        self.assertEqual(Event.objects.get(pk=later.pk).start_year, 900)  # datas históricas intactas
        listing = self.admin.get(f"{ADMIN}?featured=1").json()["results"]
        self.assertEqual([r["id"] for r in listing], [ids[1]])

    def test_admin_listing_filters_and_preview(self):
        a = event(slug="a", title="Concílio de Niceia", status="published", start_year=325, kind="council", period=self.period)
        b = event(slug="b", title="Reforma Protestante", status="published", start_year=1517, kind="religious")
        rascunho = event(slug="c", title="Rascunho", start_year=700)
        ia = self.add(self.admin, kind="event", event=a.pk).json()["id"]
        self.add(self.admin, kind="event", event=b.pk)
        self.add(self.admin, kind="event", event=rascunho.pk)
        self.admin.post(f"{ADMIN}{ia}/publish/")
        listing = self.admin.get(ADMIN).json()
        self.assertEqual([r["source"]["title"] for r in listing["results"]], ["Concílio de Niceia", "Rascunho", "Reforma Protestante"])  # cronológica
        self.assertEqual(listing["results"][0]["source"]["admin_url"], f"/painel-admin/eventos/{a.pk}/editar")
        self.assertEqual([r["id"] for r in self.admin.get(f"{ADMIN}?visibility=public").json()["results"]], [ia])
        self.assertEqual(self.admin.get(f"{ADMIN}?visibility=hidden").json()["count"], 2)
        self.assertEqual(self.admin.get(f"{ADMIN}?period={self.period.pk}").json()["count"], 1)
        self.assertEqual(self.admin.get(f"{ADMIN}?search=reforma").json()["count"], 1)
        self.assertEqual(self.admin.get(f"{ADMIN}?de=1500").json()["count"], 1)
        preview = self.admin.get(f"{ADMIN}preview/").json()
        self.assertEqual([(r["title"], r["authorized"]) for r in preview["results"]], [("Concílio de Niceia", True), ("Reforma Protestante", False)])  # rascunho do original: fora
        self.assertEqual(preview["scale"]["total"], 2)
        self.assertEqual(titles(self.admin.get(f"{ADMIN}preview/?modo=publico").json()), ["Concílio de Niceia"])
        self.assertEqual(self.client.get(f"{ADMIN}preview/").status_code, 401)
        self.assertEqual(self.client.get(URL).json()["count"], 1)  # a pré-visualização não altera o público
