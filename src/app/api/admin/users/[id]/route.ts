import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { sendContaSuspensaEmail, sendContaReativadaEmail } from '@/lib/email'
import { lerTudo } from '@/lib/lerTudo'
import { bloqueiosDeExclusao } from '@/lib/adminExclusao'
import { planoAoConceder } from '@/lib/plan'
import { ticketsEsperando } from '@/lib/adminTickets'
import { comFuso, maisRecente, situacaoPlano } from '@/lib/adminUsuarios'
import { TICKET_ENCERRADO, type Ficha } from '@/lib/adminFicha'

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )
}

// ─── GET — ficha do usuario ─────────────────────────────────────────────────
// Devolve campo a campo (antes era select('*'): CPF inteiro, ids da Stripe e token de descadastro iam para o
// navegador). Formato em lib/adminFicha. Erro em qualquer consulta vira 500: falha nao pode virar "nao tem".

type Erro = { message: string } | null

function ok<T extends { error: Erro }>(r: T): T {
  if (r.error) throw new Error(r.error.message)
  return r
}

function idade(nascimento: string | null): number | null {
  if (!nascimento) return null
  const n = new Date(`${String(nascimento).slice(0, 10)}T12:00:00Z`)
  if (isNaN(n.getTime())) return null
  const hoje = new Date()
  const anos = hoje.getUTCFullYear() - n.getUTCFullYear()
  const antes = hoje.getUTCMonth() < n.getUTCMonth() || (hoje.getUTCMonth() === n.getUTCMonth() && hoje.getUTCDate() < n.getUTCDate())
  return antes ? anos - 1 : anos
}

function endereco(u: Record<string, string | null>): string | null {
  const rua = [u.logradouro, u.numero].filter(Boolean).join(', ')
  const cidade = [u.city, u.uf].filter(Boolean).join('/')
  if (!rua && !u.cep) return null
  return [rua, u.complemento, u.bairro, cidade, u.cep ? `CEP ${u.cep}` : ''].filter(Boolean).join(' · ')
}

