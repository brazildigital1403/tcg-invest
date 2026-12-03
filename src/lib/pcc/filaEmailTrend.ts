// Esvazia a fila de e-mails do calendario da trend. SOMENTE servidor (chave de servico).
// Usada pela rota que a tela chama depois de uma acao e pelo cron do lembrete do dia.

import type { SupabaseClient } from '@supabase/supabase-js'
import { enviarLoteEmails } from '../email'
import { FROM_CLUB } from '../emailAmigoSecreto'
import { renderEmailTrend, type DadosEmailTrend } from './emailTrend'

/** Devolve quantos e-mails sairam, ou nulo quando nao deu para ler a fila. */
export async function esvaziarFilaEmailsTrend(sb: SupabaseClient, origem: string): Promise<number | null> {
  const { data, error } = await sb.rpc('club_trend_emails_pegar', { p_limite: 50 })
  if (error) {
    console.error(`[${origem}] fila:`, error.message)
    return null
  }
  const fila = (data as DadosEmailTrend[]) || []
  if (fila.length === 0) return 0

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
  if (prontos.length === 0) return 0

  const res = await enviarLoteEmails(prontos.map(e => ({ to: e.to, subject: e.subject, html: e.html, chave: `trend-email-${e.id}` })), { from: FROM_CLUB })
  const ok = prontos.filter((_, i) => res[i]?.ok).map(e => e.id)
  if (ok.length) await sb.from('club_trend_emails').update({ enviado_em: agora, erro: null }).in('id', ok)
  // Quem falhou fica na fila: volta a ser pego depois de 5 minutos, ate 3 tentativas.
  for (let i = 0; i < prontos.length; i++) {
    if (!res[i]?.ok) await sb.from('club_trend_emails').update({ erro: (res[i]?.erro || 'falha').slice(0, 200) }).eq('id', prontos[i].id)
  }
  if (ok.length < prontos.length) console.error(`[${origem}] ${prontos.length - ok.length} e-mail(s) nao saiu(iram)`)
  return ok.length
}
