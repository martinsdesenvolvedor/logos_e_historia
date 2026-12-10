"""Padrão global de paginação e ordenação estável (site público e painel)."""
from rest_framework.filters import OrderingFilter
from rest_framework.pagination import PageNumberPagination


def stable(queryset):
    """Acrescenta a chave primária como desempate: páginas sem duplicidade nem lacunas em dados estáveis."""
    order = list(queryset.query.order_by) or list(queryset.model._meta.ordering or [])
    if any(isinstance(item, str) and item.lstrip("-") in ("pk", "id") for item in order):
        return queryset
    return queryset.order_by(*order, "-pk")


class StableOrderingFilter(OrderingFilter):
    def filter_queryset(self, request, queryset, view):
        return stable(super().filter_queryset(request, queryset, view))


class PublicPagination(PageNumberPagination):
    """Site público: 12 artigos ou temas por página (page_size opcional, limitado)."""
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 48


class OptionalPagination(PublicPagination):
    """Pagina somente quando ?page ou ?page_size for informado; sem eles devolve a lista completa (menus e seletores)."""
    def paginate_queryset(self, queryset, request, view=None):
        if "page" not in request.query_params and self.page_size_query_param not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)


class CommentPagination(PageNumberPagination):
    """Comentários principais do artigo (as respostas acompanham o comentário de origem)."""
    page_size = 20
    page_size_query_param = None
