-- Calendario da trend: lembrete do dia (03/12/2026, aprovado pelo Du no mockup dos avisos).
-- Na manha do dia da vez, quem posta hoje recebe o aviso no sino e por e-mail.
-- club_trend_lembretes() e chamada pela rota /api/cron-trend-lembrete (Vercel Cron, de hora em
-- hora). Chamar de novo no mesmo dia nao repete nada: club_feed_avisar_interno ja trava um
-- aviso por chave por dia. A mesma rota esvazia a fila de e-mails, entao tambem serve de rede
-- para o e-mail que a tela nao conseguiu disparar.
-- Nenhuma tabela muda. O gatilho da fila ganha a chave trend_lembrete:% e
-- club_trend_email_dados ganha o tipo 'lembrete'.
--
-- Rollback:
--   drop function if exists public.club_trend_lembretes();
--   e reaplicar o gatilho club_trend_email_fila e a funcao club_trend_email_dados de
--   20261203190000_club_trend_emails.sql.

-- Quem tem vez hoje, ainda marcada, numa trend publicada. So a partir das 8h de Brasilia e so
-- para vez cuja hora ainda nao passou. Devolve quantas vezes entraram na conta (com ou sem
-- aviso novo).
create or replace function public.club_trend_lembretes()
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_agora timestamp := now() at time zone 'America/Sao_Paulo';
  v_n     int := 0;
  r       record;
begin
  if v_agora::time < time '08:00' then return 0; end if;
  for r in
    select v.id, v.user_id, v.hora, t.titulo
    from public.club_trend_vezes v
    join public.club_trends t on t.id = v.trend_id
    where t.cal_status = 'publicado' and v.dia = v_agora::date and v.situacao = 'marcada'
      and v.user_id is not null and v.hora > v_agora::time
    order by v.hora
  loop
    perform public.club_feed_avisar_interno(r.user_id, 'Hoje é a sua vez na trend',
      r.titulo || ': você posta hoje, às ' || extract(hour from r.hora)::int || 'h'
        || case when extract(minute from r.hora)::int > 0 then lpad(extract(minute from r.hora)::int::text, 2, '0') else '' end || '.',
      '/pokecreatorsclub/feed?trend=1', 'trend_lembrete:' || r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.club_trend_lembretes() from public, anon, authenticated;

drop trigger if exists club_trend_email_fila on public.notifications;
create trigger club_trend_email_fila
after insert on public.notifications
for each row
when (new.type = 'aviso' and new.data->>'origem' = 'club_feed'
      and (new.data->>'chave' like 'trend:%' or new.data->>'chave' like 'trend_liberada:%'
           or new.data->>'chave' like 'trend_ausente:%' or new.data->>'chave' like 'trend_lembrete:%'))
execute function public.club_trend_email_fila();

-- Igual a de 20261203190000, mais o tipo 'lembrete'.
create or replace function public.club_trend_email_dados(p_id uuid, p_user uuid, p_titulo text, p_chave text)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  a        text[] := string_to_array(p_chave, ':');
  v        public.club_trend_vezes;
  v_tipo   text;
  v_email  text;
  v_ig     text;
  v_trend  text;
  v_antes  jsonb;
  v_depois jsonb;
  v_quem   text;
  v_espera int;
begin
  select u.email, public.club_instagram_limpo(u.instagram) into v_email, v_ig from public.users u where u.id = p_user;
  begin
    if a[1] = 'trend' then
      select * into v from public.club_trend_vezes x
      where x.trend_id = a[2]::uuid and x.dia = a[3]::date
        and x.hora = (substr(a[4], 1, 2) || ':' || substr(a[4], 3, 2))::time
        and x.user_id = p_user and x.situacao = 'marcada';
      v_tipo := case when array_length(a, 1) >= 5 then 'chamado' when p_titulo = 'Sua vez na trend mudou' then 'mudou' else 'vez' end;
    elsif a[1] = 'trend_liberada' then
      select * into v from public.club_trend_vezes x where x.id = a[2]::uuid;
      v_tipo := 'liberada';
    elsif a[1] = 'trend_ausente' then
      select * into v from public.club_trend_vezes x where x.id = a[2]::uuid and x.situacao = 'ausente';
      v_tipo := 'ausente';
    elsif a[1] = 'trend_lembrete' then
      -- So vale no proprio dia e antes da hora: lembrete atrasado confunde.
      select * into v from public.club_trend_vezes x
      where x.id = a[2]::uuid and x.user_id = p_user and x.situacao = 'marcada'
        and x.dia = (now() at time zone 'America/Sao_Paulo')::date
        and x.hora > (now() at time zone 'America/Sao_Paulo')::time;
      v_tipo := 'lembrete';
    end if;
  exception when others then
    v_tipo := null;
  end;
  if v.id is not null then
    select t.titulo into v_trend from public.club_trends t where t.id = v.trend_id and t.cal_status = 'publicado';
  end if;
  if v.id is null or v_trend is null or v_email is null then
    return jsonb_build_object('id', p_id, 'tipo', null);
  end if;

  if v_tipo in ('vez', 'mudou', 'chamado') then
    select jsonb_build_object('dia', x.dia, 'hora', to_char(x.hora, 'HH24:MI'), 'arroba', public.club_instagram_limpo(u.instagram), 'nome', x.nome)
      into v_antes
    from public.club_trend_vezes x left join public.users u on u.id = x.user_id
    where x.trend_id = v.trend_id and (x.dia, x.hora) < (v.dia, v.hora) and (x.user_id is not null or x.nome is not null)
    order by x.dia desc, x.hora desc limit 1;
    select jsonb_build_object('dia', x.dia, 'hora', to_char(x.hora, 'HH24:MI'), 'arroba', public.club_instagram_limpo(u.instagram), 'nome', x.nome)
      into v_depois
    from public.club_trend_vezes x left join public.users u on u.id = x.user_id
    where x.trend_id = v.trend_id and (x.dia, x.hora) > (v.dia, v.hora) and (x.user_id is not null or x.nome is not null)
    order by x.dia, x.hora limit 1;
  elsif v_tipo = 'ausente' then
    select public.club_instagram_limpo(u.instagram) into v_quem from public.users u where u.id = v.user_id;
    select count(*) into v_espera from public.club_trend_inscricoes i where i.trend_id = v.trend_id and i.situacao = 'espera';
  end if;

  return jsonb_build_object(
    'id', p_id, 'tipo', v_tipo, 'email', v_email, 'arroba', v_ig, 'trend', v_trend,
    'dia', v.dia, 'hora', to_char(v.hora, 'HH24:MI'),
    'antes', v_antes, 'depois', v_depois,
    'quem', v_quem, 'motivo', case when v_tipo = 'ausente' then v.ausente_motivo end, 'espera', v_espera);
end;
$$;
revoke all on function public.club_trend_email_dados(uuid, uuid, text, text) from public, anon, authenticated;
