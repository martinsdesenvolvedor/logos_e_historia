"""Documentos históricos (Etapa E, migration 0016): modelagem aditiva, direitos por aspecto aplicados no backend,
proteção dos arquivos privados e segurança dos envios, transcrição/tradução identificadas, datas, pesquisa e filtros,
relações (recíprocas, só o publicado, integridade), referências e livros, ciclo editorial, permissões, Home e publicidade."""
import shutil
import tempfile
from datetime import date
from pathlib import Path

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.db.migrations.loader import MigrationLoader
from django.test import override_settings

from .models import (
    AcademicReference, AdPlacement, Book, DocumentBook, DocumentEvent, DocumentGlossary, DocumentPerson, DocumentReference, DocumentRelation,
    DocumentType, HistoricalDocument,
)
from .test_events import event
from .test_glossary import term
from .test_pdf_security import build_pdf
from .test_people import CONFIRM, PeopleBase, person

URL = "/api/documents/"
ADMIN = "/api/admin/documents/"
PDF = build_pdf()  # PDF mínimo válido: a Etapa F passou a exigir estrutura íntegra (parser estrito)
CLEAR = dict(verified_on=date(2026, 12, 1), evidence="Termos do acervo consultados.")


def rights(prefix, status="public_domain", **kw):
    data = {f"{prefix}_rights": status, **{f"{prefix}_{k}": v for k, v in CLEAR.items()}}
    data.update({f"{prefix}_{k}": v for k, v in kw.items()})
    return data


def doc(title="Carta aos Romanos", slug=None, **kw):
    data = dict(title=title, slug=slug or title.lower().replace(" ", "-"), summary=f"Resumo de {title}.", introduction="<p>Introdução.</p>")
    data.update(kw)
    return HistoricalDocument.objects.create(**data)


def titles(data):
    return [r["title"] for r in data["results"]]


def upload(name="Carta Antiga.pdf", content=PDF):
    return SimpleUploadedFile(name, content, content_type="application/pdf")


class DocumentBase(PeopleBase):
    def setUp(self):
        super().setUp()
        self.files = tempfile.mkdtemp()
        self.override = override_settings(DOCUMENT_FILES_ROOT=self.files)
        self.override.enable()
        self.carta = DocumentType.objects.create(name="Carta", slug="carta", order=1)
        self.credo = DocumentType.objects.create(name="Credo", slug="credo", order=2)

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.files, ignore_errors=True)
        super().tearDown()


