-- Calendario da trend: tres lacunas fechadas (04/12/2026, ok do Du).
-- Continua 20261204090000_club_trend_compromisso.sql.
-- 1. Abrir as inscricoes avisa os membros do Club no sino (so no sino: a chave trend_abre:
--    fica de fora do gatilho club_trend_email_fila, entao nao vira e-mail).
-- 2. Na republicacao, quem ENTROU agora recebe "Você está na trend"; "Sua vez na trend mudou"
--    fica so para quem ja tinha vez.
-- 3. A organizacao tira da casa do Club uma trend de calendario encerrada (e pode devolver).
--    Usa club_trends.status = 'arquivado', que club_trends_lista ja respeita.
--
-- Rollback:
--   drop function public.club_trend_na_casa(uuid, boolean);
--   rodar de novo os "create or replace" de club_trend_abrir (20261203100000) e de
--     club_trend_salvar e club_trend_historico (20261204090000);
--   update public.club_trends set status = 'rascunho' where cal_status is not null and status = 'arquivado';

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

  -- Aviso no sino para os membros do Club (menos quem abriu). Nao vira e-mail.
  perform public.club_feed_avisar_interno(m.user_id, 'Trend nova no Club',
    v_titulo || ': as inscrições estão abertas. Toque em Quero participar.',
    '/pokecreatorsclub/feed?trend=1', 'trend_abre:' || v_id)
  from public.club_membros m where m.user_id <> v_uid;

  return public.club_trend_org_json(v_id);
end;
$$;
revoke all on function public.club_trend_abrir(jsonb) from public, anon, authenticated;
grant execute on function public.club_trend_abrir(jsonb) to authenticated;

-- club_trend_salvar e club_trend_historico mudam uma linha cada. Para nao repetir 180 linhas, a
-- troca e feita em cima da definicao atual (a de 20261204090000) e falha se o trecho nao existir.
do $do$
declare
  d  text;
  d2 text;
begin
  select pg_get_functiondef('public.club_trend_salvar(uuid, jsonb, boolean)'::regprocedure) into d;
  d2 := replace(d,
    $a$case when v_era_pub then 'Sua vez na trend mudou' else 'Você está na trend' end$a$,
    $b$case when v_era_pub and exists (select 1 from jsonb_array_elements(v_antes) a where (a->>'u')::uuid = r.user_id) then 'Sua vez na trend mudou' else 'Você está na trend' end$b$);
  if d2 = d then raise exception 'club_trend_salvar: trecho do titulo nao encontrado'; end if;
  execute d2;

  select pg_get_functiondef('public.club_trend_historico()'::regprocedure) into d;
  d2 := replace(d,
    $a$'inicio', t.cal_inicio, 'cal_status', t.cal_status,$a$,
    $b$'inicio', t.cal_inicio, 'cal_status', t.cal_status, 'na_casa', t.status <> 'arquivado',$b$);
  if d2 = d then raise exception 'club_trend_historico: trecho das trends nao encontrado'; end if;
  execute d2;
end;
$do$;

-- Tira da casa do Club (ou devolve) uma trend de calendario ja encerrada.
create or replace function public.club_trend_na_casa(p_trend uuid, p_mostrar boolean)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_logado'; end if;
  if not public.club_tem_papel('feed') then raise exception 'sem_papel'; end if;
  update public.club_trends
  set status = case when coalesce(p_mostrar, false) then 'rascunho' else 'arquivado' end, updated_at = now()
  where id = p_trend and cal_status = 'encerrado';
  if not found then raise exception 'trend_nao_encontrada'; end if;
  insert into public.club_organizacao_log (user_id, papel, acao, alvo, detalhe)
  values (v_uid, 'feed', 'trend_casa', p_trend::text, jsonb_build_object('mostrar', coalesce(p_mostrar, false)));
end;
$$;
revoke all on function public.club_trend_na_casa(uuid, boolean) from public, anon, authenticated;
grant execute on function public.club_trend_na_casa(uuid, boolean) to authenticated;
