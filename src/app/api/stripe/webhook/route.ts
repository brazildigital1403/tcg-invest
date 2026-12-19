// src/app/api/stripe/webhook/route.ts
//
// R7-PAY Commit 2 — 30/abril/2026 (v2.1)
//
// Mudança vs v2 (Commit 1):
// - Marca lojas.trial_usado_em quando subscription.status === 'trialing' no
//   checkout.session.completed. Impede que cliente cancele e re-crie trial
//   indefinidamente. Validação no /api/stripe/checkout antes de criar a session.
//
// Mudanças vs v1:
// 1. Idempotência por event.id (tabela stripe_events_processed)
//    Protege provisionamento (créditos, separadores, Pro, Lojista) contra
//    reprocessamento. v1 tinha idempotência só pra `lancamentos` (financeiro).
// 2. Suporte a Lojista
//    Lê lojaId do metadata, atualiza `lojas.plano` em vez de `users.is_pro`.
//    Mapeia 'lojista_pro_*' → 'pro' e 'lojista_premium_*' → 'premium' (ignora
//    periodicidade, como discutido — front lê plano direto da tabela).
// 3. DESCRICAO_PLANO sincronizado com SCAN_PACKAGES do checkout
//    Antes os mapas estavam desalinhados → email de scan vinha com texto técnico.
// 4. Novos handlers:
//    - customer.subscription.updated  → upgrade/downgrade entre planos
//    - invoice.payment_failed         → cobrança falhou (log crítico)
//    - charge.dispute.created         → chargeback (log crítico)
// 5. Renovação detecta se sub é de user ou de loja (busca em ambas as tabelas).

import { NextRequest, NextResponse } from 'next/server'
import { sendPurchaseConfirmationEmail, sendPaginaLendariaEmail, sendEmailLojaPlanoAlterado, sendReferralEngagedEmail, sendPaymentFailedEmail, sendDisputeAdminEmail, sendMasterSetUnlockedEmail, sendConnectAtivoEmail, sendConnectPendenciaEmail, sendVendaLojistaEmail, sendPedidoCompradorEmail, sendPedidoExpiradoEmail } from '@/lib/email'
import Stripe from 'stripe'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { classificarConta, contarPendencias } from '@/lib/connect-status'
import { ehColecionador } from '@/lib/naturezaLoja'
import { registrarVendaParceiro, registrarRenovacaoParceiro, reverterComissaoParceiro } from '@/lib/parceiros'
import { carimbarConvite } from '@/lib/campanhaConvites'
import { valorLancamentoAposEstorno } from '@/lib/estornoLancamento'
import { quitarDebitoDaVenda } from '@/lib/debitoVendedor'
import {
  sbAdmin as sbServicos, confirmarPagamento as confirmarPagamentoServico, aposConfirmarPagamento,
  registrarEvento as registrarEventoServico, notificarAdmin as notificarAdminServico, ROTULO_ETAPA as ROTULO_ETAPA_SERVICO,
  aposEstorno as aposEstornoServico, type EtapaPagamento as EtapaPagamentoServico,
} from '@/lib/servicosServer'
import { numeroServico, turnoServico } from '@/lib/servicos'

// ─── Mapas de descrição (sincronizados com checkout/SCAN_PACKAGES) ──────────

const DESCRICAO_PLANO: Record<string, string> = {
  'plus':                    'Bynx Plus — assinatura mensal',
  'pro_mensal':              'Bynx Pro — assinatura mensal',
  'pro_anual':               'Bynx Pro — assinatura anual',
  'separadores':             'Separadores Customizados',
  // Sincronizado com checkout/SCAN_PACKAGES (era 'scan_starter/pro/premium' no v1)
  'scan_basico':             'Pacote de Scan — Básico (20 créditos)',
  'scan_popular':            'Pacote de Scan — Popular (60 créditos)',
  'scan_colecionador':       'Pacote de Scan — Colecionador (150 créditos)',
  // Lojista
  'lojista_pro_mensal':      'Bynx Lojista Pro — assinatura mensal',
  'lojista_pro_anual':       'Bynx Lojista Pro — assinatura anual',
  'lojista_premium_mensal':  'Bynx Lojista Premium — assinatura mensal',
  'lojista_premium_anual':   'Bynx Lojista Premium — assinatura anual',
}

// Mapeia plano de checkout → tier base (ignora periodicidade)
function getLojistaTier(plano: string): 'pro' | 'premium' | null {
  if (plano.startsWith('lojista_pro_'))     return 'pro'
  if (plano.startsWith('lojista_premium_')) return 'premium'
  return null
}

// Identifica price ID de Lojista pra usar em renovação/upgrade
function getLojistaTierFromPriceId(priceId: string): 'pro' | 'premium' | null {
  if (priceId === process.env.STRIPE_PRICE_LOJISTA_PRO_MENSAL)     return 'pro'
  if (priceId === process.env.STRIPE_PRICE_LOJISTA_PRO_ANUAL)      return 'pro'
  if (priceId === process.env.STRIPE_PRICE_LOJISTA_PREMIUM_MENSAL) return 'premium'
  if (priceId === process.env.STRIPE_PRICE_LOJISTA_PREMIUM_ANUAL)  return 'premium'
  return null
}

// ─── Helpers Stripe API 2025-03-31.basil ─────────────────────────────────────

function getSubscriptionPeriodEnd(subscription: Stripe.Subscription): number | null {
  const itemEnd = subscription.items?.data?.[0]?.current_period_end as number | undefined
  if (typeof itemEnd === 'number' && Number.isFinite(itemEnd)) return itemEnd

  const subEnd = (subscription as any).current_period_end as number | undefined
  if (typeof subEnd === 'number' && Number.isFinite(subEnd)) return subEnd

  return null
}

// A basil tirou `invoice.subscription`: a assinatura mora em
// `parent.subscription_details.subscription`. O SDK instalado ainda tipa o campo
// antigo, entao o tsc nao avisa -- em runtime ele chega undefined. Foi assim que
// as renovacoes de ago e set/2026 sairam no `break` sem renovar nem lancar receita.
function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const sub = (invoice as any).parent?.subscription_details?.subscription ?? (invoice as any).subscription
  if (!sub) return null
  return typeof sub === 'string' ? sub : sub.id
}

async function extrairPaymentIntentDeInvoice(
  stripe: Stripe,
  invoice: Stripe.Invoice
): Promise<string | null> {
  const paymentsArr = (invoice as any).payments?.data
  if (Array.isArray(paymentsArr) && paymentsArr.length > 0) {
    const first = paymentsArr[0]
    const pi = first?.payment?.payment_intent
    if (pi) return typeof pi === 'string' ? pi : pi.id
  }

  try {
    const list = await (stripe as any).invoicePayments?.list?.({ invoice: invoice.id, limit: 1 })
    const first = list?.data?.[0]
    const pi = first?.payment?.payment_intent
    if (pi) return typeof pi === 'string' ? pi : pi.id
  } catch (err: any) {
    console.log(`[webhook/debug] invoicePayments.list falhou:`, err?.message)
  }

  const oldPI = (invoice as any).payment_intent
  if (oldPI) return typeof oldPI === 'string' ? oldPI : oldPI.id

  return null
}

async function extrairPaymentIntentDeSession(
  stripe: Stripe,
  session: Stripe.CheckoutSession
): Promise<string | null> {
  if (session.payment_intent) {
    return typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent.id
  }

  if (session.invoice) {
    const invoiceId = typeof session.invoice === 'string' ? session.invoice : session.invoice.id
    if (!invoiceId) return null
    try {
      const invoice = await stripe.invoices.retrieve(invoiceId, {
        expand: ['payments.data.payment.payment_intent'],
      } as any)
      return await extrairPaymentIntentDeInvoice(stripe, invoice)
    } catch (err: any) {
      console.error('[webhook] Erro ao buscar invoice:', err.message)
    }
  }

  return null
}

// ─── Helper: registrar receita em lancamentos (idempotente via PI unique) ───

/**
 * Taxa cobrada pela Stripe nessa cobranca, em centavos, ou null se nao der
 * pra saber. A fonte e a `balance_transaction` da charge — e a unica que tem
 * o numero exato (varia por bandeira, meio de pagamento e parcelamento).
 *
 * Nunca lanca: o chamador usa isto pra ENRIQUECER o lancamento, e uma falha
 * aqui nao pode impedir que a venda seja registrada.
 */
async function buscarTaxaStripeCentavos(
  stripe: Stripe,
  paymentIntentId: string
): Promise<number | null> {
  try {
    // A balance_transaction pode ainda NAO existir logo apos o checkout (a
    // 1a venda de Pagina Lendaria em 16/08 chegou ~1s depois e a taxa veio
    // null SEM log — lancamento nasceu com taxa 0). Retry curto + warn no
    // caminho que antes era silencioso.
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      if (tentativa > 0) await new Promise(r => setTimeout(r, 1500 * tentativa))
      const pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ['latest_charge.balance_transaction'],
      })
      const charge = pi.latest_charge as Stripe.Charge | null
      const bt = charge?.balance_transaction as Stripe.BalanceTransaction | null
      if (typeof bt?.fee === 'number') return bt.fee
    }
    console.warn(
      `[webhook/financeiro] balance_transaction sem fee apos 3 tentativas no PI ${paymentIntentId} — lancamento vai nascer com taxa 0, corrigir a mao`
    )
    return null
  } catch (err: any) {
    console.warn(
      `[webhook/financeiro] nao consegui ler a taxa do PI ${paymentIntentId}: ${err.message}`
    )
    return null
  }
}

async function registrarReceitaStripe(
  supabase: SupabaseClient,
  params: {
    paymentIntentId: string | null | undefined
    valorTotalCentavos: number
    descricao: string
    dataCompetencia: string
    userId?: string | null
    /**
     * Default 'assinatura' pra nao mexer nas chamadas que ja existiam.
     * Venda do marketplace usa 'comissao': la o que entra pra Bynx e a taxa,
     * nao o valor do item (o resto vai pra loja via transfer_data).
     * Master Set usa 'master_set': e compra AVULSA vitalicia, nao recorrente
     * — deixar como 'assinatura' inflava o MRR (27/07/2026: R$ 19,98 dos
     * R$ 55,78 de "assinatura" eram venda avulsa, 36%).
     */
    categoria?: 'assinatura' | 'comissao' | 'master_set'
    /**
     * Cliente Stripe, pra ler a TAXA REAL da transacao. Sem ele o lancamento
     * nasce com taxa 0 e liquido = bruto, que e o que acontecia ate hoje nos
     * 11 lancamentos existentes: o painel mostrava liquido igual ao bruto e
     * superestimava o que de fato entrou (nesta venda, R$ 0,79 em R$ 9,99).
     */
    stripe?: Stripe
  }
): Promise<{ inserted: boolean; reason?: string }> {
  if (!params.paymentIntentId) {
    console.warn('[webhook/financeiro] sem payment_intent_id — pulando lançamento')
    return { inserted: false, reason: 'no_payment_intent' }
  }

  // R7-PAY: trial Lojista paga R$0,00 — não cria lançamento financeiro
  if (params.valorTotalCentavos <= 0) {
    console.log(`[webhook/financeiro] valor zero (trial?) — pulando lançamento`)
    return { inserted: false, reason: 'zero_amount' }
  }

  const valorBruto = Math.round(params.valorTotalCentavos) / 100

  // ─── Taxa REAL da Stripe (27/07/2026) ───────────────────────────────────
  // Antes era `taxa: 0` cravado, entao valor_liquido sempre igual ao bruto e
  // o painel superestimava a entrada. A taxa vem da balance_transaction da
  // cobranca — a unica fonte que sabe o valor exato (varia por meio de
  // pagamento, parcelamento e bandeira; nao da pra calcular por formula).
  //
  // Se a leitura falhar, cai no comportamento antigo (taxa 0) em vez de
  // derrubar o lancamento: dinheiro registrado com taxa faltando e ruim, mas
  // venda sem registro nenhum e pior.
  let taxa = 0
  if (params.stripe) {
    const taxaCentavos = await buscarTaxaStripeCentavos(params.stripe, params.paymentIntentId)
    if (taxaCentavos != null) taxa = Math.round(taxaCentavos) / 100
  }

  // Em destination charge (comissao), o valorBruto e a application_fee e a
  // taxa da Stripe sai do bolso da plataforma — entao liquido = fee - taxa,
  // que pode dar NEGATIVO numa venda pequena. O CHECK do banco exige
  // valor_liquido >= 0, e um insert rejeitado viraria venda sem lancamento.
  // Trava no zero e registra, porque prejuizo silencioso e pior que zero.
  let valorLiquido = valorBruto - taxa
  if (valorLiquido < 0) {
    console.warn(
      `[webhook/financeiro] taxa (R$ ${taxa.toFixed(2)}) maior que o bruto ` +
      `(R$ ${valorBruto.toFixed(2)}) no PI ${params.paymentIntentId} — liquido travado em 0. ` +
      `Vale conferir se essa venda realmente da prejuizo.`
    )
    valorLiquido = 0
  }

  const insert = {
    tipo: 'receita',
    valor_bruto: valorBruto,
    taxa,
    valor_liquido: valorLiquido,
    descricao: params.descricao,
    categoria: params.categoria || 'assinatura',
    data_competencia: params.dataCompetencia,
    data_liquidacao:  params.dataCompetencia,
    pago: false,
    recebido: true,
    fonte: 'stripe',
    stripe_payment_intent_id: params.paymentIntentId,
    user_id: params.userId || null,
    detalhes: null,
    observacao: null,
  }

  const { error } = await supabase.from('lancamentos').insert(insert)
  if (!error) return { inserted: true }
  if (error.code === '23505') {
    console.log(`[webhook/financeiro] PI ${params.paymentIntentId} já registrado (idempotente)`)
    return { inserted: false, reason: 'already_processed' }
  }

  console.error(`[webhook/financeiro] CRITICAL: erro inserindo PI ${params.paymentIntentId}:`, error.message)
  return { inserted: false, reason: error.message }
}

