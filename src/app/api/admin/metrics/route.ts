import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { lerTudo } from '@/lib/lerTudo'
import { VISOES, comFuso, situacaoPlano, type UsuarioLista, type Visao } from '@/lib/adminUsuarios'

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )
}

// Auth: o middleware já garante que só admins chegam aqui

export async function GET(req: NextRequest) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const sb = supabaseAdmin()
    const now = new Date()
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()

    // ─── Tickets ─────────────────────────────────────────────────────────────

    const [openTk, ipTk, resTk, last7Tk] = await Promise.all([
      sb.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
      sb.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'in_progress'),
      sb.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'resolved'),
      sb.from('tickets').select('id', { count: 'exact', head: true }).gte('created_at', weekAgo),
    ])

    // ─── Usuários ────────────────────────────────────────────────────────────

    // Mesma regra da lista de usuarios (VISOES): o numero do cartao e o que o clique abre. Contar por
    // is_pro somava Pro vencido. Falha fica null (o cartao mostra um traco), nunca zero.
    let users: Record<'total' | 'new7d' | 'pro' | 'trial', number | null> = { total: null, new7d: null, pro: null, trial: null }
    try {
      const linhas = await lerTudo<{ is_pro: boolean | null; plano: string | null; pro_expira_em: string | null; trial_expires_at: string | null; created_at: string }>(
        (de, ate) => sb.from('users').select('is_pro, plano, pro_expira_em, trial_expires_at, created_at').order('id').range(de, ate))
      const lista = linhas.map(u => ({ ...situacaoPlano(u), created_at: comFuso(u.created_at) }) as UsuarioLista)
      const quantos = (v: Visao) => lista.filter(u => VISOES[v].vale(u, now.getTime())).length
      users = { total: quantos('todos'), new7d: quantos('novos'), pro: quantos('pro'), trial: quantos('trial') }
    } catch (e: any) {
      console.error('[admin/metrics] users counts failed:', e?.message)
    }

    // ─── Cartas ──────────────────────────────────────────────────────────────

    let totalCards = 0
    try {
      const { count } = await sb.from('user_cards').select('id', { count: 'exact', head: true })
      totalCards = count || 0
    } catch (e: any) {
      console.error('[admin/metrics] cards count failed:', e?.message)
    }

    // ─── Catálogo: valor total + tops (S40) ────────────────────────────────
    let catalogValue = 0
    let registeredValue = 0
    let topCards: any[] = []
    let topCollectors: any[] = []
    try {
      const [cv, rv, tc, tcoll] = await Promise.all([
        sb.rpc('admin_catalog_total_value'),
        sb.rpc('admin_registered_cards_value'),
        sb.rpc('admin_top_owned_cards', { lim: 10 }),
        sb.rpc('admin_top_collectors', { lim: 10 }),
      ])
      catalogValue    = Number(cv.data) || 0
      registeredValue = Number(rv.data) || 0
      topCards        = Array.isArray(tc.data) ? tc.data : []
      topCollectors   = Array.isArray(tcoll.data) ? tcoll.data : []
    } catch (e: any) {
      console.error('[admin/metrics] catalog aggregates failed:', e?.message)
    }

    return NextResponse.json({
      tickets: {
        open:        openTk.count  || 0,
        in_progress: ipTk.count    || 0,
        resolved:    resTk.count   || 0,
        last7:       last7Tk.count || 0,
      },
      users,
      cards: { total: totalCards, catalogValue, registeredValue },
      topCards,
      topCollectors,
    })
  } catch (err: any) {
    console.error('[admin/metrics]', err?.message)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
