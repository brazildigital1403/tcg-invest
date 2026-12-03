import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { lerTudoPorIds } from '@/lib/lerTudo'
import { ticketsEsperando } from '@/lib/adminTickets'
import { comFuso, maisRecente, situacaoPlano } from '@/lib/adminUsuarios'

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )
}

// Linha da lista: as colunas de users mais a linha de club_membros (Poke Creators Club) quando o join vem.
type MembroClube = { origem: string; created_at: string }
type LinhaUsuario = {
  id: string; email: string; name: string | null; username: string | null; city: string | null; whatsapp: string | null
  is_pro: boolean; plano: string | null; trial_expires_at: string | null; pro_expira_em: string | null
  scan_creditos: number | null; suspended_at: string | null; created_at: string; last_seen_at: string | null
  marketing_aceito: boolean | null; stripe_subscription_id: string | null
  club_membros?: MembroClube | MembroClube[] | null
}

// GET /api/admin/users?q=&page=1&perPage=50&filter=pro|trial|free|suspended|creator&leve=1
// leve=1 = so os dados de cadastro, sem contagem nenhuma (autocomplete).
// creator = so quem esta em club_membros (Poke Creators Club, migration 20261118160000).
export async function GET(req: NextRequest) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const { searchParams } = new URL(req.url)
    const q       = searchParams.get('q')?.trim().toLowerCase()
    const page    = Math.max(1, Number(searchParams.get('page')    || 1))
    const perPage = Math.min(2000, Number(searchParams.get('perPage') || 50))
    const filter  = searchParams.get('filter')
    const leve    = searchParams.get('leve') === '1'

    const sb = supabaseAdmin()
    const from = (page - 1) * perPage
    const to   = from + perPage - 1

    const COLUNAS: string = 'id, email, name, username, city, whatsapp, is_pro, plano, trial_expires_at, pro_expira_em, scan_creditos, suspended_at, created_at, last_seen_at, marketing_aceito, stripe_subscription_id'
    const nowISO = new Date().toISOString()

    // Creator: junta a linha de club_membros (uma por conta). No filtro Creators o
    // join e interno, entao so voltam (e so sao contados) os membros.
    const buscar = async (comClube: boolean, de: number, ate: number) => {
      const join: string = !comClube ? '' : filter === 'creator' ? ', club_membros!inner(origem, created_at)' : ', club_membros(origem, created_at)'
      let query = sb
        .from('users')
        .select(`${COLUNAS}${join}`, { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('id')
        .range(de, ate)

      if (q) {
        // S29 FIX (auditoria admin): sanitizar input pra evitar query injection.
        // Permite apenas alfanuméricos, espaço, ponto, @ (email), hífen, underscore.
        const safeQ = q.replace(/[^a-zA-Z0-9 @._\-\u00C0-\u017F]/g, '').trim().slice(0, 100)
        if (safeQ) {
          query = query.or(`email.ilike.%${safeQ}%,name.ilike.%${safeQ}%,username.ilike.%${safeQ}%`)
        }
      }

      if (filter === 'pro') {
        query = query.eq('is_pro', true)
      } else if (filter === 'trial') {
        query = query.eq('is_pro', false).gt('trial_expires_at', nowISO)
      } else if (filter === 'free') {
        query = query.eq('is_pro', false).or(`trial_expires_at.is.null,trial_expires_at.lt.${nowISO}`)
      } else if (filter === 'suspended') {
        query = query.not('suspended_at', 'is', null)
      }

      return await query
    }

    // O PostgREST corta em 1000 linhas: acima disso a lista vem em paginas.
    const PAGINA = 1000
    let comClube = true
    let res = await buscar(comClube, from, Math.min(to, from + PAGINA - 1))
    // A tabela do Club ainda nao existe neste banco (migration 20261118160000 nao aplicada,
    // ou codigo no ar antes dela): a lista volta sem a marca de Creator em vez de quebrar.
    // No filtro Creators nao ha o que mostrar, e o erro segue.
    if (res.error && filter !== 'creator' && /club_membros/i.test(res.error.message)) {
      comClube = false
      res = await buscar(comClube, from, Math.min(to, from + PAGINA - 1))
    }
    const { error, count } = res
    const data: unknown[] = [...((res.data as unknown[] | null) ?? [])]
    for (let de = from + PAGINA; !error && de <= to && data.length === de - from; de += PAGINA) {
      const mais = await buscar(comClube, de, Math.min(to, de + PAGINA - 1))
      if (mais.error) throw new Error(mais.error.message)
      data.push(...((mais.data as unknown[] | null) ?? []))
    }

    if (error) {
      console.error('[admin/users GET]', error.message)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    // S32: enriquecer com last_sign_in_at (auth.users via RPC) + coleção + anúncios ativos.
    // S40: + contagem de tickets (abertos / total) por usuário.
    // 4 queries paralelas — adicionam 1 round-trip total, sem N+1.
    // O select e montado como texto (com ou sem o join do Club), entao o tipo vem daqui.
    const linhas = data as unknown as LinhaUsuario[]
    const userIds = linhas.map(u => u.id)

    if (leve) {
      return NextResponse.json({
        users: linhas.map(u => ({ id: u.id, email: u.email, name: u.name, display_name: u.name || null, username: u.username, city: u.city })),
        total: count || 0, page, perPage,
      })
    }

    const lastSignInMap = new Map<string, string | null>()
    const collectionMap = new Map<string, number>()
    const gradedMap     = new Map<string, number>()
    const anuncioMap    = new Map<string, number>()
    const pastasMap     = new Map<string, number>()
    const lojasMap      = new Map<string, number>()
    const conviteSet    = new Set<string>()
    const esperaMap     = new Map<string, { n: number; desde: string; ticket: string }>()

    if (userIds.length > 0) {
      // ★ Cada contagem le TODAS as linhas (em paginas e lotes de ids). Numa consulta so o PostgREST cortava em
      // 1000 linhas sem erro: a coluna Cartas aparecia zerada para os cadastros novos (03/12/2026). Erro vira 500:
      // numero parcial e pior que tela de erro.
      type DeUsuario = { user_id: string | null }
      const [authRows, cardRows, adRows, pastaRows, lojaRows, conviteRows, esperando] = await Promise.all([
        lerTudoPorIds<{ id: string; last_sign_in_at: string | null }>(userIds, lote => sb.rpc('admin_get_users_last_sign_in', { user_ids: lote }), 500),
        lerTudoPorIds<DeUsuario & { quantity: number | null; graduada: boolean | null }>(userIds, (lote, de, ate) =>
          sb.from('user_cards').select('user_id, quantity, graduada').in('user_id', lote).order('id').range(de, ate)),
        lerTudoPorIds<DeUsuario>(userIds, (lote, de, ate) =>
          sb.from('marketplace').select('user_id').in('user_id', lote).eq('status', 'disponivel').is('removido_em', null).order('id').range(de, ate)),
        lerTudoPorIds<DeUsuario>(userIds, (lote, de, ate) =>
          sb.from('pastas').select('user_id').in('user_id', lote).order('id').range(de, ate)),
        lerTudoPorIds<{ owner_user_id: string | null }>(userIds, (lote, de, ate) =>
          sb.from('lojas').select('owner_user_id').in('owner_user_id', lote).order('id').range(de, ate)),
        lerTudoPorIds<DeUsuario>(userIds, (lote, de, ate) =>
          sb.from('convite_grupo_resgates').select('user_id').in('user_id', lote).order('id').range(de, ate)),
        ticketsEsperando(sb),
      ])

      for (const r of authRows) lastSignInMap.set(r.id, r.last_sign_in_at)
      for (const c of cardRows) {
        if (!c.user_id) continue
        collectionMap.set(c.user_id, (collectionMap.get(c.user_id) || 0) + (Number(c.quantity) || 0))
        if (c.graduada) gradedMap.set(c.user_id, (gradedMap.get(c.user_id) || 0) + (Number(c.quantity) || 0))
      }
      for (const a of adRows) if (a.user_id) anuncioMap.set(a.user_id, (anuncioMap.get(a.user_id) || 0) + 1)
      for (const pf of pastaRows) if (pf.user_id) pastasMap.set(pf.user_id, (pastasMap.get(pf.user_id) || 0) + 1)
      for (const l of lojaRows) if (l.owner_user_id) lojasMap.set(l.owner_user_id, (lojasMap.get(l.owner_user_id) || 0) + 1)
      for (const c of conviteRows) if (c.user_id) conviteSet.add(c.user_id)
      for (const t of esperando) {
        if (!t.user_id) continue
        const atual = esperaMap.get(t.user_id)
        const maisAntigo = !atual || new Date(t.desde) < new Date(atual.desde)
        esperaMap.set(t.user_id, { n: (atual?.n || 0) + 1, desde: maisAntigo ? t.desde : atual.desde, ticket: maisAntigo ? t.ticket_id : atual.ticket })
      }
    }

    const users = linhas.map(row => {
      const { club_membros: membro, stripe_subscription_id, ...u } = row
      const m = Array.isArray(membro) ? membro[0] : membro
      const plano = situacaoPlano(u)
      const espera = esperaMap.get(u.id)
      const login = lastSignInMap.get(u.id) || null
      return {
        ...u,
        ...plano,
        created_at: comFuso(u.created_at),
        is_creator: !!m,
        display_name: u.name || null,
        is_suspended: !!u.suspended_at,
        marketing_aceito: !!u.marketing_aceito,
        pro_origem: plano.plano_efetivo !== 'pro' ? null : stripe_subscription_id ? 'assinatura' : conviteSet.has(u.id) ? 'convite' : null,
        last_sign_in_at:  login,
        ultima_atividade: maisRecente(u.last_seen_at, login),
        collection_count: collectionMap.get(u.id) || 0,
        graded_count:     gradedMap.get(u.id)     || 0,
        anuncios_count:   anuncioMap.get(u.id)    || 0,
        pastas_count:     pastasMap.get(u.id)     || 0,
        lojas_count:      lojasMap.get(u.id)      || 0,
        tickets_esperando:   espera?.n || 0,
        esperando_desde:     espera?.desde || null,
        esperando_ticket_id: espera?.ticket || null,
      }
    })

    return NextResponse.json({
      users,
      total: count || 0,
      page,
      perPage,
      totalPages: count ? Math.ceil(count / perPage) : 1,
    })
  } catch (err: any) {
    console.error('[admin/users GET]', err?.message)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}