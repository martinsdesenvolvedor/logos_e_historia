"""Catálogo das posições publicitárias da Fase 01 (idempotente). Não altera registros existentes."""
from .models import AdPlacement

GLOBAL_PAGES = ["home", "categories", "themes", "library", "article"]
D = dict  # (atalho)
# key: (nome, página/localização, seção, formato, largura, h_desktop, h_tablet, h_mobile, dispositivos (d,t,m), largura mínima, prioridade, conteúdo mínimo, ordem)
NEW_POSITIONS = {
    "home-04": ("Home 04 · após a Hero", "Home · após a Hero, antes da publicação em destaque", "Abertura", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 40, 0, 4),
    "home-05": ("Home 05 · após categorias", "Home · após a seção de categorias", "Categorias", "728x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 4, 5),
    "home-06": ("Home 06 · grade de temas", "Home · integrada à grade de coleções temáticas", "Temas", "300x250", 300, 250, 250, 250, (1, 1, 1), 0, 55, 2, 6),
    "home-07": ("Home 07 · in-feed recentes", "Home · in-feed na grade de artigos recentes", "Novos na biblioteca", "in-feed", None, 250, 250, 250, (1, 1, 0), 0, 50, 3, 7),
    "home-08": ("Home 08 · autor e newsletter", "Home · entre Sobre o autor e a Newsletter", "Fechamento", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 0, 8),
    "categories-02": ("Categorias 02 · antes da grade", "Categorias · entre o cabeçalho/filtros e a grade", "Topo da listagem", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 40, 4, 11),
    "categories-03": ("Categorias 03 · na grade", "Categorias · retangular integrada à grade (após o 4º card)", "Grade", "300x250", 300, 250, 250, 250, (1, 1, 0), 0, 55, 5, 12),
    "themes-02": ("Temas 02 · entre fileiras", "Temas · banner após o 6º tema", "Grade", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 55, 9, 21),
    "themes-03": ("Temas 03 · in-feed", "Temas · in-feed na grade (após o 3º tema)", "Grade", "in-feed", None, 250, 250, 250, (1, 1, 0), 0, 45, 6, 22),
    "library-03": ("Biblioteca 03 · após filtros", "Biblioteca · após a pesquisa e os filtros", "Topo da listagem", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 40, 6, 31),
    "library-04": ("Biblioteca 04 · in-feed", "Biblioteca · in-feed na grade (após o 3º artigo)", "Grade", "in-feed", None, 250, 250, 250, (1, 1, 0), 0, 55, 6, 32),
    "library-05": ("Biblioteca 05 · retangular", "Biblioteca · retangular na grade (após o 9º artigo)", "Grade", "300x250", 300, 250, 250, 250, (1, 1, 0), 0, 45, 10, 33),
    "article-01": ("Leitura 01 · topo", "Leitura · banner superior, fora do corpo editorial", "Topo", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 0, 41),
    "article-02": ("Leitura 02 · in-article 1", "Leitura · 1º anúncio interno, entre blocos completos", "Corpo do artigo", "in-article", None, 250, 250, 250, (1, 1, 1), 0, 60, 800, 42),
    "article-03": ("Leitura 03 · in-article 2", "Leitura · 2º anúncio interno, região intermediária", "Corpo do artigo", "in-article", None, 250, 250, 250, (1, 1, 1), 0, 55, 1600, 43),
    "article-04": ("Leitura 04 · in-article 3", "Leitura · 3º anúncio interno, artigos muito extensos", "Corpo do artigo", "in-article", None, 250, 250, 250, (1, 1, 0), 0, 50, 2500, 44),
    "article-05": ("Leitura 05 · barra lateral", "Leitura · barra lateral editorial, antes do índice (se houver espaço)", "Barra lateral", "responsive", None, 250, None, 250, (1, 0, 0), 1200, 40, 0, 45),
    "article-06": ("Leitura 06 · após o conteúdo", "Leitura · após o conteúdo, antes da navegação e dos comentários", "Fechamento", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 0, 46),
}


# Refinamento da Fase 01: laterais por seção/região e Meus artigos salvos (todas desativadas ao criar; só computador).
R = (1, 0, 0)
NEW_POSITIONS_R2 = {
    "home-rail-topics-left": ("Home · lateral esquerda · rotas", "Home · margem esquerda da seção Rotas de conhecimento", "Rotas de conhecimento", "160x600", 160, 600, None, 600, R, 0, 45, 0, 51),
    "home-rail-topics-right": ("Home · lateral direita · rotas", "Home · margem direita da seção Rotas de conhecimento", "Rotas de conhecimento", "160x600", 160, 600, None, 600, R, 0, 45, 0, 52),
    "home-rail-themes-left": ("Home · lateral esquerda · temas", "Home · margem esquerda da seção Explore por tema", "Explore por tema", "160x600", 160, 600, None, 600, R, 0, 45, 0, 53),
    "home-rail-themes-right": ("Home · lateral direita · temas", "Home · margem direita da seção Explore por tema", "Explore por tema", "160x600", 160, 600, None, 600, R, 0, 45, 0, 54),
    "home-rail-recent-left": ("Home · lateral esquerda · recentes", "Home · margem esquerda da seção Novos na biblioteca", "Novos na biblioteca", "160x600", 160, 600, None, 600, R, 0, 45, 0, 55),
    "home-rail-recent-right": ("Home · lateral direita · recentes", "Home · margem direita da seção Novos na biblioteca", "Novos na biblioteca", "160x600", 160, 600, None, 600, R, 0, 45, 0, 56),
    "home-rail-author-left": ("Home · lateral esquerda · autor", "Home · margem esquerda da seção Sobre o autor", "Sobre o autor", "120x240", 120, 240, None, 240, R, 0, 40, 0, 57),
    "home-rail-author-right": ("Home · lateral direita · autor", "Home · margem direita da seção Sobre o autor", "Sobre o autor", "120x240", 120, 240, None, 240, R, 0, 40, 0, 58),
    "themes-rail-mid-left": ("Temas · lateral esquerda intermediária", "Temas · margem esquerda, a partir da 3ª fileira", "Parte intermediária", "120x240", 120, 240, None, 240, R, 0, 45, 7, 23),
    "themes-rail-mid-right": ("Temas · lateral direita intermediária", "Temas · margem direita, a partir da 3ª fileira", "Parte intermediária", "120x240", 120, 240, None, 240, R, 0, 45, 7, 24),
    "themes-rail-end-left": ("Temas · lateral esquerda inferior", "Temas · margem esquerda, a partir da 4ª fileira", "Parte inferior", "120x240", 120, 240, None, 240, R, 0, 40, 10, 25),
    "themes-rail-end-right": ("Temas · lateral direita inferior", "Temas · margem direita, a partir da 4ª fileira", "Parte inferior", "120x240", 120, 240, None, 240, R, 0, 40, 10, 26),
    "library-rail-mid-left": ("Biblioteca · lateral esquerda intermediária", "Biblioteca · margem esquerda, a partir da 3ª fileira", "Parte intermediária", "120x240", 120, 240, None, 240, R, 0, 45, 7, 34),
    "library-rail-mid-right": ("Biblioteca · lateral direita intermediária", "Biblioteca · margem direita, a partir da 3ª fileira", "Parte intermediária", "120x240", 120, 240, None, 240, R, 0, 45, 7, 35),
    "library-rail-end-left": ("Biblioteca · lateral esquerda inferior", "Biblioteca · margem esquerda, a partir da 4ª fileira", "Parte inferior", "120x240", 120, 240, None, 240, R, 0, 40, 10, 36),
    "library-rail-end-right": ("Biblioteca · lateral direita inferior", "Biblioteca · margem direita, a partir da 4ª fileira", "Parte inferior", "120x240", 120, 240, None, 240, R, 0, 40, 10, 37),
    "saved-01": ("Salvos 01 · banner intermediário", "Meus artigos salvos · banner entre fileiras (após o 6º artigo)", "Parte intermediária", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 50, 7, 61),
    "saved-02": ("Salvos 02 · in-feed", "Meus artigos salvos · in-feed na grade (após o 3º artigo)", "Grade", "in-feed", None, 250, 250, 250, (1, 1, 0), 0, 45, 4, 62),
    "saved-03": ("Salvos 03 · após a paginação", "Meus artigos salvos · banner após a paginação", "Parte inferior", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 40, 3, 63),
    "saved-rail-mid-left": ("Salvos · lateral esquerda intermediária", "Meus artigos salvos · margem esquerda, a partir da 3ª fileira", "Parte intermediária", "120x240", 120, 240, None, 240, R, 0, 40, 7, 64),
    "saved-rail-mid-right": ("Salvos · lateral direita intermediária", "Meus artigos salvos · margem direita, a partir da 3ª fileira", "Parte intermediária", "120x240", 120, 240, None, 240, R, 0, 40, 7, 65),
    "article-rail-mid-left": ("Leitura · lateral esquerda intermediária", "Leitura · margem esquerda, metade do texto (artigos extensos)", "Parte intermediária", "160x600", 160, 600, None, 600, R, 0, 40, 1600, 47),
    "article-rail-mid-right": ("Leitura · lateral direita intermediária", "Leitura · margem direita, metade do texto (artigos extensos)", "Parte intermediária", "160x600", 160, 600, None, 600, R, 0, 40, 1600, 48),
    "article-rail-end-left": ("Leitura · lateral esquerda inferior", "Leitura · margem esquerda, parte final do texto (artigos muito extensos)", "Parte inferior", "160x600", 160, 600, None, 600, R, 0, 35, 2500, 49),
    "article-rail-end-right": ("Leitura · lateral direita inferior", "Leitura · margem direita, parte final do texto (artigos muito extensos)", "Parte inferior", "160x600", 160, 600, None, 600, R, 0, 35, 2500, 50),
}
ALL_NEW = {**NEW_POSITIONS, **NEW_POSITIONS_R2}

# Ajustes pedidos expressamente no refinamento (aplicados só se ainda diferentes; restauráveis pelo painel).
BANNER_90 = dict(format="970x90", width=None, min_height_desktop=90, min_height_tablet=90, min_height_mobile=100, desktop_size="970 × 90")
REFINEMENTS = {
    "home-02": BANNER_90, "themes-01": BANNER_90, "library-02": BANNER_90,
    "categories-03": dict(min_content=8),  # integrada à grade só com 8+ categorias exibidas
}


def apply_refinements():
    """Aplica os ajustes de dimensão/condição e inclui "saved" nas laterais globais. Retorna as chaves alteradas."""
    changed = []
    for key, values in REFINEMENTS.items():
        obj = AdPlacement.objects.filter(key=key).first()
        if obj and any(getattr(obj, f) != v for f, v in values.items()):
            for f, v in values.items():
                setattr(obj, f, v)
            obj.save(update_fields=[*values, "updated_at"])
            changed.append(key)
    for obj in AdPlacement.objects.filter(key__in=["global-left", "global-right"]):
        pages = list(obj.pages or GLOBAL_PAGES)
        if "saved" not in pages:
            obj.pages = pages + ["saved"]
            obj.save(update_fields=["pages", "updated_at"])
            changed.append(obj.key)
    return changed


def ensure_positions(activate=()):
    """Cria as posições que faltarem (desativadas). `activate`: chaves a ativar (somente no ensaio). Retorna (criadas, ativadas)."""
    created, activated = [], []
    for key, (label, location, section, fmt, width, hd, ht, hm, dev, minvw, prio, minc, order) in ALL_NEW.items():
        obj, was_created = AdPlacement.objects.get_or_create(key=key, defaults=D(
            label=label, location=location, section=section, format=fmt, width=width, min_height_desktop=hd, min_height_tablet=ht,
            min_height_mobile=hm, show_desktop=bool(dev[0]), show_tablet=bool(dev[1]), show_mobile=bool(dev[2]), min_viewport=minvw,
            priority=prio, min_content=minc, order=order, active=False,
            desktop_size=dict(AdPlacement.Format.choices).get(fmt, fmt.replace("x", " × ")), mobile_size="Adaptável"))
        if was_created:
            created.append(key)
        if key in activate and not obj.active:
            obj.active = True
            obj.save(update_fields=["active", "updated_at"])
            activated.append(key)
    return created, activated


# Módulos da Enciclopédia (Etapa A em diante): posições próprias, criadas DESATIVADAS e fora do catálogo da Fase 01.
# Não ocupam espaço até serem ativadas no painel. Idempotente: nunca altera posições já existentes.
MODULE_POSITIONS = {
    "characters-01": ("Personagens 01 · após o destaque", "Listagem de personagens · entre o destaque e os demais personagens", "Após o destaque", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 0, 60),
    "characters-02": ("Personagens 02 · após a grade", "Listagem de personagens · após a grade (6+ personagens)", "Grade", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 6, 61),
    "characters-03": ("Personagem 03 · antes dos relacionados", "Página do personagem · antes de “Continue explorando”", "Antes dos conteúdos relacionados", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 0, 62),
    # Etapa B · Eventos históricos
    "events-01": ("Eventos 01 · após o destaque", "Listagem de eventos · entre o destaque e os acontecimentos para explorar", "Após o destaque", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 0, 70),
    "events-02": ("Eventos 02 · após a grade", "Listagem de eventos · após a grade (6+ eventos)", "Grade", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 6, 71),
    "events-03": ("Evento 03 · antes dos relacionados", "Página do evento · antes de “Continue explorando”", "Antes dos conteúdos relacionados", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 0, 72),
    "timeline-01": ("Linha do tempo 01 · após a cronologia", "Linha do tempo · após a lista de marcos (6+ marcos)", "Após a cronologia", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 6, 73),
    # Etapa D · Glossário
    "glossary-01": ("Glossário 01 · após os conceitos", "Glossário · após a lista de conceitos (6+ conceitos)", "Após os conceitos", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 6, 80),
    # Etapa E · Documentos históricos (nunca dentro de documentos, transcrições, traduções, citações ou referências)
    "documents-01": ("Documentos 01 · após a lista", "Documentos históricos · após a lista de documentos (6+ documentos)", "Após os documentos", "970x90", None, 90, 90, 100, (1, 1, 1), 0, 45, 6, 85),
}


def ensure_module_positions():
    """Cria as posições dos módulos que faltarem (sempre desativadas). Retorna as chaves criadas."""
    created = []
    for key, (label, location, section, fmt, width, hd, ht, hm, dev, minvw, prio, minc, order) in MODULE_POSITIONS.items():
        _, was_created = AdPlacement.objects.get_or_create(key=key, defaults=D(
            label=label, location=location, section=section, format=fmt, width=width, min_height_desktop=hd, min_height_tablet=ht,
            min_height_mobile=hm, show_desktop=bool(dev[0]), show_tablet=bool(dev[1]), show_mobile=bool(dev[2]), min_viewport=minvw,
            priority=prio, min_content=minc, order=order, active=False,
            desktop_size=dict(AdPlacement.Format.choices).get(fmt, fmt.replace("x", " × ")), mobile_size="Adaptável"))
        if was_created:
            created.append(key)
    return created


# Publicidade interna configurável (campanhas próprias): oportunidades 4 a 9 do corpo do artigo. As três primeiras continuam sendo
# article-02/03/04 (identificadores preservados). Criadas DESATIVADAS; o limite efetivo vem de AdSettings.inarticle (min_content é ignorado).
INLINE_EXTRA = {
    f"article-{n:02d}": (f"Leitura {n:02d} · in-article {n - 3}", f"Leitura · {n - 3}º anúncio interno extra, entre blocos completos", "Corpo do artigo", "in-article", None, 250, 250, 250, (1, 1, 1), 0, 45, 0, 84 + n)
    for n in range(7, 13)
}


def ensure_inline_positions():
    """Cria article-07..article-12 (desativadas) se faltarem. Idempotente; nunca altera posições existentes. Retorna as chaves criadas."""
    created = []
    for key, (label, location, section, fmt, width, hd, ht, hm, dev, minvw, prio, minc, order) in INLINE_EXTRA.items():
        _, was_created = AdPlacement.objects.get_or_create(key=key, defaults=D(
            label=label, location=location, section=section, format=fmt, width=width, min_height_desktop=hd, min_height_tablet=ht,
            min_height_mobile=hm, show_desktop=bool(dev[0]), show_tablet=bool(dev[1]), show_mobile=bool(dev[2]), min_viewport=minvw,
            priority=prio, min_content=minc, order=order, active=False, desktop_size="in-article", mobile_size="Adaptável"))
        if was_created:
            created.append(key)
    return created
