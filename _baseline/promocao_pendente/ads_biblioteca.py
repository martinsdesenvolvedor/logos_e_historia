"""Idempotente: cadastra library-01/library-02 (desativados). ACTIVATE=True só no ensaio."""
from types import SimpleNamespace
from django.contrib.auth import get_user_model
from articles.models import AdPlacement
from articles.admin_api import audit
ACTIVATE = True  # ensaio 8089; no operacional usar False
u = get_user_model().objects.filter(is_superuser=True, is_active=True).order_by('pk').first()
req = SimpleNamespace(user=u)
ROWS = [("library-01", "Publicidade Biblioteca 01", "Biblioteca de artigos · após o 6º artigo (entre a 2ª e a 3ª fileira)", "970 × 90", "Faixa adaptável", 90, 100, 30),
        ("library-02", "Publicidade Biblioteca 02", "Biblioteca de artigos · após a paginação", "970 × 250", "Até 300 × 250", 250, 250, 40)]
for key, label, loc, d, m, hd, hm, order in ROWS:
    obj, created = AdPlacement.objects.get_or_create(key=key, defaults=dict(label=label, location=loc, active=False, desktop_size=d, mobile_size=m, min_height_desktop=hd, min_height_mobile=hm, order=order))
    if created: audit.log_added(req, obj, "Espaço publicitário cadastrado (desativado) por script de manutenção.")
    if ACTIVATE and not obj.active:
        obj.active = True; obj.save(update_fields=["active", "updated_at"]); audit.log_changed(req, obj, "Espaço publicitário ativado por script de manutenção, para homologação no ensaio.")
print(list(AdPlacement.objects.values_list("key", "active")))
