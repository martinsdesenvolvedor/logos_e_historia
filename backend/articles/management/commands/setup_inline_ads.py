"""Cadastra, desativadas, as posições internas extras dos artigos (article-07 a article-12). Idempotente."""
from django.core.management.base import BaseCommand

from articles.ad_positions import ensure_inline_positions


class Command(BaseCommand):
    help = "Cria, desativadas, as posições article-07..article-12 que ainda não existirem."

    def handle(self, *args, **options):
        created = ensure_inline_positions()
        self.stdout.write(f"Posições criadas (desativadas): {', '.join(created) if created else 'nenhuma (já existiam)'}")
