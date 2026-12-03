// src/app/api/pcc/trend/emails/route.ts
//
// Esvazia a fila de e-mails do calendario da trend (03/12/2026). Cada aviso do sino do
// calendario entra na fila por gatilho; a tela chama esta rota logo depois da acao que gerou
// o aviso (publicar, avisar que nao consegue, resolver a ausencia). Qualquer pessoa logada
// pode chamar: a rota nao recebe dado nenhum, so manda o que ja esta na fila.

import { NextRequest, NextResponse } from 'next/server'
import { getServiceSupabase } from '@/lib/supabaseServer'
import { esvaziarFilaEmailsTrend } from '@/lib/pcc/filaEmailTrend'

export async function POST(req: NextRequest) {
  const sb = getServiceSupabase()
  if (!sb) return NextResponse.json({ error: 'indisponivel' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return NextResponse.json({ error: 'nao_logado' }, { status: 401 })
  const { data: { user } } = await sb.auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'nao_logado' }, { status: 401 })

  const enviados = await esvaziarFilaEmailsTrend(sb, 'pcc/trend/emails')
  if (enviados === null) return NextResponse.json({ error: 'fila' }, { status: 500 })
  return NextResponse.json({ ok: true, enviados })
}
