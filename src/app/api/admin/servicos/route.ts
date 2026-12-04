// GET /api/admin/servicos -- fila do servico de bancada para o painel.
// Ultimas 200 solicitacoes, com cliente, quantidade de cartas, valor declarado
// e se as fotos ja chegaram (pedido sem fotos completas ainda nao e orcavel).

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/admin-auth'
import { sbAdmin } from '@/lib/servicosServer'
import { previsaoEnvio, inicioDoPrazo, STATUS_COM_PREVISAO } from '@/lib/servicos'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const unauth = await requireAdmin(req)
  if (unauth) return unauth
  try {
    const sb = sbAdmin()
    // ?bancada=1: cartas na bancada, para o medidor avulso abrir pelo pedido.
    if (req.nextUrl.searchParams.get('bancada') === '1') {
      const { data: abertos, error: e1 } = await sb.from('servico_solicitacoes')
        .select('id, numero').in('status', ['recebida', 'proposta', 'em_bancada', 'descansando', 'pronta'])
        .order('numero', { ascending: true })
      if (e1) throw new Error(e1.message)
      const ped = new Map((abertos || []).map(a => [a.id, a.numero]))
      const { data: its, error: e2 } = ped.size
        ? await sb.from('servico_itens').select('id, nome, solicitacao_id, aceito').in('solicitacao_id', [...ped.keys()])
        : { data: [] as { id: string; nome: string; solicitacao_id: string; aceito: boolean | null }[], error: null }
      if (e2) throw new Error(e2.message)
      const cartas = (its || []).filter(i => i.aceito !== false)
        .map(i => ({ pedido_id: i.solicitacao_id, numero: ped.get(i.solicitacao_id) as number, item_id: i.id, nome: i.nome }))
        .sort((a, b) => a.numero - b.numero)
      return NextResponse.json({ cartas })
    }
    const { data: sols, error } = await sb
      .from('servico_solicitacoes')
      .select('id, numero, user_id, servico, prazo, status, valor_declarado_cents, total_cents, created_at, updated_at, proposta_aceita_em')
      .order('updated_at', { ascending: false })
      .limit(200)
    if (error) throw new Error(error.message)

    const ids = (sols || []).map(s => s.id)
    const userIds = [...new Set((sols || []).map(s => s.user_id))]
    const [{ data: itens }, { data: users }, { data: completas }] = await Promise.all([
      ids.length ? sb.from('servico_itens').select('solicitacao_id').in('solicitacao_id', ids) : Promise.resolve({ data: [] as { solicitacao_id: string }[] }),
      userIds.length ? sb.from('users').select('id, name, email').in('id', userIds) : Promise.resolve({ data: [] as { id: string; name: string; email: string }[] }),
      ids.length ? sb.from('servico_eventos').select('solicitacao_id').eq('status', 'fotos_completas').in('solicitacao_id', ids) : Promise.resolve({ data: [] as { solicitacao_id: string }[] }),
    ])
    // Desde quando o pedido esta no status atual: ultimo evento com esse status.
    const { data: evs } = ids.length
      ? await sb.from('servico_eventos').select('solicitacao_id, status, created_at').in('solicitacao_id', ids).order('created_at', { ascending: true })
      : { data: [] as { solicitacao_id: string; status: string; created_at: string }[] }
    const desde = new Map<string, string>()
    const statusPor = new Map((sols || []).map(s => [s.id, s.status]))
    for (const e of evs || []) if (statusPor.get(e.solicitacao_id) === e.status) desde.set(e.solicitacao_id, e.created_at)

    // Previsao de envio: pagamento do servico (ou chegada no pre-grading) + descansos.
    const { data: pags } = ids.length
      ? await sb.from('servico_pagamentos').select('solicitacao_id, etapa, pago_em').in('solicitacao_id', ids)
      : { data: [] as { solicitacao_id: string; etapa: string; pago_em: string | null }[] }
    const previsao = new Map<string, string>()
    for (const s of sols || []) {
      if (!STATUS_COM_PREVISAO.includes(s.status)) continue
      const meus = (evs || []).filter(e => e.solicitacao_id === s.id)
      const p = previsaoEnvio(inicioDoPrazo(s.servico, (pags || []).filter(x => x.solicitacao_id === s.id), meus), meus.filter(e => e.status === 'descansando').length)
      if (p) previsao.set(s.id, p.toISOString())
    }

    const nCartas = new Map<string, number>()
    for (const i of itens || []) nCartas.set(i.solicitacao_id, (nCartas.get(i.solicitacao_id) || 0) + 1)
    const userMap = new Map((users || []).map(u => [u.id, u]))
    const comFotos = new Set((completas || []).map(e => e.solicitacao_id))

    return NextResponse.json({
      solicitacoes: (sols || []).map(s => ({
        ...s,
        cartas: nCartas.get(s.id) || 0,
        fotos_completas: comFotos.has(s.id),
        desde_status: desde.get(s.id) || s.updated_at,
        previsao_envio: previsao.get(s.id) || null,
        user_name: userMap.get(s.user_id)?.name || null,
        user_email: userMap.get(s.user_id)?.email || null,
      })),
    })
  } catch (e) {
    console.error('[admin/servicos GET]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Erro ao carregar' }, { status: 500 })
  }
}
