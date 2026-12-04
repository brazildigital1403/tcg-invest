// GET /api/cron-trend-lembrete  (Vercel Cron, de hora em hora; ver vercel.json)
//
// Lembrete do dia do calendario da trend (03/12/2026). O banco decide quem recebe e quando
// (club_trend_lembretes: a partir das 8h de Brasilia, vez de hoje ainda marcada e cuja hora nao
// passou; repetir a chamada nao repete o aviso). Depois a rota esvazia a fila de e-mails, o que
// tambem cobre o e-mail que a tela nao conseguiu disparar.
// Auth: Bearer ${CRON_SECRET}, comparado em tempo constante.

import { createHash, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getServiceSupabase } from '@/lib/supabaseServer'
import { esvaziarFilaEmailsTrend } from '@/lib/pcc/filaEmailTrend'

export const dynamic = 'force-dynamic'

function segredoConfere(recebido: string | null, segredo: string): boolean {
  if (!recebido) return false
  const a = createHash('sha256').update(recebido).digest()
  const b = createHash('sha256').update(`Bearer ${segredo}`).digest()
  return timingSafeEqual(a, b)
}

export async function GET(req: NextRequest) {
  const segredo = process.env.CRON_SECRET
  if (!segredo || !segredoConfere(req.headers.get('authorization'), segredo)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const sb = getServiceSupabase()
  if (!sb) return NextResponse.json({ error: 'indisponivel' }, { status: 503 })

  const { data: vezes, error } = await sb.rpc('club_trend_lembretes')
  // Falha no lembrete nao impede de esvaziar a fila.
  if (error) console.error('[cron-trend-lembrete] lembretes:', error.message)

  const enviados = await esvaziarFilaEmailsTrend(sb, 'cron-trend-lembrete')
  // Uma linha por execucao: e o unico rastro de que o cron rodou quando nao ha nada a fazer.
  console.log(`[cron-trend-lembrete] vezes=${vezes ?? 'erro'} emails=${enviados ?? 'erro'}`)
  if (error || enviados === null) return NextResponse.json({ error: 'falha', vezes: vezes ?? null, enviados }, { status: 500 })
  return NextResponse.json({ ok: true, vezes: vezes ?? 0, enviados })
}
