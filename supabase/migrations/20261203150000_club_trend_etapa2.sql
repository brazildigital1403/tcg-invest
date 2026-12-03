-- Calendario da trend, etapa 2 (03/12/2026). Continua 20261203100000_club_trend_calendario.sql.
-- 1. "Enviar meu post": quem tem a vez cola o link (e, se quiser, sobe uma imagem). O link entra no
--    Feed pela mesma porta de sempre (club_feed_postar) e fica preso a vez.
-- 2. "Nao vou conseguir postar": a pessoa avisa, a organizacao (papel 'feed') recebe no sino.
--    O publico NAO ve a ausencia nem o motivo; so a propria pessoa e a organizacao.
-- 3. A organizacao resolve: chama alguem da lista de espera para a vez, deixa a vez vaga ou mantem.
-- 4. club_trend_salvar deixa de apagar e regravar tudo: as vezes guardam o id, e o post ou o aviso
--    de ausencia acompanha a pessoa quando a organizacao muda a ordem.
--
-- ROLLBACK:
--   drop function public.club_trend_resolver_ausencia(uuid, text, uuid);
--   drop function public.club_trend_ausencia(uuid, boolean, text);
--   drop function public.club_trend_enviar_post(uuid, jsonb);
--   rodar de novo os "create or replace" de club_trend_json, club_trend_org_json e club_trend_salvar
--     de 20261203100000_club_trend_calendario.sql;
--   alter table public.club_trend_vezes drop column capa_path;

-- Imagem que a pessoa sobe junto do post. Pasta propria no bucket publico club-fotos
-- (policy club_fotos_subir_propria, de 20261105100000): <user_id>/trend-<uuid>.<ext>.
alter table public.club_trend_vezes
  add column capa_path text check (capa_path ~ '^[0-9a-f-]{36}/trend-[A-Za-z0-9_-]+\.(webp|jpg|png)$');

-- ── Leitura publica ─────────────────────────────────────────────────────────

-- Igual a etapa 1, mais: id da vez (so na minha), situacao, post e imagem.
-- 'ausente' so sai para a propria pessoa; para o resto do mundo a vez segue 'marcada'.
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
                'id', case when p_uid is not null and v.user_id = p_uid then v.id end,
                'dia', v.dia, 'hora', to_char(v.hora, 'HH24:MI'),
                'arroba', case when v.user_id is not null then nullif(public.club_instagram_limpo(u.instagram), '') end,
                'nome', v.nome,
                'vaga', v.user_id is null and v.nome is null,
                'eu', p_uid is not null and v.user_id = p_uid,
                'situacao', case when v.situacao = 'postou' then 'postou'
                                 when v.situacao = 'ausente' and p_uid is not null and v.user_id = p_uid then 'ausente'
                                 else 'marcada' end,
                -- Post tirado do feed ou reprovado nao sai.
                'post', case when v.situacao = 'postou' and c.id is not null and c.status = 'ativo' and c.feed_oculto_em is null then c.url end,
                'imagem', case when v.situacao = 'postou' then v.capa_path end
              ) order by v.dia, v.hora), '[]'::jsonb)
       from public.club_trend_vezes v
       left join public.users u on u.id = v.user_id
       left join public.club_conteudos c on c.id = v.conteudo_id
       where v.trend_id = t.id) end
  );
end;
$$;
revoke all on function public.club_trend_json(uuid, uuid) from public, anon, authenticated;

-- ── Membro: enviar o post da vez ────────────────────────────────────────────

