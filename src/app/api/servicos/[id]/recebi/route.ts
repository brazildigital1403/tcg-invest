// POST /api/servicos/[id]/recebi -- o cliente confirma que a carta chegou.
// Fecha o pedido (enviada -> entregue) e libera o relatorio, o mesmo caminho
// que o admin faz pelo rastreio. So a partir de enviada.

import { NextRequest, NextResponse } from 'next/server'
import { numeroServico } from '@/lib/servicos'
import { sbAdmin, carregarAutorizado, erro, registrarEvento, avisarAdminNoSino } from '@/lib/servicosServer'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const auth = await carregarAutorizado(req, id)
    if (!auth.ok) return auth.resposta
    if (auth.sol.status !== 'enviada') return erro(409, 'Este pedido ainda não foi enviado de volta')

    const { data, error } = await sbAdmin().from('servico_solicitacoes')
      .update({ status: 'entregue' }).eq('id', id).eq('status', 'enviada').select('id')
    if (error) throw new Error(error.message)
    if (!data?.length) return erro(409, 'Este pedido mudou de estado. Atualize a página.')

    await registrarEvento(id, 'entregue', 'Recebimento confirmado pelo cliente')
    await avisarAdminNoSino(id, 'Carta entregue', `${numeroServico(auth.sol.numero)}: o cliente confirmou que recebeu.`)
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[servicos/recebi]', e instanceof Error ? e.message : e)
    return erro(500, 'Erro interno')
  }
}
