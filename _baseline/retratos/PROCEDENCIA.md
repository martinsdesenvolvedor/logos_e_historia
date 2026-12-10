# Retratos dos personagens — procedência (modelo demonstrativo do ensaio)

Arquivos: `frontend/src/demo/img/retratos/personagem-<slug>-{400,800,1200}.webp` (recorte 382:270 preservando o rosto).
Entram somente no build do ensaio (`VITE_HOME_DEMO=1`); o build operacional não contém nenhum deles (verificado).
Obtidos em 05/12/2026 pela API do Wikimedia Commons. Todas as obras são anteriores a 1700, com autores falecidos há
mais de 300 anos: domínio público, compatível com uso comercial e com o portal monetizado. Reproduções fotográficas
fiéis de obras bidimensionais em domínio público não geram novos direitos (política do Commons e da Wikimedia Foundation).

| Personagem | Obra | Autor e data | Acervo | Licença | Arquivo no Commons | Resolução da fonte usada |
|---|---|---|---|---|---|---|
| Martinho Lutero | Retrato de Martinho Lutero | Lucas Cranach, o Velho, 1528 | Kunstsammlungen der Veste Coburg | Domínio público | [File:Lucas Cranach d.Ä. - Martin Luther, 1528 (Veste Coburg).jpg](https://commons.wikimedia.org/wiki/File:Lucas_Cranach_d.%C3%84._-_Martin_Luther,_1528_(Veste_Coburg).jpg) | original 2148×3400 · usada 1920×3039 |
| João Calvino | Retrato de João Calvino (“Ioannes Calvinus”) | Autor anônimo (França), c. 1550 | Museum Catharijneconvent, Utrecht (RMCC s84) | Domínio público | [File:John Calvin Museum Catharijneconvent RMCC s84 cropped.png](https://commons.wikimedia.org/wiki/File:John_Calvin_Museum_Catharijneconvent_RMCC_s84_cropped.png) | original 4457×6187 · usada 1920×2665 |
| Agostinho de Hipona | Santo Agostinho | Philippe de Champaigne, c. 1645–1650 | Los Angeles County Museum of Art | Domínio público | [File:Saint Augustine by Philippe de Champaigne.jpg](https://commons.wikimedia.org/wiki/File:Saint_Augustine_by_Philippe_de_Champaigne.jpg) | original 3135×4000 (usada integralmente) |
| Tomás de Aquino | São Tomás de Aquino (detalhe do Políptico Demidoff) | Carlo Crivelli, 1476 | National Gallery, Londres | Domínio público | [File:Carlo Crivelli 007.jpg](https://commons.wikimedia.org/wiki/File:Carlo_Crivelli_007.jpg) | original 2024×3144 · usada 1920×2982 |

Natureza das imagens (exibida na legenda das biografias):
- Lutero e Calvino: **retratos de época** (pintados em vida dos retratados).
- Agostinho e Tomás de Aquino: **representações artísticas posteriores** (não há retratos feitos em vida); não são
  apresentadas como semelhança documental.
- Nenhuma imagem foi gerada por IA; nenhum filtro além de redimensionamento e nitidez leve (unsharp 0,6 px / 45%).

Resolução e peso (WebP):

| Personagem | Antes (esboço) | 400 px | 800 px | 1200 px |
|---|---|---|---|---|
| Martinho Lutero | 382×270 · 4 KB | 14 KB | 54 KB | 80 KB |
| João Calvino | 382×270 · 4 KB | 14 KB | 76 KB | 159 KB |
| Agostinho de Hipona | 382×270 · 5 KB | 17 KB | 59 KB | 81 KB |
| Tomás de Aquino | 382×270 · 5 KB | 26 KB | 59 KB | 72 KB |

Os arquivos antigos (`frontend/src/demo/img/personagem-*.webp`) foram mantidos no disco, sem uso; podem ser removidos
após a homologação.