-- p: url, formato (o que a tela leu do link), imagem (opcional, caminho no bucket), confirmo_arroba.
-- Vale do dia da vez em diante. O link entra no Feed como "so para ver"; se ja estava no Feed
-- (a pessoa postou la antes), so fica preso a vez. Enviar de novo troca o link e a imagem.
create or replace function public.club_trend_enviar_post(p_vez uuid, p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v        public.club_trend_vezes;
  v_img    text := nullif(btrim(coalesce(p->>'imagem', '')), '');
  v_fmt    text := coalesce(nullif(btrim(coalesce(p->>'formato', '')), ''), 'video_curto');
  v_lido   jsonb;
  c        public.club_conteudos;
  v_post   uuid;
  v_ret    jsonb;
  v_cartas jsonb := '[]'::jsonb;
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  select * into v from public.club_trend_vezes where id = p_vez and user_id = v_uid for update;
  if v.id is null or v.trend_id is distinct from public.club_trend_ativa_id()
     or not exists (select 1 from public.club_trends t where t.id = v.trend_id and t.cal_status = 'publicado') then
    raise exception 'vez_nao_encontrada';
  end if;
  if v.dia > v_hoje then raise exception 'ainda_nao'; end if;
  if v_img is not null and (v_img !~ '^[0-9a-f-]{36}/trend-[A-Za-z0-9_-]+\.(webp|jpg|png)$' or split_part(v_img, '/', 1) <> v_uid::text) then
    raise exception 'imagem_invalida';
  end if;

  v_lido := public.club_conteudo_ler_url(p->>'url');
  if v_lido is null then raise exception 'link_invalido'; end if;

  select * into c from public.club_conteudos x where x.chave = v_lido->>'chave';
  if c.id is not null and c.user_id = v_uid and c.status = 'ativo' and c.feed_em is not null and c.feed_oculto_em is null then
    v_post := c.id;
  else
    -- Mesmas regras e mesmos erros de postar no Feed (link de outra pessoa, tirado do feed, @ diferente).
    v_ret := public.club_feed_postar(jsonb_build_object(
      'url', p->>'url', 'formato', v_fmt, 'pergunta', 'so_ver', 'retorno', false, 'declarou', true,
      'confirmo_arroba', coalesce((p->>'confirmo_arroba')::boolean, false)));
    v_post := (v_ret->'post'->>'id')::uuid;
    v_cartas := coalesce(v_ret->'cartas', '[]'::jsonb);
  end if;

  update public.club_trend_vezes
  set situacao = 'postou', conteudo_id = v_post, capa_path = v_img, ausente_em = null, ausente_motivo = null
  where id = v.id;

  return jsonb_build_object('trend', public.club_trend_json(v.trend_id, v_uid), 'cartas', v_cartas);
end;
$$;
revoke all on function public.club_trend_enviar_post(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.club_trend_enviar_post(uuid, jsonb) to authenticated;

-- ── Membro: nao vou conseguir postar / desfazer ─────────────────────────────

create or replace function public.club_trend_ausencia(p_vez uuid, p_ausente boolean, p_motivo text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v        public.club_trend_vezes;
  v_motivo text := nullif(left(btrim(coalesce(p_motivo, '')), 200), '');
  v_ig     text;
  v_titulo text;
  v_org    uuid;
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  select * into v from public.club_trend_vezes where id = p_vez and user_id = v_uid for update;
  if v.id is null or v.trend_id is distinct from public.club_trend_ativa_id() then raise exception 'vez_nao_encontrada'; end if;
  select t.titulo into v_titulo from public.club_trends t where t.id = v.trend_id and t.cal_status = 'publicado';
  if v_titulo is null then raise exception 'vez_nao_encontrada'; end if;
  if v.situacao = 'postou' then raise exception 'ja_postou'; end if;
  if v.dia < v_hoje then raise exception 'vez_passou'; end if;

  if coalesce(p_ausente, false) then
    if v.situacao <> 'ausente' then
      update public.club_trend_vezes set situacao = 'ausente', ausente_em = now(), ausente_motivo = v_motivo where id = v.id;
      select public.club_instagram_limpo(u.instagram) into v_ig from public.users u where u.id = v_uid;
      for v_org in select o.user_id from public.club_organizadores o where o.papeis @> array['feed'] loop
        perform public.club_feed_avisar_interno(v_org, 'Alguém não consegue postar na trend',
          '@' || coalesce(v_ig, '?') || ' avisou que não consegue postar em ' || public.club_trend_quando(v.dia, v.hora) || '.',
          '/pokecreatorsclub/feed?organizar=1', 'trend_ausente:' || v.id);
      end loop;
    end if;
  else
    update public.club_trend_vezes set situacao = 'marcada', ausente_em = null, ausente_motivo = null
    where id = v.id and situacao = 'ausente';
  end if;

  return public.club_trend_json(v.trend_id, v_uid);
end;
$$;
revoke all on function public.club_trend_ausencia(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.club_trend_ausencia(uuid, boolean, text) to authenticated;

-- ── Organizacao ─────────────────────────────────────────────────────────────

-- Igual a etapa 1, mais em cada vez: id, situacao, post, e o aviso de ausencia com o motivo.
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
                'id', v.id, 'dia', v.dia, 'hora', to_char(v.hora, 'HH24:MI'), 'user_id', v.user_id,
                'arroba', case when v.user_id is not null then nullif(public.club_instagram_limpo(u.instagram), '') end,
                'nome', v.nome, 'situacao', v.situacao,
                'post', case when v.situacao = 'postou' then c.url end,
                'ausente_em', v.ausente_em, 'motivo', v.ausente_motivo) order by v.dia, v.hora), '[]'::jsonb)
              from public.club_trend_vezes v
              left join public.users u on u.id = v.user_id
              left join public.club_conteudos c on c.id = v.conteudo_id
              where v.trend_id = t.id)
  ));
