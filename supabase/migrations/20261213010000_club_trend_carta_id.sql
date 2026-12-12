-- Trend Treinadores: o modal da carta busca os dados pelo id. Sai junto do slug (hoje so no card da Bynx).
-- Rollback: recriar club_trends_lista() como em 20261213000000_club_trend_link_carta.sql.
do $do$
declare
  antes text := pg_get_functiondef('public.club_trends_lista()'::regprocedure);
  depois text;
begin
  depois := replace(antes, $a$'slug', case when p.nome = 'Bynx' then c.slug end$a$,
                           $b$'slug', case when p.nome = 'Bynx' then c.slug end, 'id', case when p.nome = 'Bynx' then c.id end$b$);
  if depois = antes then raise exception 'trecho nao encontrado em club_trends_lista'; end if;
  execute depois;
end
$do$;
