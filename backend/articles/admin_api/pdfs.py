"""Validação de arquivos PDF de documentos históricos (não são imagens: nada de WebP aqui).

Camadas (todas obrigatórias; qualquer falha recusa o envio):
1. extensão .pdf, tamanho, cabeçalho %PDF- e marcador final %%EOF;
2. análise estrutural com o parser pypdf (modo estrito): PDFs malformados ou criptografados são recusados; TODOS os
   objetos da tabela de referências são carregados, inclusive os guardados em fluxos de objetos comprimidos
   (/ObjStm, que o parser descompacta), e cada dicionário é inspecionado em busca de conteúdo ativo
   (JavaScript, ações de abertura/execução, anexos, formulários XFA/envio, mídia incorporada);
3. busca textual complementar no arquivo bruto (nomes com escapes #xx normalizados).
Sem o parser disponível, nenhum arquivo é aceito (a disponibilização pública fica bloqueada; a consulta externa continua).
O arquivo é gravado com nome aleatório na pasta privada (PrivateDocumentStorage); o nome exibido é só um rótulo sanitizado.
"""
import hashlib
import io
import logging
import re

from django.conf import settings
from django.utils.text import slugify

MAX_BYTES = getattr(settings, "DOCUMENT_UPLOAD_MAX_BYTES", 25 * 1024 * 1024)
MAX_OBJECTS = 200_000
MAX_PAGES = 5_000
ACTIVE = re.compile(rb"/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|SubmitForm|ImportData)(?![A-Za-z0-9])")
HEX_NAME = re.compile(rb"#([0-9A-Fa-f]{2})")
# chaves de dicionário que indicam conteúdo ativo ou incorporado
ACTIVE_KEYS = {"/JavaScript", "/JS", "/EmbeddedFiles", "/EmbeddedFile", "/RichMedia", "/RichMediaContent", "/XFA", "/AA"}
# tipos de ação (/S) e subtipos/tipos (/Subtype, /Type) proibidos
ACTIVE_ACTIONS = {"/JavaScript", "/Launch", "/SubmitForm", "/ImportData", "/GoToR", "/GoToE", "/RichMediaExecute", "/Rendition", "/Movie", "/Sound"}
ACTIVE_TYPES = {"/EmbeddedFile", "/FileAttachment", "/RichMedia", "/Filespec", "/Movie", "/Sound", "/Screen"}
ACTIVE_MESSAGE = "O PDF contém conteúdo ativo ou incorporado (JavaScript, ações automáticas, anexos, mídia ou formulários). Gere uma versão sem esses recursos."


class PdfRejected(Exception):
    """Erro de validação com mensagem em português para o usuário."""


def safe_name(original):
    stem = re.sub(r"\.pdf$", "", str(original or ""), flags=re.I)
    return f"{(slugify(stem) or 'documento')[:120]}.pdf"


def _active_in(obj):
    """Verifica um dicionário (ou o dicionário de um fluxo) já resolvido pelo parser."""
    from pypdf.generic import DictionaryObject
    if not isinstance(obj, DictionaryObject):
        return False
    if any(key in ACTIVE_KEYS for key in obj.keys()):
        return True
    if str(obj.get("/S", "")) in ACTIVE_ACTIONS:
        return True
    return str(obj.get("/Subtype", "")) in ACTIVE_TYPES or str(obj.get("/Type", "")) in ACTIVE_TYPES


def inspect_structure(data):
    """Análise estrutural completa. Levanta PdfRejected; devolve o número de páginas."""
    try:
        from pypdf import PdfReader
        from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject
    except ImportError as error:  # pragma: no cover - dependência fixada no requirements
        raise PdfRejected("A inspeção segura de PDFs está indisponível no servidor; nenhum arquivo pode ser publicado agora.") from error
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    try:
        reader = PdfReader(io.BytesIO(data), strict=True)
        if reader.is_encrypted:
            raise PdfRejected("PDF protegido por senha ou criptografado: envie uma versão sem proteção.")
        pages = len(reader.pages)
        if not pages or pages > MAX_PAGES:
            raise PdfRejected("PDF sem páginas ou com páginas demais para o portal.")
        if _active_in(reader.trailer) or _active_in(reader.trailer.get("/Root", {}).get_object() if "/Root" in reader.trailer else {}):
            raise PdfRejected(ACTIVE_MESSAGE)
        # todos os objetos registrados: tabela clássica, fluxos de referências e fluxos de objetos comprimidos
        refs = [(num, gen) for gen, table in reader.xref.items() for num in table]
        refs += [(num, 0) for num in getattr(reader, "xref_objStm", {})]
        if len(refs) > MAX_OBJECTS:
            raise PdfRejected("PDF com estrutura excessivamente grande.")
        seen = set()
        stack = [IndirectObject(num, gen, reader) for num, gen in refs]
        while stack:
            item = stack.pop()
            if isinstance(item, IndirectObject):
                key = (item.idnum, item.generation)
                if key in seen:
                    continue
                seen.add(key)
                item = item.get_object()
            if item is None:
                continue
            if isinstance(item, DictionaryObject):  # inclui fluxos (o dicionário do fluxo)
                if _active_in(item):
                    raise PdfRejected(ACTIVE_MESSAGE)
                stack.extend(item.values())
            elif isinstance(item, ArrayObject):
                stack.extend(item)
            if len(seen) > MAX_OBJECTS:
                raise PdfRejected("PDF com estrutura excessivamente grande.")
        return pages
    except PdfRejected:
        raise
    except Exception as error:  # qualquer falha do parser = arquivo malformado ou não suportado
        raise PdfRejected("PDF malformado ou com estrutura não suportada. Exporte novamente o arquivo (PDF/A, sem proteção).") from error


def validate_pdf(upload):
    """Devolve (bytes, nome_seguro, sha256). Levanta PdfRejected com a razão."""
    name = str(getattr(upload, "name", "") or "")
    if not name.lower().endswith(".pdf"):
        raise PdfRejected("Envie um arquivo com extensão .pdf.")
    size = getattr(upload, "size", 0) or 0
    if size <= 0:
        raise PdfRejected("O arquivo está vazio.")
    if size > MAX_BYTES:
        raise PdfRejected(f"O arquivo excede o limite de {MAX_BYTES // (1024 * 1024)} MB.")
    data = b"".join(upload.chunks())
    if len(data) > MAX_BYTES:
        raise PdfRejected(f"O arquivo excede o limite de {MAX_BYTES // (1024 * 1024)} MB.")
    if not re.match(rb"%PDF-[12]\.\d", data[:16]):
        raise PdfRejected("O conteúdo não é um PDF válido (a extensão não corresponde ao formato real).")
    if b"%%EOF" not in data[-2048:]:
        raise PdfRejected("PDF incompleto ou corrompido (marcador final ausente).")
    if ACTIVE.search(HEX_NAME.sub(lambda m: bytes([int(m.group(1), 16)]), data)):
        raise PdfRejected(ACTIVE_MESSAGE)
    inspect_structure(data)
    return data, safe_name(name), hashlib.sha256(data).hexdigest()
