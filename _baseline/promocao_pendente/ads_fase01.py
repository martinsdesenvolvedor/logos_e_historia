"""
Fase 01 da publicidade — procedimento idempotente de promoção (executar com: manage.py shell < ads_fase01.py).
Pré-requisito: migration articles.0010_adplacement_phase01 aplicada (com backup validado antes).
- Cria as 18 novas posições DESATIVADAS; nunca altera as posições existentes.
- ACTIVATE (variável de ambiente ADS_ACTIVATE, chaves separadas por vírgula) ativa apenas as chaves indicadas.
  No ensaio 8089: ADS_ACTIVATE=home-06,home-08,categories-03,themes-02,library-04,article-01,article-02,article-03,article-05,article-06
  No operacional: executar SEM ADS_ACTIVATE (tudo desativado) e ativar pelo painel, com decisão editorial.
- Não grava no Histórico em nome de pessoas: imprime um registro JSON da ação automática (ator "sistema"), a ser arquivado.
"""
import json
import os

from django.db import connection
from django.utils import timezone

from articles.ad_positions import NEW_POSITIONS, ensure_positions
from articles.models import AdPlacement

activate = {key.strip() for key in os.environ.get("ADS_ACTIVATE", "").split(",") if key.strip()}
unknown = activate - set(NEW_POSITIONS)
assert not unknown, f"Chaves desconhecidas: {sorted(unknown)}"
created, activated = ensure_positions(activate=activate)
print(json.dumps({
    "acao": "publicidade_fase01_posicoes", "ator": "sistema (script de promoção)", "banco": connection.settings_dict["NAME"],
    "executado_em": timezone.now().isoformat(), "criadas": created, "ativadas": activated,
    "total_posicoes": AdPlacement.objects.count(), "ativas": sorted(AdPlacement.objects.filter(active=True).values_list("key", flat=True)),
}, ensure_ascii=False, indent=2))
