"""Diagnóstico da pesquisa integrada (Etapa F) — somente administrador (superusuário). Não é cadastro de conteúdo:
mostra a situação do índice derivado e permite verificar ou reconstruir, com confirmação e auditoria.
Não há registro das pesquisas feitas pelos visitantes."""
from django.db.models import Count
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import SearchDocument, SearchIndexRun
from ..search_index import rebuild
from . import audit
from .views import AdminMixin, conflict

CONFIRM = "HTTP_X_CONFIRM_PUBLIC_UPDATE"


def run_payload(run):
    if not run:
        return None
    return {"mode": run.mode, "mode_label": run.get_mode_display(), "started_at": run.started_at, "finished_at": run.finished_at,
            "user": (run.user.first_name or run.user.username) if run.user_id else "Comando do servidor", "total": run.total,
            "created": run.created, "updated": run.updated, "removed": run.removed, "problems": run.problems[:100], "problems_count": len(run.problems)}


class SearchIndexView(AdminMixin, APIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not request.user.is_superuser:
            self.permission_denied(request, message="Somente o administrador pode consultar o diagnóstico da pesquisa.")

    def payload(self):
        by_kind = dict(SearchDocument.objects.values_list("kind").annotate(n=Count("id")))
        last = SearchIndexRun.objects.select_related("user").first()
        last_rebuild = SearchIndexRun.objects.filter(mode="rebuild").select_related("user").first()
        return {"total": sum(by_kind.values()), "by_kind": {k: by_kind.get(k, 0) for k, _ in SearchDocument._meta.get_field("kind").choices},
                "labels": dict(SearchDocument._meta.get_field("kind").choices), "last_run": run_payload(last), "last_rebuild": run_payload(last_rebuild),
                "status": "pending" if not last else ("attention" if last.mode == "check" and last.problems else "ok")}  # a reconstrução corrige o que lista

    def get(self, request):
        return Response(self.payload())

    def post(self, request):
        action = request.data.get("action") if isinstance(request.data, dict) else None
        if action not in ("check", "rebuild"):
            return Response({"detail": "Operação inválida."}, status=status.HTTP_400_BAD_REQUEST)
        if action == "rebuild" and request.META.get(CONFIRM) != "true":
            return conflict("confirmation_required", "Confirme a reconstrução do índice de pesquisa.")
        run = rebuild(user=request.user, check_only=action == "check")
        audit.log_changed(request, run, f"{run.get_mode_display()} do índice de pesquisa: {run.total} registros públicos, "
                                        f"{run.created} incluídos, {run.updated} atualizados, {run.removed} removidos, {len(run.problems)} inconsistências.")
        return Response(self.payload())
