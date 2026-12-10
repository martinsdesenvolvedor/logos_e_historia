from django.db import migrations

# Converte exclusivamente os ícones das 4 categorias existentes para chaves Lucide.
FORWARD = {"teologia": ("✦", "book-open"), "historia-da-igreja": ("⌛", "history"), "estudos-biblicos": ("▤", "feather"), "historia-geral": ("◈", "clock")}


def to_keys(apps, schema_editor):
    Category = apps.get_model("articles", "Category")
    for slug, (old, new) in FORWARD.items():
        Category.objects.filter(slug=slug, icon=old).update(icon=new)


def to_glyphs(apps, schema_editor):
    Category = apps.get_model("articles", "Category")
    for slug, (old, new) in FORWARD.items():
        Category.objects.filter(slug=slug, icon=new).update(icon=old)


class Migration(migrations.Migration):
    dependencies = [("articles", "0005_editorial_architecture")]
    operations = [migrations.RunPython(to_keys, to_glyphs)]
