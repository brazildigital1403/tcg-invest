import { SupabaseClient } from '@supabase/supabase-js'
import { lerTudo, lerTudoPorIds } from '@/lib/lerTudo'

export type TicketEsperando = { ticket_id: string; user_id: string | null; assunto: string | null; desde: string }

// Tickets em aberto/andamento cuja ULTIMA mensagem foi do usuario (nao do admin) -- "precisa de resposta" de
// verdade, diferente de "criado nos ultimos 7 dias" (um ticket de 47 dias parado sumia desse contador so por
// ser velho). Uma regra so para o badge do menu, o painel, a lista de usuarios e a ficha.
// `desde` e a mensagem mais antiga do usuario que ainda nao teve resposta.
export async function ticketsEsperando(sb: SupabaseClient, userId?: string): Promise<TicketEsperando[]> {
  const abertos = await lerTudo<{ id: string; user_id: string | null; subject: string | null }>((de, ate) => {
    const q = sb.from('tickets').select('id, user_id, subject').in('status', ['open', 'in_progress'])
    return (userId ? q.eq('user_id', userId) : q).order('id').range(de, ate)
  })
  if (!abertos.length) return []
  const msgs = await lerTudoPorIds<{ ticket_id: string; sender_type: string; created_at: string }>(abertos.map(t => t.id), (lote, de, ate) =>
    sb.from('ticket_messages').select('ticket_id, sender_type, created_at').in('ticket_id', lote).order('created_at', { ascending: false }).order('id').range(de, ate))
  // msgs vem da mais nova para a mais antiga dentro de cada lote: anda enquanto for do usuario.
  const desde = new Map<string, string>()
  const respondido = new Set<string>()
  for (const m of msgs) {
    if (respondido.has(m.ticket_id)) continue
    if (m.sender_type === 'user') desde.set(m.ticket_id, m.created_at)
    else respondido.add(m.ticket_id)
  }
  return abertos.filter(t => desde.has(t.id)).map(t => ({ ticket_id: t.id, user_id: t.user_id, assunto: t.subject, desde: desde.get(t.id) as string }))
}

export async function ticketsPrecisandoResposta(sb: SupabaseClient): Promise<number> {
  // Usado no badge do menu: falha aqui nao pode derrubar o painel inteiro.
  try {
    return (await ticketsEsperando(sb)).length
  } catch (err) {
    console.error('[adminTickets]', err instanceof Error ? err.message : err)
    return 0
  }
}
