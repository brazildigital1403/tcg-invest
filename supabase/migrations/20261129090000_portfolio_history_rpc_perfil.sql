-- 29/11/2026. portfolio_history, PARTE 1 DE 2 (aditiva, pode subir sozinha).
--
-- Problema: a unica policy da tabela e "Usuário vê próprio histórico", mas ela e
-- SELECT to public USING (true). Qualquer pessoa, ate deslogada, le user_id e o
-- patrimonio diario de todos os usuarios (medido em 28/11: 34.857 linhas, 353 usuarios),
-- inclusive de quem marcou "ocultar valores". O unico leitor no cliente e o perfil
-- publico (src/app/perfil/[id]/PerfilClient.tsx), que le a serie de QUALQUER uid.
--
-- Esta parte so CRIA a funcao que o perfil publico vai usar no lugar da leitura direta.
-- Nada existente muda. Regra espelha o que a tela ja fazia no cliente:
--   - o dono sempre le a propria serie;
--   - terceiro so le se o perfil NAO e privado (perfil_publico = false esconde) e o dono
--     NAO marcou ocultar valores.
-- security definer + search_path travado; devolve so valor e data, no maximo 120 pontos.
--
-- ORDEM EM PRODUCAO: 1) esta migration  2) deploy do PerfilClient usando a RPC
--                    3) a migration 20261129090100 (fecha a leitura direta).
-- ROLLBACK: drop function public.perfil_portfolio_historico(uuid, integer);

create or replace function public.perfil_portfolio_historico(p_user_id uuid, p_limite integer default 60)
returns table (valor numeric, recorded_at date)
language sql
stable
security definer
set search_path = public
as $$
  select h.valor, h.recorded_at
    from public.portfolio_history h
   where h.user_id = p_user_id
     and (
           p_user_id = (select auth.uid())
        or exists (
             select 1
               from public.users u
              where u.id = p_user_id
                and u.perfil_publico is distinct from false
                and coalesce(u.perfil_ocultar_valores, false) = false
           )
         )
   order by h.recorded_at desc
   limit greatest(1, least(coalesce(p_limite, 60), 120))
$$;

revoke all on function public.perfil_portfolio_historico(uuid, integer) from public;
grant execute on function public.perfil_portfolio_historico(uuid, integer) to anon, authenticated, service_role;
