# Proposta — representação de ações automáticas no Histórico (NÃO aplicada)

**Problema.** Scripts de promoção anteriores (`ads_taxonomia.py`, `ads_biblioteca.py`, `ads_laterais.py`, `cat_desc.py`)
registravam no Histórico (`django_admin_log`) em nome do primeiro superusuário ativo, atribuindo a uma pessoa uma ação automática.
O `LogEntry` do Django exige um usuário (chave estrangeira obrigatória).

**Já adotado nesta fase (sem mudança estrutural).** O novo procedimento `ads_fase01.py` não grava no Histórico:
emite um registro JSON com `"ator": "sistema (script de promoção)"`, banco, data, criadas e ativadas,
arquivado em `_baseline/promocao_pendente/ads_fase01_registro_ensaio_20261203.json`. Registros antigos não foram alterados.

**Proposta para decisão (mudança fora do modelo de publicidade — requer autorização específica):**
1. Conta técnica dedicada `sistema` (inativa, senha inutilizável, sem grupos nem permissões, `is_staff=False`),
   criada por migration de dados; scripts passam a registrar com ela e mensagem prefixada “[Automático]”.
2. O painel exibe “Sistema (ação automática)” para esse usuário no Histórico, com filtro próprio.
3. Os scripts antigos são ajustados para usar a conta técnica antes de qualquer nova execução.
Alternativa sem conta técnica: tabela própria de eventos do sistema (exige migration e tela nova; maior custo).
