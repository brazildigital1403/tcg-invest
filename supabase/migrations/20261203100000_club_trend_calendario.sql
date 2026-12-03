-- Calendario da trend no Feed do Club (03/12/2026). Pedido da Mika, mockup aprovado pelo Du em 03/12.
-- Etapa 1: a organizacao abre as inscricoes de uma trend, o membro toca em "Quero participar",
-- a organizacao monta o calendario (dia e horario de cada um) e publica; todo mundo le, com ou
-- sem conta. Quem ficou sem vez vira lista de espera. A tela gera o texto para o grupo.
--
-- Mora em cima de club_trends (a trend do carrossel da casa). A trend do calendario nasce com
-- status 'rascunho', entao NAO aparece na casa (club_trends_lista so le 'publicado'); o estado do
-- calendario fica em cal_status. So existe uma trend com calendario ativo por vez.
--
-- Nome publico de quem participa e o @ do Instagram (como no Feed). Nunca sai user_id nem nome
-- do cadastro para o publico; user_id so vai para a organizacao (papel 'feed') montar a lista.
--
-- Tudo nasce trancado (RLS sem policy + revoke); o navegador so chama as funcoes.
-- As colunas de post e de ausencia em club_trend_vezes ja nascem para a etapa 2 (enviar o post,
-- "nao vou conseguir postar"); nenhuma funcao desta migration escreve nelas.
--
-- ROLLBACK:
--   drop policy club_fotos_trendcal_apagar on storage.objects;
--   drop policy club_fotos_trendcal_subir on storage.objects;
--   drop policy club_fotos_trendcal_ler on storage.objects;
--   drop function public.club_trend_encerrar(uuid);
--   drop function public.club_trend_salvar(uuid, jsonb, boolean);
--   drop function public.club_trend_abrir(jsonb);
--   drop function public.club_trend_org();
--   drop function public.club_trend_org_json(uuid);
--   drop function public.club_trend_participar(uuid, boolean);
--   drop function public.club_trend_atual();
--   drop function public.club_trend_json(uuid, uuid);
--   drop function public.club_trend_ativa_id();
--   drop function public.club_trend_quando(date, time);
--   drop table public.club_trend_vezes;
--   drop table public.club_trend_inscricoes;
--   drop index public.club_trends_cal_ativo;
--   alter table public.club_trends drop constraint club_trends_cal_tem_inicio,
--     drop column capa_path, drop column cal_status, drop column cal_inicio, drop column cal_inscricoes_ate,
--     drop column cal_horarios, drop column cal_atualizado_em, drop column cal_criado_por;

-- ── Colunas do calendario em club_trends ────────────────────────────────────

alter table public.club_trends
  add column capa_path          text check (capa_path ~ '^trendcal/[A-Za-z0-9_-]+\.(webp|jpg|png)$'),
  add column cal_status         text check (cal_status in ('inscricoes', 'publicado', 'encerrado')),
  add column cal_inicio         date,
  add column cal_inscricoes_ate date,
  add column cal_horarios       time[],
  add column cal_atualizado_em  timestamptz,
  add column cal_criado_por     uuid references public.users(id) on delete set null;

alter table public.club_trends add constraint club_trends_cal_tem_inicio
  check (cal_status is null or cal_inicio is not null);

-- Uma trend com calendario ativo por vez.
create unique index club_trends_cal_ativo on public.club_trends ((true)) where cal_status in ('inscricoes', 'publicado');

-- ── Tabelas ─────────────────────────────────────────────────────────────────

