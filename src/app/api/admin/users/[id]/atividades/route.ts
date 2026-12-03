import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { FUSO, comFuso } from '@/lib/adminUsuarios'
import { PEDIDO_STATUS, type Evento } from '@/lib/adminFicha'

/**
 * src/app/api/admin/users/[id]/atividades/route.ts
 *
 * Historico da ficha do usuario no admin.
 *
 * Não existe log de eventos na Bynx hoje (PostHog é gateado por consentimento
 * LGPD, e cobre só quem aceitou cookie). Este endpoint junta o que já tem
 * timestamp confiável em tabela própria: cartas, pastas, anúncios, pedidos,
 * tickets e respostas, e-mails enviados, indicações e watchlist. Scan não
 * entra (não é logado individualmente) e ação do admin também não (não há
 * tabela de trilha).
 *
 * Cartas e anúncios vêm somados por dia. Cada fonte tem um teto; quando uma
 * estoura, o histórico para na data em que ainda está completo (`desde`).
 */

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )
}

type Linhas = PromiseLike<{ data: any[] | null; error: { message: string } | null }>

const diaNoFuso = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: FUSO })
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const semEmoji = (s: string) => s.replace(/[\p{Extended_Pictographic}️‍]/gu, '').replace(/\s{2,}/g, ' ').trim()

function nomes(lista: string[]): string {
  const unicos = [...new Set(lista.filter(Boolean))]
  if (unicos.length <= 3) return unicos.join(', ')
  return `${unicos.slice(0, 3).join(', ')} e mais ${unicos.length - 3}`
}

