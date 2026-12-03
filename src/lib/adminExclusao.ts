/**
 * src/lib/adminExclusao.ts
 *
 * O que impede o admin de excluir uma conta. Roda ANTES de qualquer escrita.
 *
 * ★ Ate 03/12/2026 a rota apagava tickets e cartas primeiro e so depois tentava apagar a linha de users, que
 * falhava por chave estrangeira (leilao, parceiro, servico): a conta ficava de pe e os dados sumiam.
 *
 * Erro em qualquer consulta vira throw: sem certeza, nao se exclui.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

type Contagem = PromiseLike<{ count: number | null; error: { message: string } | null }>

async function contar(consulta: Contagem): Promise<number> {
  const { count, error } = await consulta
  if (error) throw new Error(error.message)
  return count || 0
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

export async function bloqueiosDeExclusao(sb: SupabaseClient, id: string): Promise<string[]> {
  const { data: linhas, error } = await sb
    .from('users')
    .select('is_pro, stripe_subscription_id')
    .eq('id', id)
    .limit(1)
  if (error) throw new Error(error.message)
  const user = linhas?.[0]
  if (!user) throw new Error('Usuário não encontrado')

  const total = (tabela: string, coluna: string) =>
    contar(sb.from(tabela).select(coluna, { count: 'exact', head: true }).eq(coluna, id))

  const lojas = sb.from('lojas').select('nome').eq('owner_user_id', id)
  const pedidosAbertos = contar(
    sb.from('pedidos')
      .select('id', { count: 'exact', head: true })
      .or(`comprador_user_id.eq.${id},vendedor_user_id.eq.${id}`)
      .or(`status.in.(aguardando_pagamento,pago,cancelando,enviado),reclamacao_aberta.is.true,em_disputa.is.true,prazo_reclamacao_ate.gt.${new Date().toISOString()}`),
  )
  const debitos = sb.from('vendedor_debitos').select('valor_cents, quitado_cents').eq('vendedor_user_id', id)

  const [
    lojasRes, nPedidos, debitosRes,
    parceiro, servicos, rodadas, leilVendedor, leilLider, lances, proxys, avalFeitas, avalRecebidas,
  ] = await Promise.all([
    lojas, pedidosAbertos, debitos,
    total('parceiros', 'user_id'),
    total('servico_solicitacoes', 'user_id'),
    total('leilao_rodadas', 'vendedor_user_id'),
    total('leiloes', 'vendedor_user_id'),
    total('leiloes', 'lider_user_id'),
    total('leilao_lances', 'user_id'),
    total('leilao_proxy', 'user_id'),
    total('avaliacoes', 'avaliador_id'),
    total('avaliacoes', 'avaliado_id'),
  ])
  if (lojasRes.error) throw new Error(lojasRes.error.message)
  if (debitosRes.error) throw new Error(debitosRes.error.message)

  const bloqueios: string[] = []
  if (user.stripe_subscription_id) bloqueios.push('Tem assinatura ativa na Stripe. Cancele na Stripe antes.')
  if (user.is_pro) bloqueios.push('Está com o Pro ativo. Revogue o Pro antes.')
  for (const loja of lojasRes.data || []) bloqueios.push(`É dono da loja ${loja.nome}.`)
  if (nPedidos) bloqueios.push(`Tem ${plural(nPedidos, 'pedido em andamento ou no prazo de reclamação', 'pedidos em andamento ou no prazo de reclamação')}.`)
  const devendo = (debitosRes.data || []).filter(d => Number(d.quitado_cents) < Number(d.valor_cents)).length
  if (devendo) bloqueios.push(`Tem ${plural(devendo, 'débito de vendedor em aberto', 'débitos de vendedor em aberto')}.`)
  if (parceiro) bloqueios.push('Está cadastrado como parceiro.')
  if (servicos) bloqueios.push(`Tem ${plural(servicos, 'solicitação de serviço', 'solicitações de serviço')}.`)
  const leiloes = rodadas + leilVendedor + leilLider + lances + proxys
  if (leiloes) bloqueios.push('Tem histórico em leilões (como quem vende ou quem dá lance).')
  if (avalFeitas + avalRecebidas) bloqueios.push('Tem avaliações feitas ou recebidas.')
  return bloqueios
}
