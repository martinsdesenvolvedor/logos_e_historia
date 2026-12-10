from django.db import migrations, models
import django.db.models.deletion

PLACEMENTS = [
    ("home-01", "Publicidade 01", "Home · após a publicação em destaque", "970 × 90 ou 970 × 250", "Faixa adaptável", 90, 100, 1),
    ("home-02", "Publicidade 02", "Home · após os temas", "970 × 250", "Até 300 × 250", 250, 250, 2),
    ("home-03", "Publicidade 03", "Home · após os artigos recentes", "728 × 90 ou 970 × 90", "Faixa adaptável", 90, 100, 3),
]


def seed(apps, schema_editor):
    AdPlacement = apps.get_model("articles", "AdPlacement")
    for key, label, location, desk, mob, hd, hm, order in PLACEMENTS:
        AdPlacement.objects.get_or_create(key=key, defaults=dict(label=label, location=location, desktop_size=desk, mobile_size=mob, min_height_desktop=hd, min_height_mobile=hm, order=order, active=False))
    apps.get_model("articles", "HomeSettings").objects.get_or_create(pk=1)


class Migration(migrations.Migration):
    dependencies = [("articles", "0008_saved_articles")]
    operations = [
        migrations.CreateModel(
            name="HomeSettings",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("updated_at", models.DateTimeField(auto_now=True, verbose_name="Atualizado em")),
                ("featured_article", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to="articles.article", verbose_name="Publicação em destaque", help_text="Sem escolha (ou se o artigo deixar de estar publicado), a Home usa o artigo marcado como destaque mais recente ou o último publicado.")),
            ],
            options={"verbose_name": "Configuração da página inicial", "verbose_name_plural": "Configuração da página inicial"},
        ),
        migrations.CreateModel(
            name="AdPlacement",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("key", models.SlugField(max_length=40, unique=True, verbose_name="Identificador")),
                ("label", models.CharField(max_length=80, verbose_name="Nome")),
                ("location", models.CharField(blank=True, max_length=160, verbose_name="Localização")),
                ("active", models.BooleanField(default=False, help_text="Desativado, o espaço não ocupa lugar na página.", verbose_name="Ativo")),
                ("desktop_size", models.CharField(blank=True, max_length=60, verbose_name="Formato no computador")),
                ("mobile_size", models.CharField(blank=True, max_length=60, verbose_name="Formato no celular")),
                ("min_height_desktop", models.PositiveSmallIntegerField(default=90, verbose_name="Altura reservada no computador (px)")),
                ("min_height_mobile", models.PositiveSmallIntegerField(default=100, verbose_name="Altura reservada no celular (px)")),
                ("order", models.PositiveSmallIntegerField(default=0, verbose_name="Ordem")),
                ("updated_at", models.DateTimeField(auto_now=True, verbose_name="Atualizado em")),
            ],
            options={"ordering": ["order", "key"], "verbose_name": "Espaço publicitário", "verbose_name_plural": "Espaços publicitários"},
        ),
        migrations.RunPython(seed, migrations.RunPython.noop),
    ]
