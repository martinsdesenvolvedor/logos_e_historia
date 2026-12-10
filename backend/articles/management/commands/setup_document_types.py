"""Cadastra os tipos de documento da Etapa E que faltarem. Idempotente: nunca altera nem remove tipos existentes.
Novos tipos são criados pelo painel (Documentos históricos › Tipos), sem alteração de código."""
from django.core.management.base import BaseCommand
from django.utils.text import slugify

from articles.models import DocumentType

TYPES = [
    "Manuscrito bíblico", "Papiro", "Códice", "Carta", "Credo", "Confissão de fé", "Catecismo", "Cânon conciliar", "Decreto",
    "Tratado", "Sermão", "Declaração", "Constituição", "Documento político", "Registro histórico", "Periódico", "Jornal",
    "Mapa histórico", "Outros",
]


class Command(BaseCommand):
    help = "Cria os tipos de documento históricos iniciais que ainda não existirem."

    def handle(self, *args, **options):
        created = []
        for order, name in enumerate(TYPES, start=1):
            _, was_created = DocumentType.objects.get_or_create(slug=slugify(name), defaults={"name": name, "order": order * 10})
            if was_created:
                created.append(name)
        self.stdout.write(f"Tipos criados: {', '.join(created) if created else 'nenhum (já existiam)'}")