end;
$$;
revoke all on function public.club_trend_org_json(uuid) from public, anon, authenticated;

-- Resolve um aviso de ausencia. p_acao:
--   'chamar' : p_user (da lista de espera) fica com a vez e recebe aviso no sino;
--   'vaga'   : a vez fica aberta;
--   'manter' : a pessoa vai postar, o aviso some.
-- Em 'chamar' e 'vaga', quem avisou sai do calendario e recebe aviso de que a vez foi liberada.
create or replace function public.club_trend_resolver_ausencia(p_vez uuid, p_acao text, p_user uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v        public.club_trend_vezes;
  v_titulo text;
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  if not public.club_tem_papel('feed') then raise exception 'sem_papel'; end if;
  select * into v from public.club_trend_vezes where id = p_vez for update;
  if v.id is null or v.situacao <> 'ausente' then raise exception 'vez_nao_encontrada'; end if;
  select t.titulo into v_titulo from public.club_trends t where t.id = v.trend_id and t.cal_status = 'publicado';
  if v_titulo is null then raise exception 'vez_nao_encontrada'; end if;

  if p_acao = 'manter' then
    update public.club_trend_vezes set situacao = 'marcada', ausente_em = null, ausente_motivo = null where id = v.id;
  elsif p_acao in ('chamar', 'vaga') then
    if p_acao = 'chamar' then
      if p_user is null or not exists (select 1 from public.club_trend_inscricoes i
                                       where i.trend_id = v.trend_id and i.user_id = p_user and i.situacao = 'espera')
         or not exists (select 1 from public.club_membros m where m.user_id = p_user) then
        raise exception 'fora_da_espera';
      end if;
    end if;
    update public.club_trend_vezes
    set user_id = case when p_acao = 'chamar' then p_user end, nome = null,
        situacao = 'marcada', conteudo_id = null, capa_path = null, ausente_em = null, ausente_motivo = null
    where id = v.id;
    update public.club_trends set cal_atualizado_em = now(), updated_at = now() where id = v.trend_id;

    -- Quem avisou sai da trend, a nao ser que tenha outra vez no calendario.
    if v.user_id is not null and not exists (select 1 from public.club_trend_vezes x where x.trend_id = v.trend_id and x.user_id = v.user_id) then
      update public.club_trend_inscricoes set situacao = 'saiu', updated_at = now()
      where trend_id = v.trend_id and user_id = v.user_id and situacao <> 'saiu';
    end if;
    if v.user_id is not null then
      perform public.club_feed_avisar_interno(v.user_id, 'Sua vez na trend foi liberada',
        v_titulo || ': a organização liberou a sua vez de ' || public.club_trend_quando(v.dia, v.hora) || '.',
        '/pokecreatorsclub/feed?trend=1', 'trend_liberada:' || v.id || ':' || v.user_id);
    end if;
    if p_acao = 'chamar' then
      update public.club_trend_inscricoes set situacao = 'inscrito', updated_at = now()
      where trend_id = v.trend_id and user_id = p_user;
      perform public.club_feed_avisar_interno(p_user, 'Você entrou na trend',
        v_titulo || ': abriu uma vez e ela é sua, ' || public.club_trend_quando(v.dia, v.hora) || '.',
        '/pokecreatorsclub/feed?trend=1', 'trend:' || v.trend_id || ':' || v.dia || ':' || to_char(v.hora, 'HH24MI') || ':' || p_user);
    end if;
  else
    raise exception 'acao_invalida';
  end if;

  insert into public.club_organizacao_log (user_id, papel, acao, alvo, detalhe)
  values (v_uid, 'feed', 'trend_ausencia_' || p_acao, v.id::text,
          jsonb_build_object('trend', v.trend_id, 'dia', v.dia, 'hora', v.hora, 'de', v.user_id, 'para', case when p_acao = 'chamar' then p_user end));

  return public.club_trend_org_json(v.trend_id);
end;
$$;
revoke all on function public.club_trend_resolver_ausencia(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.club_trend_resolver_ausencia(uuid, text, uuid) to authenticated;

-- Salva o calendario (mesmo contrato da etapa 1). Agora linha a linha: o horario que continua
-- guarda o id; o post enviado e o aviso de ausencia acompanham a PESSOA se ela mudar de horario.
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
  v_estado   jsonb;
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
  -- Post enviado e aviso de ausencia, por pessoa, para devolver depois da regravacao.
  select coalesce(jsonb_agg(jsonb_build_object('u', v.user_id, 'd', v.dia, 'h', v.hora, 's', v.situacao, 'c', v.conteudo_id,
                                               'k', v.capa_path, 'e', v.ausente_em, 'm', v.ausente_motivo)), '[]'::jsonb) into v_estado
  from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id is not null and v.situacao <> 'marcada';

  begin
    delete from public.club_trend_vezes v
    where v.trend_id = p_trend
      and not exists (select 1 from jsonb_array_elements(v_vezes) e where (e->>'dia')::date = v.dia and (e->>'hora')::time = v.hora);
    insert into public.club_trend_vezes as v (trend_id, dia, hora, user_id, nome)
    select p_trend, (e->>'dia')::date, (e->>'hora')::time, nullif(e->>'user_id', '')::uuid, nullif(btrim(coalesce(e->>'nome', '')), '')
    from jsonb_array_elements(v_vezes) e
    on conflict on constraint club_trend_vezes_horario_unico do update
      set user_id = excluded.user_id, nome = excluded.nome,
          situacao = 'marcada', conteudo_id = null, capa_path = null, ausente_em = null, ausente_motivo = null;
  exception
    when cardinality_violation or unique_violation then raise exception 'vez_repetida';
    when others then raise exception 'vez_invalida';
  end;
  if exists (select 1 from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id is not null
             and not exists (select 1 from public.club_membros m where m.user_id = v.user_id)) then
    raise exception 'vez_invalida';
  end if;

  -- Devolve o estado: primeiro no mesmo horario; se a pessoa mudou de horario, na vez que ela tem agora.
  for r in
    select * from jsonb_to_recordset(v_estado) as x(u uuid, d date, h time, s text, c uuid, k text, e timestamptz, m text) order by d, h
  loop
    update public.club_trend_vezes v
    set situacao = r.s, conteudo_id = r.c, capa_path = r.k, ausente_em = r.e, ausente_motivo = r.m
    where v.id = (select x.id from public.club_trend_vezes x
                  where x.trend_id = p_trend and x.user_id = r.u and x.situacao = 'marcada'
                  order by (x.dia = r.d and x.hora = r.h) desc, x.dia, x.hora limit 1);
  end loop;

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
      where v.trend_id = p_trend and v.user_id is not null and v.dia >= v_hoje and v.situacao = 'marcada'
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
