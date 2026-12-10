from django.core.management.base import BaseCommand
from django.utils import timezone
from articles.models import Article,Category,Theme
class Command(BaseCommand):
    def handle(self,*a,**kw):
        rows=[("Teologia","teologia","book-open"),("História da Igreja","historia-da-igreja","history"),("Estudos Bíblicos","estudos-biblicos","feather"),("História Geral","historia-geral","clock")]
        cats={s:Category.objects.get_or_create(slug=s,defaults={"name":n,"icon":i,"description":f"Artigos sobre {n.lower()}."})[0] for n,s,i in rows}
        theme,_=Theme.objects.get_or_create(slug="teologia-da-prosperidade",defaults={"name":"Teologia da Prosperidade","category":cats["teologia"],"featured":True,"description":"Uma análise bíblica, histórica e pastoral das origens, argumentos e efeitos da teologia da prosperidade."})
        samples=[(1,"Teologia da prosperidade: o que é e por que estudá-la?","Uma introdução criteriosa à série e suas perguntas centrais."),(2,"As raízes históricas do evangelho da prosperidade","Das correntes do pensamento positivo a um movimento religioso global."),(3,"Fé, riqueza e sofrimento à luz das Escrituras","Uma leitura bíblica atenta ao contexto e ao testemunho integral das Escrituras.")]
        for number,title,excerpt in samples: Article.objects.get_or_create(theme=theme,article_number=number,defaults={"title":title,"slug":f"teologia-da-prosperidade-{number}","excerpt":excerpt,"content":f"<p>{excerpt}</p><h2>Uma análise responsável</h2><p>Este é um conteúdo demonstrativo. Substitua-o no painel pelo artigo completo, original e referenciado do episódio {number}.</p><h2>Contexto e fontes</h2><p>O estudo exige atenção ao contexto histórico, à exegese e à diversidade de interpretações.</p>","tags":"teologia da prosperidade, história da igreja, estudos bíblicos","status":Article.Status.PUBLISHED,"published_at":timezone.now(),"featured":number==1,"seo_description":excerpt})
        self.stdout.write(self.style.SUCCESS("Conteúdo inicial criado."))
