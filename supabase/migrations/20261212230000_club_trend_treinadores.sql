-- Trend Treinadores (12/12/2026, mockup "Trend Treinadores, 3 ambientes", opcao C).
-- Cada post de trend pode guardar as 3 cartas favoritas do creator. Guarda so o id do
-- catalogo, na ordem 1, 2, 3; posicao desconhecida fica null e a tela mostra a carta virada.
-- A leitura da home passa a devolver nome e imagem. Aditivo: trend sem cartas nao muda.
--
-- Rollback:
--   recriar public.club_trends_lista() como em 20261203170000_club_trend_etapa3.sql
--   alter table public.club_trend_posts drop column cartas;

alter table public.club_trend_posts
  add column cartas jsonb
  constraint club_trend_posts_cartas_tres
  check (cartas is null or (jsonb_typeof(cartas) = 'array' and jsonb_array_length(cartas) = 3));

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
                         'nome', p.nome, 'pessoa', p.pessoa, 'tipo', p.tipo, 'link', p.link_url, 'capa', p.capa_path,
                         'cartas', case when p.cartas is null then null else
                           (select jsonb_agg(case when c.id is null then null
                                                  else jsonb_build_object('nome', coalesce(c.name_pt, c.name), 'imagem', c.image_small) end
                                             order by e.ord)
                              from jsonb_array_elements_text(p.cartas) with ordinality as e(id, ord)
                              left join public.pokemon_cards c on c.id = e.id) end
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
