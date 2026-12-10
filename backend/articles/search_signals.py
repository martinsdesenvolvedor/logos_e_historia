"""Sincronização automática do índice de pesquisa (Etapa F). Cada gravação ou exclusão de conteúdo, associação ou área
atualiza, na MESMA transação, a linha do índice do registro e as dos registros associados (o índice fica no mesmo banco:
se a gravação for desfeita, a atualização do índice também é). Falhas do índice não impedem a edição: são registradas no
log e corrigidas por `python manage.py search_index` (verificação/reconstrução); a pesquisa também confere a situação
pública do registro original antes de exibir cada resultado."""
import logging

from django.db.models.signals import m2m_changed, post_delete, post_save

from . import models as m
from . import search_index as idx

log = logging.getLogger("articles.search")
FK_FIELDS = {idx.K.ARTICLE: [("theme_id", idx.K.THEME)], idx.K.THEME: [("category_id", idx.K.CATEGORY)],
             idx.K.DOCUMENT: [("author_person_id", idx.K.PERSON), ("origin_event_id", idx.K.EVENT), ("transcription_reference_id", idx.K.REFERENCE),
                              ("translation_reference_id", idx.K.REFERENCE)],
             idx.K.TIMELINE: [("event_id", idx.K.EVENT), ("person_id", idx.K.PERSON)]}


def _safe(fn, *args, **kwargs):
    try:
        fn(*args, **kwargs)
    except Exception:  # o índice é derivado: a edição prossegue e a verificação corrige
        log.exception("Falha ao atualizar o índice de pesquisa")


def source_saved(sender, instance, raw=False, **kwargs):
    if not raw:
        _safe(idx.refresh, idx.KIND_OF[sender], instance.pk)


def source_deleted(sender, instance, **kwargs):
    kind = idx.KIND_OF[sender]

    def run():
        idx.refresh(kind, instance.pk, deleted=True)
        for field, other in FK_FIELDS.get(kind, []):
            pk = getattr(instance, field, None)
            if pk:
                idx.refresh(other, pk)
        if kind == idx.K.ARTICLE and instance.theme_id:
            category = m.Theme.objects.filter(pk=instance.theme_id).values_list("category_id", flat=True).first()
            if category:
                idx.reindex(idx.K.CATEGORY, category)
    _safe(run)


def edge_saved(sender, instance, raw=False, **kwargs):
    if not raw:
        _safe(idx.refresh_edge, instance)


def edge_deleted(sender, instance, **kwargs):
    _safe(idx.refresh_edge, instance, deleted=True)


def areas_changed(sender, instance, action, **kwargs):
    if action in ("post_add", "post_remove", "post_clear") and type(instance) in idx.KIND_OF:
        _safe(idx.refresh, idx.KIND_OF[type(instance)], instance.pk)


def refresh_owner(obj):
    """Chamada explícita após bulk_create (que não emite sinais): o dono e as novas pontas das associações."""
    _safe(idx.refresh, idx.KIND_OF[type(obj)], obj.pk)


def connect():
    for model in idx.MODELS.values():
        post_save.connect(source_saved, sender=model, dispatch_uid=f"search-save-{model.__name__}")
        post_delete.connect(source_deleted, sender=model, dispatch_uid=f"search-delete-{model.__name__}")
    for model in idx.EDGE_MODELS:
        post_save.connect(edge_saved, sender=model, dispatch_uid=f"search-edge-save-{model.__name__}")
        post_delete.connect(edge_deleted, sender=model, dispatch_uid=f"search-edge-delete-{model.__name__}")
    for model in (m.Person, m.Event, m.GlossaryTerm, m.HistoricalDocument):
        m2m_changed.connect(areas_changed, sender=model.areas.through, dispatch_uid=f"search-areas-{model.__name__}")
