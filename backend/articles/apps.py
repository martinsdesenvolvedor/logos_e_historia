from django.apps import AppConfig


class ArticlesConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "articles"
    verbose_name = "Conteúdo editorial"

    def ready(self):
        from .search_signals import connect  # pesquisa integrada (Etapa F): índice derivado sincronizado
        connect()
        from .user_sessions import connect_signals  # sessões por dispositivo: conta desativada perde todas
        connect_signals()
