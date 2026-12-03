/**
 * src/lib/adminCompromissos.ts
 *
 * O que fica em aberto com uma conta, para o admin ver ANTES de suspender. Suspender nao estorna, nao
 * cancela pedido, nao encerra assinatura e nao tira leilao do ar: isto aqui e a lista do que decidir.
 *
 * Erro em qualquer consulta vira throw: falha nao pode virar "nada em aberto".
 */
import type { SupabaseClient } from '@supabase/supabase-js'

type Contagem = PromiseLike<{ count: number | null; error: { message: string } | null }>

async function contar(consulta: Contagem): Promise<number> {
  const { count, error } = await consulta
  if (error) throw new Error(error.message)
  return count || 0
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

const EM_ANDAMENTO = ['pago', 'cancelando', 'enviado']

export async function compromissosEmAberto(sb: SupabaseClient, id: string): Promise<string[]> {
  const pedidos = (coluna: string) =>
    contar(sb.from('pedidos').select('id', { count: 'exact', head: true }).eq(coluna, id).in('status', EM_ANDAMENTO))
  const leiloes = () => sb.from('leiloes').select('id', { count: 'exact', head: true })

  const [vendas, compras, publicados, comLance, liderando, aPagar, aReceber, userRes, lojasRes] = await Promise.all([
    pedidos('vendedor_user_id'),
    pedidos('comprador_user_id'),
    contar(leiloes().eq('vendedor_user_id', id).in('status', ['agendado', 'ativo'])),
    contar(leiloes().eq('vendedor_user_id', id).eq('status', 'ativo').gt('n_lances', 0)),
    contar(leiloes().eq('lider_user_id', id).eq('status', 'ativo')),
    contar(leiloes().eq('lider_user_id', id).eq('status', 'aguardando_pagamento')),
    contar(leiloes().eq('vendedor_user_id', id).eq('status', 'aguardando_pagamento')),
    sb.from('users').select('stripe_subscription_id').eq('id', id).limit(1),
    sb.from('lojas').select('nome, status, stripe_subscription_id').eq('owner_user_id', id),
  ])
  if (userRes.error) throw new Error(userRes.error.message)
  if (lojasRes.error) throw new Error(lojasRes.error.message)

  const itens: string[] = []
  if (vendas) itens.push(`${plural(vendas, 'venda paga ainda sem conclusão', 'vendas pagas ainda sem conclusão')}: há quem comprou esperando.`)
  if (compras) itens.push(`${plural(compras, 'compra paga em andamento', 'compras pagas em andamento')}.`)
  if (publicados) itens.push(`${plural(publicados, 'lote de leilão publicado', 'lotes de leilão publicados')}${comLance ? `, ${comLance} com lance` : ''}. Continua no ar.`)
  if (aReceber) itens.push(`${plural(aReceber, 'arremate aguardando pagamento', 'arremates aguardando pagamento')} para esta conta: quem venceu não vai conseguir pagar.`)
  if (liderando) itens.push(`Está liderando ${plural(liderando, 'lote em disputa', 'lotes em disputa')}.`)
  if (aPagar) itens.push(`${plural(aPagar, 'arremate a pagar', 'arremates a pagar')}: não vai conseguir pagar.`)
  if (userRes.data?.[0]?.stripe_subscription_id) itens.push('Tem assinatura na Stripe: a cobrança segue até você cancelar lá.')
  for (const loja of lojasRes.data || []) {
    itens.push(`É dono da loja ${loja.nome} (${loja.status})${loja.stripe_subscription_id ? ', com assinatura que segue cobrando' : ''}.`)
  }
  return itens
}
