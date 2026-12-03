// src/app/api/pcc/trend/emails/route.ts
//
// Esvazia a fila de e-mails do calendario da trend (03/12/2026). Cada aviso do sino do
// calendario entra na fila por gatilho; a tela chama esta rota logo depois da acao que gerou
// o aviso (publicar, avisar que nao consegue, resolver a ausencia). Qualquer pessoa logada
// pode chamar: a rota nao recebe dado nenhum, so manda o que ja esta na fila.

import { NextRequest, NextResponse } from 'next/server'
import { getServiceSupabase } from '@/lib/supabaseServer'
import { enviarLoteEmails } from '@/lib/email'
import { FROM_CLUB } from '@/lib/emailAmigoSecreto'
import { renderEmailTrend, type DadosEmailTrend } from '@/lib/pcc/emailTrend'

export async function POST(req: NextRequest) {
  const sb = getServiceSupabase()
  if (!sb) return NextResponse.json({ error: 'indisponivel' }, { status: 503 })
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return NextResponse.json({ error: 'nao_logado' }, { status: 401 })
  const { data: { user } } = await sb.auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'nao_logado' }, { status: 401 })

  const { data, error } = await sb.rpc('club_trend_emails_pegar', { p_limite: 50 })
  if (error) {
    console.error('[pcc/trend/emails] fila:', error.message)
    return NextResponse.json({ error: 'fila' }, { status: 500 })
  }
  const fila = (data as DadosEmailTrend[]) || []
  if (fila.length === 0) return NextResponse.json({ ok: true, enviados: 0 })

  const agora = new Date().toISOString()
  const prontos: { id: string; to: string; subject: string; html: string }[] = []
  const descartar: string[] = []
  for (const d of fila) {
    const r = d.email ? renderEmailTrend(d) : null
    if (r && d.email) prontos.push({ id: d.id, to: d.email, ...r })
    else descartar.push(d.id)
  }
  if (descartar.length) {
    await sb.from('club_trend_emails').update({ descartado_em: agora, erro: 'sem_dados' }).in('id', descartar)
  }
  if (prontos.length === 0) return NextResponse.json({ ok: true, enviados: 0 })

  const res = await enviarLoteEmails(prontos.map(e => ({ to: e.to, subject: e.subject, html: e.html, chave: `trend-email-${e.id}` })), { from: FROM_CLUB })
  const ok = prontos.filter((_, i) => res[i]?.ok).map(e => e.id)
  if (ok.length) await sb.from('club_trend_emails').update({ enviado_em: agora, erro: null }).in('id', ok)
  // Quem falhou fica na fila: volta a ser pego depois de 5 minutos, ate 3 tentativas.
  for (let i = 0; i < prontos.length; i++) {
    if (!res[i]?.ok) await sb.from('club_trend_emails').update({ erro: (res[i]?.erro || 'falha').slice(0, 200) }).eq('id', prontos[i].id)
  }
  if (ok.length < prontos.length) console.error(`[pcc/trend/emails] ${prontos.length - ok.length} e-mail(s) nao saiu(iram)`)
  return NextResponse.json({ ok: true, enviados: ok.length })
}
