from django.db import migrations, models

# Formato de referência dos nove registros existentes (alturas, estados e identificadores preservados).
EXISTING = {
    "home-01": ("970x90", None, "Após a publicação em destaque"), "home-02": ("970x250", None, "Após os temas"), "home-03": ("728x90", None, "Após os artigos recentes"),
    "categories-01": ("970x90", None, "Após a listagem"), "themes-01": ("970x250", None, "Após a listagem e a paginação"),
    "library-01": ("970x90", None, "Entre fileiras da grade"), "library-02": ("970x250", None, "Após a paginação"),
    "global-left": ("160x600", 160, "Margem lateral esquerda"), "global-right": ("160x600", 160, "Margem lateral direita"),
}
GLOBAL_PAGES = ["home", "categories", "themes", "library", "article"]


def forwards(apps, schema_editor):
    AdPlacement = apps.get_model("articles", "AdPlacement")
    for ad in AdPlacement.objects.filter(key__in=EXISTING):
        fmt, width, section = EXISTING[ad.key]
        ad.format, ad.width, ad.section = fmt, width, section
        if ad.key.startswith("global-"):
            ad.pages, ad.show_tablet, ad.show_mobile = GLOBAL_PAGES, False, False
        ad.save(update_fields=["format", "width", "section", "pages", "show_tablet", "show_mobile"])


class Migration(migrations.Migration):
    dependencies = [("articles", "0009_home_settings_ads")]
    operations = [
        migrations.AddField("adplacement", "format", models.CharField("Formato", max_length=16, default="responsive", choices=[("970x90", "970 × 90"), ("970x250", "970 × 250"), ("728x90", "728 × 90"), ("160x600", "160 × 600"), ("300x600", "300 × 600"), ("300x250", "300 × 250"), ("336x280", "336 × 280"), ("320x50", "320 × 50"), ("320x100", "320 × 100"), ("responsive", "Responsivo"), ("in-feed", "In-feed"), ("in-article", "In-article")])),
        migrations.AddField("adplacement", "width", models.PositiveSmallIntegerField("Largura reservada (px)", null=True, blank=True, help_text="Vazio: ocupa a largura disponível, até o limite da posição.")),
        migrations.AddField("adplacement", "min_height_tablet", models.PositiveSmallIntegerField("Altura reservada no tablet (px)", null=True, blank=True, help_text="Vazio: usa a altura do computador.")),
        migrations.AddField("adplacement", "show_desktop", models.BooleanField("Exibir no computador", default=True)),
        migrations.AddField("adplacement", "show_tablet", models.BooleanField("Exibir no tablet", default=True)),
        migrations.AddField("adplacement", "show_mobile", models.BooleanField("Exibir no celular", default=True)),
        migrations.AddField("adplacement", "min_viewport", models.PositiveSmallIntegerField("Largura mínima da tela (px)", default=0)),
        migrations.AddField("adplacement", "pages", models.JSONField("Páginas autorizadas (posições globais)", default=list, blank=True)),
        migrations.AddField("adplacement", "section", models.CharField("Seção", max_length=120, blank=True)),
        migrations.AddField("adplacement", "priority", models.PositiveSmallIntegerField("Prioridade", default=50, help_text="1 a 100; maior prevalece quando duas posições disputam o mesmo ponto.")),
        migrations.AddField("adplacement", "min_content", models.PositiveIntegerField("Conteúdo mínimo", default=0, help_text="Itens na listagem, ou palavras do artigo nas posições internas de leitura.")),
        # Reversível: ao desfazer, os campos novos são removidos e os registros voltam ao estado anterior.
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
