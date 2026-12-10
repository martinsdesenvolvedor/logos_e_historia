"""
Desativa todas as posições laterais (globais e por seção) — idempotente; registros mantidos (reativáveis pelo painel).
Executar com: manage.py shell < ads_desativar_laterais.py. Não grava no Histórico em nome de pessoas (registro JSON, ator "sistema").
"""
import json

from django.db import connection
from django.db.models import Q
from django.utils import timezone

from articles.models import AdPlacement

rails = AdPlacement.objects.filter(Q(key__startswith="global-") | Q(key__contains="-rail-"))
changed = sorted(rails.filter(active=True).values_list("key", flat=True))
rails.filter(active=True).update(active=False, updated_at=timezone.now())
print(json.dumps({
    "acao": "publicidade_desativar_laterais", "ator": "sistema (script de manutenção)", "banco": connection.settings_dict["NAME"],
    "executado_em": timezone.now().isoformat(), "desativadas": changed, "laterais_total": rails.count(),
    "total_posicoes": AdPlacement.objects.count(), "ativas": AdPlacement.objects.filter(active=True).count(),
}, ensure_ascii=False, indent=2))