/** Junta linhas do mesmo dia (horario de Brasilia). As linhas chegam da mais nova para a mais antiga. */
function porDia(linhas: any[]): { quando: string; itens: any[] }[] {
  const dias = new Map<string, { quando: string; itens: any[] }>()
  for (const l of linhas) {
    const quando = comFuso(l.created_at)
    if (!quando) continue
    const chave = diaNoFuso(quando)
    const grupo = dias.get(chave)
    if (grupo) grupo.itens.push(l)
    else dias.set(chave, { quando, itens: [l] })
  }
  return [...dias.values()]
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const { id } = await ctx.params
    const sb = supabaseAdmin()

    const { data: dono, error: donoErr } = await sb.from('users').select('email').eq('id', id).limit(1)
    if (donoErr) throw new Error(donoErr.message)
    if (!dono?.[0]) return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 })

    // Onde o historico deixa de estar completo: a mais recente entre as pontas das fontes que bateram no teto.
    let desde: string | null = null
    async function fonte(consulta: Linhas, teto: number, campo = 'created_at'): Promise<{ linhas: any[]; cortada: boolean }> {
      const { data, error } = await consulta
      if (error) throw new Error(error.message)
      const linhas = data || []
      const cortada = linhas.length >= teto
      if (cortada) {
        const ponta = comFuso(linhas[linhas.length - 1][campo])
        if (ponta && (!desde || new Date(ponta) > new Date(desde))) desde = ponta
      }
      return { linhas, cortada }
    }

    const colunasEmail = 'id, template, status, enviado_em, entregue_em, aberto_em, clicado_em, bounce_em, reclamacao_em, meta'
    const [cartas, pastas, anuncios, compras, vendas, tickets, emailsId, emailsEndereco, indicacoes, watch] = await Promise.all([
      fonte(sb.from('user_cards').select('card_name, quantity, created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(600), 600),
      fonte(sb.from('pastas').select('nome, created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(40), 40),
      fonte(sb.from('marketplace').select('card_name, price, created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(120), 120),
      fonte(sb.from('pedidos').select('item_nome, total_comprador_cents, status, created_at').eq('comprador_user_id', id).order('created_at', { ascending: false }).limit(60), 60),
      fonte(sb.from('pedidos').select('item_nome, valor_item_cents, status, created_at').eq('vendedor_user_id', id).order('created_at', { ascending: false }).limit(60), 60),
      fonte(sb.from('tickets').select('id, subject, created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(60), 60),
      fonte(sb.from('email_envios').select(colunasEmail).eq('user_id', id).order('enviado_em', { ascending: false }).limit(60), 60, 'enviado_em'),
      // Alguns envios transacionais sao registrados so pelo endereco, sem user_id.
      fonte(sb.from('email_envios').select(colunasEmail).is('user_id', null).eq('email', dono[0].email).order('enviado_em', { ascending: false }).limit(60), 60, 'enviado_em'),
      fonte(sb.from('referrals').select('status, cadastrou_at').eq('referrer_user_id', id).not('cadastrou_at', 'is', null).order('cadastrou_at', { ascending: false }).limit(40), 40, 'cadastrou_at'),
      fonte(sb.from('watchlist').select('card_id, created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(40), 40),
    ])

    const eventos: Evento[] = []
    const por = (e: Omit<Evento, 'quando'> & { quando: string | null }) => { if (e.quando) eventos.push(e as Evento) }

    porDia(cartas.linhas).forEach((d, i, todos) => {
      const n = d.itens.reduce((s, c) => s + (Number(c.quantity) || 1), 0)
      const parcial = cartas.cortada && i === todos.length - 1
      por({ tipo: 'carta', grupo: 'colecao', aba: 'colecao', quando: d.quando, titulo: `Adicionou ${parcial ? 'pelo menos ' : ''}${n} ${n === 1 ? 'carta' : 'cartas'} à coleção`, detalhe: nomes(d.itens.map(c => c.card_name)) })
    })
    for (const p of pastas.linhas) por({ tipo: 'pasta', grupo: 'colecao', aba: 'colecao', quando: comFuso(p.created_at), titulo: 'Criou uma pasta', detalhe: p.nome || undefined })
    for (const d of porDia(anuncios.linhas)) {
      const n = d.itens.length
      por({
        tipo: 'anuncio', grupo: 'dinheiro', aba: 'negocios', quando: d.quando,
        titulo: `Anunciou ${n} ${n === 1 ? 'item' : 'itens'}`,
        detalhe: n === 1 ? `${d.itens[0].card_name} · ${reais(Number(d.itens[0].price) || 0)}` : nomes(d.itens.map(a => a.card_name)),
      })
    }
    const pedido = (p: any, cents: number) => `${p.item_nome || 'Item'} · ${reais((Number(cents) || 0) / 100)} · ${PEDIDO_STATUS[p.status] || p.status}`
    for (const c of compras.linhas) por({ tipo: 'compra', grupo: 'dinheiro', aba: 'negocios', quando: comFuso(c.created_at), titulo: 'Pedido como comprador', detalhe: pedido(c, c.total_comprador_cents) })
    for (const v of vendas.linhas) por({ tipo: 'venda', grupo: 'dinheiro', aba: 'negocios', quando: comFuso(v.created_at), titulo: 'Pedido como vendedor', detalhe: pedido(v, v.valor_item_cents) })

    const assuntos = new Map<string, { assunto: string; criado: number }>()
    for (const t of tickets.linhas) {
      const assunto = t.subject || 'sem assunto'
      assuntos.set(t.id, { assunto, criado: new Date(t.created_at).getTime() })
      por({ tipo: 'ticket', grupo: 'suporte', href: `/admin/tickets/${t.id}`, quando: comFuso(t.created_at), titulo: 'Conversa de suporte aberta', detalhe: assunto })
    }
    if (assuntos.size) {
      const msgs = await fonte(sb.from('ticket_messages').select('ticket_id, sender_type, created_at').in('ticket_id', [...assuntos.keys()]).order('created_at', { ascending: false }).limit(120), 120)
      for (const m of msgs.linhas) {
        const t = assuntos.get(m.ticket_id)
        // A primeira mensagem nasce junto com o ticket e ja esta no evento de abertura.
        if (!t || Math.abs(new Date(m.created_at).getTime() - t.criado) < 60_000) continue
        por({ tipo: 'mensagem', grupo: 'suporte', href: `/admin/tickets/${m.ticket_id}`, quando: comFuso(m.created_at), titulo: m.sender_type === 'user' ? 'Escreveu no suporte' : 'Resposta da Bynx no suporte', detalhe: t.assunto })
      }
    }

    for (const m of [...emailsId.linhas, ...emailsEndereco.linhas]) {
      const estado = m.reclamacao_em ? 'marcado como spam' : m.bounce_em ? 'voltou' : m.clicado_em ? 'clicado' : m.aberto_em ? 'aberto'
        : m.entregue_em ? 'entregue' : m.status === 'falhou' ? 'falhou' : m.status === 'pulado' ? 'não enviado' : 'enviado'
      por({ tipo: 'email', grupo: 'email', quando: comFuso(m.enviado_em), titulo: `E-mail ${estado}`, detalhe: semEmoji(String(m.meta?.assunto || '')) || m.template })
    }
    for (const r of indicacoes.linhas) por({ tipo: 'indicacao', grupo: 'outros', quando: comFuso(r.cadastrou_at), titulo: 'Indicação virou cadastro', detalhe: r.status || undefined })

    if (watch.linhas.length) {
      const ids = [...new Set(watch.linhas.map(w => w.card_id).filter(Boolean))]
      const { data: cards, error } = await sb.from('pokemon_cards').select('id, name').in('id', ids)
      if (error) throw new Error(error.message)
      const mapa = new Map((cards || []).map(c => [c.id, c.name]))
      for (const w of watch.linhas) por({ tipo: 'watchlist', grupo: 'colecao', quando: comFuso(w.created_at), titulo: 'Começou a acompanhar preço', detalhe: mapa.get(w.card_id) || w.card_id })
    }

    const corte = desde ? new Date(desde).getTime() : 0
    const completos = eventos
      .filter(e => new Date(e.quando).getTime() >= corte)
      .sort((a, b) => new Date(b.quando).getTime() - new Date(a.quando).getTime())

    return NextResponse.json({ eventos: completos, desde })
  } catch (err: any) {
    console.error('[admin/users/[id]/atividades GET]', err?.message)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
