-- Calendario da trend: horario como compromisso, sem nome solto e "Antes" no e-mail (04/12/2026,
-- decisoes do Du). Continua 20261203210000_club_trend_lembrete.sql.
-- 1. O post so pode ser enviado a partir da HORA da vez (antes valia o dia inteiro). A vez guarda
--    quando o link chegou (postou_em) e o historico da organizacao conta atraso: link mais de
--    2 horas depois da hora marcada.
-- 2. club_trend_salvar recusa nome digitado (erro nome_solto): so membro do Club ou vez vaga.
--    Vez antiga com nome vira vaga na proxima vez que o calendario for salvo.
-- 3. O e-mail de "sua vez mudou" ganha o horario de antes (coluna antes na fila).
--
-- Rollback:
--   rodar de novo os "create or replace" de club_trend_enviar_post e club_trend_salvar
--     (20261203150000), club_trend_historico (20261203170000) e club_trend_emails_pegar (20261203190000);
--   alter table public.club_trend_emails drop column antes;
--   alter table public.club_trend_vezes drop column postou_em;

alter table public.club_trend_vezes add column postou_em timestamptz;
alter table public.club_trend_emails add column antes jsonb;

create or replace function public.club_trend_enviar_post(p_vez uuid, p jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_agora  timestamp := now() at time zone 'America/Sao_Paulo';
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
  if (v.dia + v.hora) > v_agora then raise exception 'ainda_nao'; end if;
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
  set situacao = 'postou', conteudo_id = v_post, capa_path = v_img, ausente_em = null, ausente_motivo = null,
      -- Trocar o link depois nao muda a hora do primeiro envio.
      postou_em = coalesce(v.postou_em, now())
  where id = v.id;

  return jsonb_build_object('trend', public.club_trend_json(v.trend_id, v_uid), 'cartas', v_cartas);
end;
$$;
revoke all on function public.club_trend_enviar_post(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.club_trend_enviar_post(uuid, jsonb) to authenticated;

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
  -- So entra no calendario quem esta no Club: nome digitado nao vale mais (04/12/2026).
  if exists (select 1 from jsonb_array_elements(v_vezes) e where nullif(btrim(coalesce(e->>'nome', '')), '') is not null) then
    raise exception 'nome_solto';
  end if;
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
                                               'k', v.capa_path, 'e', v.ausente_em, 'm', v.ausente_motivo, 'p', v.postou_em)), '[]'::jsonb) into v_estado
  from public.club_trend_vezes v where v.trend_id = p_trend and v.user_id is not null and v.situacao <> 'marcada';

  begin
    delete from public.club_trend_vezes v
    where v.trend_id = p_trend
      and not exists (select 1 from jsonb_array_elements(v_vezes) e where (e->>'dia')::date = v.dia and (e->>'hora')::time = v.hora);
    insert into public.club_trend_vezes as v (trend_id, dia, hora, user_id, nome)
    select p_trend, (e->>'dia')::date, (e->>'hora')::time, nullif(e->>'user_id', '')::uuid, null
    from jsonb_array_elements(v_vezes) e
    on conflict on constraint club_trend_vezes_horario_unico do update
      set user_id = excluded.user_id, nome = excluded.nome,
          situacao = 'marcada', conteudo_id = null, capa_path = null, ausente_em = null, ausente_motivo = null, postou_em = null;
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
    select * from jsonb_to_recordset(v_estado) as x(u uuid, d date, h time, s text, c uuid, k text, e timestamptz, m text, p timestamptz) order by d, h
  loop
    update public.club_trend_vezes v
    set situacao = r.s, conteudo_id = r.c, capa_path = r.k, ausente_em = r.e, ausente_motivo = r.m, postou_em = r.p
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
      -- O e-mail de "sua vez mudou" mostra o horario de antes. O gatilho acabou de por a linha na
      -- fila (se o aviso entrou no sino); aqui ela ganha a vez antiga da pessoa.
      if v_era_pub then
        update public.club_trend_emails f
        set antes = (select jsonb_build_object('dia', (a->>'d')::date, 'hora', to_char((a->>'h')::time, 'HH24:MI'))
                     from jsonb_array_elements(v_antes) a where (a->>'u')::uuid = r.user_id
                     order by (a->>'d')::date, (a->>'h')::time limit 1)
        where f.user_id = r.user_id and f.enviado_em is null and f.descartado_em is null and f.criado_em >= now()
          and f.chave = 'trend:' || p_trend || ':' || r.dia || ':' || to_char(r.hora, 'HH24MI');
      end if;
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
               -- Atraso: o link chegou mais de 2 horas depois da hora da vez (relogio de Brasilia).
               (v.situacao = 'postou' and v.postou_em is not null
                 and v.postou_em > ((v.dia + v.hora) at time zone 'America/Sao_Paulo') + interval '2 hours')::int as atrasou,
               (v.situacao = 'ausente')::int as avisou,
               (v.situacao = 'marcada' and v.dia < v_hoje)::int as nao_postou,
               (v.situacao = 'marcada' and v.dia >= v_hoje and t.cal_status = 'publicado')::int as a_postar
        from public.club_trend_vezes v join public.club_trends t on t.id = v.trend_id
        where v.user_id is not null and t.cal_status in ('publicado', 'encerrado')
        union all
        select (l.detalhe->>'de')::uuid, (l.detalhe->>'trend')::uuid, 0, 0, 1, 0, 0
        from public.club_organizacao_log l
        where l.acao in ('trend_ausencia_chamar', 'trend_ausencia_vaga') and l.detalhe->>'de' is not null
      )
      select coalesce(jsonb_agg(jsonb_build_object(
               'arroba', p.arroba, 'trends', p.trends, 'postou', p.postou, 'atrasou', p.atrasou, 'avisou', p.avisou,
               'nao_postou', p.nao_postou, 'a_postar', p.a_postar
             ) order by p.postou desc, p.arroba), '[]'::jsonb)
      from (
        select nullif(public.club_instagram_limpo(u.instagram), '') as arroba, count(distinct e.trend_id) as trends,
               sum(e.postou) as postou, sum(e.atrasou) as atrasou, sum(e.avisou) as avisou, sum(e.nao_postou) as nao_postou, sum(e.a_postar) as a_postar
        from ev e join public.users u on u.id = e.user_id
        group by u.id, u.instagram
      ) p
      where p.arroba is not null)
  );
end;
$$;
revoke all on function public.club_trend_historico() from public, anon, authenticated;
grant execute on function public.club_trend_historico() to authenticated;

create or replace function public.club_trend_emails_pegar(p_limite int default 50)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_out jsonb := '[]'::jsonb;
  r     record;
begin
  for r in
    update public.club_trend_emails e
    set pego_em = now(), tentativas = e.tentativas + 1
    where e.id in (
      select f.id from public.club_trend_emails f
      where f.enviado_em is null and f.descartado_em is null and f.tentativas < 3
        and f.criado_em > now() - interval '24 hours'
        and (f.pego_em is null or f.pego_em < now() - interval '5 minutes')
      order by f.criado_em
      limit least(greatest(coalesce(p_limite, 50), 1), 100)
      for update skip locked)
    returning e.id, e.user_id, e.titulo, e.chave, e.antes
  loop
    v_out := v_out || jsonb_build_array(public.club_trend_email_dados(r.id, r.user_id, r.titulo, r.chave) || jsonb_build_object('era', r.antes));
  end loop;
  return v_out;
end;
$$;
revoke all on function public.club_trend_emails_pegar(int) from public, anon, authenticated;