// ─── Helper: idempotência por event.id ──────────────────────────────────────
//
// Insere a row em stripe_events_processed no INÍCIO. Se 23505 → já processou
// → retorna 'duplicate'. Se sucesso → continua, e atualizamos `result` no fim.

async function registrarEventoIdempotente(
  supabase: SupabaseClient,
  event: Stripe.Event,
  metadata?: { userId?: string; lojaId?: string }
): Promise<'first_time' | 'duplicate' | 'error'> {
  const registro = {
    event_id:   event.id,
    event_type: event.type,
    livemode:   event.livemode,
    user_id:    metadata?.userId || null,
    loja_id:    metadata?.lojaId || null,
    result:     'processing',
  }
  let { error } = await supabase.from('stripe_events_processed').insert(registro)

  // 23503 = user_id/loja_id do metadata aponta pra conta ou loja que ja foi apagada
  // (ex.: checkout de teste que expira 24h depois de a conta sumir). Os dois campos
  // sao so referencia; grava sem eles pra nao perder a idempotencia do evento.
  if (error?.code === '23503') {
    console.warn(`[webhook] event ${event.id}: user ${registro.user_id} / loja ${registro.loja_id} nao existe mais, registrando sem vinculo`)
    ;({ error } = await supabase.from('stripe_events_processed').insert({ ...registro, user_id: null, loja_id: null }))
  }

  if (!error) return 'first_time'
  if (error.code === '23505') {
    console.log(`[webhook] event ${event.id} já processado — ignorando`)
    return 'duplicate'
  }

  console.error(`[webhook] CRITICAL: erro registrando event ${event.id}:`, error.message)
  // Em caso de erro DB, processamos mesmo assim (melhor processar 2x do que perder)
  return 'error'
}

async function marcarEventoComoFinalizado(
  supabase: SupabaseClient,
  eventId: string,
  result: 'ok' | 'error',
  errorMessage?: string
): Promise<void> {
  await supabase.from('stripe_events_processed').update({
    result,
    error_message: errorMessage || null,
  }).eq('event_id', eventId)
}

// ─── Helper: lotes de leilao de um pedido ────────────────────────────────────
//
// Le `leilao_id` em pedidos + pedido_itens numa consulta PROPRIA. Antes da
// migration do motor a coluna nao existe: a consulta falha, o erro e ignorado
// e a lista volta vazia -- a venda comum segue intocada. `extra` e o
// bynx_leilao_id do metadata da sessao, quando houver.

async function leiloesDoPedido(
  supabase: SupabaseClient,
  pedidoId: string,
  extra: string | null | undefined
): Promise<string[]> {
  const ids = new Set<string>()
  if (extra) ids.add(extra)
  const [{ data: ped }, { data: itens }] = await Promise.all([
    supabase.from('pedidos').select('leilao_id').eq('id', pedidoId).limit(1),
    supabase.from('pedido_itens').select('leilao_id').eq('pedido_id', pedidoId).not('leilao_id', 'is', null),
  ])
  for (const r of [...(ped || []), ...(itens || [])] as { leilao_id: string | null }[]) {
    if (r.leilao_id) ids.add(r.leilao_id)
  }
  return Array.from(ids)
}

// ─── Servico de bancada: pagamento de etapa por cartao (fatia 5) ────────────
//
// Ramo ISOLADO: so entra evento checkout.session.* cuja metadata tenha
// pagamento_id + solicitacao_id (gravada por /api/servicos/[id]/checkout).
// Assinaturas e marketplace nunca passam por aqui, e este ramo nunca cai neles.
//
// ★ NAO usa a trava por event.id (stripe_events_processed) como porta: aquela
//   trava grava ANTES de processar, entao um 500 aqui viraria "duplicate" na
//   reentrega e o pagamento nunca seria confirmado. A idempotencia deste ramo e
//   a TRANSICAO: confirmarPagamento so grava onde pago_em is null. Reentrega
//   encontra a etapa ja paga por este cartao e devolve 200 sem efeito.
// ★ Resposta: 200 para tudo que foi processado, ja estava processado ou nao
//   pode ser confirmado (divergencia vai para revisao humana, reenviar nao
//   resolve). 500 so para falha transitoria (banco), para a Stripe reenviar.
// ★ Divergencia (Session trocada, valor ou moeda diferente, etapa ja paga por
//   Pix, linha sumida) NUNCA confirma: loga, registra um evento neutro no
//   pedido (o cliente ve a linha do tempo, entao o detalhe vai so no log e no
//   e-mail do admin) e avisa o admin uma vez por Session.

const EVENTOS_SERVICO = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.expired',
  'checkout.session.async_payment_failed',
])

function ehEventoDeServico(event: Stripe.Event): boolean {
  if (!EVENTOS_SERVICO.has(event.type)) return false
  const md = (event.data.object as Stripe.Checkout.Session)?.metadata
  return !!(md?.pagamento_id && md?.solicitacao_id)
}

/** Evento neutro no pedido + e-mail ao admin, uma vez por referencia (a Stripe re-entrega). */
async function sinalizarRevisaoServico(
  solicitacaoId: string, statusAtual: string, ref: string, titulo: string, detalhe: string[],
) {
  const sb = sbServicos()
  const nota = `Pagamento com cartão em conferência pela Bynx (ref. ${ref.slice(-8)})`
  const { data: ja, error } = await sb.from('servico_eventos').select('id')
    .eq('solicitacao_id', solicitacaoId).eq('nota', nota).limit(1)
  if (error) throw new Error(error.message)
  if (ja?.length) return
  await registrarEventoServico(solicitacaoId, statusAtual, nota)
  await notificarAdminServico(solicitacaoId, titulo, detalhe)
}

async function tratarPagamentoServico(event: Stripe.Event): Promise<{ status: number; body: Record<string, unknown> }> {
  const session = event.data.object as Stripe.Checkout.Session
  const pagamentoId = String(session.metadata?.pagamento_id || '')
  const solicitacaoId = String(session.metadata?.solicitacao_id || '')
  const tag = `[webhook/servico] ${event.type} ${event.id} session ${session.id} pagamento ${pagamentoId}`
  const ok = (resultado: string) => ({ status: 200, body: { received: true, servico: resultado } })

  // Expirou ou falhou: so registra. Nada e marcado, nada e desfeito.
  if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
    console.log(`${tag}: ${event.type === 'checkout.session.expired' ? 'Session expirou sem pagamento' : 'pagamento assincrono falhou'} -- nada a fazer`)
    return ok('registrado')
  }

  if (session.payment_status !== 'paid') {
    // Cartao chega 'paid' no completed. Qualquer outro estado espera o
    // async_payment_succeeded (ou nunca vira pago).
    console.log(`${tag}: payment_status=${session.payment_status} -- aguardando, nada confirmado`)
    return ok('aguardando')
  }

  const sb = sbServicos()
  const [{ data: linhas, error: errL }, { data: sols, error: errS }] = await Promise.all([
    sb.from('servico_pagamentos')
      .select('id, solicitacao_id, etapa, valor_cents, metodo, pago_em, stripe_checkout_session_id, stripe_payment_intent_id')
      .eq('id', pagamentoId).limit(1),
    sb.from('servico_solicitacoes').select('id, numero, status').eq('id', solicitacaoId).limit(1),
  ])
  if (errL || errS) throw new Error((errL || errS)!.message)

  const linha = linhas?.[0]
  const sol = sols?.[0]
  const piId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null
  const brlS = (c: number | null | undefined) => `R$ ${((c || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
  const refs = [`Session: ${session.id}`, `PaymentIntent: ${piId || '(sem)'}`, `Evento: ${event.id}${event.livemode ? '' : ' (modo de teste)'}`]

  if (!sol) {
    console.error(`${tag}: CRITICAL pago, mas a solicitacao ${solicitacaoId} nao existe -- conferir e estornar na Stripe`)
    return ok('solicitacao_inexistente')
  }
  if (!linha || linha.solicitacao_id !== sol.id) {
    console.error(`${tag}: CRITICAL pago, mas a linha de pagamento ${linha ? 'pertence a outro pedido' : 'nao existe (reorcamento apagou?)'} -- nada confirmado`)
    await sinalizarRevisaoServico(sol.id, sol.status, session.id, 'Cartão pago sem etapa correspondente:', [
      `A Stripe confirmou ${brlS(session.amount_total)} com cartão, mas a etapa de pagamento indicada não ${linha ? 'pertence a este pedido' : 'existe mais'}.`,
      'Nada foi marcado como pago. Confira o valor e decida entre registrar na etapa certa ou estornar na Stripe.',
      ...refs,
    ])
    return ok('revisao')
  }

  const etapa = linha.etapa as EtapaPagamentoServico
  const rotulo = ROTULO_ETAPA_SERVICO[etapa] || etapa

  // Reentrega (ou o completed e o async_payment_succeeded da mesma Session):
  // a etapa ja foi paga por ESTE cartao. 200, sem evento e sem e-mail.
  if (linha.pago_em && linha.metodo === 'stripe' && linha.stripe_checkout_session_id === session.id) {
    console.log(`${tag}: etapa ${etapa} ja confirmada por esta Session -- reentrega, ignorando`)
    return ok('ja_processado')
  }

  const problemas: string[] = []
  if (linha.stripe_checkout_session_id !== session.id) {
    problemas.push(`A Session gravada na etapa é ${linha.stripe_checkout_session_id || '(nenhuma)'}, não a deste pagamento.`)
  }
  if ((session.currency || '').toLowerCase() !== 'brl') problemas.push(`Moeda ${session.currency}, esperado BRL.`)
  if (session.amount_total !== linha.valor_cents) {
    problemas.push(`Valor pago ${brlS(session.amount_total)}, valor da etapa ${brlS(linha.valor_cents)}.`)
  }
  if (session.metadata?.etapa && session.metadata.etapa !== linha.etapa) {
    problemas.push(`A metadata diz etapa ${session.metadata.etapa}, a linha é ${linha.etapa}.`)
  }
  if (session.client_reference_id && session.client_reference_id !== linha.id) {
    problemas.push('client_reference_id diferente da etapa.')
  }
  // ★ 04/12/2026: pedido ja encerrado (cancelado, recusado, devolvido) com um
  // link de cartao antigo ainda aberto. Nunca confirmar: o admin decide.
  if (turnoServico(sol.status) === 'fim' && sol.status !== 'entregue') {
    problemas.push(`O pedido já está encerrado (${sol.status}): nada foi registrado, provavelmente é preciso estornar o cartão.`)
  }
  if (linha.pago_em) {
    // Ja paga por outro meio (Pix confirmado pelo admin) ou por outra Session:
    // o cliente pagou duas vezes. Nunca sobrescrever; o admin estorna um.
    problemas.push(`A etapa já estava paga (${linha.metodo === 'pix_manual' ? 'Pix' : linha.metodo}) em ${linha.pago_em}: provável pagamento em dobro, estornar o cartão.`)
  }

  if (problemas.length) {
    console.error(`${tag}: NAO confirmado, divergencia -- ${problemas.join(' | ')}`)
    await sinalizarRevisaoServico(sol.id, sol.status, session.id, `Cartão em conferência (${rotulo.toLowerCase()}):`, [
      `A Stripe confirmou um pagamento com cartão de ${brlS(session.amount_total)} para ${rotulo.toLowerCase()}, mas ele não foi registrado automaticamente:`,
      ...problemas,
      ...refs,
    ])
    return ok('revisao')
  }

  // ── Transicao: pago_em null -> agora. So quem fizer a transicao notifica. ──
  const r = await confirmarPagamentoServico(sol.id, etapa, 'stripe', piId ? { stripe_payment_intent_id: piId } : {})
  if (!r.ok) {
    // Perdeu a corrida para outra entrega (ou para o Pix) entre a leitura e o update.
    const { data: agora, error: errA } = await sb.from('servico_pagamentos')
      .select('metodo, stripe_checkout_session_id').eq('id', linha.id).limit(1)
    if (errA) throw new Error(errA.message)
    if (agora?.[0]?.metodo === 'stripe' && agora[0].stripe_checkout_session_id === session.id) {
      console.log(`${tag}: outra entrega confirmou no meio -- ignorando`)
      return ok('ja_processado')
    }
    console.error(`${tag}: NAO confirmado, a etapa foi paga por ${agora?.[0]?.metodo} no meio do processamento`)
    await sinalizarRevisaoServico(sol.id, sol.status, session.id, `Cartão em conferência (${rotulo.toLowerCase()}):`, [
      `A etapa ${rotulo.toLowerCase()} foi registrada por outro meio enquanto o cartão de ${brlS(session.amount_total)} era confirmado: provável pagamento em dobro, estornar o cartão.`,
      ...refs,
    ])
    return ok('revisao')
  }

  console.log(`${tag}: PAGO -- pedido ${numeroServico(Number(sol.numero))} etapa ${etapa} ${brlS(linha.valor_cents)}${r.tudoPago ? ' (tudo pago)' : ''}`)
  await aposConfirmarPagamento(sol.id, sol.status, etapa, 'stripe', event.livemode ? '' : ' (modo de teste)')
  return ok('confirmado')
}

// ─── Servico de bancada: conciliacao de estorno do cartao (fatia 6) ─────────
//
// O estorno normal nasce no painel admin (/api/admin/servicos/[id], acao
// 'estornar'), que cria o refund na Stripe e grava o banco. Este ramo so
// CONCILIA: estorno feito direto no painel da Stripe, ou gravacao do painel
// que falhou depois do refund. Ramo ISOLADO: entra so charge.refunded /
// refund.updated cujo PaymentIntent esta em servico_pagamentos (o id e UNIQUE
// la). Marketplace e assinaturas nunca passam por aqui.
//
// ★ Iguala reembolsado_cents ao total estornado da charge, SO PARA CIMA. Nunca
//   diminui (refund que falhou depois vira aviso ao admin, nao conta no banco).
// ★ Idempotente pela transicao: o update filtra pelo valor lido. Reentrega ou
//   evento de um estorno que o painel ja gravou encontra o banco igual e sai com
//   200 sem evento e sem e-mail. So quem sobe o valor registra e avisa.
// ★ Sem a trava por event.id (mesmo motivo da fatia 5): 500 aqui precisa ser
//   reprocessado na reentrega.

const EVENTOS_ESTORNO_SERVICO = new Set(['charge.refunded', 'refund.updated'])

function piDoEstorno(event: Stripe.Event): string | null {
  const obj = event.data.object as Stripe.Charge | Stripe.Refund
  const pi = obj.payment_intent
  return typeof pi === 'string' ? pi : pi?.id || null
}

/** Linha de servico_pagamentos do PaymentIntent deste estorno, ou null (nao e servico). */
async function pagamentoServicoDoEstorno(event: Stripe.Event): Promise<{ id: string } | null> {
  if (!EVENTOS_ESTORNO_SERVICO.has(event.type)) return null
  const pi = piDoEstorno(event)
  if (!pi) return null
  const { data, error } = await sbServicos().from('servico_pagamentos').select('id').eq('stripe_payment_intent_id', pi).limit(1)
  if (error) throw new Error(error.message)
  return data?.[0] ? { id: data[0].id as string } : null
}

async function conciliarEstornoServico(
  event: Stripe.Event, stripe: Stripe, pagamentoId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const sb = sbServicos()
  const piId = piDoEstorno(event)
  const tag = `[webhook/servico-estorno] ${event.type} ${event.id} PI ${piId} pagamento ${pagamentoId}`
  const ok = (resultado: string) => ({ status: 200, body: { received: true, servico_estorno: resultado } })
  const brlS = (c: number) => `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
  const teste = event.livemode ? '' : ' (modo de teste)'

  // ── Total estornado da charge, segundo a Stripe ────────────────────────────
  let total: number
  let refundId: string | null = null
  if (event.type === 'charge.refunded') {
    total = (event.data.object as Stripe.Charge).amount_refunded || 0
  } else {
    const refund = event.data.object as Stripe.Refund
    refundId = refund.id
    if (refund.status === 'failed' || refund.status === 'canceled') {
      // O dinheiro NAO voltou, mas o banco pode ja ter somado. Nunca diminuir:
      // o admin confere e decide.
      console.error(`${tag}: refund ${refund.id} ${refund.status} (${refund.failure_reason || 'sem motivo'}) -- conferir, banco nao alterado`)
      const { data: sols } = await sb.from('servico_pagamentos').select('solicitacao_id').eq('id', pagamentoId).limit(1)
      if (sols?.[0]) {
        await notificarAdminServico(sols[0].solicitacao_id as string, 'Estorno no cartão não concluído:', [
          `A Stripe marcou o refund ${refund.id} de ${brlS(refund.amount || 0)} como ${refund.status === 'failed' ? 'falhou' : 'cancelado'}${refund.failure_reason ? ` (${refund.failure_reason})` : ''}.`,
          'O painel não desconta estornos sozinho. Confira na Stripe e no pedido o que de fato voltou ao cliente.',
          `PaymentIntent: ${piId}${teste}`,
        ])
      }
      return ok('refund_nao_concluido')
    }
    const chargeId = typeof refund.charge === 'string' ? refund.charge : refund.charge?.id
    if (!chargeId) {
      console.warn(`${tag}: refund sem charge -- nada a conciliar`)
      return ok('sem_charge')
    }
    const charge = await stripe.charges.retrieve(chargeId) // falha aqui = 500 = a Stripe reenvia
    total = charge.amount_refunded || 0
  }

  // ── Transicao para cima, filtrada pelo valor lido ──────────────────────────
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { data: linhas, error } = await sb.from('servico_pagamentos')
      .select('id, solicitacao_id, etapa, valor_cents, metodo, pago_em, reembolsado_cents')
      .eq('id', pagamentoId).limit(1)
    if (error) throw new Error(error.message)
    const linha = linhas?.[0]
    if (!linha) return ok('linha_sumiu')
    if (linha.metodo !== 'stripe' || !linha.pago_em) {
      console.error(`${tag}: estorno numa etapa que o banco nao da como paga no cartao (metodo ${linha.metodo}) -- nada alterado, conferir`)
      return ok('revisao')
    }
    const atual = Number(linha.reembolsado_cents || 0)
    let alvo = total
    if (alvo > linha.valor_cents) {
      console.error(`${tag}: Stripe estornou ${total}, acima do valor da etapa ${linha.valor_cents} -- limitando ao valor da etapa`)
      alvo = linha.valor_cents
    }
    if (alvo <= atual) {
      if (alvo < atual) console.warn(`${tag}: Stripe mostra ${alvo}, banco ${atual} -- nunca diminui, ignorando`)
      else console.log(`${tag}: ja conciliado (${atual}) -- nada a fazer`)
      // O charge.refunded nao traz o id do refund; quando ele concilia primeiro, o
      // refund.updated que chega depois so completa o id (sem evento nem aviso).
      if (refundId) {
        await sb.from('servico_pagamentos').update({ stripe_refund_id: refundId })
          .eq('id', linha.id).is('stripe_refund_id', null)
      }
      return ok('ja_conciliado')
    }

    const agora = new Date().toISOString()
    const { data: subiu, error: eU } = await sb.from('servico_pagamentos')
      .update({ reembolsado_cents: alvo, reembolsado_em: agora, ...(refundId ? { stripe_refund_id: refundId } : {}) })
      .eq('id', linha.id).eq('reembolsado_cents', atual).select('id')
    if (eU) throw new Error(eU.message)
    if (!subiu?.length) continue // outro caminho gravou no meio: le de novo

    const delta = alvo - atual
    const rotulo = ROTULO_ETAPA_SERVICO[linha.etapa as EtapaPagamentoServico] || linha.etapa
    const { data: sols } = await sb.from('servico_solicitacoes').select('status').eq('id', linha.solicitacao_id).limit(1)
    console.log(`${tag}: CONCILIADO ${atual} -> ${alvo} (+${delta}) na etapa ${linha.etapa}`)
    await aposEstornoServico(linha.solicitacao_id as string, String(sols?.[0]?.status || 'aceito'), delta, 'stripe', agora, teste)
    await notificarAdminServico(linha.solicitacao_id as string, 'Estorno registrado pela Stripe:', [
      `${brlS(delta)} de ${rotulo.toLowerCase()} foi estornado na Stripe e registrado pela conciliação automática (total ${brlS(alvo)} de ${brlS(linha.valor_cents)}).`,
      'Isso acontece quando o estorno é feito direto no painel da Stripe, ou quando o painel da Bynx não conseguiu gravar depois de estornar. O motivo, se houver, está na Stripe.',
      `PaymentIntent: ${piId}`,
      `Evento: ${event.id}${teste}`,
    ])
    return ok('conciliado')
  }
  throw new Error('conciliacao de estorno disputada 3 vezes seguidas')
}