function origemCadastro(u: Record<string, string | null>): string | null {
  const fonte = (u.signup_utm_source || '').trim()
  if (fonte) return /^\d+$/.test(fonte) ? 'anúncio' : fonte
  try {
    return u.signup_referrer ? new URL(u.signup_referrer).hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const { id } = await ctx.params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 })
    const sb = supabaseAdmin()

    const { data: users, error } = await sb.from('users').select('*').eq('id', id).limit(1)
    if (error) throw new Error(error.message)
    const u = users?.[0]
    if (!u) return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 })

    const [
      cartas, pastasRes, ativosRes, anunciosRes, ticketRows, esperando, pedidoRows, lojasRes,
      conviteRes, emailRes, authRes, cotaRes, clubRes,
    ] = await Promise.all([
      // Soma de quantity, igual a lista. Em paginas: acima de 1000 linhas o PostgREST cortava a soma.
      lerTudo<{ quantity: number | null; graduada: boolean | null }>((de, ate) => sb.from('user_cards').select('quantity, graduada').eq('user_id', id).order('id').range(de, ate)),
      sb.from('pastas').select('id', { count: 'exact', head: true }).eq('user_id', id),
      sb.from('marketplace').select('id', { count: 'exact', head: true }).eq('user_id', id).eq('status', 'disponivel').is('removido_em', null),
      sb.from('marketplace').select('id', { count: 'exact', head: true }).eq('user_id', id),
      lerTudo<any>((de, ate) => sb.from('tickets').select('id, subject, status, created_at, last_message_at').eq('user_id', id).order('created_at', { ascending: false }).order('id').range(de, ate)),
      ticketsEsperando(sb, id),
      lerTudo<any>((de, ate) => sb.from('pedidos')
        .select('id, numero, comprador_user_id, item_nome, status, valor_item_cents, total_comprador_cents, valor_reembolsado_cents, created_at, pago_em, enviado_em, rastreio, reclamacao_aberta, em_disputa')
        .or(`comprador_user_id.eq.${id},vendedor_user_id.eq.${id}`)
        .order('created_at', { ascending: false }).order('id').range(de, ate)),
      sb.from('lojas').select('id, nome, slug, plano, status').eq('owner_user_id', id).order('created_at'),
      sb.from('convite_grupo_resgates').select('id', { count: 'exact', head: true }).eq('user_id', id),
      sb.from('email_envios').select('enviado_em').eq('email', u.email).eq('template', 'purchase-confirmation').neq('status', 'falhou').order('enviado_em', { ascending: false }).limit(1),
      sb.rpc('admin_get_users_last_sign_in', { user_ids: [id] }),
      sb.rpc('scan_cota_mensal', { p_plano: u.plano, p_is_pro: u.is_pro, p_pro_exp: u.pro_expira_em, p_trial: u.trial_expires_at }),
      // Poke Creators Club: se e Creator, desde quando, como entrou e o que falta no cadastro.
      sb.rpc('club_membro_json', { p_user: id }),
    ])

    const lastSignInAt =
      (ok(authRes).data as Array<{ id: string; last_sign_in_at: string | null }> | null)?.[0]?.last_sign_in_at || null
    const sub = String(u.stripe_subscription_id || '')
    const cpf = String(u.cpf || '').replace(/\D/g, '')
    const vezSua = new Map(esperando.map(t => [t.ticket_id, t.desde]))

    const ficha: Ficha = {
      user: {
        ...situacaoPlano(u),
        id: u.id,
        email: u.email,
        display_name: u.name || null,
        username: u.username || null,
        city: u.city || null,
        whatsapp: u.whatsapp || null,
        instagram: u.instagram || null,
        tiktok: u.tiktok || null,
        idade: idade(u.data_nascimento),
        cpf_mascarado: cpf ? `***.***.***-${cpf.slice(-2)}` : null,
        endereco: endereco(u),
        perfil_publico: u.perfil_publico !== false,
        created_at: comFuso(u.created_at) as string,
        ultima_atividade: maisRecente(u.last_seen_at, lastSignInAt),
        ultimo_login: lastSignInAt,
        plano: u.plano || null,
        is_pro: !!u.is_pro,
        trial_expires_at: u.trial_expires_at || null,
        pro_expira_em: u.pro_expira_em || null,
        pro_origem: sub ? 'assinatura' : ok(conviteRes).count ? 'convite' : null,
        assinatura_link: sub ? `https://dashboard.stripe.com/subscriptions/${encodeURIComponent(sub)}` : null,
        is_suspended: !!u.suspended_at,
        suspended_at: u.suspended_at || null,
        suspended_reason: u.suspended_reason || null,
        separadores_desbloqueado: !!u.separadores_desbloqueado,
        scan_creditos: Number(u.scan_creditos) || 0,
        scan_mensal_usados: Number(u.scan_mensal_usados) || 0,
        scan_cota: cotaRes.error ? null : Number(cotaRes.data),
        marketing_aceito: !!u.marketing_aceito,
        origem_cadastro: origemCadastro(u),
      },
      resumo: {
        cartas: cartas.reduce((n, r) => n + (Number(r.quantity) || 0), 0),
        graduadas: cartas.reduce((n, r) => n + (r.graduada ? Number(r.quantity) || 0 : 0), 0),
        pastas: ok(pastasRes).count || 0,
        anuncios_ativos: ok(ativosRes).count || 0,
        anuncios_total: ok(anunciosRes).count || 0,
      },
      tickets: ticketRows.map(t => ({
        id: t.id,
        assunto: t.subject || null,
        status: t.status,
        criado_em: t.created_at,
        ultima_em: t.last_message_at || null,
        vez: TICKET_ENCERRADO.includes(t.status) ? 'encerrado' as const : vezSua.has(t.id) ? 'sua' as const : 'dele' as const,
        desde: vezSua.get(t.id) || null,
      })),
      pedidos: pedidoRows.map(p => {
        const compra = p.comprador_user_id === id
        return {
          id: p.id,
          numero: p.numero ?? null,
          papel: compra ? 'compra' as const : 'venda' as const,
          item: p.item_nome || null,
          status: p.status,
          valor_cents: Number(compra ? p.total_comprador_cents : p.valor_item_cents) || 0,
          reembolsado_cents: Number(p.valor_reembolsado_cents) || 0,
          criado_em: p.created_at,
          pago_em: p.pago_em || null,
          enviado_em: p.enviado_em || null,
          rastreio: p.rastreio || null,
          disputa: !!(p.reclamacao_aberta || p.em_disputa),
        }
      }),
      lojas: ok(lojasRes).data || [],
      ultimo_email_pro: ok(emailRes).data?.[0]?.enviado_em || null,
      // Sem resposta (funcao ausente), a ficha esconde o bloco do Club em vez de quebrar.
      club: clubRes.error ? null : clubRes.data,
    }

    return NextResponse.json(ficha)
  } catch (err: any) {
    console.error('[admin/users/[id] GET]', err?.message)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

// ─── PATCH — ações administrativas ──────────────────────────────────────────

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const { id } = await ctx.params
    const body = await req.json().catch(() => ({}))
    const { action, value } = body

    const sb = supabaseAdmin()

    const { data: users, error: lerErr } = await sb
      .from('users')
      .select('id, email, name, is_pro, scan_creditos, trial_expires_at, pro_expira_em, plano, suspended_at')
      .eq('id', id)
      .limit(1)
    if (lerErr) return NextResponse.json({ error: lerErr.message }, { status: 500 })
    if (!users?.[0]) return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 })
    const user = users[0]

    const patch: any = {}

    switch (action) {
      // ─── Conceder Pro ─────────────────────────────────────────────────────
      case 'grant_pro': {
        const months = Math.max(1, Math.min(60, Number(value) || 1))
        const base = user.pro_expira_em && new Date(user.pro_expira_em) > new Date()
          ? new Date(user.pro_expira_em)
          : new Date()
        base.setMonth(base.getMonth() + months)
        patch.is_pro = true
        patch.plano = planoAoConceder(user, months)
        patch.pro_expira_em = base.toISOString()
        break
      }

      // ─── Revogar Pro ──────────────────────────────────────────────────────
      case 'revoke_pro': {
        patch.is_pro = false
        patch.plano = 'free'
        patch.pro_expira_em = null
        break
      }

      // ─── Estender trial ───────────────────────────────────────────────────
      case 'extend_trial': {
        const days = Math.max(1, Math.min(365, Number(value) || 7))
        const base = user.trial_expires_at && new Date(user.trial_expires_at) > new Date()
          ? new Date(user.trial_expires_at)
          : new Date()
        base.setDate(base.getDate() + days)
        patch.trial_expires_at = base.toISOString()
        break
      }

      // ─── Adicionar créditos ───────────────────────────────────────────────
      case 'add_scan_credits': {
        const amount = Math.max(1, Math.min(1000, Number(value) || 0))
        const atual = Number(user.scan_creditos) || 0
        patch.scan_creditos = atual + amount
        break
      }

      case 'set_scan_credits': {
        const amount = Math.max(0, Math.min(10000, Number(value) || 0))
        patch.scan_creditos = amount
        break
      }

      // ─── Editar dados do perfil ───────────────────────────────────────────
      case 'edit_profile': {
        const profile = (value || {}) as Record<string, any>
        const allowedFields = ['name', 'username', 'city', 'whatsapp']
        for (const field of allowedFields) {
          if (profile[field] !== undefined) {
            // Strings vazias viram null
            const v = String(profile[field] || '').trim()
            patch[field] = v || null
          }
        }
        if (Object.keys(patch).length === 0) {
          return NextResponse.json({ error: 'Nenhum campo para atualizar' }, { status: 400 })
        }
        // Valida username único se está sendo alterado
        if (patch.username) {
          const { data: conflict } = await sb
            .from('users')
            .select('id')
            .eq('username', patch.username)
            .neq('id', id)
            .limit(1)
          if (conflict?.[0]) {
            return NextResponse.json({ error: 'Este username já está em uso' }, { status: 409 })
          }
        }
        break
      }

      // ─── Suspender conta ──────────────────────────────────────────────────
      case 'suspend': {
        if (user.suspended_at) return NextResponse.json({ error: 'Essa conta já está suspensa. Recarregue a ficha.' }, { status: 409 })
        const reason = String(value?.reason || '').trim().slice(0, 500) || null
        patch.suspended_at     = new Date().toISOString()
        patch.suspended_reason = reason
        break
      }

      // ─── Reativar conta ───────────────────────────────────────────────────
      case 'unsuspend': {
        if (!user.suspended_at) return NextResponse.json({ error: 'Essa conta já está ativa. Recarregue a ficha.' }, { status: 409 })
        patch.suspended_at     = null
        patch.suspended_reason = null
        break
      }

      // Liberar / bloquear Separadores de Fichario (cortesia admin)
      case 'set_separadores': {
        patch.separadores_desbloqueado = !!value
        break
      }

      // ─── Poke Creators Club: marcar ou tirar um Creator ───────────────────
      // Nao mexe em users: a funcao grava club_membros e o registro em club_organizacao_log.
      case 'club_marcar':
      case 'club_remover': {
        const { data: club, error: clubErr } = await sb.rpc('club_membro_admin_interno', {
          p_user: id,
          p_acao: action === 'club_marcar' ? 'marcar' : 'remover',
          p_autor: null,
        })
        if (clubErr) {
          console.error('[admin/users/[id] PATCH club]', clubErr.message)
          return NextResponse.json({ error: clubErr.message }, { status: 500 })
        }
        return NextResponse.json({ ok: true, club })
      }

      default:
        return NextResponse.json({ error: 'Ação inválida' }, { status: 400 })
    }

    // Suspensao e reativacao so valem na transicao: dois cliques nao viram dois e-mails.
    let gravar = sb.from('users').update(patch).eq('id', id)
    if (action === 'suspend') gravar = gravar.is('suspended_at', null)
    if (action === 'unsuspend') gravar = gravar.not('suspended_at', 'is', null)
    const { data: updated, error } = await gravar.select()

    if (error) {
      console.error('[admin/users/[id] PATCH]', error.message)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    if (action === 'suspend' || action === 'unsuspend') {
      if (!updated?.length) return NextResponse.json({ error: 'A situação da conta mudou enquanto você olhava. Recarregue a ficha.' }, { status: 409 })
      const enviarAviso = action === 'suspend' ? sendContaSuspensaEmail : sendContaReativadaEmail
      let email: 'enviado' | 'falhou' = 'falhou'
      try {
        const envio = await enviarAviso({ to: user.email, nome: user.name, userId: id })
        if (!envio.error) email = 'enviado'
      } catch (e) {
        console.error('[admin/users/[id] PATCH aviso]', (e as Error)?.message)
      }
      return NextResponse.json({ ok: true, user: updated[0], applied: patch, email })
    }

    return NextResponse.json({ ok: true, user: updated?.[0], applied: patch })
  } catch (err: any) {
    console.error('[admin/users/[id] PATCH]', err?.message)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

// ─── DELETE — exclusão definitiva (hard delete) ─────────────────────────────
// Exige confirmação: body deve conter `{ confirmEmail: "email exato" }`

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const { id } = await ctx.params
    const body = await req.json().catch(() => ({}))
    const confirmEmail = String(body.confirmEmail || '').trim().toLowerCase()

    if (!confirmEmail) {
      return NextResponse.json({ error: 'É necessário confirmar o email' }, { status: 400 })
    }

    const sb = supabaseAdmin()

    // 1. Busca usuário pra validar o email de confirmação
    const { data: users } = await sb
      .from('users')
      .select('id, email')
      .eq('id', id)
      .limit(1)
    if (!users?.[0]) return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 })
    const user = users[0]

    if (user.email?.toLowerCase() !== confirmEmail) {
      return NextResponse.json({
        error: 'O email de confirmação não bate com o email da conta'
      }, { status: 400 })
    }

    // 2. Nada e apagado enquanto houver qualquer bloqueio (assinatura, loja, leilao, pedido, parceiro...)
    const bloqueios = await bloqueiosDeExclusao(sb, id)
    if (bloqueios.length) {
      return NextResponse.json({ error: `Esta conta não pode ser excluída:\n${bloqueios.join('\n')}`, bloqueios }, { status: 409 })
    }

    // 3. Um unico delete em users: cartas, anuncios e o resto saem em cascata NA MESMA transacao. Se alguma
    //    chave estrangeira recusar, nada sai. Nao voltar a apagar tabela filha a mao antes daqui.
    const { error: uErr } = await sb.from('users').delete().eq('id', id)
    if (uErr) {
      console.error('[admin/users/[id] DELETE] users table:', uErr.message)
      return NextResponse.json({ error: `Nada foi apagado. O banco recusou a exclusão: ${uErr.message}` }, { status: 500 })
    }

    // 4. Apaga do auth.users (libera o email pra novo cadastro). Tickets, avisos e pastas caem em cascata aqui.
    const { error: authErr } = await sb.auth.admin.deleteUser(id)
    if (authErr) {
      console.error('[admin/users/[id] DELETE] auth.admin.deleteUser:', authErr.message)
      return NextResponse.json({
        error: `Exclusão incompleta: o perfil e as cartas saíram, mas o login continua. Remover no painel do Supabase. Motivo: ${authErr.message}`,
      }, { status: 500 })
    }

    console.log(`[admin] Usuário ${user.email} (${id}) EXCLUÍDO permanentemente`)
    return NextResponse.json({ ok: true, deleted_email: user.email })
  } catch (err: any) {
    console.error('[admin/users/[id] DELETE]', err?.message)
    return NextResponse.json({ error: err?.message || 'Erro interno' }, { status: 500 })
  }
}
