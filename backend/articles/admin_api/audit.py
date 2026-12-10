"""Histórico administrativo: reutiliza a tabela do Django (django_admin_log), sem entidade nova."""
from django.contrib.admin.models import ADDITION, CHANGE, DELETION, LogEntry


def log(request, obj, flag, message=""):
    LogEntry.objects.log_actions(request.user.pk, [obj], flag, message, single_object=True)


def log_added(request, obj, message="Criado pelo painel administrativo."):
    log(request, obj, ADDITION, message)


def log_changed(request, obj, message="Alterado pelo painel administrativo."):
    log(request, obj, CHANGE, message)


def log_deleted(request, obj, message="Excluído pelo painel administrativo."):
    log(request, obj, DELETION, message)


def changed_fields_message(instance, validated, labels):
    """Mensagem com os rótulos dos campos que realmente mudaram (nunca inclui o conteúdo)."""
    names = [labels.get(name, name) for name, value in validated.items() if getattr(instance, name, None) != value and name in labels]
    return "Alterou: " + ", ".join(names) + "." if names else "Salvo sem alterações de campos."