class DocumentTests(DocumentBase):
    def test_migration_0016_is_purely_additive(self):
        migration = MigrationLoader(None, ignore_no_migrations=True).get_migration("articles", "0016_encyclopedia_documents")
        self.assertEqual(migration.dependencies, [("articles", "0015_encyclopedia_glossary")])
        self.assertEqual(sum(type(op).__name__ == "CreateModel" for op in migration.operations), 10)
        self.assertTrue(all(type(op).__name__ in {"CreateModel", "AddIndex", "AddConstraint"} for op in migration.operations))

    def test_rights_gate_texts_image_and_search(self):
        d = doc(status="published", original_text="<p>Paulus servus</p>", transcription="<p>PAVLVS SERVVS</p>", transcription_author="Editor X",
                translation="<p>Paulo, servo misericordioso</p>", translation_kind="modern", translation_author="Tradutor Y", cover_asset=None)
        body = self.client.get(f"{URL}carta-aos-romanos/").json()
        self.assertEqual((body["original_text"], body["transcription"], body["translation"]), (None, None, None))  # direitos não verificados
        self.assertEqual(set(body["withheld"]), {"original_text", "transcription", "translation"})
        self.assertEqual(self.client.get(f"{URL}?q=misericordioso").json()["count"], 0)  # texto não autorizado não é indexado
        for status, extra, visible in (("non_commercial", {}, False), ("restricted", {}, False), ("cc_by", {}, False),  # BY exige crédito e link
                                       ("cc_by", {"credit": "Tradutor Y", "license_url": "https://creativecommons.org/licenses/by/4.0/"}, True),
                                       ("public_domain", {"verified_on": None}, False), ("public_domain", {"evidence": ""}, False), ("own", {"evidence": ""}, True)):
            HistoricalDocument.objects.filter(pk=d.pk).update(**{f"translation_{k}": "" for k in ("credit", "license_url")})
            d.refresh_from_db()
            for k, v in rights("translation", status, **extra).items():
                setattr(d, k, v)
            d.save()
            got = self.client.get(f"{URL}carta-aos-romanos/").json()["translation"]
            self.assertEqual(got is not None, visible, (status, extra))
        self.assertEqual(self.client.get(f"{URL}?q=misericordioso").json()["count"], 1)
        self.assertEqual(self.client.get(f"{URL}carta-aos-romanos/").json()["translation"]["kind_label"], "Tradução moderna")
        from .models import MediaAsset
        asset = MediaAsset.objects.create(file="library/x.webp", width=10, height=10, sha256="a" * 64)
        d.cover_asset, d.image_kind = asset, "facsimile"
        d.save()
        self.assertIsNone(self.client.get(f"{URL}carta-aos-romanos/").json()["image"])  # fac-símile sem direitos de imagem
        d.image_kind = "contextual"
        d.save()
        self.assertEqual(self.client.get(f"{URL}carta-aos-romanos/").json()["image"]["kind_label"], "Ilustração contextual")
        public = {r["aspect"]: r["public"] for r in self.client.get(f"{URL}carta-aos-romanos/").json()["rights"]}
        self.assertEqual((public["translation"], public["transcription"]), (True, False))
        self.assertNotIn("evidence", str(self.client.get(f"{URL}carta-aos-romanos/").json()["rights"]))  # evidência interna não é publicada

    def test_private_files_upload_security_and_download_gate(self):
        d = doc(doc_type=self.carta, source_url="https://acervo.test/carta", accessed_on=date(2026, 12, 1))
        url = f"{ADMIN}{d.pk}/file/"
        for name, content, reason in (("a.txt", PDF, "extensão"), ("a.pdf", b"<html><script>x</script></html>", "formato real"),
                                      ("a.pdf", b"MZ\x90\x00" + PDF, "executável"), ("a.pdf", PDF[:-7], "incompleto"),
                                      ("a.pdf", PDF.replace(b"/Catalog", b"/Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >>"), "JavaScript"),
                                      ("a.pdf", PDF.replace(b"/Catalog", b"/Catalog /Names << /J#61vaScript 2 0 R >>"), "nome ofuscado"),
                                      ("a.pdf", PDF.replace(b"/Catalog", b"/Catalog /Launch"), "execução")):
            self.assertEqual(self.admin.post(url, {"file": upload(name, content)}, format="multipart").status_code, 400, reason)
        with override_settings(DOCUMENT_UPLOAD_MAX_BYTES=10):
            from .admin_api import pdfs
            limit, pdfs.MAX_BYTES = pdfs.MAX_BYTES, 10
            try:
                self.assertEqual(self.admin.post(url, {"file": upload()}, format="multipart").status_code, 400)
            finally:
                pdfs.MAX_BYTES = limit
        editor = self.client_for(self.staff("Editor"))
        r = editor.post(url, {"file": upload("../../Carta <Antiga>.pdf")}, format="multipart")
        self.assertEqual(r.status_code, 200, r.content)
        d.refresh_from_db()
        stored = Path(self.files) / d.file.name
        self.assertTrue(stored.exists())
        self.assertNotIn("Carta", d.file.name)  # nome aleatório no disco
        self.assertEqual(d.file_name, "carta-antiga.pdf")
        self.assertFalse(str(stored.resolve()).startswith(str(Path(settings.MEDIA_ROOT).resolve())))  # fora da pasta pública
        with self.assertRaises(ValueError):
            d.file.url  # não existe URL direta
        self.assertEqual(r.json()["file_info"]["public"], False)
        public = f"{URL}{d.slug}/arquivo/"
        self.assertEqual(self.client.get(public).status_code, 404)  # rascunho
        publisher = self.client_for(self.staff("Publicador", email="pub@example.com"))
        self.assertEqual(publisher.post(f"{ADMIN}{d.pk}/publish/").status_code, 200)
        self.assertEqual(self.client.get(public).status_code, 404)  # não habilitado
        self.assertIsNone(self.client.get(f"{URL}{d.slug}/").json()["file"])
        HistoricalDocument.objects.filter(pk=d.pk).update(file_enabled=True)
        self.assertEqual(self.client.get(public).status_code, 404)  # direitos do arquivo pendentes
        d.refresh_from_db()
        for k, v in rights("file").items():
            setattr(d, k, v)
        d.save()
        r = self.client.get(public)
        self.assertEqual((r.status_code, r["Content-Type"], r["X-Content-Type-Options"]), (200, "application/pdf", "nosniff"))
        self.assertEqual(b"".join(r.streaming_content), PDF)
        self.assertIn("attachment", self.client.get(f"{public}?download=1")["Content-Disposition"])
        self.assertEqual(self.client.get(f"{URL}{d.slug}/").json()["file"]["download_url"], f"{public}?download=1")
        self.assertEqual(self.client.get(f"{URL}{d.slug}/").json()["availability"], ["integral", "externa"])
        self.assertEqual(editor.post(url, {"file": upload()}, format="multipart").status_code, 403)  # publicado: só quem publica
        self.assertEqual(publisher.post(url, {"file": upload()}, format="multipart").json()["code"], "confirmation_required")
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(publisher.post(url, {"file": upload("nova.pdf")}, format="multipart", **CONFIRM).status_code, 200)
        self.assertFalse(stored.exists())  # o arquivo anterior é removido
        self.assertEqual(publisher.post(f"{ADMIN}{d.pk}/unpublish/").status_code, 200)
        self.assertEqual(self.client.get(public).status_code, 404)  # despublicado: sem acesso
        self.assertEqual(self.admin.get(url).status_code, 200)  # conferência no painel
        self.assertEqual(self.admin.delete(url).status_code, 200)
        d.refresh_from_db()
        self.assertEqual((bool(d.file), d.file_enabled), (False, False))

    def test_editorial_cycle_permissions_publish_requirements_and_preview(self):
        editor = self.client_for(self.staff("Editor"))
        publisher = self.client_for(self.staff("Publicador", email="pub@example.com"))
        r = editor.post(ADMIN, {"title": "Credo Niceno", "summary": "Profissão de fé.", "status": "published", "start_year": 0, "start_precision": "year"}, format="json")
        self.assertEqual(r.status_code, 400)  # sem ano zero
        r = editor.post(ADMIN, {"title": "Credo Niceno", "summary": "Profissão de fé.", "start_year": 381, "start_precision": "year", "end_year": 325, "end_precision": "year"}, format="json")
        self.assertIn("end_year", r.json())
        r = editor.post(ADMIN, {"title": "Credo Niceno", "summary": "Profissão de fé.", "status": "published", "start_year": 325, "start_precision": "year",
                                "translation": "<p>Cremos em um só Deus</p>", "areas": [self.area.pk]}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        did, body = r.json()["id"], r.json()
        self.assertEqual((body["status"], body["slug"], body["dates"]["start"]["label"]), ("draft", "credo-niceno", "325 d.C."))
        self.assertEqual(body["rights_check"]["translation"]["public"], False)
        self.assertEqual(editor.post(f"{ADMIN}{did}/publish/").status_code, 403)
        missing = publisher.post(f"{ADMIN}{did}/publish/").json()
        self.assertEqual(missing["code"], "incomplete")
        self.assertIn("tipo de documento", missing["fields"])
        self.assertIn("conteúdo editorial ou página oficial do acervo", missing["fields"])
        self.assertTrue(any("tradução" in f for f in missing["fields"]))  # tradução sem identificação
        editor.patch(f"{ADMIN}{did}/", {"doc_type": self.credo.pk, "source_url": "https://acervo.test/credo", "translation_kind": "own", "translation_author": "Equipe editorial"}, format="json")
        self.assertIn("data de acesso à página oficial", publisher.post(f"{ADMIN}{did}/publish/").json()["fields"])
        self.assertEqual(editor.patch(f"{ADMIN}{did}/", {"accessed_on": "2026-12-01"}, format="json").status_code, 200)
        self.assertEqual(publisher.post(f"{ADMIN}{did}/publish/").status_code, 200)  # ficha com consulta externa: publicável sem arquivo
        d = self.client.get(f"{URL}credo-niceno/").json()
        self.assertEqual((d["availability"], d["translation"], d["provenance"]["source_url"]), (["externa"], None, "https://acervo.test/credo"))
        self.assertEqual(publisher.patch(f"{ADMIN}{did}/", {"summary": "Novo"}, format="json").json()["code"], "confirmation_required")
        self.assertEqual(publisher.patch(f"{ADMIN}{did}/", {"summary": "Novo"}, format="json", HTTP_X_CLIENT_ACTIVITY="background").json()["code"], "autosave_not_allowed")
        self.assertEqual(publisher.patch(f"{ADMIN}{did}/", {"structure": "<p onclick='x()'>Partes</p>"}, format="json", **CONFIRM).status_code, 200)
        self.assertNotIn("onclick", HistoricalDocument.objects.get(pk=did).structure)
        self.assertEqual(editor.patch(f"{ADMIN}{did}/", {"summary": "X"}, format="json", **CONFIRM).status_code, 403)
        self.assertGreaterEqual(len(self.admin.get(f"{ADMIN}{did}/revisions/").json()), 1)
        for client in (editor, publisher):
            self.assertEqual(client.delete(f"{ADMIN}{did}/").status_code, 403)
        self.assertEqual(self.admin.delete(f"{ADMIN}{did}/").json()["code"], "unpublish_first")
        reader = self.client_for(self.staff("Moderador", email="mod@example.com"))
        self.assertEqual(reader.get(ADMIN).status_code, 403)
        self.assertTrue(editor.get("/api/admin/session/").json()["modules"]["documents"])
        self.assertEqual(editor.post("/api/admin/document-types/", {"name": "Bula"}, format="json").status_code, 403)  # tipos: administrador
        self.assertEqual(self.admin.post("/api/admin/document-types/", {"name": "Bula"}, format="json").json()["slug"], "bula")
        r = editor.post(f"{ADMIN}preview/", {"id": did, "title": "Prévia", "summary": "S", "transcription": "<p>Texto</p>", "transcription_rights": "cc0",
                                             "transcription_verified_on": "2026-12-01", "transcription_evidence": "Termos", "translation": "<p>Sem direitos</p>"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()["transcription"]["html"], r.json()["translation"], r.json()["rights_check"]["translation"]["public"]), ("<p>Texto</p>", None, False))
        self.assertFalse(HistoricalDocument.objects.filter(title="Prévia").exists())  # pré-visualização não grava
        self.assertEqual(publisher.post(f"{ADMIN}{did}/unpublish/").status_code, 200)
        self.assertEqual(self.client.get(f"{URL}credo-niceno/").status_code, 404)
        self.assertEqual(self.admin.delete(f"{ADMIN}{did}/").status_code, 204)

    def test_filters_orders_centuries_languages_and_index(self):
        other = self.area.__class__.objects.create(name="História da Igreja", slug="historia-da-igreja")
        a = doc("Teses de Wittenberg", slug="teses", status="published", doc_type=self.carta, original_language="Latim", start_year=1517, start_precision="year",
                period=self.period, featured=True, commentary="<p>Comentário</p>")
        a.areas.add(other)
        doc("Símbolo Apostólico", slug="simbolo", status="published", doc_type=self.credo, original_language="latim", start_year=-1, start_precision="year")
        doc("Sem data", slug="sem-data", status="published", doc_type=self.credo, source_url="https://acervo.test/x", original_language="Grego")
        doc("Rascunho", slug="rascunho")
        DocumentRelation.objects.create(document=a, related=HistoricalDocument.objects.get(slug="simbolo"))
        self.assertEqual(titles(self.client.get(f"{URL}?ordem=alfabetica").json()), ["Sem data", "Símbolo Apostólico", "Teses de Wittenberg"])
        self.assertEqual(titles(self.client.get(f"{URL}?ordem=cronologica").json()), ["Símbolo Apostólico", "Teses de Wittenberg", "Sem data"])
        self.assertEqual(titles(self.client.get(f"{URL}?tipo=credo&ordem=alfabetica").json()), ["Sem data", "Símbolo Apostólico"])
        self.assertEqual(titles(self.client.get(f"{URL}?seculo=16").json()), ["Teses de Wittenberg"])
        self.assertEqual(titles(self.client.get(f"{URL}?seculo=-1").json()), ["Símbolo Apostólico"])
        self.assertEqual(len(titles(self.client.get(f"{URL}?idioma=Latim").json())), 2)  # sem distinção de maiúsculas
        self.assertEqual(titles(self.client.get(f"{URL}?periodo=antiguidade-tardia").json()), ["Teses de Wittenberg"])
        self.assertEqual(titles(self.client.get(f"{URL}?area=historia-da-igreja").json()), ["Teses de Wittenberg"])
        self.assertEqual(titles(self.client.get(f"{URL}?disponibilidade=externa").json()), ["Sem data"])
        self.assertEqual(titles(self.client.get(f"{URL}?disponibilidade=comentado").json()), ["Teses de Wittenberg"])
        self.assertEqual(titles(self.client.get(f"{URL}?q=simbolo apostolico").json()), ["Símbolo Apostólico"])
        index = self.client.get(f"{URL}index/").json()
        self.assertEqual(index["total"], 3)
        self.assertEqual([(t["slug"], t["count"]) for t in index["types"]], [("carta", 1), ("credo", 2)])
        self.assertEqual([(c["value"], c["label"]) for c in index["centuries"]], [(-1, "Século I a.C."), (16, "Século XVI")])
        self.assertEqual([(lang["name"], lang["count"]) for lang in index["languages"]], [("Grego", 1), ("Latim", 2)])
        self.assertEqual((index["featured"]["title"], [r["title"] for r in index["featured"]["related"]]), ("Teses de Wittenberg", ["Símbolo Apostólico"]))
        for i in range(13):
            doc(f"Doc {i:02d}", slug=f"doc-{i}", status="published")
        p1, p2 = self.client.get(f"{URL}?page_size=12").json(), self.client.get(f"{URL}?page_size=12&page=2").json()
        self.assertEqual((p1["count"], len(set(titles(p1)) | set(titles(p2)))), (16, 16))
        self.assertEqual(self.client.get(f"{URL}rascunho/").status_code, 404)

    def test_relations_reciprocal_integrity_references_and_books(self):
        d = doc(doc_type=self.carta)
        other, hidden = doc("Didaquê", slug="didaque", status="published"), doc("Oculto", slug="oculto")
        base = f"{ADMIN}{d.pk}/relations"
        self.assertEqual(self.admin.put(f"{base}/documents/", {"items": [{"target": d.pk}]}, format="json").status_code, 400)  # autorrelação
        r = self.admin.put(f"{base}/documents/", {"items": [{"target": other.pk, "note": "contexto"}, {"target": other.pk}, {"target": hidden.pk}]}, format="json")
        self.assertEqual((r.status_code, len(r.json())), (200, 2))
        ref = AcademicReference.objects.create(kind="primary", authors="PAULO", title="Epístola", year="s.d.")
        r = self.admin.put(f"{base}/references/", {"items": [{"target": ref.pk, "role": "studied", "locator_kind": "folio", "locator": "12r"},
                                                             {"target": ref.pk, "role": "edition", "locator": "45"}, {"target": ref.pk, "role": "further"}]}, format="json")
        self.assertEqual((r.status_code, len(r.json())), (200, 3), r.content)
        self.assertEqual(self.admin.put(f"{base}/references/", {"items": [{"target": ref.pk, "role": "inventado"}]}, format="json").status_code, 400)
        p, ev, gl = person(status="published"), event(status="published"), term("Epístola", slug="epistola", status="published")
        for kind, target in (("people", p), ("events", ev), ("terms", gl)):
            self.assertEqual(self.admin.put(f"{base}/{kind}/", {"items": [{"target": target.pk}]}, format="json").status_code, 200)
        book = Book.objects.create(title="Livro", author="A", slug="livro", short_description="x", affiliate_url="https://x.test/a")
        DocumentBook.objects.create(document=d, book=book)
        HistoricalDocument.objects.filter(pk=d.pk).update(status="published")
        body = self.client.get(f"{URL}{d.slug}/").json()
        self.assertEqual([x["title"] for x in body["documents"]], ["Didaquê"])  # o rascunho não aparece
        self.assertIn("Fólio 12r", body["references"]["studied"][0]["text"])
        self.assertIn("p. 45", body["references"]["edition"][0]["text"])
        self.assertEqual((len(body["references"]["further"]), [b["title"] for b in body["books"]]), (1, ["Livro"]))  # livros fora das fontes
        self.assertEqual([x["title"] for x in self.client.get(f"/api/people/{p.slug}/").json()["documents"]], ["Carta aos Romanos"])
        self.assertEqual([x["title"] for x in self.client.get(f"/api/events/{ev.slug}/").json()["documents"]], ["Carta aos Romanos"])
        self.assertEqual([x["title"] for x in self.client.get(f"/api/glossary/{gl.slug}/").json()["documents"]], ["Carta aos Romanos"])
        HistoricalDocument.objects.filter(pk=d.pk).update(status="draft")
        self.assertEqual(self.client.get(f"/api/people/{p.slug}/").json()["documents"], [])  # recíproca só com publicado
        self.assertEqual(self.admin.delete(f"/api/admin/people/{p.pk}/").json()["code"], "unpublish_first")
        for model, obj in ((type(p), p), (type(ev), ev), (type(gl), gl), (HistoricalDocument, other)):
            model.objects.filter(pk=obj.pk).update(status="draft")  # despublicados: a integridade referencial ainda impede a exclusão
        self.assertEqual(self.admin.delete(f"/api/admin/people/{p.pk}/").json()["code"], "in_use")
        self.assertEqual(self.admin.delete(f"/api/admin/events/{ev.pk}/").json()["code"], "in_use")
        self.assertEqual(self.admin.delete(f"/api/admin/glossary/{gl.pk}/").json()["code"], "in_use")
        self.assertEqual(self.admin.delete(f"{ADMIN}{other.pk}/").json()["code"], "in_use")
        self.assertEqual(self.admin.get(f"/api/admin/references/{ref.pk}/").json()["usage"], 3)
        self.assertEqual(self.admin.delete(f"/api/admin/document-types/{self.carta.pk}/").json()["code"], "protected")
        author = person(name="Paulo de Tarso", slug="paulo", status="draft")
        d.author_person, d.origin_event = author, event(slug="outro", status="published")
        d.save()
        self.assertEqual(self.admin.delete(f"/api/admin/people/{author.pk}/").json()["code"], "in_use")  # autoria protegida
        with transaction.atomic(), self.assertRaises(IntegrityError):
            DocumentRelation.objects.create(document=d, related=d)
        with transaction.atomic(), self.assertRaises(IntegrityError):
            DocumentPerson.objects.create(document=d, person=p)  # duplicidade
        self.assertEqual([x["title"] for x in self.admin.get("/api/admin/lookup/documents/?q=didaq").json()], ["Didaquê"])
        self.assertTrue(DocumentEvent.objects.filter(document=d).exists() and DocumentGlossary.objects.filter(document=d).exists())
        self.assertTrue(DocumentReference.objects.filter(document=d, role="studied", locator_kind="folio").exists())

    def test_home_feed_ads_and_types_catalog(self):
        self.assertEqual(self.client.get(f"{URL}index/").json()["total"], 0)  # a Home oculta a seção sem documentos publicados
        doc(status="published")
        self.assertEqual(self.client.get(f"{URL}index/").json()["total"], 1)
        from .ad_positions import ensure_module_positions
        ensure_module_positions()
        before = AdPlacement.objects.count()
        self.assertEqual(ensure_module_positions(), [])
        self.assertFalse(AdPlacement.objects.get(key="documents-01").active)
        self.assertEqual(AdPlacement.objects.count(), before)
        call_command("setup_document_types", verbosity=0)
        total = DocumentType.objects.count()
        call_command("setup_document_types", verbosity=0)
        self.assertEqual((DocumentType.objects.count(), total), (total, 19))  # Carta e Credo já existiam; nada duplicado
        self.assertEqual(DocumentType.objects.get(slug="carta").name, "Carta")
