"""Etapa F · correção de segurança dos PDFs (Etapa E): análise estrutural com parser (pypdf, modo estrito), inclusive
objetos guardados em fluxos comprimidos (/ObjStm), além das verificações de extensão, cabeçalho e busca textual."""
import io
import zlib

from django.test import SimpleTestCase

from .admin_api.pdfs import PdfRejected, inspect_structure, validate_pdf


def build_pdf(catalog_extra=b"", extra=()):
    """PDF 1.4 mínimo e válido (tabela xref clássica) com uma página; `extra` acrescenta objetos 4, 5…"""
    objs = [b"<< /Type /Catalog /Pages 2 0 R" + catalog_extra + b" >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>", *extra]
    out, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, start)


def build_objstm_pdf(hidden):
    """PDF 1.5 cujo objeto 4 (apontado por /OpenAction) fica DENTRO de um fluxo de objetos comprimido (FlateDecode):
    o texto do objeto não aparece no arquivo bruto, só depois da descompactação."""
    header = b"4 0 "
    stream = zlib.compress(header + hidden)
    plain = [b"<< /Type /Catalog /Pages 2 0 R /OpenAction 4 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
             b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>"]
    out, offsets = b"%PDF-1.5\n", {}
    for number, body in enumerate(plain, 1):
        offsets[number] = len(out)
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    offsets[5] = len(out)
    out += b"5 0 obj\n<< /Type /ObjStm /N 1 /First %d /Filter /FlateDecode /Length %d >>\nstream\n%s\nendstream\nendobj\n" % (len(header), len(stream), stream)
    offsets[6] = len(out)
    rows = [b"\x00\x00\x00\x00\x00\xff\xff"]
    for number in range(1, 7):
        rows.append(b"\x02\x00\x00\x00\x05\x00\x00" if number == 4 else b"\x01" + offsets[number].to_bytes(4, "big") + b"\x00\x00")
    data = b"".join(rows)
    out += b"6 0 obj\n<< /Type /XRef /Size 7 /W [1 4 2] /Root 1 0 R /Length %d >>\nstream\n%s\nendstream\nendobj\n" % (len(data), data)
    return out + b"startxref\n%d\n%%%%EOF\n" % offsets[6]


class Upload(io.BytesIO):
    def __init__(self, data, name="a.pdf"):
        super().__init__(data)
        self.name, self.size = name, len(data)

    def chunks(self):
        yield self.getvalue()


class PdfSecurityTests(SimpleTestCase):
    def test_valid_pdfs_pass_including_compressed_object_streams(self):
        self.assertEqual(inspect_structure(build_pdf()), 1)
        self.assertEqual(inspect_structure(build_objstm_pdf(b"[3 0 R /Fit]")), 1)  # abertura numa página: legítima
        data, name, digest = validate_pdf(Upload(build_pdf(), "Carta.pdf"))
        self.assertEqual((name, len(digest)), ("carta.pdf", 64))

    def test_active_content_hidden_in_compressed_object_stream_is_rejected(self):
        hidden = build_objstm_pdf(b"<< /S /JavaScript /JS (app.alert(1)) >>")
        self.assertNotIn(b"JavaScript", hidden)  # a busca textual sozinha não veria
        for payload in (b"<< /S /JavaScript /JS (app.alert(1)) >>", b"<< /S /Launch /F (cmd.exe) >>", b"<< /S /SubmitForm /F (https://x.test) >>",
                        b"<< /S /GoToR /F (outro.pdf) /D [0 /Fit] >>", b"<< /S /ImportData /F (dados.fdf) >>"):
            with self.subTest(payload=payload), self.assertRaises(PdfRejected):
                validate_pdf(Upload(build_objstm_pdf(payload)))

    def test_parser_layer_rejects_actions_attachments_forms_and_media(self):
        cases = {
            "abertura JavaScript": build_pdf(b" /OpenAction << /S /JavaScript /JS (x) >>"),
            "ações adicionais": build_pdf(b" /AA << /O 4 0 R >>", [b"<< /S /GoTo /D [3 0 R /Fit] >>"]),
            "anexo": build_pdf(b" /Names << /EmbeddedFiles 4 0 R >>", [b"<< /Names [] >>"]),
            "anotação de arquivo": build_pdf(extra=[b"<< /Type /Annot /Subtype /FileAttachment /Rect [0 0 1 1] >>"]),
            "formulário XFA": build_pdf(b" /AcroForm << /Fields [] /XFA 4 0 R >>", [b"<< >>"]),
            "mídia": build_pdf(extra=[b"<< /Type /Annot /Subtype /RichMedia /Rect [0 0 1 1] >>"]),
        }
        for reason, data in cases.items():
            with self.subTest(reason), self.assertRaises(PdfRejected):
                inspect_structure(data)  # camada estrutural, independente da busca textual

    def test_malformed_encrypted_and_disguised_files_are_rejected(self):
        from pypdf import PdfWriter
        writer = PdfWriter()
        writer.add_blank_page(200, 200)
        writer.encrypt(user_password="", owner_password="segredo", algorithm="RC4-128")
        encrypted = io.BytesIO()
        writer.write(encrypted)
        cases = {
            "criptografado": encrypted.getvalue(),
            "malformado": b"%PDF-1.4\nlixo sem estrutura\n%%EOF\n",
            "xref quebrada": build_pdf().replace(b"startxref\n", b"startxref\n9"),
            "sem páginas": build_pdf().replace(b"/Kids [3 0 R] /Count 1", b"/Kids [] /Count 0"),
            "HTML disfarçado": b"<html><script>alert(1)</script></html>",
        }
        for reason, data in cases.items():
            with self.subTest(reason), self.assertRaises(PdfRejected):
                validate_pdf(Upload(data))
        with self.assertRaises(PdfRejected):
            validate_pdf(Upload(build_pdf(), "a.exe"))
