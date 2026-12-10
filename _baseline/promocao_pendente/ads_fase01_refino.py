"""
Fase 01 · refinamento da distribuição publicitária — procedimento idempotente (manage.py shell < ads_fase01_refino.py).
Pré-requisitos: migration 0010 aplicada e ads_fase01.py já executado (ou executado junto: ensure_positions cobre os dois catálogos).
Não exige migration nova. Antes de executar no operacional: backup validado.
- Cria as 25 novas posições (laterais por seção/região e Meus artigos salvos) DESATIVADAS; não duplica nenhuma.
- Ajustes pedidos: home-02, themes-01 e library-02 → 970 × 90 (90 / 90 / 100 px); categories-03 → mínimo de 8 categorias;
  laterais globais passam a valer também em Meus artigos salvos. Estados (ativo/inativo) existentes são preservados.
- ADS_ACTIVATE (chaves separadas por vírgula) ativa somente as chaves indicadas. No operacional: executar SEM ADS_ACTIVATE.
- Não grava no Histórico em nome de pessoas: imprime registro JSON da ação automática (ator "sistema").
"""
import json
import os

from django.db import connection
from django.utils import timezone

from articles.ad_positions import ALL_NEW, apply_refinements, ensure_positions
from articles.models import AdPlacement

activate = {key.strip() for key in os.environ.get("ADS_ACTIVATE", "").split(",") if key.strip()}
unknown = activate - set(ALL_NEW)
assert not unknown, f"Chaves desconhecidas: {sorted(unknown)}"
created, activated = ensure_positions(activate=activate)
adjusted = apply_refinements()
print(json.dumps({
    "acao": "publicidade_fase01_refinamento", "ator": "sistema (script de promoção)", "banco": connection.settings_dict["NAME"],
    "executado_em": timezone.now().isoformat(), "criadas": created, "ativadas": activated, "ajustadas": adjusted,
    "total_posicoes": AdPlacement.objects.count(), "ativas": AdPlacement.objects.filter(active=True).count(),
}, ensure_ascii=False, indent=2))
