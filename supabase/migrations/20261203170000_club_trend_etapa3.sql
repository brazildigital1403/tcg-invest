-- Calendario da trend, etapa 3 (03/12/2026). Continua 20261203150000_club_trend_etapa2.sql.
-- 1. O calendario alimenta o carrossel de Trends da casa: club_trends_lista passa a devolver tambem
--    as trends de calendario (publicadas ou encerradas) que ja tem pelo menos um post enviado, no
--    mesmo formato das trends montadas a mao. Trend sem post nenhum nao aparece.
-- 2. Historico de participacao para a organizacao (papel 'feed'): por pessoa, em quantas trends
--    esteve, quantas vezes postou, avisou que nao conseguia ou deixou a vez passar.
--
-- ROLLBACK:
--   drop function public.club_trend_historico();
--   rodar de novo o "create or replace" de club_trends_lista de 20261111140000_club_trends.sql.

create or replace function public.club_trends_lista()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(x.j order by x.ordem, x.criado desc), '[]'::jsonb)
  from (
    -- Trends montadas a mao (club_trend_posts).
    select t.ordem, t.created_at as criado, jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'titulo', t.titulo, 'tema', t.tema,
      'postaram', (select count(*) from public.club_trend_posts p where p.trend_id = t.id and p.status = 'publicado'),
      'total', (select count(*) from public.club_trend_posts p where p.trend_id = t.id),
      'aguardando', (select coalesce(jsonb_agg(p.nome order by p.posicao), '[]'::jsonb)
                       from public.club_trend_posts p where p.trend_id = t.id and p.status = 'aguardando'),
      'posts', (select coalesce(jsonb_agg(jsonb_build_object(
                         'nome', p.nome, 'pessoa', p.pessoa, 'tipo', p.tipo, 'link', p.link_url, 'capa', p.capa_path
                       ) order by p.posicao), '[]'::jsonb)
                  from public.club_trend_posts p where p.trend_id = t.id and p.status = 'publicado')
    ) as j
    from public.club_trends t
    where t.status = 'publicado' and t.cal_status is null
      and exists (select 1 from public.club_trend_posts p where p.trend_id = t.id and p.status = 'publicado')

    union all

    -- Trends de calendario: os posts sao as vezes com post enviado (e ainda no ar no Feed).
    select t.ordem, t.created_at as criado, jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'titulo', t.titulo, 'tema', left(t.titulo, 30),
      'postaram', (select count(*) from public.club_trend_vezes v join public.club_conteudos c on c.id = v.conteudo_id
                   where v.trend_id = t.id and v.situacao = 'postou' and c.status = 'ativo' and c.feed_oculto_em is null),
      'total', (select count(*) from public.club_trend_vezes v where v.trend_id = t.id and (v.user_id is not null or v.nome is not null)),
      -- "Vem mais por ai": so quem ainda tem a vez pela frente, e so com o calendario no ar.
      'aguardando', case when t.cal_status <> 'publicado' then '[]'::jsonb else
        (select coalesce(jsonb_agg(coalesce('@' || nullif(public.club_instagram_limpo(u.instagram), ''), v.nome) order by v.dia, v.hora), '[]'::jsonb)
         from public.club_trend_vezes v left join public.users u on u.id = v.user_id
         where v.trend_id = t.id and v.situacao <> 'postou' and (v.user_id is not null or v.nome is not null)
           and v.dia >= (now() at time zone 'America/Sao_Paulo')::date) end,
      'posts', (select coalesce(jsonb_agg(jsonb_build_object(
                         'nome', '@' || public.club_instagram_limpo(u.instagram), 'pessoa', null,
                         'tipo', case when c.formato in ('foto', 'carrossel') then 'post'
                                      when c.rede = 'instagram' then 'reel' else 'video' end,
                         'link', c.url, 'capa', v.capa_path
                       ) order by v.dia, v.hora), '[]'::jsonb)
                from public.club_trend_vezes v
                join public.club_conteudos c on c.id = v.conteudo_id
                join public.users u on u.id = v.user_id
                where v.trend_id = t.id and v.situacao = 'postou' and c.status = 'ativo' and c.feed_oculto_em is null)
    ) as j
    from public.club_trends t
    where t.cal_status in ('publicado', 'encerrado') and t.status <> 'arquivado'
      and exists (select 1 from public.club_trend_vezes v join public.club_conteudos c on c.id = v.conteudo_id
                  where v.trend_id = t.id and v.situacao = 'postou' and v.user_id is not null
                    and c.status = 'ativo' and c.feed_oculto_em is null)
  ) x;
$function$;
revoke all on function public.club_trends_lista() from public, anon, authenticated;
grant execute on function public.club_trends_lista() to anon, authenticated;

-- Historico de participacao nas trends de calendario, para a organizacao.
-- "avisou" soma o aviso ainda aberto com os que a organizacao ja resolveu passando a vez adiante
-- (esses saem de club_organizacao_log, porque a vez muda de dono).
-- "nao_postou" e vez que passou sem post e sem aviso.
create or replace function public.club_trend_historico()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if auth.uid() is null then raise exception 'nao_logado'; end if;
  if not public.club_tem_papel('feed') then raise exception 'sem_papel'; end if;
  return jsonb_build_object(
    'trends', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', t.id, 'titulo', t.titulo, 'inicio', t.cal_inicio, 'cal_status', t.cal_status,
                 'vezes', (select count(*) from public.club_trend_vezes v where v.trend_id = t.id and (v.user_id is not null or v.nome is not null)),
                 'postaram', (select count(*) from public.club_trend_vezes v where v.trend_id = t.id and v.situacao = 'postou')
               ) order by t.cal_inicio desc, t.created_at desc), '[]'::jsonb)
               from public.club_trends t where t.cal_status in ('publicado', 'encerrado')),
    'pessoas', (
      with ev as (
        select v.user_id, v.trend_id,
               (v.situacao = 'postou')::int as postou,
               (v.situacao = 'ausente')::int as avisou,
               (v.situacao = 'marcada' and v.dia < v_hoje)::int as nao_postou,
               (v.situacao = 'marcada' and v.dia >= v_hoje and t.cal_status = 'publicado')::int as a_postar
        from public.club_trend_vezes v join public.club_trends t on t.id = v.trend_id
        where v.user_id is not null and t.cal_status in ('publicado', 'encerrado')
        union all
        select (l.detalhe->>'de')::uuid, (l.detalhe->>'trend')::uuid, 0, 1, 0, 0
        from public.club_organizacao_log l
        where l.acao in ('trend_ausencia_chamar', 'trend_ausencia_vaga') and l.detalhe->>'de' is not null
      )
      select coalesce(jsonb_agg(jsonb_build_object(
               'arroba', p.arroba, 'trends', p.trends, 'postou', p.postou, 'avisou', p.avisou,
               'nao_postou', p.nao_postou, 'a_postar', p.a_postar
             ) order by p.postou desc, p.arroba), '[]'::jsonb)
      from (
        select nullif(public.club_instagram_limpo(u.instagram), '') as arroba, count(distinct e.trend_id) as trends,
               sum(e.postou) as postou, sum(e.avisou) as avisou, sum(e.nao_postou) as nao_postou, sum(e.a_postar) as a_postar
        from ev e join public.users u on u.id = e.user_id
        group by u.id, u.instagram
      ) p
      where p.arroba is not null)
  );
end;
$$;
revoke all on function public.club_trend_historico() from public, anon, authenticated;
grant execute on function public.club_trend_historico() to authenticated;
