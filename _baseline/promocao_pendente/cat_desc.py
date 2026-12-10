import json
from articles.models import Category
NEW = {
 'estudos-biblicos': 'Estudos das Sagradas Escrituras, seus contextos, ensinamentos e princípios de interpretação.',
 'historia-geral': 'Civilizações, culturas, personagens e acontecimentos que marcaram a trajetória da humanidade.',
 'historia-da-igreja': 'A trajetória do cristianismo, seus movimentos, personagens e transformações ao longo dos séculos.',
 'teologia': 'Estudos sobre doutrinas, fundamentos da fé cristã, correntes teológicas e pensamento cristão.',
}
log = []
for slug, text in NEW.items():
    c = Category.objects.get(slug=slug)
    log.append({'id': c.pk, 'slug': slug, 'antes': c.description, 'depois': text})
    Category.objects.filter(pk=c.pk).update(description=text)
print(json.dumps(log, ensure_ascii=False, indent=1))
