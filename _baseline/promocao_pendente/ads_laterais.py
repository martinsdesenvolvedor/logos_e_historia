"""Idempotente: cadastra global-left/global-right (desativados). ACTIVATE=True somente no ensaio."""
from django.contrib.admin.models import ADDITION, CHANGE, LogEntry
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from articles.models import AdPlacement
ACTIVATE = True  # ensaio 8089; no operacional usar False
ORIGIN = "[script de manutenção ads_laterais.py]"
u = get_user_model().objects.filter(is_superuser=True, is_active=True).order_by('pk').first()  # django_admin_log exige um usuário
ct = ContentType.objects.get_for_model(AdPlacement)
def log(obj, flag, msg): LogEntry.objects.log_actions(u.pk, [obj], flag, f"{msg} {ORIGIN}", single_object=True)
ROWS = [("global-left", "Lateral esquerda (global)", "Laterais globais · margem esquerda, fora do container (Home após a Hero, Categorias, Temas, Biblioteca, Leitura)", "160 × 600", "Oculto em telas sem margem livre", 600, 600, 50),
        ("global-right", "Lateral direita (global)", "Laterais globais · margem direita, fora do container (Home após a Hero, Categorias, Temas, Biblioteca, Leitura)", "160 × 600", "Oculto em telas sem margem livre", 600, 600, 51)]
for key, label, loc, d, m, hd, hm, order in ROWS:
    obj, created = AdPlacement.objects.get_or_create(key=key, defaults=dict(label=label, location=loc, active=False, desktop_size=d, mobile_size=m, min_height_desktop=hd, min_height_mobile=hm, order=order))
    if created: log(obj, ADDITION, "Espaço publicitário cadastrado (desativado).")
    if ACTIVATE and not obj.active:
        obj.active = True; obj.save(update_fields=["active", "updated_at"]); log(obj, CHANGE, "Espaço publicitário ativado para homologação no ensaio.")
print(list(AdPlacement.objects.values_list("key", "active")))