create table public.club_trend_inscricoes (
  trend_id   uuid not null references public.club_trends(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  situacao   text not null default 'inscrito' check (situacao in ('inscrito', 'espera', 'saiu')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (trend_id, user_id)
);
alter table public.club_trend_inscricoes enable row level security;
revoke all on table public.club_trend_inscricoes from public, anon, authenticated;

create table public.club_trend_vezes (
  id           uuid primary key default gen_random_uuid(),
  trend_id     uuid not null references public.club_trends(id) on delete cascade,
  dia          date not null,
  -- Relogio de Brasilia.
  hora         time not null,
  -- Membro do Club; ou so um nome, para quem pediu pelo WhatsApp e ainda nao tem conta; os dois nulos = vez vaga.
  user_id      uuid references public.users(id) on delete set null,
  nome         text check (char_length(nome) between 1 and 40),
  -- Etapa 2 (nenhuma funcao desta migration escreve aqui):
  situacao     text not null default 'marcada' check (situacao in ('marcada', 'postou', 'ausente')),
  conteudo_id  uuid references public.club_conteudos(id) on delete set null,
  ausente_em   timestamptz,
  ausente_motivo text check (char_length(ausente_motivo) <= 200),
  created_at   timestamptz not null default now(),
  constraint club_trend_vezes_horario_unico unique (trend_id, dia, hora),
  constraint club_trend_vezes_um_dono check (user_id is null or nome is null)
);
create index club_trend_vezes_user_idx on public.club_trend_vezes (user_id) where user_id is not null;
alter table public.club_trend_vezes enable row level security;
revoke all on table public.club_trend_vezes from public, anon, authenticated;

-- ── Internas ────────────────────────────────────────────────────────────────

-- "sexta, 4 de dezembro, às 15h" (ou "às 15h30"), sem depender do lc_time do servidor.
create or replace function public.club_trend_quando(p_dia date, p_hora time)
returns text
language sql immutable
set search_path = public, pg_temp
as $$
  select (array['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'])[extract(dow from p_dia)::int + 1]
    || ', ' || extract(day from p_dia)::int || ' de '
    || (array['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'])[extract(month from p_dia)::int]
    || ', às ' || extract(hour from p_hora)::int || 'h'
    || case when extract(minute from p_hora)::int > 0 then lpad(extract(minute from p_hora)::int::text, 2, '0') else '' end
$$;
revoke all on function public.club_trend_quando(date, time) from public, anon, authenticated;

-- A trend com calendario valendo agora: inscricoes abertas, ou publicada e com dia ainda por vir.
-- Calendario publicado cujo ultimo dia ja passou some sozinho (sem cron).
create or replace function public.club_trend_ativa_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select t.id
  from public.club_trends t
  where t.cal_status in ('inscricoes', 'publicado')
    and not (t.cal_status = 'publicado'
             and coalesce((select max(v.dia) from public.club_trend_vezes v where v.trend_id = t.id), t.cal_inicio)
                 < (now() at time zone 'America/Sao_Paulo')::date)
  limit 1
$$;
revoke all on function public.club_trend_ativa_id() from public, anon, authenticated;

-- O que o publico le. As vezes so saem depois de publicado (o rascunho da organizacao nao vaza).
create or replace function public.club_trend_json(p_trend uuid, p_uid uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  t      public.club_trends;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_fase text;
begin
  if p_trend is null then return null; end if;
  select * into t from public.club_trends where id = p_trend and cal_status in ('inscricoes', 'publicado');
  if t.id is null then return null; end if;
  v_fase := case
    when t.cal_status = 'publicado' then 'publicado'
    when v_hoje <= coalesce(t.cal_inscricoes_ate, t.cal_inicio) then 'inscricoes'
    else 'montando' end;

  return jsonb_build_object(
    'id', t.id, 'titulo', t.titulo, 'capa', t.capa_path, 'fase', v_fase,
    'inicio', t.cal_inicio, 'inscricoes_ate', t.cal_inscricoes_ate, 'atualizado_em', t.cal_atualizado_em, 'hoje', v_hoje,
    'inscritos', (select count(*) from public.club_trend_inscricoes i where i.trend_id = t.id and i.situacao = 'inscrito'),
    'espera', (select count(*) from public.club_trend_inscricoes i where i.trend_id = t.id and i.situacao = 'espera'),
    'rostos', (select coalesce(jsonb_agg(x.arroba), '[]'::jsonb) from (
                 select public.club_instagram_limpo(u.instagram) as arroba
                 from public.club_trend_inscricoes i join public.users u on u.id = i.user_id
                 where i.trend_id = t.id and i.situacao = 'inscrito'
                 order by i.created_at desc limit 5) x),
    'minha', case when p_uid is null then null else
      (select i.situacao from public.club_trend_inscricoes i
       where i.trend_id = t.id and i.user_id = p_uid and i.situacao in ('inscrito', 'espera')) end,
    'vezes', case when t.cal_status <> 'publicado' then '[]'::jsonb else
      (select coalesce(jsonb_agg(jsonb_build_object(
                'dia', v.dia, 'hora', to_char(v.hora, 'HH24:MI'),
                'arroba', case when v.user_id is not null then nullif(public.club_instagram_limpo(u.instagram), '') end,
                'nome', v.nome,
                'vaga', v.user_id is null and v.nome is null,
                'eu', p_uid is not null and v.user_id = p_uid
              ) order by v.dia, v.hora), '[]'::jsonb)
       from public.club_trend_vezes v left join public.users u on u.id = v.user_id
       where v.trend_id = t.id) end
  );
end;
$$;
revoke all on function public.club_trend_json(uuid, uuid) from public, anon, authenticated;

-- ── Leitura publica ─────────────────────────────────────────────────────────

-- A trend do momento, para qualquer pessoa (inclusive sem conta). Nulo = nenhuma trend agora.
create or replace function public.club_trend_atual()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select public.club_trend_json(public.club_trend_ativa_id(), auth.uid())
$$;
revoke all on function public.club_trend_atual() from public, anon, authenticated;
grant execute on function public.club_trend_atual() to anon, authenticated;

-- ── Membro: quero participar / sair ─────────────────────────────────────────

-- Com as inscricoes abertas, entra como inscrito; depois disso, entra na lista de espera.
-- Estar na lista e querer participar, nao e vaga garantida.
create or replace function public.club_trend_participar(p_trend uuid, p_quero boolean)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ig   text;
  t      public.club_trends;
  v_sit  text;
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  if p_trend is null or p_trend is distinct from public.club_trend_ativa_id() then raise exception 'trend_nao_encontrada'; end if;
  select * into t from public.club_trends where id = p_trend;

  if coalesce(p_quero, false) then
    if not exists (select 1 from public.club_membros m where m.user_id = v_uid) then raise exception 'nao_membro'; end if;
    select nullif(public.club_instagram_limpo(u.instagram), '') into v_ig from public.users u where u.id = v_uid;
    if v_ig is null or v_ig !~ '^[a-z0-9._]{1,30}$' then raise exception 'sem_instagram'; end if;
    if exists (select 1 from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id = v_uid and v.dia >= v_hoje) then
      raise exception 'ja_tem_vez';
    end if;
    v_sit := case when t.cal_status = 'inscricoes' and v_hoje <= coalesce(t.cal_inscricoes_ate, t.cal_inicio) then 'inscrito' else 'espera' end;
    insert into public.club_trend_inscricoes as i (trend_id, user_id, situacao)
    values (p_trend, v_uid, v_sit)
    on conflict (trend_id, user_id) do update
      set situacao   = excluded.situacao,
          -- Quem saiu e voltou vai para o fim da fila; quem ja estava na lista guarda o lugar.
          created_at = case when i.situacao = 'saiu' then now() else i.created_at end,
          updated_at = now();
  else
    update public.club_trend_inscricoes set situacao = 'saiu', updated_at = now()
    where trend_id = p_trend and user_id = v_uid and situacao <> 'saiu';
  end if;

  return public.club_trend_json(p_trend, v_uid);
end;
$$;
revoke all on function public.club_trend_participar(uuid, boolean) from public, anon, authenticated;
grant execute on function public.club_trend_participar(uuid, boolean) to authenticated;

-- ── Organizacao (papel 'feed') ──────────────────────────────────────────────

-- Tudo que a organizacao precisa para montar: a trend, quem quer participar (na ordem de
-- inscricao), a lista de espera e as vezes (inclusive o rascunho ainda nao publicado).
create or replace function public.club_trend_org_json(p_trend uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  t      public.club_trends;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_trend is null then return jsonb_build_object('trend', null, 'hoje', v_hoje); end if;
  select * into t from public.club_trends where id = p_trend;
  if t.id is null then return jsonb_build_object('trend', null, 'hoje', v_hoje); end if;
  return jsonb_build_object('hoje', v_hoje, 'trend', jsonb_build_object(
    'id', t.id, 'titulo', t.titulo, 'capa', t.capa_path, 'cal_status', t.cal_status,
    'inicio', t.cal_inicio, 'inscricoes_ate', t.cal_inscricoes_ate, 'atualizado_em', t.cal_atualizado_em,
    'horarios', (select coalesce(jsonb_agg(to_char(h, 'HH24:MI') order by h), '[]'::jsonb) from unnest(coalesce(t.cal_horarios, '{}'::time[])) h),
    'inscritos', (select coalesce(jsonb_agg(jsonb_build_object(
                    'user_id', i.user_id, 'arroba', public.club_instagram_limpo(u.instagram), 'em', i.created_at) order by i.created_at), '[]'::jsonb)
                  from public.club_trend_inscricoes i join public.users u on u.id = i.user_id
                  where i.trend_id = t.id and i.situacao = 'inscrito'),
    'espera', (select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', i.user_id, 'arroba', public.club_instagram_limpo(u.instagram), 'em', i.created_at) order by i.updated_at), '[]'::jsonb)
               from public.club_trend_inscricoes i join public.users u on u.id = i.user_id
               where i.trend_id = t.id and i.situacao = 'espera'),
    'vezes', (select coalesce(jsonb_agg(jsonb_build_object(
                'dia', v.dia, 'hora', to_char(v.hora, 'HH24:MI'), 'user_id', v.user_id,
                'arroba', case when v.user_id is not null then nullif(public.club_instagram_limpo(u.instagram), '') end,
                'nome', v.nome) order by v.dia, v.hora), '[]'::jsonb)
              from public.club_trend_vezes v left join public.users u on u.id = v.user_id
              where v.trend_id = t.id)
  ));
end;
$$;
revoke all on function public.club_trend_org_json(uuid) from public, anon, authenticated;

create or replace function public.club_trend_org()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'nao_logado'; end if;
  if not public.club_tem_papel('feed') then raise exception 'sem_papel'; end if;
  return public.club_trend_org_json(public.club_trend_ativa_id());
end;
$$;
revoke all on function public.club_trend_org() from public, anon, authenticated;
grant execute on function public.club_trend_org() to authenticated;

-- Abre as inscricoes de uma trend nova. p: titulo, inicio, inscricoes_ate (opcional), capa (opcional).
create or replace function public.club_trend_abrir(p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_titulo text := btrim(coalesce(p->>'titulo', ''));
  v_capa   text := nullif(btrim(coalesce(p->>'capa', '')), '');
  v_inicio date;
  v_ate    date;
  v_id     uuid;
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  if not public.club_tem_papel('feed') then raise exception 'sem_papel'; end if;
  if char_length(v_titulo) not between 3 and 60 then raise exception 'titulo_invalido'; end if;
  begin
    v_inicio := (p->>'inicio')::date;
    v_ate    := nullif(p->>'inscricoes_ate', '')::date;
  exception when others then raise exception 'data_invalida';
  end;
  if v_inicio is null or v_inicio < v_hoje or v_inicio > v_hoje + 120 then raise exception 'data_invalida'; end if;
  if v_ate is not null and (v_ate < v_hoje or v_ate > v_inicio) then raise exception 'data_invalida'; end if;
  if v_capa is not null and v_capa !~ '^trendcal/[A-Za-z0-9_-]+\.(webp|jpg|png)$' then raise exception 'capa_invalida'; end if;

  -- Calendario publicado que ja terminou sai da frente sozinho.
  update public.club_trends set cal_status = 'encerrado', updated_at = now()
  where cal_status in ('inscricoes', 'publicado') and id is distinct from public.club_trend_ativa_id();
  if public.club_trend_ativa_id() is not null then raise exception 'ja_tem_trend'; end if;

  insert into public.club_trends (slug, titulo, tema, status, capa_path, cal_status, cal_inicio, cal_inscricoes_ate, cal_horarios, cal_criado_por)
  values ('calendario-' || to_char(now() at time zone 'America/Sao_Paulo', 'YYYYMMDD-HH24MISS'), v_titulo, 'Trend', 'rascunho',
          v_capa, 'inscricoes', v_inicio, v_ate, array['10:00', '15:00', '18:00']::time[], v_uid)
  returning id into v_id;

  insert into public.club_organizacao_log (user_id, papel, acao, alvo, detalhe)
  values (v_uid, 'feed', 'trend_abrir', v_id::text, jsonb_build_object('titulo', v_titulo, 'inicio', v_inicio, 'inscricoes_ate', v_ate));

  return public.club_trend_org_json(v_id);
end;
$$;
revoke all on function public.club_trend_abrir(jsonb) from public, anon, authenticated;
grant execute on function public.club_trend_abrir(jsonb) to authenticated;

-- Salva o calendario. p: titulo, inicio, inscricoes_ate, capa, horarios ["HH:MM"], vezes [{dia, hora, user_id | nome}].
-- p_publicar = false guarda o rascunho (so antes da primeira publicacao); true publica ou republica.
-- Ao publicar: quem tem vez nova ou trocada recebe aviso no sino, e quem queria participar e ficou
-- sem vez vai para a lista de espera.
-- ETAPA 2: as vezes sao regravadas por inteiro; quando houver post preso a vez, trocar por atualizacao linha a linha.
create or replace function public.club_trend_salvar(p_trend uuid, p jsonb, p_publicar boolean)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid      uuid := auth.uid();
  v_hoje     date := (now() at time zone 'America/Sao_Paulo')::date;
  t          public.club_trends;
  v_titulo   text := btrim(coalesce(p->>'titulo', ''));
  v_capa     text := nullif(btrim(coalesce(p->>'capa', '')), '');
  v_inicio   date;
  v_ate      date;
  v_horarios time[];
  v_vezes    jsonb := coalesce(p->'vezes', '[]'::jsonb);
  v_antes    jsonb;
  v_era_pub  boolean;
  r          record;
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  if not public.club_tem_papel('feed') then raise exception 'sem_papel'; end if;
  select * into t from public.club_trends where id = p_trend and cal_status in ('inscricoes', 'publicado') for update;
  if t.id is null then raise exception 'trend_nao_encontrada'; end if;
  v_era_pub := t.cal_status = 'publicado';
  if v_era_pub and not coalesce(p_publicar, false) then raise exception 'ja_publicado'; end if;

  if char_length(v_titulo) not between 3 and 60 then raise exception 'titulo_invalido'; end if;
  if v_capa is not null and v_capa !~ '^trendcal/[A-Za-z0-9_-]+\.(webp|jpg|png)$' then raise exception 'capa_invalida'; end if;
  if jsonb_typeof(v_vezes) <> 'array' or jsonb_array_length(v_vezes) > 200 then raise exception 'vez_invalida'; end if;
  if coalesce(p_publicar, false) and jsonb_array_length(v_vezes) = 0 then raise exception 'sem_vezes'; end if;
  begin
    v_inicio := (p->>'inicio')::date;
    v_ate    := nullif(p->>'inscricoes_ate', '')::date;
    select coalesce(array_agg(distinct h::time order by h::time), '{}'::time[]) into v_horarios
    from jsonb_array_elements_text(coalesce(p->'horarios', '[]'::jsonb)) h;
  exception when others then raise exception 'data_invalida';
  end;
  if v_inicio is null or (v_ate is not null and v_ate > v_inicio) then raise exception 'data_invalida'; end if;
  if cardinality(v_horarios) > 12 then raise exception 'data_invalida'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('u', v.user_id, 'd', v.dia, 'h', v.hora)), '[]'::jsonb) into v_antes
  from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id is not null;

  begin
    delete from public.club_trend_vezes where trend_id = p_trend;
    insert into public.club_trend_vezes (trend_id, dia, hora, user_id, nome)
    select p_trend, (e->>'dia')::date, (e->>'hora')::time, nullif(e->>'user_id', '')::uuid, nullif(btrim(coalesce(e->>'nome', '')), '')
    from jsonb_array_elements(v_vezes) e;
  exception
    when unique_violation then raise exception 'vez_repetida';
    when others then raise exception 'vez_invalida';
  end;
  if exists (select 1 from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id is not null
             and not exists (select 1 from public.club_membros m where m.user_id = v.user_id)) then
    raise exception 'vez_invalida';
  end if;

  update public.club_trends
  set titulo = v_titulo, capa_path = v_capa, cal_inicio = v_inicio, cal_inscricoes_ate = v_ate, cal_horarios = v_horarios,
      cal_status = case when coalesce(p_publicar, false) then 'publicado' else cal_status end,
      cal_atualizado_em = case when coalesce(p_publicar, false) then now() else cal_atualizado_em end,
      updated_at = now()
  where id = p_trend;

  if coalesce(p_publicar, false) then
    -- Quem ganhou vez sai da espera; quem queria participar e ficou sem vez vira lista de espera.
    update public.club_trend_inscricoes i
    set situacao = case when exists (select 1 from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id = i.user_id) then 'inscrito' else 'espera' end,
        updated_at = now()
    where i.trend_id = p_trend and i.situacao in ('inscrito', 'espera')
      and i.situacao is distinct from (case when exists (select 1 from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id = i.user_id) then 'inscrito' else 'espera' end);

    for r in
      select v.user_id, v.dia, v.hora from public.club_trend_vezes v
      where v.trend_id = p_trend and v.user_id is not null and v.dia >= v_hoje
        and (not v_era_pub or not exists (
              select 1 from jsonb_array_elements(v_antes) a
              where (a->>'u')::uuid = v.user_id and (a->>'d')::date = v.dia and (a->>'h')::time = v.hora))
    loop
      perform public.club_feed_avisar_interno(r.user_id,
        case when v_era_pub then 'Sua vez na trend mudou' else 'Você está na trend' end,
        v_titulo || ': sua vez é ' || public.club_trend_quando(r.dia, r.hora) || '.',
        '/pokecreatorsclub/feed?trend=1', 'trend:' || p_trend || ':' || r.dia || ':' || to_char(r.hora, 'HH24MI'));
    end loop;
  end if;

  insert into public.club_organizacao_log (user_id, papel, acao, alvo, detalhe)
  values (v_uid, 'feed', case when coalesce(p_publicar, false) then 'trend_publicar' else 'trend_rascunho' end, p_trend::text,
          jsonb_build_object('vezes', jsonb_array_length(v_vezes), 'republicacao', v_era_pub));

  return public.club_trend_org_json(p_trend);
end;
$$;
revoke all on function public.club_trend_salvar(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.club_trend_salvar(uuid, jsonb, boolean) to authenticated;

-- Encerra a trend (some do Feed). Nao apaga nada.
create or replace function public.club_trend_encerrar(p_trend uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  if not public.club_tem_papel('feed') then raise exception 'sem_papel'; end if;
  update public.club_trends set cal_status = 'encerrado', updated_at = now()
  where id = p_trend and cal_status in ('inscricoes', 'publicado');
  if not found then raise exception 'trend_nao_encontrada'; end if;
  insert into public.club_organizacao_log (user_id, papel, acao, alvo) values (v_uid, 'feed', 'trend_encerrar', p_trend::text);
  return public.club_trend_org_json(public.club_trend_ativa_id());
end;
$$;
revoke all on function public.club_trend_encerrar(uuid) from public, anon, authenticated;
grant execute on function public.club_trend_encerrar(uuid) to authenticated;

-- ── Capa da trend ───────────────────────────────────────────────────────────
-- Mesmo bucket publico (club-fotos), pasta trendcal/. So quem tem o papel 'feed' sobe e apaga.

create policy club_fotos_trendcal_ler on storage.objects
  for select to authenticated
  using (bucket_id = 'club-fotos' and (storage.foldername(name))[1] = 'trendcal' and (select public.club_tem_papel('feed')));

create policy club_fotos_trendcal_subir on storage.objects
  for insert to authenticated
  with check (bucket_id = 'club-fotos' and (storage.foldername(name))[1] = 'trendcal' and (select public.club_tem_papel('feed')));

create policy club_fotos_trendcal_apagar on storage.objects
  for delete to authenticated
  using (bucket_id = 'club-fotos' and (storage.foldername(name))[1] = 'trendcal' and (select public.club_tem_papel('feed')));
