from types import SimpleNamespace
from django.contrib.auth import get_user_model
from articles.models import AdPlacement
from articles.admin_api import audit
u = get_user_model().objects.filter(is_superuser=True, is_active=True).order_by('pk').first()
req = SimpleNamespace(user=u)
ROWS = [("categories-01", "Publicidade Categorias 01", "Página Categorias · após a listagem, antes de “Aprofunde seus conhecimentos”", "970 × 90", "Faixa adaptável", 90, 100, 10),
        ("themes-01", "Publicidade Temas 01", "Página Temas · após a listagem e a paginação", "970 × 250", "Até 300 × 250", 250, 250, 20)]
for key, label, loc, d, m, hd, hm, order in ROWS:
    obj, created = AdPlacement.objects.get_or_create(key=key, defaults=dict(label=label, location=loc, active=False, desktop_size=d, mobile_size=m, min_height_desktop=hd, min_height_mobile=hm, order=order))
    if created: audit.log_added(req, obj, "Espaço publicitário cadastrado (desativado).")
for key in ("categories-01", "themes-01"):
    obj = AdPlacement.objects.get(key=key)
    if not obj.active:
        obj.active = True; obj.save(update_fields=["active", "updated_at"]); audit.log_changed(req, obj, "Espaço publicitário ativado para homologação no ensaio.")
print(list(AdPlacement.objects.values_list("key", "active")))
