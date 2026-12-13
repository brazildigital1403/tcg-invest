-- Trend Treinadores: o modal da carta passa a valer para todos os creators.
-- Rollback: rodar o bloco inverso (voltar o case do p.nome = 'Bynx').
do $do$
declare
  antes text := pg_get_functiondef('public.club_trends_lista()'::regprocedure);
  depois text;
begin
  depois := replace(antes, $a$'slug', case when p.nome = 'Bynx' then c.slug end, 'id', case when p.nome = 'Bynx' then c.id end$a$,
                           $b$'slug', c.slug, 'id', c.id$b$);
  if depois = antes then raise exception 'trecho nao encontrado em club_trends_lista'; end if;
  execute depois;
end
$do$;
