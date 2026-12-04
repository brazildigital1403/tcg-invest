// POST /api/servicos/[id]/ja-paguei -- o cliente avisa que fez o Pix da etapa
// devida. Nao muda status nem marca pago: so registra na linha do tempo e
// avisa o admin no sino, para a confirmacao nao depender do Du lembrar de
// olhar o banco (04/12/2026). Um aviso por etapa a cada 30 minutos.

import { NextRequest, NextResponse } from 'next/server'
import { numeroServico } from '@/lib/servicos'
import { sbAdmin, carregarAutorizado, erro, registrarEvento, avisarAdminNoSino, pagamentosDoPedido, etapaCobravel } from '@/lib/servicosServer'

export const dynamic = 'force-dynamic'

const ROTULO: Record<string, string> = { sinal: 'do sinal', servico: 'do serviço', integral: 'do orçamento' }
const NOTA_JA_PAGUEI = 'Cliente avisou que fez o Pix'

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const auth = await carregarAutorizado(req, id)
    if (!auth.ok) return auth.resposta

    const sb = sbAdmin()
    const [{ data: sols }, { data: eventos }] = await Promise.all([
      sb.from('servico_solicitacoes').select('status, proposta_aceita_em').eq('id', id).limit(1),
      sb.from('servico_eventos').select('status, nota, created_at').eq('solicitacao_id', id).order('created_at', { ascending: false }).limit(50),
    ])
    const sol = sols?.[0]
    if (!sol) return erro(404, 'Solicitação não encontrada')
    const cobrancaEnviada = (eventos || []).some(e => e.status === 'cobranca_servico')
    const { devida } = etapaCobravel(sol.status, !!sol.proposta_aceita_em, await pagamentosDoPedido(id), cobrancaEnviada)
    if (!devida) return erro(409, 'Não há pagamento em aberto neste pedido. Atualize a página.')

    const nota = `${NOTA_JA_PAGUEI} ${ROTULO[devida.etapa] || ''}`.trim()
    const recente = (eventos || []).some(e => e.nota === nota && Date.now() - new Date(e.created_at).getTime() < 30 * 60e3)
    if (!recente) {
      await registrarEvento(id, sol.status, nota)
      await avisarAdminNoSino(id, 'Pix informado pelo cliente', `${numeroServico(auth.sol.numero)}: o cliente diz que pagou ${ROTULO[devida.etapa] || ''}. Confira no banco e confirme.`)
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[servicos/ja-paguei]', e instanceof Error ? e.message : e)
    return erro(500, 'Erro interno')
  }
}
