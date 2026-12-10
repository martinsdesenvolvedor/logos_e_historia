"""Cadastra as posições publicitárias dos módulos da Enciclopédia que faltarem (desativadas). Idempotente."""
from django.core.management.base import BaseCommand

from articles.ad_positions import ensure_module_positions


class Command(BaseCommand):
    help = "Cria, desativadas, as posições publicitárias dos módulos da Enciclopédia que ainda não existirem."

    def handle(self, *args, **options):
        created = ensure_module_positions()
        self.stdout.write(f"Posições criadas (desativadas): {', '.join(created) if created else 'nenhuma (já existiam)'}")
