from django.contrib.auth.models import Group, Permission
from django.core.management.base import BaseCommand

# Perfis sugeridos para o painel. Idempotente: pode ser executado várias vezes.
EDITOR = [
    "articles.view_article", "articles.add_article", "articles.change_article",
    "articles.view_category", "articles.view_theme", "articles.add_theme", "articles.change_theme",
    "articles.view_mediaasset", "articles.add_mediaasset", "articles.change_mediaasset",
]
# Enciclopédia · Personagens (Etapa A, autorizada): Editor cria e edita rascunhos e associa conteúdos, fontes e livros
# existentes; Publicador também publica e despublica. Exclusão, períodos, áreas e o cadastro de fontes ficam com o administrador.
PEOPLE_EDITOR = [
    "articles.view_person", "articles.add_person", "articles.change_person",
    "articles.view_historicalperiod", "articles.view_knowledgearea", "articles.view_academicreference",
]
EVENTS_EDITOR = ["articles.view_event", "articles.add_event", "articles.change_event"]  # Etapa B: mesmas regras de Personagens
# Etapa C (migration 0014): Editor prepara marcos como rascunho; Publicador autoriza/retira; destaques, prioridade e exclusão
# definitiva de marcos ficam com o administrador (feature_timelineentry, delete_timelineentry).
TIMELINE_EDITOR = ["articles.view_timelineentry", "articles.add_timelineentry", "articles.change_timelineentry"]
GLOSSARY_EDITOR = ["articles.view_glossaryterm", "articles.add_glossaryterm", "articles.change_glossaryterm"]  # Etapa D: mesmas regras
# Etapa E (migration 0016): mesmas regras; tipos de documento só são consultados (cadastro com o administrador).
DOCUMENTS_EDITOR = ["articles.view_historicaldocument", "articles.add_historicaldocument", "articles.change_historicaldocument", "articles.view_documenttype"]
EDITOR = EDITOR + PEOPLE_EDITOR + EVENTS_EDITOR + TIMELINE_EDITOR + GLOSSARY_EDITOR + DOCUMENTS_EDITOR
GROUPS = {
    "Editor": EDITOR,
    "Publicador": EDITOR + ["articles.publish_person", "articles.publish_event", "articles.publish_timelineentry", "articles.publish_glossaryterm", "articles.publish_historicaldocument", "articles.publish_article", "articles.delete_article", "articles.add_category", "articles.change_category", "articles.delete_mediaasset"],
    "Moderador": [
        "articles.view_comment", "articles.change_comment", "articles.delete_comment",
        "articles.view_contactmessage", "articles.change_contactmessage", "articles.delete_contactmessage",
        "articles.view_newslettersubscriber", "articles.change_newslettersubscriber",
    ],
}


class Command(BaseCommand):
    help = "Cria os grupos de permissão do painel administrativo (Editor, Publicador e Moderador). Idempotente e aditivo."

    def handle(self, *args, **options):
        for name, codes in GROUPS.items():
            group, _ = Group.objects.get_or_create(name=name)
            perms = []
            for code in codes:
                app, codename = code.split(".")
                perms.append(Permission.objects.get(content_type__app_label=app, codename=codename))
            before = set(group.permissions.values_list("pk", flat=True))
            group.permissions.add(*perms)  # somente acrescenta: nunca remove permissões já concedidas ao grupo e não toca em usuários
            added = len(set(p.pk for p in perms) - before)
            self.stdout.write(self.style.SUCCESS(f"{name}: {len(perms)} permissões ({added} novas)"))
