/**
 * src/lib/adminSuspensao.ts
 *
 * Suspender e reativar: login (Auth) e cadastro mudam juntos. O Auth vai primeiro: se ele falhar, nada muda.
 * Se o Auth mudar e o cadastro nao gravar, o Auth e devolvido ao que era.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

/** Uns 100 anos: o Auth nao tem banimento sem prazo. */
const BANIDO = '876000h'
const LIVRE = 'none'

export type ResultadoSuspensao =
  | { ok: true; user: Record<string, unknown>; patch: { suspended_at: string | null; suspended_reason: string | null } }
  | { ok: false; status: number; erro: string }

export async function mudarSuspensao(sb: SupabaseClient, id: string, suspender: boolean, motivo?: string | null): Promise<ResultadoSuspensao> {
  const { error: authErr } = await sb.auth.admin.updateUserById(id, { ban_duration: suspender ? BANIDO : LIVRE })
  if (authErr) {
    console.error('[suspensao] auth', authErr.message)
    return { ok: false, status: 500, erro: suspender ? 'Não deu para bloquear o login. Nada mudou.' : 'Não deu para liberar o login. Nada mudou.' }
  }

  const patch = suspender
    ? { suspended_at: new Date().toISOString(), suspended_reason: motivo || null }
    : { suspended_at: null, suspended_reason: null }

  // So vale na transicao: dois cliques nao viram dois e-mails.
  const base = sb.from('users').update(patch).eq('id', id)
  const { data, error } = await (suspender ? base.is('suspended_at', null) : base.not('suspended_at', 'is', null)).select()

  if (error) {
    console.error('[suspensao] gravar', error.message)
    const { error: voltaErr } = await sb.auth.admin.updateUserById(id, { ban_duration: suspender ? LIVRE : BANIDO })
    if (voltaErr) {
      console.error('[suspensao] devolver o login', id, voltaErr.message)
      return { ok: false, status: 500, erro: `A ficha não gravou e o login ficou ${suspender ? 'bloqueado' : 'liberado'}. Tente de novo.` }
    }
    return { ok: false, status: 500, erro: 'Não foi possível gravar. Nada mudou.' }
  }
  // Zero linhas: outro clique chegou antes e deixou a conta no mesmo estado que este pedia. O login fica.
  if (!data?.length) return { ok: false, status: 409, erro: 'A situação da conta mudou enquanto você olhava. Recarregue a ficha.' }

  return { ok: true, user: data[0], patch }
}
