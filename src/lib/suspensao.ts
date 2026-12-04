/**
 * src/lib/suspensao.ts
 *
 * O que o servidor precisa saber sobre conta suspensa. Regra: conta suspensa nao entra, nao aparece e nao
 * negocia. Erro de leitura vira throw: na duvida a compra nao segue.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export const CONTATO_SUSPENSAO = 'suporte@bynx.gg'

/** Para quem esta suspenso e tenta pagar. */
export const MSG_COMPRADOR_SUSPENSO = `Sua conta está suspensa. Para contestar, escreva para ${CONTATO_SUSPENSAO}.`

/** Para quem tenta comprar de uma conta suspensa. Nao revela o motivo a terceiros. */
export const MSG_VENDEDOR_INDISPONIVEL = 'Esse vendedor não está disponível para venda no momento.'

/** O Auth recusou o login porque a conta esta banida. */
export function contaBloqueada(erro: { code?: string; message?: string }): boolean {
  return erro.code === 'user_banned' || /is banned/i.test(erro.message || '')
}

export async function estaSuspenso(db: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await db.from('users').select('suspended_at').eq('id', userId).limit(1)
  if (error) throw new Error(`conferir suspensao: ${error.message}`)
  return !!data?.[0]?.suspended_at
}
