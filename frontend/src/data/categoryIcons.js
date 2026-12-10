import { BookOpen, Clock3, Cross, Feather, Globe, History, Landmark, Library, Scroll } from 'lucide-react'

// Chave Lucide (Category.icon no banco) → componente. As chaves válidas são definidas no backend (CATEGORY_ICON_CHOICES).
export const CATEGORY_ICONS = {
  'book-open': BookOpen,
  history: History,
  feather: Feather,
  clock: Clock3,
  landmark: Landmark,
  scroll: Scroll,
  library: Library,
  globe: Globe,
  cross: Cross,
}

// Compatibilidade com registros antigos (sem chave válida): mesmo significado visual por slug conhecido.
const LEGACY_BY_SLUG = { teologia: BookOpen, 'historia-da-igreja': History, 'estudos-biblicos': Feather, 'historia-geral': Clock3 }

export function resolveCategoryIcon(category) {
  return CATEGORY_ICONS[category?.icon] || LEGACY_BY_SLUG[category?.slug] || Library // ícone genérico
}
