-- 29/11/2026. portfolio_history, PARTE 2 DE 2 (restritiva: so depois do deploy do PerfilClient).
--
-- Fecha a leitura aberta. Antes: SELECT to public USING (true) e anon com
-- INSERT/UPDATE/SELECT/TRIGGER/REFERENCES. Depois:
--   - authenticated le somente as proprias linhas (user_id = auth.uid());
--   - anon nao tem acesso nenhum a tabela;
--   - authenticated perde escrita (nada no app grava aqui como usuario: o cron-portfolio
--     usa a SUPABASE_SERVICE_KEY e o service_role segue com tudo);
--   - o perfil publico passa a ler pela RPC public.perfil_portfolio_historico (parte 1).
-- home_valor_colecoes() (landing) e SECURITY DEFINER e so devolve a soma: nao e afetada.
--
-- ATENCAO: se esta migration subir ANTES do deploy do PerfilClient com a RPC, o grafico
-- de patrimonio do perfil publico de terceiros some (a tela segue abrindo, sem o grafico).
--
-- ROLLBACK (volta ao estado anterior, que e o vazamento):
--   drop policy if exists portfolio_history_select_dono on public.portfolio_history;
--   create policy "Usuário vê próprio histórico" on public.portfolio_history
--     as permissive for select to public using (true);
--   grant insert, select, update, references, trigger on table public.portfolio_history to anon;
--   grant insert, select, update, delete, truncate, references, trigger on table public.portfolio_history to authenticated;

drop policy if exists "Usuário vê próprio histórico" on public.portfolio_history;
drop policy if exists portfolio_history_select_dono on public.portfolio_history;

create policy portfolio_history_select_dono on public.portfolio_history
  as permissive for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.portfolio_history from anon;
revoke all on table public.portfolio_history from authenticated;
grant select on table public.portfolio_history to authenticated;
