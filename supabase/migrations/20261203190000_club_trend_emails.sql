-- Calendario da trend: os avisos do sino tambem saem por e-mail (03/12/2026, pedido do Du).
-- Nenhuma funcao club_trend_* muda. Um gatilho em notifications copia para uma fila cada aviso
-- do calendario que de fato entrou no sino (a mesma trava de "um por chave por dia" vale para o
-- e-mail). A rota /api/pcc/trend/emails esvazia a fila com a chave de servico.
--
-- Rollback:
--   drop trigger if exists club_trend_email_fila on public.notifications;
--   drop function if exists public.club_trend_email_fila();
--   drop function if exists public.club_trend_emails_pegar(int);
--   drop function if exists public.club_trend_email_dados(uuid, uuid, text, text);
--   drop table if exists public.club_trend_emails;

create table public.club_trend_emails (
  id             uuid primary key default gen_random_uuid(),
  notification_id text,
  user_id        uuid not null references public.users(id) on delete cascade,
  titulo         text not null,
  chave          text not null,
  criado_em      timestamptz not null default now(),
  pego_em        timestamptz,
  tentativas     int not null default 0,
  enviado_em     timestamptz,
  descartado_em  timestamptz,
  erro           text
);
create index club_trend_emails_pendentes_idx on public.club_trend_emails (criado_em)
  where enviado_em is null and descartado_em is null;
alter table public.club_trend_emails enable row level security;
revoke all on table public.club_trend_emails from public, anon, authenticated;

-- Falha aqui nunca pode derrubar o aviso do sino.
create or replace function public.club_trend_email_fila()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  begin
    insert into public.club_trend_emails (notification_id, user_id, titulo, chave)
    values (new.id::text, new.user_id, new.title, new.data->>'chave');
  exception when others then
    null;
  end;
  return new;
end;
$$;
revoke all on function public.club_trend_email_fila() from public, anon, authenticated;

create trigger club_trend_email_fila
after insert on public.notifications
for each row
when (new.type = 'aviso' and new.data->>'origem' = 'club_feed'
      and (new.data->>'chave' like 'trend:%' or new.data->>'chave' like 'trend_liberada:%' or new.data->>'chave' like 'trend_ausente:%'))
execute function public.club_trend_email_fila();

-- Monta o que o e-mail precisa a partir da chave do aviso, lendo o calendario como esta agora.
-- tipo nulo = o aviso nao vale mais (a vez mudou de dono, a trend encerrou): a rota descarta.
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

-- Pega um lote da fila (so a chave de servico chama). Quem foi pego e nao foi marcado como
-- enviado volta a ficar disponivel depois de 5 minutos, ate 3 tentativas. Aviso com mais de
-- 24 horas nao sai mais: e-mail atrasado de horario confunde.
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
    returning e.id, e.user_id, e.titulo, e.chave
  loop
    v_out := v_out || jsonb_build_array(public.club_trend_email_dados(r.id, r.user_id, r.titulo, r.chave));
  end loop;
  return v_out;
end;
$$;
revoke all on function public.club_trend_emails_pegar(int) from public, anon, authenticated;
