"""Índice da pesquisa integrada (Etapa F): verificação e reconstrução idempotentes.

    python manage.py search_index            # reconstrói (inclui ausentes, atualiza desatualizados, remove o que não é público)
    python manage.py search_index --check    # só verifica e relata inconsistências, sem alterar nada
"""
from django.core.management.base import BaseCommand

from articles.search_index import rebuild


class Command(BaseCommand):
    help = "Verifica ou reconstrói o índice da pesquisa integrada a partir dos registros originais (somente conteúdo público)."

    def add_arguments(self, parser):
        parser.add_argument("--check", action="store_true", help="Somente verificar (não altera o índice).")

    def handle(self, *args, check=False, **options):
        run = rebuild(check_only=check)
        self.stdout.write(f"{run.get_mode_display()}: {run.total} registros públicos; incluídos {run.created}, atualizados {run.updated}, "
                          f"removidos {run.removed}; inconsistências encontradas: {len(run.problems)}.")
        for problem in run.problems[:20]:
            self.stdout.write(f"  - {problem['kind']} #{problem['id']}: {problem['problem']}")