// ─── Handler principal ───────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    console.error('[webhook] CRITICAL: env vars Stripe faltando')
    return NextResponse.json({ error: 'Stripe não configurado' }, { status: 503 })
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: '2025-03-31.basil',
  })

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )

  const body = await req.text()
  const sig = req.headers.get('stripe-signature')!

  // ── Assinatura: aceita DOIS segredos ────────────────────────────────────
  // A Stripe nao deixa um endpoint escutar "sua conta" E "contas conectadas" ao
  // mesmo tempo (o campo "Eventos de" e definido na criacao e vira read-only).
  // Entao a mesma URL recebe de dois destinos, cada um com seu whsec_:
  //   STRIPE_WEBHOOK_SECRET          -> eventos da propria conta (assinaturas)
  //   STRIPE_WEBHOOK_SECRET_CONNECT  -> eventos das contas conectadas (lojas)
  // Tentamos os dois: o que validar, vale. Sem o segundo, account.updated cairia
  // como "Assinatura invalida".
  const segredos = [
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_WEBHOOK_SECRET_CONNECT,
  ].filter((x): x is string => !!x)

  let event: Stripe.Event | null = null
  let ultimoErro = ''
  for (const segredo of segredos) {
    try {
      event = stripe.webhooks.constructEvent(body, sig, segredo)
      break
    } catch (err: any) {
      ultimoErro = err?.message || 'erro'
    }
  }
  if (!event) {
    console.error(`[webhook] Assinatura inválida (${segredos.length} segredo(s) tentado(s)):`, ultimoErro)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  console.log(`[webhook] Recebido: ${event.type} (${event.id})`)

  // ── Servico de bancada (cartao): ramo isolado, antes da trava por event.id ──
  // Ver tratarPagamentoServico: a idempotencia aqui e a transicao do pago_em.
  if (ehEventoDeServico(event)) {
    let res: { status: number; body: Record<string, unknown> }
    try {
      res = await tratarPagamentoServico(event)
    } catch (err) {
      console.error(`[webhook/servico] falha transitoria em ${event.type} ${event.id} -- 500 para a Stripe reenviar:`, err instanceof Error ? err.message : err)
      res = { status: 500, body: { error: 'Falha temporária' } }
    }
    // Trilha de auditoria (best-effort; nunca e porta de idempotencia deste ramo).
    await supabase.from('stripe_events_processed').upsert({
      event_id: event.id, event_type: event.type, livemode: event.livemode,
      result: res.status === 200 ? 'ok' : 'error',
      error_message: res.status === 200 ? null : 'servico: falha transitoria',
    }, { onConflict: 'event_id' }).then(({ error }) => {
      if (error) console.warn(`[webhook/servico] auditoria do evento ${event.id} falhou:`, error.message)
    })
    return NextResponse.json(res.body, { status: res.status })
  }

  // ── Servico de bancada (estorno do cartao): conciliacao isolada ──
  // Ver conciliarEstornoServico. Falha na busca = 500 (a Stripe reenvia), nunca
  // cai no ramo do marketplace sem saber de quem e o estorno.
  if (EVENTOS_ESTORNO_SERVICO.has(event.type)) {
    let res: { status: number; body: Record<string, unknown> } | null = null
    try {
      const pag = await pagamentoServicoDoEstorno(event)
      if (pag) res = await conciliarEstornoServico(event, stripe, pag.id)
    } catch (err) {
      console.error(`[webhook/servico-estorno] falha transitoria em ${event.type} ${event.id} -- 500 para a Stripe reenviar:`, err instanceof Error ? err.message : err)
      res = { status: 500, body: { error: 'Falha temporária' } }
    }
    if (res) {
      await supabase.from('stripe_events_processed').upsert({
        event_id: event.id, event_type: event.type, livemode: event.livemode,
        result: res.status === 200 ? 'ok' : 'error',
        error_message: res.status === 200 ? null : 'servico-estorno: falha transitoria',
      }, { onConflict: 'event_id' }).then(({ error }) => {
        if (error) console.warn(`[webhook/servico-estorno] auditoria do evento ${event.id} falhou:`, error.message)
      })
      return NextResponse.json(res.body, { status: res.status })
    }
  }

  // ── Extrai metadata pra idempotência (best-effort, antes do switch) ──
  let metadataParaIdempotencia: { userId?: string; lojaId?: string } = {}
  try {
    const obj: any = event.data.object
    if (obj?.metadata?.userId) metadataParaIdempotencia.userId = obj.metadata.userId
    if (obj?.metadata?.lojaId) metadataParaIdempotencia.lojaId = obj.metadata.lojaId
  } catch {}

  // ── Idempotência: bloqueia reprocessamento ──
  const idempStatus = await registrarEventoIdempotente(supabase, event, metadataParaIdempotencia)
  if (idempStatus === 'duplicate') {
    return NextResponse.json({ received: true, idempotent: true })
  }

  let processError: string | null = null
  // Falha do lado do LEILAO numa venda ja paga. Nao derruba o evento (a venda,
  // a receita e os emails ja rodaram; re-entrega da Stripe reprocessaria tudo
  // isso), mas marca o evento como 'error' em stripe_events_processed com o
  // motivo -- fica rastreavel por `where result = 'error'`.
  let erroLeilao: string | null = null

  try {
    switch (event.type) {

      // ────────────────────────────────────────────────────────────────────
      // CHECKOUT.SESSION.COMPLETED — primeira ativação de qualquer fluxo
      // ────────────────────────────────────────────────────────────────────
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.CheckoutSession

        // ─── VENDA ON-SITE (marketplace + Connect) ──────────────────────
        // Identificada pelo metadata que a rota de checkout gravou. Precisa vir
        // ANTES do check de userId/plano (que e das assinaturas) — senao a venda
        // cairia no "ignorando".
        const pedidoId = session.metadata?.bynx_pedido_id
        if (pedidoId) {
          const { data: peds } = await supabase
            .from('pedidos')
            .select('id, numero, status, loja_id, vendedor_user_id, comprador_user_id, marketplace_id, produto_id, item_nome, total_comprador_cents, liquido_loja_cents, repasse_prazo')
            .eq('id', pedidoId)
            .limit(1)

          const pedido = peds?.[0]
          if (!pedido) {
            console.error(`[webhook] venda: pedido ${pedidoId} nao encontrado`)
            break
          }
          // Idempotencia: a Stripe re-entrega evento. Nao marcar vendido 2x.
          if (pedido.status !== 'aguardando_pagamento') {
            console.log(`[webhook] venda: pedido ${pedido.numero} ja estava ${pedido.status} — ignorando`)
            break
          }

          const cd = session.customer_details
          // ★ O endereco de ENTREGA vem em collected_information.shipping_details
          // (shipping_address_collection). customer_details.address e o de
          // cobranca: no cartao a Stripe pode devolver so o pais. Foi o que
          // aconteceu no pedido 12 (01/11): a loja ficou sem para onde enviar e
          // a etiqueta reversa recusou. Entrega primeiro, cobranca como reserva.
          const entrega = (session as unknown as { collected_information?: { shipping_details?: { name?: string | null; address?: Stripe.Address | null } | null } })
            .collected_information?.shipping_details
            ?? (session as unknown as { shipping_details?: { name?: string | null; address?: Stripe.Address | null } | null }).shipping_details
          const end = entrega?.address?.line1 ? entrega.address : cd?.address
          const enderecoStr = end
            ? [end.line1, end.line2, end.city, end.state, end.postal_code].filter(Boolean).join(', ')
            : 'não informado'

          const { error: upPedErr } = await supabase
            .from('pedidos')
            .update({
              status: 'pago',
              pago_em: new Date().toISOString(),
              stripe_payment_intent_id: typeof session.payment_intent === 'string' ? session.payment_intent : null,
              endereco: {
                nome: entrega?.name || cd?.name || null,
                email: cd?.email || null,
                telefone: cd?.phone || null,
                linha1: end?.line1 || null,
                linha2: end?.line2 || null,
                cidade: end?.city || null,
                estado: end?.state || null,
                cep: end?.postal_code || null,
                pais: end?.country || null,
              },
              updated_at: new Date().toISOString(),
            })
            .eq('id', pedido.id)

          if (upPedErr) {
            console.error(`[webhook] venda: falha atualizando pedido ${pedido.numero}:`, upPedErr.message)
            break
          }

          // ── Debito anterior do vendedor cobrado nesta venda ─────────────
          // O checkout somou na comissao o debito em aberto (custo de estorno
          // que a comissao do pedido de origem nao cobriu). Agora que pagou,
          // da baixa (FIFO, idempotente por pedido); se outra venda ja tinha
          // pago o mesmo debito, devolve o excesso ao vendedor. lib/debitoVendedor.
          const debitoCobrado = Math.floor(Number(session.metadata?.bynx_debito_cents) || 0)
          const debitoConta = session.metadata?.bynx_debito_conta
          if (debitoCobrado > 0 && debitoConta) {
            await quitarDebitoDaVenda(supabase, stripe, {
              conta: debitoConta,
              pedidoId: pedido.id,
              cobradoCents: debitoCobrado,
              paymentIntent: typeof session.payment_intent === 'string' ? session.payment_intent : null,
            })
          }

          // ── Receita da Bynx ──────────────────────────────────────────────
          // Este ramo era o UNICO dos seis do checkout.session.completed que
          // nao registrava receita — a comissao do marketplace nunca chegava
          // no /admin/financeiro. Assinatura e produto proprio apareciam;
          // venda, nao.
          //
          // O que entra pra Bynx e a TAXA, nao o valor do item: o resto vai
          // pra loja via transfer_data.destination.
          //
          //   taxaBynx = comissao do vendedor + acrescimo do comprador
          //            = total_comprador - liquido_loja
          //
          // Os dois campos ja estao gravados no pedido, calculados no checkout
          // por calcularCheckout(). NAO refazemos a conta aqui de proposito —
          // a economia da comissao e travada, e duplicar a formula em dois
          // lugares e como as duas versoes divergem.
          //
          // O frete entra nos dois campos e some na subtracao, entao nao
          // contamina a receita.
          const taxaBynxCents =
            (pedido.total_comprador_cents || 0) - (pedido.liquido_loja_cents || 0)

          if (taxaBynxCents > 0) {
            const piVenda = typeof session.payment_intent === 'string' ? session.payment_intent : null
            await registrarReceitaStripe(supabase, {
              stripe,
              paymentIntentId: piVenda,
              valorTotalCentavos: taxaBynxCents,
              descricao: `Comissao venda #${pedido.numero} — ${pedido.item_nome}`,
              dataCompetencia: new Date().toISOString().slice(0, 10),
              userId: pedido.comprador_user_id,
              categoria: 'comissao',
            })
          } else {
            console.warn(`[webhook] venda: taxa <= 0 no pedido ${pedido.numero} — sem lancamento`)
          }

          // ── Baixa dos itens ──────────────────────────────────────────────
          // ★ A VERDADE E `pedido_itens`, nao os campos do pedido.
          // `pedido.marketplace_id` / `pedido.produto_id` sao ATALHO de item
          // unico: a rota do carrinho so os preenche quando o pedido tem 1
          // item. Num pedido de 2+ itens os dois ficam null, e este bloco
          // (que olhava so pra eles) nao baixava NADA -- a carta continuava
          // 'disponivel' depois de paga, pronta pra ser vendida de novo, e o
          // estoque do produto nunca descia. O fallback cobre os pedidos
          // antigos e o checkout direto, que nao gravam pedido_itens.
          //
          // Carta: sai do ar (1 unidade por anuncio, quantidade nao se aplica).
          // Produto: DECREMENTA a quantidade comprada. So some da vitrine
          // quando zera (a policy filtra estoque > 0), e volta se o lojista
          // repuser — sem mexer no campo `ativo`.
          const { data: itensPed } = await supabase
            .from('pedido_itens')
            .select('marketplace_id, produto_id, quantidade')
            .eq('pedido_id', pedido.id)

          const baixas: { marketplaceId: string | null; produtoId: string | null; qtd: number }[] =
            itensPed && itensPed.length
              ? itensPed.map(i => ({
                  marketplaceId: i.marketplace_id,
                  produtoId: i.produto_id,
                  qtd: Math.max(1, Number(i.quantidade) || 1),
                }))
              : pedido.marketplace_id
                ? [{ marketplaceId: pedido.marketplace_id, produtoId: null, qtd: 1 }]
                : pedido.produto_id
                  ? [{ marketplaceId: null, produtoId: pedido.produto_id, qtd: 1 }]
                  : []

          if (baixas.length === 0) {
            console.error(`[webhook] CRITICAL: pedido ${pedido.numero} pago sem item pra baixar`)
          }

          // ── Lote de leilao pago -> vendido ───────────────────────────────
          // Item de leilao tem marketplace_id e produto_id nulos: a baixa abaixo
          // passa reto por ele (lote nao e estoque). Quem muda e o LOTE:
          // aguardando_pagamento OU calote -> vendido + pedido_id (pagamento que
          // chega depois do calote nao e descartado). Idempotente no banco
          // (leilao_marcar_vendido, migration 20260928100000). Falha aqui nao
          // desfaz a venda: o pedido ja esta pago e o tick nunca marca calote
          // em lote com pedido pago -- fica no log para o Du conferir.
          // ★ RASTRO: erro da RPC (ou resultado fora de vendido/ja_vendido)
          // vira `erroLeilao` e o evento fecha como result='error' com a
          // mensagem em stripe_events_processed. NAO devolvemos 5xx para a
          // Stripe re-entregar: a re-entrega cai no 'duplicate' da idempotencia
          // por event.id (nada seria refeito), e apagar a linha para forcar
          // reprocessamento rodaria de novo a venda inteira (receita, emails,
          // baixa). Conserto e manual: rodar leilao_marcar_vendido(lote, pedido)
          // -- a funcao e idempotente. A rota de checkout recusa novo pagamento
          // de lote que ja tem pedido pago, entao nao ha segunda cobranca.
          // ★ `leilao_id` fica FORA dos selects de pedido/itens acima de
          // proposito: sem a migration do motor a coluna nao existe, e o select
          // quebraria a baixa de TODA venda. So pedido com metadata de leilao
          // (e leitura propria) entra aqui.
          const leilaoMeta = session.metadata?.bynx_leilao_id
          const leiloesPagos = leilaoMeta ? await leiloesDoPedido(supabase, pedido.id, leilaoMeta) : []
          for (const leilaoId of leiloesPagos) {
            const { data: rLeilao, error: errLeilao } = await supabase.rpc('leilao_marcar_vendido', {
              p_leilao: leilaoId,
              p_pedido: pedido.id,
            })
            if (errLeilao) {
              console.error(`[webhook] CRITICAL: leilao ${leilaoId} do pedido ${pedido.numero} nao virou vendido:`, errLeilao.message)
              erroLeilao = `${erroLeilao ? erroLeilao + ' | ' : ''}leilao_marcar_vendido(${leilaoId}, ${pedido.id}) falhou: ${errLeilao.message}`
            } else if (rLeilao !== 'vendido' && rLeilao !== 'ja_vendido') {
              console.error(`[webhook] CRITICAL: leilao ${leilaoId} pago no pedido ${pedido.numero}, mas ficou como esta (${rLeilao}) — conferir`)
              erroLeilao = `${erroLeilao ? erroLeilao + ' | ' : ''}leilao_marcar_vendido(${leilaoId}, ${pedido.id}) = ${rLeilao}`
            } else {
              console.log(`[webhook] venda: leilao ${leilaoId} -> vendido (${rLeilao}) pelo pedido ${pedido.numero}`)
            }
          }

          for (const baixa of baixas) {
            if (baixa.marketplaceId) {
              await supabase
                .from('marketplace')
                .update({ status: 'vendido', buyer_id: pedido.comprador_user_id })
                .eq('id', baixa.marketplaceId)
            } else if (baixa.produtoId) {
              const { data: prodAtual } = await supabase
                .from('loja_produtos')
                .select('estoque, vendidos, nome')
                .eq('id', baixa.produtoId)
                .single()

              if (prodAtual) {
                const novoEstoque = Math.max(0, (prodAtual.estoque || 0) - baixa.qtd)
                await supabase
                  .from('loja_produtos')
                  .update({
                    estoque: novoEstoque,
                    vendidos: (prodAtual.vendidos || 0) + baixa.qtd,
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', baixa.produtoId)

                console.log(`[webhook] venda: estoque de "${prodAtual.nome}" ${prodAtual.estoque} -> ${novoEstoque} (-${baixa.qtd})`)

                // Esgotou: avisa o lojista pra repor (o produto some da vitrine).
                if (novoEstoque === 0) {
                  try {
                    await supabase.from('notifications').insert({
                      user_id: pedido.vendedor_user_id,
                      type: 'aviso',
                      title: 'Produto esgotado',
                      message: `${prodAtual.nome} vendeu a última unidade e saiu da sua vitrine. Reponha o estoque para voltar a vender.`,
                      data: { link: `/minha-loja/${pedido.loja_id}/produtos` },
                    })
                  } catch (err: any) {
                    console.error('[webhook] venda: falha avisando esgotado:', err?.message)
                  }
                }
              }
            }
          }

          console.log(`[webhook] venda: pedido ${pedido.numero} PAGO — ${pedido.item_nome} (loja ${pedido.loja_id})`)

          const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

          // Sino pros dois lados
          try {
            await supabase.from('notifications').insert([
              {
                user_id: pedido.vendedor_user_id,
                type: 'aviso',
                title: 'Você vendeu!',
                message: `${pedido.item_nome} foi vendido. Envie o produto e marque como enviado.`,
                data: { link: `/minha-loja/${pedido.loja_id}/pedidos` },
              },
              {
                user_id: pedido.comprador_user_id,
                type: 'aviso',
                title: 'Pagamento confirmado',
                message: `Sua compra de ${pedido.item_nome} foi confirmada. A loja vai preparar o envio.`,
                data: { link: `/pedido/${pedido.id}` },
              },
            ])
          } catch (err: any) {
            console.error('[webhook] venda: falha no sino:', err?.message)
          }

          // Emails
          try {
            const { data: partes } = await supabase
              .from('users')
              .select('id, email, name')
              .in('id', [pedido.vendedor_user_id, pedido.comprador_user_id])

            const vendedor = partes?.find((u: any) => u.id === pedido.vendedor_user_id)
            const comprador = partes?.find((u: any) => u.id === pedido.comprador_user_id)

            // ★ PEDIDO DE PESSOA FISICA NAO TEM LOJA (24/09/2026). Com
            // `loja_id` nulo, o `.single()` de antes LANCAVA, e o catch abaixo
            // engolia a excecao: o pedido ficava pago e os DOIS e-mails da
            // venda -- vendedor e comprador -- simplesmente nao saiam. Um
            // pedido pago e mudo e pior do que um pedido sem e-mail bonito.
            const { data: lojaRow } = pedido.loja_id
              ? await supabase.from('lojas').select('nome').eq('id', pedido.loja_id).maybeSingle()
              : { data: null }

            if (vendedor?.email) {
              await sendVendaLojistaEmail({
                to: vendedor.email,
                nomeUser: vendedor.name || '',
                nomeLoja: lojaRow?.nome || 'sua loja',
                lojaId: pedido.loja_id,
                pedidoNumero: pedido.numero,
                itemNome: pedido.item_nome,
                liquidoBRL: brl(pedido.liquido_loja_cents),
                compradorNome: cd?.name || comprador?.name || 'Comprador',
                endereco: enderecoStr,
                repassePrazo: pedido.repasse_prazo,
              })
            }
            if (comprador?.email) {
              await sendPedidoCompradorEmail({
                to: comprador.email,
                nomeUser: comprador.name || '',
                pedidoId: pedido.id,
                pedidoNumero: pedido.numero,
                itemNome: pedido.item_nome,
                nomeLoja: lojaRow?.nome || 'a loja',
                totalBRL: brl(pedido.total_comprador_cents),
              })
            }
          } catch (err: any) {
            console.error('[webhook] venda: falha nos emails:', err?.message)
          }

          break
        }

        // ─── Assinaturas / pacotes (fluxo antigo) ───────────────────────
        const userId = session.metadata?.userId
        const lojaId = session.metadata?.lojaId
        const planoMeta = session.metadata?.plano

        if (!userId || !planoMeta) {
          console.warn(`[webhook] checkout.session.completed sem userId/plano — ignorando`)
          break
        }

        // ─── PACOTE DE SCAN (one-time) ──────────────────────────────────
        if (planoMeta.startsWith('scan_')) {
          const creditos = parseInt(session.metadata?.creditos || '0', 10)
          if (creditos > 0) {
            try {
              const { data: user } = await supabase
                .from('users')
                .select('scan_creditos')
                .eq('id', userId)
                .limit(1)
              const atual = user?.[0]?.scan_creditos || 0
              await supabase.from('users').update({
                scan_creditos: atual + creditos,
                stripe_customer_id: session.customer as string || null,
              }).eq('id', userId)
              console.log(`[webhook] +${creditos} créditos scan para ${userId} (total: ${atual + creditos})`)

              const { data: uData } = await supabase.from('users').select('email, name').eq('id', userId).limit(1)
              if (uData?.[0]?.email) {
                await sendPurchaseConfirmationEmail(uData[0].email, uData[0].name || '', planoMeta).catch(console.error)
              }
            } catch (err: any) {
              console.error(`[webhook] CRITICAL: falha ao creditar scan para ${userId}:`, err.message)
            }

            try {
              const piId = await extrairPaymentIntentDeSession(stripe, session)
              await registrarReceitaStripe(supabase, {
              stripe,
                paymentIntentId:    piId,
                valorTotalCentavos: session.amount_total || 0,
                descricao:          DESCRICAO_PLANO[planoMeta] || `Pacote de Scan — ${planoMeta}`,
                dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
                userId,
              })
            } catch (err: any) {
              console.error(`[webhook] CRITICAL: falha registrando receita scan:`, err.message)
            }
          }
          break
        }

        // ─── SEPARADORES (one-time) ─────────────────────────────────────
        if (planoMeta === 'separadores') {
          try {
            await supabase.from('users').update({
              separadores_desbloqueado: true,
              stripe_customer_id: session.customer as string || null,
            }).eq('id', userId)
            console.log(`[webhook] Separadores desbloqueado para ${userId}`)

            const { data: uData } = await supabase.from('users').select('email, name').eq('id', userId).limit(1)
            if (uData?.[0]?.email) {
              await sendPurchaseConfirmationEmail(uData[0].email, uData[0].name || '', 'separadores').catch(console.error)
            }
          } catch (err: any) {
            console.error(`[webhook] CRITICAL: falha desbloqueando separadores ${userId}:`, err.message)
          }

          try {
            const piId = await extrairPaymentIntentDeSession(stripe, session)
            await registrarReceitaStripe(supabase, {
              stripe,
              paymentIntentId:    piId,
              valorTotalCentavos: session.amount_total || 0,
              descricao:          DESCRICAO_PLANO['separadores'],
              dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
              userId,
            })
          } catch (err: any) {
            console.error(`[webhook] CRITICAL: falha registrando receita separadores:`, err.message)
          }
          break
        }

        // ─── MASTER SET (one-time, por set) ─────────────────
        if (planoMeta === 'master_set') {
          const setId = session.metadata?.setId
          if (!setId) {
            console.warn(`[webhook] master_set sem setId — ignorando`)
            break
          }
          const piId = await extrairPaymentIntentDeSession(stripe, session)
          try {
            await supabase.from('user_master_sets').upsert({
              user_id: userId,
              set_id: setId,
              source: 'stripe',
              stripe_payment_intent_id: piId || null,
            }, { onConflict: 'user_id,set_id' })
            await supabase.from('users').update({
              stripe_customer_id: session.customer as string || null,
            }).eq('id', userId)
            console.log(`[webhook] Master set ${setId} desbloqueado para ${userId}`)
          } catch (err: any) {
            console.error(`[webhook] CRITICAL: falha desbloqueando master set ${setId} para ${userId}:`, err.message)
          }

          try {
            const { data: msRow } = await supabase.from('master_sets').select('nome').eq('set_id', setId).limit(1)
            const nomeSet = msRow?.[0]?.nome || setId
            await registrarReceitaStripe(supabase, {
              stripe,
              paymentIntentId:    piId,
              valorTotalCentavos: session.amount_total || 0,
              descricao:          `Master Set — ${nomeSet}`,
              categoria:          'master_set',
              dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
              userId,
            })
          } catch (err: any) {
            console.error(`[webhook] CRITICAL: falha registrando receita master set:`, err.message)
          }

          try {
            const { data: uData } = await supabase.from('users').select('email, name').eq('id', userId).limit(1)
            if (uData?.[0]?.email) {
              const { data: psRow } = await supabase.from('pokemon_sets').select('name_pt, name').eq('id', setId).limit(1)
              const { data: msRow2 } = await supabase.from('master_sets').select('nome').eq('set_id', setId).limit(1)
              const nomeExibicao = psRow?.[0]?.name_pt || msRow2?.[0]?.nome || setId
              await sendMasterSetUnlockedEmail(uData[0].email, uData[0].name || '', nomeExibicao, setId).catch(console.error)
              console.log(`[webhook] email master set enviado para ${uData[0].email}`)
            }
          } catch (err: any) {
            console.error(`[webhook] falha enviando email master set:`, err.message)
          }
          break
        }

        // ─── PAGINA LENDARIA / COLECAO LENDARIA (one-time) ──────────────
        // Mesmo desenho do master_set: upsert idempotente (a Stripe
        // re-entrega) + receita como venda avulsa, nunca assinatura.
        // A tabela pode nao existir ainda (migration pendente): o erro fica
        // logado como CRITICAL e o success/route ja fez o fallback — nada
        // de dinheiro se perde, so o registro do desbloqueio, que o resend
        // do evento refaz depois que a migration rodar.
        if (planoMeta === 'pagina_lendaria' || planoMeta === 'colecao_lendaria') {
          const paginaId = session.metadata?.paginaId
          if (!paginaId) {
            console.warn(`[webhook] ${planoMeta} sem paginaId — ignorando`)
            break
          }
          const piId = await extrairPaymentIntentDeSession(stripe, session)
          try {
            await supabase.from('user_paginas_lendarias').upsert({
              user_id: userId,
              pagina_id: paginaId,
              source: 'stripe',
              stripe_payment_intent_id: piId || null,
            }, { onConflict: 'user_id,pagina_id' })
            await supabase.from('users').update({
              stripe_customer_id: session.customer as string || null,
            }).eq('id', userId)
            console.log(`[webhook] Pagina Lendaria ${paginaId} desbloqueada para ${userId}`)
          } catch (err: any) {
            console.error(`[webhook] CRITICAL: falha desbloqueando pagina lendaria ${paginaId} para ${userId}:`, err.message)
          }

          try {
            const descricao = paginaId === '*'
              ? 'Colecao Lendaria — pacote completo'
              : `Pagina Lendaria — ${paginaId}`
            await registrarReceitaStripe(supabase, {
              stripe,
              paymentIntentId:    piId,
              valorTotalCentavos: session.amount_total || 0,
              descricao,
              categoria:          'master_set',
              dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
              userId,
            })
          } catch (err: any) {
            console.error(`[webhook] CRITICAL: falha registrando receita pagina lendaria:`, err.message)
          }

          try {
            const { data: uData } = await supabase.from('users').select('email, name').eq('id', userId).limit(1)
            if (uData?.[0]?.email) {
              // Email dedicado: mostra a ARTE da pagina comprada (ou o trio
              // do pacote), tema da cena e passo a passo de uso.
              await sendPaginaLendariaEmail(uData[0].email, uData[0].name || '', paginaId).catch(console.error)
            }
          } catch (err: any) {
            console.error(`[webhook] falha enviando email pagina lendaria:`, err.message)
          }
          break
        }

        // ─── LOJISTA (subscription com trial 14 dias) ───────────────────
        if (planoMeta.startsWith('lojista_')) {
          if (!lojaId) {
            console.warn(`[webhook] checkout lojista sem lojaId — ignorando`)
            break
          }
          if (!session.subscription) {
            console.warn(`[webhook] checkout lojista sem subscription — ignorando`)
            break
          }

          const tier = getLojistaTier(planoMeta)
          if (!tier) {
            console.warn(`[webhook] tier lojista não reconhecido: ${planoMeta}`)
            break
          }

          try {
            const subscription = await stripe.subscriptions.retrieve(session.subscription as string)

            // Trial: usar trial_end (epoch) se presente, senão current_period_end
            const trialEnd = (subscription as any).trial_end as number | undefined
            const periodEnd = trialEnd && Number.isFinite(trialEnd)
              ? trialEnd
              : getSubscriptionPeriodEnd(subscription)
            const expiraEm = periodEnd ? new Date(periodEnd * 1000).toISOString() : null

            // Lê plano anterior pra mandar email correto (upgrade vs ativação inicial)
            const { data: lojaAtual } = await supabase
              .from('lojas')
              .select('plano, nome, slug, natureza')
              .eq('id', lojaId)
              .limit(1)
            const planoAnterior = (lojaAtual?.[0]?.plano || 'basico') as 'basico' | 'pro' | 'premium'

            // Se a sub veio com trial ativo (subscription.status === 'trialing'),
            // marca trial_usado_em pra impedir re-uso futuro do trial nessa loja.
            const consumiuTrial = (subscription as any).status === 'trialing'

            await supabase.from('lojas').update({
              plano: tier,
              ...(expiraEm ? { plano_expira_em: expiraEm } : {}),
              stripe_customer_id: session.customer as string,
              stripe_subscription_id: session.subscription as string,
              ...(consumiuTrial ? { trial_usado_em: new Date().toISOString() } : {}),
            }).eq('id', lojaId)

            console.log(`[webhook] Lojista ${tier} ativado pra loja ${lojaId} (expira ${expiraEm || '?'})`)

            // Email da loja (usa template existente sendEmailLojaPlanoAlterado)
            const { data: uData } = await supabase.from('users').select('email, name').eq('id', userId).limit(1)
            const nomeUser = uData?.[0]?.name || ''
            const emailUser = uData?.[0]?.email
            if (emailUser && lojaAtual?.[0]) {
              await sendEmailLojaPlanoAlterado({
                to: emailUser,
                nomeUser,
                nomeLoja: lojaAtual[0].nome || 'sua loja',
                slug: lojaAtual[0].slug || '',
                planoAnterior,
                planoNovo: tier,
                expiraEm,
                colecionador: ehColecionador((lojaAtual[0] as { natureza?: string | null }).natureza),
              }).catch(console.error)
            }

            // Lançamento financeiro (durante trial, valor é 0 — helper pula)
            const piId = await extrairPaymentIntentDeSession(stripe, session)
            await registrarReceitaStripe(supabase, {
              stripe,
              paymentIntentId:    piId,
              valorTotalCentavos: session.amount_total || 0,
              descricao:          DESCRICAO_PLANO[planoMeta] || `Lojista — ${planoMeta}`,
              dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
              userId,
            })
          } catch (err: any) {
            console.error(`[webhook] CRITICAL: falha ativando Lojista ${tier} pra loja ${lojaId}:`, err.message, err.stack)
          }
          break
        }

        // ─── PRO USUÁRIO (subscription, sem trial) ──────────────────────
        if (!session.subscription) {
          console.warn(`[webhook] checkout Pro sem subscription — ignorando`)
          break
        }

        try {
          const subscription = await stripe.subscriptions.retrieve(session.subscription as string)
          const priceId = subscription.items.data[0]?.price.id
          const isPlus = priceId === process.env.STRIPE_PRICE_PLUS
          const plano = isPlus ? 'plus' : (priceId === process.env.STRIPE_PRICE_ANUAL ? 'anual' : 'mensal')

          const periodEnd = getSubscriptionPeriodEnd(subscription)
          const proExpiraEm = periodEnd ? new Date(periodEnd * 1000).toISOString() : null

          if (!proExpiraEm) {
            console.error(`[webhook] CRITICAL: sub ${subscription.id} sem current_period_end válido`)
          }

          await supabase.from('users').update({
            is_pro: !isPlus,
            plano,
            stripe_customer_id: session.customer as string,
            stripe_subscription_id: session.subscription as string,
            ...(proExpiraEm ? { pro_expira_em: proExpiraEm } : {}),
          }).eq('id', userId)

          console.log(`[webhook] Pro ${plano} ativado para ${userId} (expira ${proExpiraEm || '?'})`)

          // ── Campanha Presente: carimba a venda no convite (so na 1a vez) ──
          if (session.metadata?.oferta === 'presente' && session.metadata?.convite) {
            await carimbarConvite(session.metadata.convite, 'pago_em', { pago_plano: plano })
          }

          const { data: uData } = await supabase.from('users').select('email, name').eq('id', userId).limit(1)
          if (uData?.[0]?.email) {
            await sendPurchaseConfirmationEmail(uData[0].email, uData[0].name || '', isPlus ? 'plus' : (plano === 'anual' ? 'pro_anual' : 'pro_mensal')).catch(console.error)
          }

          // ── Indique e Ganhe: marca referral como 'engajado' (+200 pts ao referrer) ──
          try {
            const { data: engagedResult } = await supabase.rpc('mark_referral_engaged', {
              p_user_id: userId,
            })

            if (engagedResult?.engaged && engagedResult?.referrer_user_id) {
              const { data: refData } = await supabase
                .from('users')
                .select('email, name, points_balance')
                .eq('id', engagedResult.referrer_user_id)
                .limit(1)

              if (refData?.[0]?.email) {
                await sendReferralEngagedEmail({
                  to: refData[0].email,
                  name: refData[0].name || '',
                  newBalance: refData[0].points_balance || 0,
                }).catch(console.error)
              }
            }
          } catch (err: any) {
            console.error(`[webhook] mark_referral_engaged falhou (não crítico):`, err?.message)
          }

          const piId = await extrairPaymentIntentDeSession(stripe, session)
          await registrarReceitaStripe(supabase, {
              stripe,
            paymentIntentId:    piId,
            valorTotalCentavos: session.amount_total || 0,
            descricao:          DESCRICAO_PLANO[isPlus ? 'plus' : (plano === 'anual' ? 'pro_anual' : 'pro_mensal')],
            dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
            userId,
          })

          // ── Programa de Parceiros: cupom de influenciador comissiona a venda ──
          // Mesmo rótulo de plano da renovação (pro_mensal/pro_anual/plus),
          // senão a mesma assinatura aparece com dois nomes no ledger.
          try {
            await registrarVendaParceiro(supabase, stripe, {
              session,
              plano: isPlus ? 'plus' : (plano === 'anual' ? 'pro_anual' : 'pro_mensal'),
              userId,
              paymentIntentId: piId,
              eventId: event.id,
            })
          } catch (err: any) {
            console.error(`[webhook] registrarVendaParceiro falhou (não crítico):`, err?.message)
          }
        } catch (err: any) {
          console.error(`[webhook] CRITICAL: falha ativando Pro para ${userId}:`, err.message, err.stack)
        }
        break
      }

      // ────────────────────────────────────────────────────────────────────
      // INVOICE.PAYMENT_SUCCEEDED — renovação (Pro user OU Lojista)
      // ────────────────────────────────────────────────────────────────────
      /**
       * A sessao de checkout venceu sem pagamento -- abandono de carrinho.
       *
       * ★ POR QUE ISTO NAO EXISTIA (12/09/2026). O webhook tratava 8 eventos e
       * este nao era um deles, entao o pedido criado no `checkout` ficava em
       * `aguardando_pagamento` PARA SEMPRE. A sessao da Stripe vence em 24h,
       * ou seja, sao linhas mortas apresentadas como vivas: medidos 3 pedidos
       * nesse estado, R$ 1.491 somados, o mais velho com 54 DIAS.
       *
       * ★ QUEM VE E O COMPRADOR, nao o lojista: o painel da loja ja filtra
       * `aguardando_pagamento` ("pedido nao pago nao interessa ao lojista",
       * api/lojas/[id]/pedidos:33), mas o /compras mostra e ainda conta como
       * "em andamento". Quem desistiu de uma compra ha dois meses segue vendo
       * uma cobranca fantasma na lista dele.
       *
       * ★ Os 3 de hoje sao internos (o irmao do Du e o proprio Du). Ninguem
       * de fora foi atingido AINDA -- isto e conserto de bug latente, e ele
       * morde no primeiro abandono real.
       *
       * ★ IDEMPOTENTE e ESTREITO: so mexe em pedido que ainda esta
       * `aguardando_pagamento`. A Stripe re-entrega evento, e um pedido pago
       * por outro caminho nao pode ser cancelado por um expired atrasado.
       * Nenhum dinheiro se move aqui: nao houve cobranca pra estornar.
       *
       * ★ DEPENDE DE UMA ACAO NO PAINEL DA STRIPE: o endpoint precisa ter
       * `checkout.session.expired` entre os eventos habilitados, senao ela
       * simplesmente nao envia e este bloco nunca roda.
       */
      case 'checkout.session.expired': {
        // `Stripe.Checkout.Session` e nao `Stripe.CheckoutSession`: o segundo
        // aparece 2x neste arquivo e os 2 JA SAO erro de tipo no baseline. Nao
        // corrigi os antigos (fora de escopo), mas nao replico o erro aqui.
        const session = event.data.object as Stripe.Checkout.Session
        const pedidoId = session.metadata?.bynx_pedido_id
        if (!pedidoId) break

        const { data: mexeu, error: errExp } = await supabase
          .from('pedidos')
          .update({
            status: 'cancelado',
            cancelado_em: new Date().toISOString(),
            cancelado_por: 'sistema',
            cancelamento_motivo: 'O pagamento nao foi concluido e o prazo da sessao venceu.',
            updated_at: new Date().toISOString(),
          })
          .eq('id', pedidoId)
          .eq('status', 'aguardando_pagamento')
          .select('id, numero')

        if (errExp) {
          console.error(`[webhook] session.expired: pedido ${pedidoId}:`, errExp.message)
          break
        }
        // Zero linhas nao e erro: o pedido ja foi pago ou ja tinha sido
        // cancelado. E a re-entrega da Stripe batendo em porta fechada.
        if (!mexeu?.length) {
          console.log(`[webhook] session.expired: pedido ${pedidoId} ja nao estava aguardando`)
          break
        }
        console.log(`[webhook] session.expired: pedido #${mexeu[0].numero} cancelado por falta de pagamento`)

        /**
         * ★ CANCELAR NAO E AVISAR (30/09/2026). Ate aqui o pedido morria em
         * silencio: nem o comprador nem quem vendia ficavam sabendo. O #9
         * provou o custo -- R$ 1.950,88, o unico pedido de cliente real que a
         * Bynx teve, expirou sem que ninguem falasse com ele, e o lojista
         * nunca soube que quase vendeu R$ 1.749,50.
         *
         * ★ NADA AQUI PODE DERRUBAR O CANCELAMENTO, que e a parte que importa
         * e ja aconteceu. Por isso o bloco inteiro vive num try proprio: falha
         * de e-mail nao pode fazer a Stripe re-entregar um evento cujo efeito
         * no banco ja esta gravado.
         */
        try {
          const { data: ped } = await supabase
            .from('pedidos')
            .select('id, numero, item_nome, comprador_user_id, vendedor_user_id, loja_id, total_comprador_cents')
            .eq('id', pedidoId)
            .single()

          if (ped) {
            const [{ data: comprador }, { data: loja }, { data: itens }] = await Promise.all([
              supabase.from('users').select('email, name').eq('id', ped.comprador_user_id).maybeSingle(),
              ped.loja_id
                ? supabase.from('lojas').select('nome, slug').eq('id', ped.loja_id).maybeSingle()
                : Promise.resolve({ data: null }),
              supabase.from('pedido_itens').select('produto_id, marketplace_id').eq('pedido_id', ped.id),
            ])

            const nomeVendedor = loja?.nome || 'Bynx'
            const base = process.env.NEXT_PUBLIC_APP_URL || 'https://bynx.gg'

            /**
             * ★ ONDE A COMPRA RECOMECA. Item unico volta para a propria
             * pagina dele -- e o unico link que reabre a MESMA decisao. Com
             * dois ou mais itens nao existe uma pagina so, e mandar para a
             * primeira seria escolher pela pessoa: nesse caso o destino e a
             * vitrine de quem vendia.
             */
            let urlVolta = `${base}/marketplace`
            if (itens?.length === 1 && itens[0].produto_id) {
              urlVolta = `${base}/produto/${itens[0].produto_id}`
            } else if (itens?.length === 1 && itens[0].marketplace_id) {
              const { data: anuncio } = await supabase
                .from('marketplace').select('slug').eq('id', itens[0].marketplace_id).maybeSingle()
              urlVolta = anuncio?.slug ? `${base}/anuncio/${anuncio.slug}` : urlVolta
            } else if (loja?.slug) {
              urlVolta = `${base}/lojas/${loja.slug}`
            }

            // Sino do comprador: ele abre o app e entende sozinho.
            await supabase.from('notifications').insert({
              user_id: ped.comprador_user_id,
              type: 'aviso',
              title: 'O prazo do seu pedido venceu',
              message: `O pedido #${ped.numero} foi cancelado porque o pagamento nao foi concluido. Nada foi cobrado, e o item continua disponivel.`,
              data: { link: urlVolta.replace(base, ''), pedido_expirado: ped.id },
            })

            if (comprador?.email) {
              await sendPedidoExpiradoEmail({
                to: comprador.email,
                nomeUser: comprador.name || '',
                pedidoNumero: ped.numero,
                itemNome: ped.item_nome,
                nomeVendedor,
                urlVolta,
              })
            }

            /**
             * ★ QUEM VENDE TAMBEM PRECISA SABER, e nao e cortesia: e a unica
             * informacao que permite ir atras do cliente. So o SINO, sem
             * e-mail -- avisar por e-mail que uma venda NAO aconteceu, cada
             * vez que uma sessao vence, viraria ruido no primeiro dia de
             * movimento de verdade.
             */
            if (ped.vendedor_user_id && ped.vendedor_user_id !== ped.comprador_user_id) {
              const totalBRL = (ped.total_comprador_cents / 100).toLocaleString('pt-BR', {
                style: 'currency', currency: 'BRL',
              })
              await supabase.from('notifications').insert({
                user_id: ped.vendedor_user_id,
                type: 'aviso',
                title: 'Um pedido seu venceu sem pagamento',
                message: `Alguem montou o pedido #${ped.numero} (${ped.item_nome}, ${totalBRL}) e nao concluiu o pagamento no prazo. O item voltou para a vitrine.`,
                data: { link: ped.loja_id ? `/minha-loja/${ped.loja_id}/pedidos` : '/marketplace' },
              })
            }
          }
        } catch (errAviso: any) {
          // O pedido JA esta cancelado. Perder o aviso e ruim; desfazer o
          // cancelamento por causa dele seria pior.
          console.error(`[webhook] session.expired: avisos falharam:`, errAviso?.message)
        }
        break
      }

      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice
        const subId = getInvoiceSubscriptionId(invoice)
        if (!subId) break

        try {
          const subscription = await stripe.subscriptions.retrieve(subId)
          const priceId = subscription.items.data[0]?.price.id || ''
          const periodEnd = getSubscriptionPeriodEnd(subscription)
          const novaExpiraEm = periodEnd ? new Date(periodEnd * 1000).toISOString() : null

          // Identifica se é Pro user ou Lojista — busca em ambas as tabelas
          const lojistaTier = getLojistaTierFromPriceId(priceId)

          if (lojistaTier) {
            // ─── Renovação Lojista ───
            const { data: loja } = await supabase
              .from('lojas')
              .select('id')
              .eq('stripe_subscription_id', subId)
              .limit(1)

            if (loja?.[0]?.id) {
              await supabase.from('lojas').update({
                plano: lojistaTier,
                ...(novaExpiraEm ? { plano_expira_em: novaExpiraEm } : {}),
              }).eq('id', loja[0].id)
              console.log(`[webhook] Renovação Lojista ${lojistaTier} — sub ${subId} (expira ${novaExpiraEm || '?'})`)
            } else {
              console.warn(`[webhook] Renovação Lojista — loja não encontrada pra sub ${subId}`)
            }

            // Pula lançamento na 1ª cobrança (já cobre via checkout) e em trials
            if (invoice.billing_reason === 'subscription_create') break
            if ((invoice.amount_paid || 0) <= 0) break

            const piId = await extrairPaymentIntentDeInvoice(stripe, invoice)
            const planoTag = priceId === process.env.STRIPE_PRICE_LOJISTA_PRO_ANUAL || priceId === process.env.STRIPE_PRICE_LOJISTA_PREMIUM_ANUAL
              ? `lojista_${lojistaTier}_anual`
              : `lojista_${lojistaTier}_mensal`

            await registrarReceitaStripe(supabase, {
              stripe,
              paymentIntentId:    piId,
              valorTotalCentavos: invoice.amount_paid || invoice.amount_due || 0,
              descricao:          `${DESCRICAO_PLANO[planoTag] || planoTag} (renovação)`,
              dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
              userId:             null,
            })
            break
          }

          // ─── Renovação Pro/Plus usuário ───
          const isPlusUser = priceId === process.env.STRIPE_PRICE_PLUS
          const patchRenovacao = {
            is_pro: !isPlusUser,
            ...(isPlusUser ? { plano: 'plus' } : {}),
            ...(novaExpiraEm ? { pro_expira_em: novaExpiraEm } : {}),
          }
          const { data: renovados } = await supabase.from('users')
            .update(patchRenovacao)
            .eq('stripe_subscription_id', subId)
            .select('id')

          // ★ ID divergente (13/09/2026). As assinaturas duplicadas de julho deixaram
          // no banco o ID de uma que foi cancelada, e a que seguiu cobrando nunca
          // casava: o usuario pagou ago e set e o app tratou como Gratis. Fatura
          // PAGA prova que esta assinatura e a viva -- religa pelo customer.
          if (!renovados?.length) {
            const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id
            if (customerId) {
              const { data: religados } = await supabase.from('users')
                .update({ ...patchRenovacao, stripe_subscription_id: subId })
                .eq('stripe_customer_id', customerId)
                .select('id')
              console.warn(`[webhook] Renovação Pro user — sub ${subId} não casava; religada pelo customer ${customerId} (${religados?.length || 0} user)`)
            }
          }

          console.log(`[webhook] Renovação Pro user — sub ${subId} (expira ${novaExpiraEm || '?'})`)

          if (invoice.billing_reason === 'subscription_create') break

          const planoTag = isPlusUser ? 'plus' : (priceId === process.env.STRIPE_PRICE_ANUAL ? 'pro_anual' : 'pro_mensal')

          const { data: userData } = await supabase
            .from('users')
            .select('id')
            .eq('stripe_subscription_id', subId)
            .limit(1)

          const piId = await extrairPaymentIntentDeInvoice(stripe, invoice)

          await registrarReceitaStripe(supabase, {
              stripe,
            paymentIntentId:    piId,
            valorTotalCentavos: invoice.amount_paid || invoice.amount_due || 0,
            descricao:          `${DESCRICAO_PLANO[planoTag]} (renovação)`,
            dataCompetencia:    new Date(event.created * 1000).toISOString().slice(0, 10),
            userId:             userData?.[0]?.id,
          })

          // ── Programa de Parceiros: renovação comissiona dentro da janela ──
          try {
            await registrarRenovacaoParceiro(supabase, {
              subscriptionId: subId,
              plano: planoTag,
              amountPaidCents: invoice.amount_paid || 0,
              paymentIntentId: piId,
              eventId: event.id,
            })
          } catch (err: any) {
            console.error(`[webhook] registrarRenovacaoParceiro falhou (não crítico):`, err?.message)
          }
        } catch (err: any) {
          console.error(`[webhook] CRITICAL: falha em invoice.payment_succeeded ${invoice.id}:`, err.message, err.stack)
        }
        break
      }

      // ────────────────────────────────────────────────────────────────────
      // CUSTOMER.SUBSCRIPTION.UPDATED — upgrade/downgrade entre planos
      // ────────────────────────────────────────────────────────────────────
      // Dispara quando cliente troca de Pro Mensal → Anual no portal Stripe,
      // ou quando admin faz update via dashboard. Apenas atualiza plano + expiração.
      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription
        const priceId = subscription.items.data[0]?.price.id || ''
        const periodEnd = getSubscriptionPeriodEnd(subscription)
        const novaExpiraEm = periodEnd ? new Date(periodEnd * 1000).toISOString() : null

        try {
          const lojistaTier = getLojistaTierFromPriceId(priceId)

          if (lojistaTier) {
            await supabase.from('lojas').update({
              plano: lojistaTier,
              ...(novaExpiraEm ? { plano_expira_em: novaExpiraEm } : {}),
            }).eq('stripe_subscription_id', subscription.id)
            console.log(`[webhook] Lojista atualizado pra ${lojistaTier} — sub ${subscription.id}`)
          } else if (priceId === process.env.STRIPE_PRICE_PLUS) {
            await supabase.from('users').update({
              is_pro: false,
              plano: 'plus',
              ...(novaExpiraEm ? { pro_expira_em: novaExpiraEm } : {}),
            }).eq('stripe_subscription_id', subscription.id)
            console.log(`[webhook] Plus user atualizado — sub ${subscription.id}`)
          } else if (priceId === process.env.STRIPE_PRICE_MENSAL || priceId === process.env.STRIPE_PRICE_ANUAL) {
            const novoPlano = priceId === process.env.STRIPE_PRICE_ANUAL ? 'anual' : 'mensal'
            await supabase.from('users').update({
              is_pro: true,
              plano: novoPlano,
              ...(novaExpiraEm ? { pro_expira_em: novaExpiraEm } : {}),
            }).eq('stripe_subscription_id', subscription.id)
            console.log(`[webhook] Pro user atualizado pra ${novoPlano} — sub ${subscription.id}`)
          }
        } catch (err: any) {
          console.error(`[webhook] CRITICAL: falha em subscription.updated ${subscription.id}:`, err.message)
        }
        break
      }

      // ────────────────────────────────────────────────────────────────────
      // CUSTOMER.SUBSCRIPTION.DELETED — cancelamento (no fim do ciclo)
      // ────────────────────────────────────────────────────────────────────
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription
        const priceId = subscription.items.data[0]?.price.id || ''

        try {
          const lojistaTier = getLojistaTierFromPriceId(priceId)

          if (lojistaTier) {
            await supabase.from('lojas').update({
              plano: 'basico',
              plano_expira_em: null,
              stripe_subscription_id: null,
            }).eq('stripe_subscription_id', subscription.id)
            console.log(`[webhook] Lojista cancelado — sub ${subscription.id} → basico`)
          } else {
            await supabase.from('users').update({
              is_pro: false,
              plano: 'free',
              stripe_subscription_id: null,
              pro_expira_em: null,
            }).eq('stripe_subscription_id', subscription.id)
            console.log(`[webhook] Pro user cancelado — sub ${subscription.id}`)
          }
        } catch (err: any) {
          console.error(`[webhook] CRITICAL: falha cancelando sub ${subscription.id}:`, err.message)
        }
        break
      }

      // ────────────────────────────────────────────────────────────────────
      // INVOICE.PAYMENT_FAILED — cobrança recusada (cartão expirado, sem saldo)
      // ────────────────────────────────────────────────────────────────────
      // Não revoga acesso imediatamente — Stripe vai retentar 3-4x antes de
      // cancelar a sub. Apenas log crítico pra acompanhamento manual.
      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice
        const subFalhaId = getInvoiceSubscriptionId(invoice)
        console.error(`[webhook] CRITICAL: payment_failed — invoice ${invoice.id} sub ${subFalhaId} customer ${invoice.customer} amount ${invoice.amount_due}`)
        try {
          if (subFalhaId) {
            const { data: u } = await supabase
              .from('users')
              .select('email, name')
              .eq('stripe_subscription_id', subFalhaId)
              .limit(1)
            if (u?.[0]?.email) {
              await sendPaymentFailedEmail(u[0].email, u[0].name || '').catch(console.error)
              console.log(`[webhook] dunning enviado para ${u[0].email}`)
            } else {
              console.warn(`[webhook] payment_failed sem user para sub ${subFalhaId}`)
            }
          }
        } catch (err: any) {
          console.error(`[webhook] falha enviando dunning:`, err?.message)
        }
        break
      }

      // ────────────────────────────────────────────────────────────────────
      // CHARGE.DISPUTE.CREATED — chargeback (cliente disputou no banco)
      // ────────────────────────────────────────────────────────────────────
      // Custo Stripe: USD 15 + multa. Log crítico pra ação imediata.
      // ─── ESTORNO ────────────────────────────────────────────────────────
      // Fecha o buraco descoberto na auditoria de 26/07/2026: 5 assinaturas
      // duplicadas do mesmo usuario foram estornadas PELO PAINEL DA STRIPE e o
      // banco nunca soube — o /admin/financeiro seguiu somando R$149,50 que ja
      // tinham voltado pro cartao.
      //
      // A rota /api/lojas/[id]/pedidos tambem estorna, mas so cobre o
      // cancelamento feito pela loja dentro do app. Este handler cobre os DOIS
      // caminhos, inclusive o reembolso manual no dashboard.
      //
      // Proporcional de proposito: charge.refunded tambem dispara em estorno
      // PARCIAL. Zerar cego inflaria a reversao. O reembolso da Bynx e sempre
      // integral (V1), entao parcial so vem do dashboard — e ai a proporcao e
      // a unica leitura honesta.
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge
        const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : null

        if (!pi) {
          console.warn(`[webhook] charge.refunded sem payment_intent (charge ${charge.id}) — nada a fazer`)
          break
        }

        const bruto = charge.amount || 0
        const devolvido = charge.amount_refunded || 0
        const integral = bruto > 0 && devolvido >= bruto

        console.log(
          `[webhook] estorno: PI ${pi} — devolvido ${devolvido}/${bruto} (${integral ? 'integral' : 'parcial'})`
        )

        // ── 1. Financeiro ────────────────────────────────────────────────
        try {
          const { data: lancs } = await supabase
            .from('lancamentos')
            .select('id, valor_bruto, taxa, descricao')
            .eq('stripe_payment_intent_id', pi)
            .limit(1)

          const lanc = lancs?.[0]
          if (!lanc) {
            console.log(`[webhook] estorno: sem lancamento para o PI ${pi} — nada a reverter`)
          } else {
            // Base = valor ORIGINAL da charge (application_fee na venda de
            // loja, amount na cobranca direta) x fracao que sobra. Antes a
            // fracao cumulativa era aplicada sobre o valor_bruto ja reduzido
            // pelo estorno anterior e o 2o parcial reduzia em dobro. Ver
            // src/lib/estornoLancamento.ts (coberto por autoteste).
            // Comissao que voltou DE FATO para a loja (regra de custo do
            // estorno, 25/10): a Bynx retem a taxa da Stripe, entao a
            // proporcao deixou de ser a leitura certa. Falhou a leitura:
            // segue a proporcao (comportamento antigo) em vez de travar.
            let comissaoDevolvidaCents: number | null = null
            if (charge.application_fee) {
              try {
                const feeId = typeof charge.application_fee === 'string' ? charge.application_fee : charge.application_fee.id
                comissaoDevolvidaCents = (await stripe.applicationFees.retrieve(feeId)).amount_refunded
              } catch (e) {
                console.warn(`[webhook] estorno: nao li a comissao devolvida do PI ${pi}: ${(e as Error)?.message}`)
              }
            }
            const novoValor = valorLancamentoAposEstorno({
              amount: bruto,
              amountRefunded: devolvido,
              applicationFeeAmount: charge.application_fee_amount,
              atualReais: Number(lanc.valor_bruto),
              comissaoDevolvidaCents,
            })
            // Liquido = o que sobrou menos a taxa da Stripe (que nao volta).
            // Zero quando a regra reteve exatamente a taxa; nunca negativo (CHECK).
            const novoLiquido = Math.max(0, Math.round((novoValor - Number(lanc.taxa || 0)) * 100) / 100)
            const { error: revErr } = await supabase
              .from('lancamentos')
              .update({
                valor_bruto: novoValor,
                valor_liquido: novoLiquido,
                observacao: `Estornado na Stripe em ${new Date().toISOString().slice(0, 10)} — `
                  + `${integral ? 'integral' : 'parcial'} (${devolvido}/${bruto} centavos), charge ${charge.id}.`,
                updated_at: new Date().toISOString(),
              })
              .eq('id', lanc.id)

            if (revErr) {
              console.error(`[webhook] CRITICAL: estorno nao aplicado no lancamento ${lanc.id} (PI ${pi}):`, revErr.message)
            } else {
              console.log(`[webhook] estorno: lancamento "${lanc.descricao}" ${lanc.valor_bruto} -> ${novoValor}`)
            }
          }
        } catch (err) {
          console.error('[webhook] CRITICAL: excecao revertendo lancamento:', (err as Error)?.message)
        }

        // ── 1b. Programa de Parceiros: reverte comissão na mesma proporção ──
        try {
          await reverterComissaoParceiro(supabase, {
            paymentIntentId: pi,
            devolvidoCents: devolvido,
            brutoCents: bruto,
            eventId: event.id,
          })
        } catch (err) {
          console.error('[webhook] reverterComissaoParceiro falhou (não crítico):', (err as Error)?.message)
        }

        // ── 2. Pedido ────────────────────────────────────────────────────
        // Estorno feito no dashboard deixava o pedido como 'pago' pra sempre:
        // o comprador via "pagamento aprovado" com o dinheiro ja de volta.
        // So mexe em estorno integral — parcial nao cancela a venda.
        if (integral) {
          try {
            const { data: peds } = await supabase
              .from('pedidos')
              .select('id, numero, status, marketplace_id, produto_id')
              .eq('stripe_payment_intent_id', pi)
              .limit(1)

            const pedido = peds?.[0]
            if (pedido && pedido.status !== 'reembolsado' && pedido.status !== 'cancelado') {
              await supabase
                .from('pedidos')
                .update({
                  status: 'reembolsado',
                  cancelado_em: new Date().toISOString(),
                  cancelado_por: 'stripe',
                  cancelamento_motivo: 'Estorno feito diretamente na Stripe',
                  updated_at: new Date().toISOString(),
                })
                .eq('id', pedido.id)

              // Devolve os itens pra venda, igual ao cancelamento pela loja.
              // Mesmo motivo da baixa: a verdade e `pedido_itens`, e os campos
              // do pedido sao atalho de item unico.
              //
              // ★ A RPC `restaurar_estoque_produto` NAO serve pro multi-item: o
              // guard dela e `pedidos.produto_id = p_id`, e num pedido de 2+
              // itens esse campo e null -- a chamada levantaria excecao. Entao
              // item unico continua pela RPC (caminho ja provado com refund
              // real, com o guard dela valendo) e o multi-item repoe direto,
              // num ponto onde o pedido ACABOU de ser marcado reembolsado
              // logo acima. Uma RPC v2 que valide por pedido_itens resolveria
              // os dois pelo mesmo caminho, mas e migration.
              const { data: itensEst } = await supabase
                .from('pedido_itens')
                .select('marketplace_id, produto_id, quantidade')
                .eq('pedido_id', pedido.id)

              if (itensEst && itensEst.length) {
                for (const it of itensEst) {
                  if (it.marketplace_id) {
                    await supabase
                      .from('marketplace')
                      .update({ status: 'disponivel', buyer_id: null })
                      .eq('id', it.marketplace_id)
                  } else if (it.produto_id) {
                    const qtd = Math.max(1, Number(it.quantidade) || 1)
                    const { data: prod } = await supabase
                      .from('loja_produtos')
                      .select('estoque, vendidos')
                      .eq('id', it.produto_id)
                      .single()
                    if (prod) {
                      await supabase
                        .from('loja_produtos')
                        .update({
                          estoque: (prod.estoque || 0) + qtd,
                          vendidos: Math.max(0, (prod.vendidos || 0) - qtd),
                          updated_at: new Date().toISOString(),
                        })
                        .eq('id', it.produto_id)
                    }
                  }
                }
              } else if (pedido.produto_id) {
                await supabase.rpc('restaurar_estoque_produto', { p_id: pedido.produto_id })
              } else if (pedido.marketplace_id) {
                await supabase
                  .from('marketplace')
                  .update({ status: 'disponivel', buyer_id: null })
                  .eq('id', pedido.marketplace_id)
              }

              console.log(`[webhook] estorno: pedido ${pedido.numero} marcado como reembolsado`)
            }

            // ── Lote de leilao reembolsado -> cancelado ('reembolsado') ─────
            // FORA do guard de status acima: o cancelamento pela loja marca o
            // pedido 'reembolsado' ANTES deste evento chegar, e o lote ainda
            // precisa sair de 'vendido'. So mexe se este pedido e o que vendeu
            // o lote. Idempotente (leilao_marcar_reembolsado, 20260928100000).
            if (pedido) {
              const leiloesEstorno = await leiloesDoPedido(supabase, pedido.id, null)
              for (const leilaoId of leiloesEstorno) {
                const { data: rEst, error: errEst } = await supabase.rpc('leilao_marcar_reembolsado', {
                  p_leilao: leilaoId,
                  p_pedido: pedido.id,
                })
                // ★ RASTRO igual ao do leilao_marcar_vendido: erro da RPC (ou
                // resultado fora do esperado) vira `erroLeilao` e o evento fecha
                // como result='error' em stripe_events_processed. Sem 5xx: o
                // estorno do pedido ja rodou e a re-entrega cairia no
                // 'duplicate'. Conserto manual: rodar
                // leilao_marcar_reembolsado(lote, pedido) -- idempotente.
                // Esperados: cancelado | ja_cancelado | outro_pedido (estorno de
                // pedido antigo nao derruba o lote vendido por outro).
                // ignorado:<status> fica rastreado: pedido pago e estornado de
                // um lote que nunca virou vendido e anomalia para conferir.
                if (errEst) {
                  console.error(`[webhook] CRITICAL: leilao ${leilaoId} (pedido ${pedido.numero}) nao foi cancelado no estorno:`, errEst.message)
                  erroLeilao = `${erroLeilao ? erroLeilao + ' | ' : ''}leilao_marcar_reembolsado(${leilaoId}, ${pedido.id}) falhou: ${errEst.message}`
                } else if (rEst !== 'cancelado' && rEst !== 'ja_cancelado' && rEst !== 'outro_pedido') {
                  console.error(`[webhook] CRITICAL: leilao ${leilaoId} estornado no pedido ${pedido.numero}, resultado inesperado (${rEst}) — conferir`)
                  erroLeilao = `${erroLeilao ? erroLeilao + ' | ' : ''}leilao_marcar_reembolsado(${leilaoId}, ${pedido.id}) = ${rEst}`
                } else {
                  console.log(`[webhook] estorno: leilao ${leilaoId} -> ${rEst} (pedido ${pedido.numero})`)
                }
              }
            }
          } catch (err) {
            console.error('[webhook] CRITICAL: excecao atualizando pedido no estorno:', (err as Error)?.message)
          }
        }

        break
      }

      case 'charge.dispute.created': {
        const dispute = event.data.object as Stripe.Dispute
        console.error(`[webhook] CRITICAL DISPUTE: charge ${dispute.charge} reason ${dispute.reason} amount ${dispute.amount} status ${dispute.status}`)
        // Trava de estorno do pedido (pedidos.em_disputa, 20260928170000): a
        // Stripe ja segurou o valor; desistencia, cancelamento e decisao de
        // reclamacao pela Bynx nao estornam por cima. So liga, nunca desliga
        // aqui -- o desfecho da disputa e decidido caso a caso.
        try {
          const pi = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id
          if (pi) {
            const { error: dErr } = await supabase.from('pedidos').update({ em_disputa: true }).eq('stripe_payment_intent_id', pi)
            if (dErr) console.error('[webhook] dispute: falha marcando em_disputa:', dErr.message)
          }
        } catch (err) {
          console.error('[webhook] dispute: erro marcando em_disputa:', (err as Error)?.message)
        }
        try {
          if (process.env.ADMIN_EMAIL) {
            await sendDisputeAdminEmail({
              to: process.env.ADMIN_EMAIL,
              charge: typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id || '',
              reason: dispute.reason || 'unknown',
              amount: dispute.amount || 0,
              currency: dispute.currency || 'brl',
              status: dispute.status || 'needs_response',
              customer: typeof (dispute as any).customer === 'string' ? (dispute as any).customer : null,
            }).catch(console.error)
            console.log(`[webhook] alerta de chargeback enviado para admin`)
          } else {
            console.warn(`[webhook] ADMIN_EMAIL nao configurado -- alerta de dispute nao enviado`)
          }
        } catch (err: any) {
          console.error(`[webhook] falha enviando alerta de dispute:`, err?.message)
        }
        break
      }

      // ────────────────────────────────────────────────────────────────────
      // ACCOUNT.UPDATED — conta Connect (Express) da loja mudou de estado
      // ────────────────────────────────────────────────────────────────────
      // Dispara quando o lojista avanca/conclui o onboarding hospedado da
      // Stripe, ou quando a Stripe pede/libera algo. Sem isso, o status so
      // atualizaria quando alguem abrisse /minha-loja/[id]/pagamentos.
      //
      // ATENCAO: este e um evento de CONTA CONECTADA. O endpoint do webhook
      // precisa estar assinando eventos "de contas conectadas" no dashboard,
      // senao ele nunca chega aqui.
      case 'account.updated': {
        const acc = event.data.object as Stripe.Account
        const c = classificarConta(acc)

        const { data: lojas, error: selErr } = await supabase
          .from('lojas')
          .select('id, nome, owner_user_id, stripe_connect_status, natureza')
          .eq('stripe_connect_account_id', acc.id)
          .limit(1)

        if (selErr) {
          console.error(`[webhook] account.updated: erro buscando loja de ${acc.id}:`, selErr.message)
          break
        }
        const loja = lojas?.[0]

        // ★ A CONTA PODE SER DE UMA PESSOA, NAO DE UMA LOJA (24/09/2026,
        // Quadro #389). Antes disso, `sem loja` era o fim da linha: a conta de
        // pessoa fisica ficaria para sempre `pendente` no banco, porque so o
        // GET sincrono sincronizava -- e a pessoa nao tem motivo para voltar na
        // tela depois de terminar o onboarding. O botao "Comprar" nunca
        // acenderia sozinho.
        if (!loja) {
          const { data: pessoas } = await supabase
            .from('users')
            .select('id, name, email, stripe_connect_status')
            .eq('stripe_connect_account_id', acc.id)
            .limit(1)
          const pessoa = pessoas?.[0]
          if (!pessoa) {
            // Conta conectada que nao e da Bynx (ou foi removida). Nao e erro.
            console.warn(`[webhook] account.updated: nenhuma loja nem pessoa com account ${acc.id}`)
            break
          }

          const eraAtivoP = pessoa.stripe_connect_status === 'ativo'
          const virouAtivoP = c.status === 'ativo' && !eraAtivoP
          const virouRestritoP = c.status === 'restrito' && pessoa.stripe_connect_status !== 'restrito'

          const patchPessoa: Record<string, any> = {
            stripe_connect_status: c.status,
            connect_charges_enabled: c.charges,
            connect_payouts_enabled: c.payouts,
            connect_requirements: c.requirements,
            updated_at: new Date().toISOString(),
          }
          if (virouAtivoP) patchPessoa.connect_onboarded_em = new Date().toISOString()

          const { error: upPessoa } = await supabase.from('users').update(patchPessoa).eq('id', pessoa.id)
          if (upPessoa) {
            console.error(`[webhook] account.updated: falha ao atualizar pessoa ${pessoa.id}:`, upPessoa.message)
            break
          }
          console.log(`[webhook] account.updated: pessoa ${pessoa.id} -> ${c.status} (charges ${c.charges} payouts ${c.payouts} pendencias ${c.pendencias.length})`)

          // Mesma regra da loja: avisa SO na transicao, e NUNCA em `em_analise`.
          if (virouAtivoP || virouRestritoP) {
            const avisoP = virouAtivoP
              ? {
                  title: 'Recebimentos ativos!',
                  message: 'Seus anúncios já podem ser comprados direto na Bynx. O dinheiro cai na conta que você cadastrou.',
                }
              : {
                  title: 'Falta pouco para vender na Bynx',
                  message: `A Stripe precisa de mais ${contarPendencias(c.pendencias)} informação(ões) para liberar os seus recebimentos.`,
                }
            try {
              await supabase.from('notifications').insert({
                user_id: pessoa.id,
                type: 'aviso',
                title: avisoP.title,
                message: avisoP.message,
                data: { link: '/recebimentos' },
              })
            } catch (err: any) {
              console.error('[webhook] account.updated: falha no sino da pessoa:', err?.message)
            }
            try {
              if (pessoa.email) {
                if (virouAtivoP) {
                  await sendConnectAtivoEmail({ to: pessoa.email, nomeUser: pessoa.name || '' })
                } else {
                  await sendConnectPendenciaEmail({
                    to: pessoa.email,
                    nomeUser: pessoa.name || '',
                    qtdPendencias: contarPendencias(c.pendencias),
                  })
                }
              }
            } catch (err: any) {
              console.error('[webhook] account.updated: falha no email da pessoa:', err?.message)
            }
          }
          break
        }

        const eraAtivo = loja.stripe_connect_status === 'ativo'
        const virouAtivo = c.status === 'ativo' && !eraAtivo

        const patchLoja: Record<string, any> = {
          stripe_connect_status: c.status,
          connect_charges_enabled: c.charges,
          connect_payouts_enabled: c.payouts,
          connect_requirements: c.requirements,
          updated_at: new Date().toISOString(),
        }
        if (virouAtivo) patchLoja.connect_onboarded_em = new Date().toISOString()

        const { error: upErr } = await supabase.from('lojas').update(patchLoja).eq('id', loja.id)
        if (upErr) {
          console.error(`[webhook] account.updated: falha ao atualizar loja ${loja.id}:`, upErr.message)
          break
        }

        console.log(`[webhook] account.updated: loja ${loja.nome} (${loja.id}) -> ${c.status} (charges ${c.charges} payouts ${c.payouts} pendencias ${c.pendencias.length})`)

        // ── Avisos ao dono: sino + email ──────────────────────────────────
        // Dois momentos que valem interromper o lojista:
        //   1) virou ATIVO      -> "pode vender" (comemora)
        //   2) virou RESTRITO   -> "a Stripe precisa de mais X" (acao dele)
        // NUNCA avisar em `em_analise`: nao ha nada a fazer, o email so geraria
        // ansiedade e um clique que nao resolve. E so avisamos na TRANSICAO,
        // pra nao spammar (a Stripe manda varios account.updated seguidos —
        // vimos 6 num onboarding so).
        const virouRestrito = c.status === 'restrito' && loja.stripe_connect_status !== 'restrito'

        if ((virouAtivo || virouRestrito) && loja.owner_user_id) {
          // Pagina de colecionador nao e loja: o sino e o e-mail trocam o
          // vocabulario (ver `voc()` em lib/email). Sem isto, o primeiro aviso
          // de quem acabou de ativar diria "a loja joao guilherme kindel".
          const ehCol = ehColecionador((loja as { natureza?: string | null }).natureza)
          const oQue = ehCol ? 'A página' : 'A loja'
          const daQual = ehCol ? 'da página' : 'da loja'
          const sino = virouAtivo
            ? {
                title: 'Recebimentos ativos!',
                message: `${oQue} ${loja.nome} está pronta para vender na Bynx. O dinheiro das suas vendas cai direto na sua conta.`,
              }
            : {
                title: 'Falta pouco para vender na Bynx',
                message: `A Stripe precisa de mais ${contarPendencias(c.pendencias)} informação(ões) para liberar os recebimentos ${daQual} ${loja.nome}.`,
              }

          try {
            await supabase.from('notifications').insert({
              user_id: loja.owner_user_id,
              type: 'aviso',
              title: sino.title,
              message: sino.message,
              data: { link: `/minha-loja/${loja.id}/pagamentos` },
            })
          } catch (err: any) {
            console.error(`[webhook] account.updated: falha no sino:`, err?.message)
          }

          // Email (o sino so e visto se o lojista entrar; o email traz ele de volta)
          try {
            const { data: dono } = await supabase
              .from('users')
              .select('email, name')
              .eq('id', loja.owner_user_id)
              .single()

            if (dono?.email) {
              if (virouAtivo) {
                await sendConnectAtivoEmail({
                  to: dono.email,
                  nomeUser: dono.name || '',
                  nomeLoja: loja.nome,
                  lojaId: loja.id,
                  colecionador: ehCol,
                })
              } else {
                await sendConnectPendenciaEmail({
                  to: dono.email,
                  nomeUser: dono.name || '',
                  nomeLoja: loja.nome,
                  lojaId: loja.id,
                  qtdPendencias: contarPendencias(c.pendencias),
                  colecionador: ehCol,
                })
              }
              console.log(`[webhook] account.updated: email de ${virouAtivo ? 'ativo' : 'pendencia'} enviado pra loja ${loja.nome}`)
            }
          } catch (err: any) {
            console.error(`[webhook] account.updated: falha no email:`, err?.message)
          }
        }
        break
      }
    }
  } catch (err: any) {
    processError = err.message || 'unknown'
    console.error(`[webhook] CRITICAL UNHANDLED: ${event.type}:`, err.message, err.stack)
  } finally {
    // Marca evento como processado (ok ou error). Erro do leilao numa venda
    // paga tambem fecha como 'error' (rastro), sem mudar a resposta.
    const erroFinal = processError || erroLeilao
    await marcarEventoComoFinalizado(
      supabase,
      event.id,
      erroFinal ? 'error' : 'ok',
      erroFinal || undefined
    ).catch(console.error)
  }

  return NextResponse.json({ received: true })
}
