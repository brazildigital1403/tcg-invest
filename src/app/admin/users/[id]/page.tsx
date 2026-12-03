'use client'

import { useEffect, useState, use } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAppModal } from '@/components/ui/useAppModal'
import { normalizeTier, planoAoConceder } from '@/lib/plan'
import { IconWarning, IconBolt } from '@/components/ui/Icons'
import { ORIGEM_MEMBRO, type CadastroClub } from '@/lib/pcc/membro'

// Cadastro do Club em texto: o que o perfil ja tem e o que falta (so para Creator).
function textoCadastroClub(c: CadastroClub): string {
  if (c.faltam.length === 0) return 'Completo (@ e WhatsApp)'
  const falta = c.faltam.map(f => (f === 'instagram' ? 'o @ do Instagram' : 'o WhatsApp'))
  return `Falta ${falta.join(' e ')}`
}

type User = {
  id: string
  email: string
  name: string | null
  display_name: string | null
  username: string | null
  cpf: string | null
  city: string | null
  whatsapp: string | null
  instagram: string | null
  tiktok: string | null
  data_nascimento: string | null
  is_pro: boolean
  plano: string | null
  plano_efetivo: 'pro' | 'trial' | 'free'
  trial_days_left: number
  trial_expires_at: string | null
  pro_expira_em: string | null
  scan_creditos: number | null
  stripe_subscription_id?: string | null
  is_suspended: boolean
  suspended_at: string | null
  suspended_reason: string | null
  created_at: string
  // S32: enriquecido pela API
  last_sign_in_at: string | null
  last_seen_at: string | null
  separadores_desbloqueado: boolean
}

type Stats = {
  total_cards: number
  total_tickets: number
  // S32: novos contadores
  total_anuncios: number
  total_compras: number
}

type CollectionCard = {
  id: string
  card_name: string
  card_image: string | null
  variante: string | null
  quantity: number
  rarity: string | null
  set_name: string | null
  preco_unitario: number
  valor_total: number
}

// S32: anúncios postados pelo usuário (ativos, vendidos, removidos)
type Anuncio = {
  id: string
  card_name: string
  card_image: string | null
  card_link: string | null
  price: number
  status: string
  variante: string
  condicao: string
  descricao: string | null
  created_at: string
  removido_em: string | null
  removido_motivo: string | null
  buyer_id: string | null
  is_removido: boolean
  is_vendido: boolean
}

// S32: compras feitas pelo usuário (transactions onde foi o comprador)
type Compra = {
  id: string
  seller_id: string | null
  seller_name: string | null
  seller_email: string | null
  card_name: string
  price: number
  created_at: string
}

// Feed de atividades (pedido do Du, 12/08/2026) — junta o que já tem
// timestamp confiável em tabela própria; não existe log de eventos hoje.
type Atividade = {
  tipo: string
  quando: string
  titulo: string
  detalhe?: string
}

type Pasta = {
  id: string
  nome: string
  descricao: string | null
  imagem_url: string | null
  publico: boolean
  destaque: boolean
  locked: boolean
  view_mode: string | null
  ordem: number
  created_at: string
  updated_at: string
  qtd_cartas: number
  patrimonio: number
  carta_mais_cara_nome: string | null
  carta_mais_cara_valor: number
}

const PLANO_STYLE: Record<User['plano_efetivo'], { label: string; color: string; bg: string; border: string }> = {
  pro:   { label: 'Pro',   color: '#f59e0b', bg: 'rgba(245,158,11,0.10)', border: 'rgba(245,158,11,0.28)' },
  trial: { label: 'Trial', color: '#60a5fa', bg: 'rgba(96,165,250,0.10)', border: 'rgba(96,165,250,0.28)' },
  free:  { label: 'Free',  color: 'rgba(255,255,255,0.5)', bg: 'rgba(255,255,255,0.04)', border: 'rgba(255,255,255,0.12)' },
}

const ATIVIDADE_STYLE: Record<string, { color: string }> = {
  carta:      { color: '#60a5fa' },
  pasta:      { color: '#a855f7' },
  anuncio:    { color: '#60a5fa' },
  compra:     { color: '#22c55e' },
  venda:      { color: '#f59e0b' },
  ticket:     { color: '#ef4444' },
  indicacao:  { color: '#22c55e' },
  watchlist:  { color: 'rgba(255,255,255,0.4)' },
  default:    { color: 'rgba(255,255,255,0.4)' },
}

const fmtBRL = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
const fmtDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
const fmtDateTime = (iso?: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

// Calcula idade a partir de data_nascimento (YYYY-MM-DD ou ISO)
const calcIdade = (dob?: string | null): string => {
  if (!dob) return '—'
  const birth = new Date(dob)
  if (isNaN(birth.getTime())) return '—'
  const now = new Date()
  let age = now.getFullYear() - birth.getFullYear()
  const m = now.getMonth() - birth.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--
  return `${age} anos`
}

// S32: tempo relativo legível pro "Último acesso"
const fmtRelative = (iso?: string | null): string => {
  if (!iso) return '—'
  const date = new Date(iso)
  if (isNaN(date.getTime())) return '—'
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  if (diffMs < 0) return 'agora'
  const diffMin = Math.floor(diffMs / 60_000)
  const diffH   = Math.floor(diffMs / 3_600_000)
  const diffD   = Math.floor(diffMs / 86_400_000)
  if (diffMin < 1)   return 'agora'
  if (diffMin < 60)  return `há ${diffMin}min`
  if (diffH < 24 && date.toDateString() === now.toDateString()) {
    return `hoje ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  }
  if (diffD === 1)   return 'ontem'
  if (diffD < 30)    return `há ${diffD}d`
  if (diffD < 365)   return `há ${Math.floor(diffD / 30)}mes`
  return `há ${Math.floor(diffD / 365)}a`
}

// ─── Page ───────────────────────────────────────────────────────────────────

export default function AdminUserDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { showAlert, showConfirm, showPrompt } = useAppModal()

  const [loading, setLoading] = useState(true)
  const [user, setUser]       = useState<User | null>(null)
  const [stats, setStats]     = useState<Stats | null>(null)
  // Poke Creators Club (club_membros): null = a API nao respondeu, e o bloco do Club some.
  const [club, setClub]       = useState<CadastroClub | null>(null)

  // R6 Commit 3: aba 'resync' removida (endpoint /api/admin/resync-price foi deletado).
  // Refactor futuro: criar nova aba "Re-scan ZenRows" que dispara scan sob demanda.
  // S32: adicionadas abas 'anuncios' e 'compras'
  const [tab, setTab] = useState<'info' | 'collection' | 'pastas' | 'anuncios' | 'compras' | 'atividades'>('info')

  const [editing, setEditing] = useState(false)
  const [editName, setEditName]       = useState('')
  const [editUsername, setEditUsername] = useState('')
  const [editCity, setEditCity]       = useState('')
  const [editWhatsapp, setEditWhatsapp] = useState('')

  const [collection, setCollection] = useState<{ cards: CollectionCard[]; total_cards: number; total_value: number } | null>(null)
  const [loadingCol, setLoadingCol] = useState(false)

  // S32: states pras novas abas
  const [anuncios, setAnuncios] = useState<{ anuncios: Anuncio[]; total: number; ativos: number; vendidos: number; removidos: number } | null>(null)
  const [loadingAnuncios, setLoadingAnuncios] = useState(false)

  const [compras, setCompras] = useState<{ compras: Compra[]; total: number; total_gasto: number } | null>(null)
  const [loadingCompras, setLoadingCompras] = useState(false)

  // Pastas do usuário (aba Pastas) — carregada sob demanda
  const [pastas, setPastas] = useState<{ pastas: Pasta[]; total: number; total_cards: number; total_value: number } | null>(null)
  const [loadingPastas, setLoadingPastas] = useState(false)

  // Feed de atividades (aba Atividades) — carregada sob demanda
  const [atividades, setAtividades] = useState<Atividade[] | null>(null)
  const [loadingAtividades, setLoadingAtividades] = useState(false)

  const [busy, setBusy] = useState(false)
  // Nenhum fetch desta tela tinha try/catch -- uma falha de rede deixava a
  // pagina presa em "Carregando..." pra sempre, inclusive com os botoes de
  // acao (suspender/excluir/conceder Pro) travados sem explicacao nenhuma
  // (achado de auditoria 04/08/2026).
  const [erro, setErro] = useState(false)

  async function load() {
    setLoading(true)
    setErro(false)
    try {
      const res = await fetch(`/api/admin/users/${id}`)
      if (!res.ok) { setErro(true); return }
      const d = await res.json()
      setUser(d.user)
      setStats(d.stats)
      setClub(d.club ?? null)
      setEditName(d.user.name || '')
      setEditUsername(d.user.username || '')
      setEditCity(d.user.city || '')
      setEditWhatsapp(d.user.whatsapp || '')
    } catch {
      setErro(true)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() /* eslint-disable-next-line */ }, [id])

  async function loadCollection() {
    if (collection) return
    setLoadingCol(true)
    try {
      const res = await fetch(`/api/admin/users/${id}/collection`)
      if (!res.ok) return
      const d = await res.json()
      setCollection(d)
    } catch {
      showAlert('Não deu pra carregar a coleção.', 'error')
    } finally {
      setLoadingCol(false)
    }
  }

  // S32: fetch on-demand de anúncios e compras (igual padrão da coleção)
  async function loadAnuncios() {
    if (anuncios) return
    setLoadingAnuncios(true)
    try {
      const res = await fetch(`/api/admin/users/${id}/anuncios`)
      if (!res.ok) return
      const d = await res.json()
      setAnuncios(d)
    } catch {
      showAlert('Não deu pra carregar os anúncios.', 'error')
    } finally {
      setLoadingAnuncios(false)
    }
  }

  async function loadCompras() {
    if (compras) return
    setLoadingCompras(true)
    try {
      const res = await fetch(`/api/admin/users/${id}/compras`)
      if (!res.ok) return
      const d = await res.json()
      setCompras(d)
    } catch {
      showAlert('Não deu pra carregar as compras.', 'error')
    } finally {
      setLoadingCompras(false)
    }
  }

  async function loadPastas() {
    if (pastas) return
    setLoadingPastas(true)
    try {
      const res = await fetch(`/api/admin/users/${id}/pastas`)
      if (!res.ok) return
      const d = await res.json()
      setPastas(d)
    } catch {
      showAlert('Não deu pra carregar as pastas.', 'error')
    } finally {
      setLoadingPastas(false)
    }
  }

  async function loadAtividades() {
    if (atividades) return
    setLoadingAtividades(true)
    try {
      const res = await fetch(`/api/admin/users/${id}/atividades`)
      if (!res.ok) return
      const d = await res.json()
      setAtividades(d.eventos || [])
    } catch {
      showAlert('Não deu pra carregar as atividades.', 'error')
    } finally {
      setLoadingAtividades(false)
    }
  }

  // ─── Ações ────────────────────────────────────────────────────────────────

  async function doAction(action: string, value: any, successMsg: string): Promise<boolean> {
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, value }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        showAlert(err.error || 'Erro ao executar ação.', 'error')
        return false
      }
      showAlert(successMsg, 'success')
      await load()
      return true
    } catch {
      showAlert('Erro de rede ao executar ação.', 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function marcarCreator() {
    const ok = await showConfirm({ message: `Marcar ${user?.email} como Creator do Club? A conta passa a aparecer no filtro Creators.` })
    if (!ok) return
    await doAction('club_marcar', null, 'Marcado como Creator.')
  }

  async function removerDoClub() {
    const ok = await showConfirm({ message: `Tirar ${user?.email} do Club? A conta continua na Bynx e só deixa de ser Creator. A pessoa pode entrar de novo pelo botão do Club. A mudança fica registrada.` })
    if (!ok) return
    await doAction('club_remover', null, 'Removido do Club.')
  }

  async function grantPro() {
    const input = await showPrompt({ message: 'Conceder Pro por quantos meses?', placeholder: '1, 3, 6, 12...', defaultValue: '1' })
    if (!input) return
    const months = parseInt(input)
    if (!months || months < 1 || months > 60) return showAlert('Informe um número entre 1 e 60.', 'warning')
    const plano = normalizeTier(planoAoConceder(user || {}, months)) === 'pro_anual' ? 'Pro anual' : 'Pro mensal'
    const ok = await showConfirm({ message: `Conceder Pro por ${months} ${months === 1 ? 'mês' : 'meses'} a ${user?.email}? A conta fica no ${plano}.` })
    if (!ok) return
    await doAction('grant_pro', months, `Pro concedido por ${months} ${months === 1 ? 'mês' : 'meses'}.`)
  }

  async function revokePro() {
    const ok = await showConfirm({
      message: `Revogar Pro de ${user?.email}? O usuário voltará ao plano Free.${user?.stripe_subscription_id
        ? '\n\nAtenção: esta conta tem assinatura ativa na Stripe. Revogar aqui NÃO cancela a cobrança, e o próximo aviso da Stripe pode religar o Pro. Cancele a assinatura na Stripe.'
        : ''}`,
      danger: true, confirmLabel: 'Revogar',
    })
    if (!ok) return
    await doAction('revoke_pro', null, 'Pro revogado.')
  }

  async function extendTrial() {
    const input = await showPrompt({ message: 'Estender trial por quantos dias?', placeholder: '7, 15, 30...', defaultValue: '7' })
    if (!input) return
    const days = parseInt(input)
    if (!days || days < 1 || days > 365) return showAlert('Informe um número entre 1 e 365.', 'warning')
    await doAction('extend_trial', days, `Trial estendido por ${days} ${days === 1 ? 'dia' : 'dias'}.`)
  }

  async function addCredits() {
    const input = await showPrompt({ message: 'Adicionar quantos créditos de scan?', placeholder: '5, 10, 50...', defaultValue: '10' })
    if (!input) return
    const amount = parseInt(input)
    if (!amount || amount < 1 || amount > 1000) return showAlert('Informe um número entre 1 e 1000.', 'warning')
    await doAction('add_scan_credits', amount, `+${amount} créditos de scan adicionados.`)
  }

  async function toggleSeparadores() {
    const liberar = !user?.separadores_desbloqueado
    const ok = await showConfirm({
      message: liberar
        ? `Liberar os Separadores de Fichário (cortesia) para ${user?.email}?`
        : `Bloquear os Separadores de Fichário de ${user?.email}?`,
      danger: !liberar,
      confirmLabel: liberar ? 'Liberar' : 'Bloquear',
    })
    if (!ok) return
    await doAction('set_separadores', liberar, liberar ? 'Separadores liberados.' : 'Separadores bloqueados.')
  }

  async function sendProEmail() {
    const ok = await showConfirm({ message: `Enviar o e-mail de boas-vindas PRO para ${user?.email}?` })
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${id}/send-pro-email`, { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return showAlert(d.error || 'Erro ao enviar e-mail.', 'error')
      showAlert(`E-mail PRO enviado para ${d.to || user?.email}.`, 'success')
    } catch {
      showAlert('Erro de rede ao enviar o e-mail. Confira no Resend antes de repetir.', 'error')
    } finally {
      setBusy(false)
    }
  }

  // ─── A3: Editar dados ─────────────────────────────────────────────────────

  async function saveEdit() {
    // Validações básicas
    if (editUsername && !/^[a-z0-9_-]{3,30}$/.test(editUsername.toLowerCase())) {
      return showAlert('Username deve ter 3-30 caracteres: letras, números, hífen ou underline.', 'warning')
    }
    if (editWhatsapp && !/^\d{10,11}$/.test(editWhatsapp.replace(/\D/g, ''))) {
      return showAlert('WhatsApp deve ter 10 ou 11 dígitos (só números).', 'warning')
    }

    const salvou = await doAction('edit_profile', {
      name:     editName,
      username: editUsername.toLowerCase(),
      city:     editCity,
      whatsapp: editWhatsapp.replace(/\D/g, ''), // salva só números
    }, 'Dados atualizados.')
    if (salvou) setEditing(false)
  }

  // ─── A6: Suspender / Reativar ─────────────────────────────────────────────

  async function suspend() {
    const reason = await showPrompt({
      message: `Suspender a conta de ${user?.email}?\n\nA pessoa é tirada das áreas logadas principais (Início, Coleção, Mercado, Pokédex, Minha conta, Loja, Suporte e Separadores). O login, os anúncios no ar e os leilões não são desligados.\n\nMotivo (opcional, fica registrado):`,
      placeholder: 'Violação de regras, suspeita de fraude...',
      multiline: true,
      permitirVazio: true,
    })
    if (reason === null) return // cancelado
    await doAction('suspend', { reason }, 'Conta suspensa. Anúncios e leilões continuam no ar.')
  }

  async function unsuspend() {
    const ok = await showConfirm({ message: `Reativar a conta de ${user?.email}?`, confirmLabel: 'Reativar' })
    if (!ok) return
    await doAction('unsuspend', null, 'Conta reativada.')
  }

  // ─── A6: Excluir definitivamente ──────────────────────────────────────────

  async function deleteAccount() {
    if (!user) return

    // Antes de qualquer pergunta: o que impede a exclusão
    setBusy(true)
    let bloqueios: string[]
    try {
      const res = await fetch(`/api/admin/users/${id}/exclusao`)
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !Array.isArray(d.bloqueios)) return showAlert(d.error || 'Não deu para conferir os vínculos da conta. Nada foi apagado.', 'error')
      bloqueios = d.bloqueios
    } catch {
      return showAlert('Erro de rede ao conferir a conta. Nada foi apagado.', 'error')
    } finally {
      setBusy(false)
    }
    if (bloqueios.length) {
      return showAlert(`${user.email} não pode ser excluído agora:\n${bloqueios.join('\n')}`, 'warning')
    }

    // 1ª confirmação
    const first = await showConfirm({
      message: `EXCLUIR PERMANENTEMENTE a conta de ${user.email}?\n\nIsso vai apagar: ${stats?.total_cards || 0} cartas, ${stats?.total_tickets || 0} tickets, notificações e anúncios.\n\nEssa ação NÃO pode ser desfeita.`,
      danger: true,
      confirmLabel: 'Sim, prosseguir',
    })
    if (!first) return

    // 2ª confirmação: digitar o email
    const typed = await showPrompt({
      message: `Para confirmar a exclusão, digite exatamente o email da conta abaixo:\n\n${user.email}`,
      placeholder: 'Digite o email para confirmar',
    })
    if (!typed) return
    if (typed.trim().toLowerCase() !== user.email.toLowerCase()) {
      return showAlert('Email de confirmação não bate. Exclusão cancelada.', 'error')
    }

    setBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmEmail: typed.trim() }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return showAlert(d.error || 'Erro ao excluir.', 'error')
      showAlert(`Conta ${user.email} excluída permanentemente.`, 'success')
      setTimeout(() => router.push('/admin/users'), 1500)
    } catch {
      showAlert('Erro de rede durante a exclusão. Recarregue a ficha para ver o que aconteceu.', 'error')
    } finally {
      setBusy(false)
    }
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  if (loading) {
    return <div style={{ padding: 40, color: 'rgba(255,255,255,0.4)', fontFamily: 'DM Sans', textAlign: 'center' }}>Carregando...</div>
  }

  if (erro) {
    return (
      <div style={{ padding: 40, fontFamily: 'DM Sans', textAlign: 'center' }}>
        <p style={{ color: '#ef4444', marginBottom: 12 }}>Não deu pra carregar este usuário.</p>
        <button onClick={load} style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', color: '#ef4444', fontWeight: 700, fontSize: 13, padding: '8px 16px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 14 }}>Tentar de novo</button>
        <br />
        <Link href="/admin/users" style={{ color: '#f59e0b', fontSize: 14, textDecoration: 'none' }}>← Voltar</Link>
      </div>
    )
  }

  if (!user) {
    return (
      <div style={{ padding: 40, fontFamily: 'DM Sans', textAlign: 'center', color: 'rgba(255,255,255,0.5)' }}>
        <p>Usuário não encontrado.</p>
        <Link href="/admin/users" style={{ color: '#f59e0b', fontSize: 14, textDecoration: 'none' }}>← Voltar</Link>
      </div>
    )
  }

  const p = PLANO_STYLE[user.plano_efetivo]

  return (
    <div style={{ padding: '28px 24px', maxWidth: 1100, margin: '0 auto', fontFamily: "'DM Sans', system-ui, sans-serif" }}>

      <Link href="/admin/users" style={{ color: 'rgba(255,255,255,0.45)', fontSize: 13, textDecoration: 'none', display: 'inline-flex', gap: 6, marginBottom: 14 }}>
        ← Voltar para Usuários
      </Link>

      {/* ── Banner de suspenso ── */}
      {user.is_suspended && (
        <div style={{
          background: 'rgba(239,68,68,0.08)',
          border: '1px solid rgba(239,68,68,0.3)',
          borderRadius: 12, padding: '14px 18px',
          marginBottom: 16,
          display: 'flex', alignItems: 'center', gap: 12,
          flexWrap: 'wrap',
        }}>
          <div>
            <p style={{ fontSize: 13, fontWeight: 700, color: '#ef4444', margin: '0 0 2px' }}>
              <IconWarning size={13} style={{ display: 'inline-block', verticalAlign: -2, marginRight: 3 }} />Conta suspensa
            </p>
            <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', margin: 0 }}>
              Suspenso em {fmtDateTime(user.suspended_at)}
              {user.suspended_reason ? ` · Motivo: ${user.suspended_reason}` : ''}
            </p>
          </div>
          <button onClick={unsuspend} disabled={busy} style={{
            marginLeft: 'auto',
            background: 'rgba(34,197,94,0.1)',
            border: '1px solid rgba(34,197,94,0.3)',
            color: '#22c55e',
            padding: '6px 14px', borderRadius: 8,
            fontSize: 12, fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit',
          }}>
            Reativar conta
          </button>
        </div>
      )}

      {/* ── Cabeçalho ── */}
      <div style={{
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 16, padding: '24px 28px', marginBottom: 16,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
          <div style={{
            width: 64, height: 64, borderRadius: '50%', flexShrink: 0,
            background: user.is_suspended ? 'rgba(255,255,255,0.1)' : 'linear-gradient(135deg, #f59e0b, #ef4444)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 22, fontWeight: 800,
            color: user.is_suspended ? 'rgba(255,255,255,0.3)' : '#000',
            letterSpacing: '-0.02em',
          }}>
            {(user.display_name || user.email).charAt(0).toUpperCase()}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', margin: '0 0 4px', color: '#f0f0f0' }}>
              {user.display_name || 'Sem nome'}
            </h1>
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', margin: '0 0 8px', wordBreak: 'break-all' }}>
              {user.email}
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span style={{
                fontSize: 11, fontWeight: 800,
                padding: '4px 10px', borderRadius: 100,
                color: p.color, background: p.bg,
                border: `1px solid ${p.border}`,
              }}>
                Plano {p.label}{user.plano_efetivo === 'trial' && user.trial_days_left ? ` · ${user.trial_days_left}d restantes` : ''}
              </span>
              {club?.membro && (
                <span style={{
                  fontSize: 11, fontWeight: 800,
                  padding: '4px 10px', borderRadius: 100,
                  color: '#0a0a0a', background: 'linear-gradient(135deg, #f59e0b, #ef4444)',
                }}>
                  Creator
                </span>
              )}
              {user.username && (
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', padding: '4px 10px', borderRadius: 100, background: 'rgba(255,255,255,0.04)' }}>
                  @{user.username}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            {user.username && (
              <a href={`/perfil/${user.username}`} target="_blank" rel="noopener noreferrer" style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                color: 'rgba(255,255,255,0.7)',
                padding: '8px 14px', borderRadius: 10,
                fontSize: 12, fontWeight: 600,
                textDecoration: 'none', whiteSpace: 'nowrap',
              }}>
                Perfil público →
              </a>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 24, marginTop: 20, paddingTop: 20, borderTop: '1px solid rgba(255,255,255,0.06)', flexWrap: 'wrap' }}>
          <MiniStat label="Cartas na coleção" value={stats?.total_cards?.toLocaleString('pt-BR') ?? '—'} />
          <MiniStat label="Anúncios ativos"   value={stats?.total_anuncios?.toString() || '0'} />
          <MiniStat label="Compras"           value={stats?.total_compras?.toString()  || '0'} />
          <MiniStat label="Créditos de scan"  value={user.scan_creditos?.toString() || '0'} />
          <MiniStat label="Tickets abertos"   value={stats?.total_tickets?.toString() || '0'} />
          <MiniStat label="Último acesso"     value={fmtRelative(user.last_sign_in_at)} />
          <MiniStat label="Última atividade"  value={fmtRelative(user.last_seen_at)} />
          <MiniStat label="Membro desde"      value={fmtDate(user.created_at)} />
        </div>
      </div>

      {/* ── Abas ── */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <TabButton active={tab === 'info'}       onClick={() => setTab('info')}>Dados & Ações</TabButton>
        <TabButton active={tab === 'collection'} onClick={() => { setTab('collection'); loadCollection() }}>Cartas</TabButton>
        <TabButton active={tab === 'pastas'}     onClick={() => { setTab('pastas');     loadPastas()     }}>Pastas</TabButton>
        <TabButton active={tab === 'anuncios'}   onClick={() => { setTab('anuncios');   loadAnuncios()   }}>Anúncios</TabButton>
        <TabButton active={tab === 'compras'}    onClick={() => { setTab('compras');    loadCompras()    }}>Compras</TabButton>
        <TabButton active={tab === 'atividades'} onClick={() => { setTab('atividades'); loadAtividades() }}>Atividades</TabButton>
      </div>

      {/* ── Aba: Info & Ações ── */}
      {tab === 'info' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 16, alignItems: 'start' }} className="user-grid">

          <div style={surface}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <h3 style={{ ...sectionTitle, margin: 0 }}>Dados cadastrais</h3>
              {!editing ? (
                <button onClick={() => setEditing(true)} style={{
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  color: 'rgba(255,255,255,0.7)',
                  padding: '6px 12px', borderRadius: 8,
                  fontSize: 12, fontWeight: 600, cursor: 'pointer',
                  fontFamily: 'inherit',
                }}>
                  Editar
                </button>
              ) : (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={() => { setEditing(false); load() }} style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    color: 'rgba(255,255,255,0.6)',
                    padding: '6px 12px', borderRadius: 8,
                    fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
                  }}>
                    Cancelar
                  </button>
                  <button onClick={saveEdit} disabled={busy} style={{
                    background: 'linear-gradient(135deg, #f59e0b, #ef4444)',
                    border: 'none', color: '#000',
                    padding: '6px 14px', borderRadius: 8,
                    fontSize: 12, fontWeight: 800,
                    cursor: busy ? 'not-allowed' : 'pointer',
                    opacity: busy ? 0.5 : 1,
                    fontFamily: 'inherit',
                  }}>
                    {busy ? 'Salvando...' : 'Salvar'}
                  </button>
                </div>
              )}
            </div>

            {!editing ? (
              <>
                <InfoRow label="Nome"     value={user.name || '—'} />
                <InfoRow label="Email"    value={user.email} mono />
                <InfoRow label="Username" value={user.username ? `@${user.username}` : '—'} />
                <InfoRow label="Cidade"   value={user.city || '—'} />
                <InfoRow label="WhatsApp" value={user.whatsapp || '—'} />
                <InfoRow label="Instagram" value={user.instagram ? `@${user.instagram}` : '—'} />
                <InfoRow label="TikTok"    value={user.tiktok ? `@${user.tiktok}` : '—'} />
                <InfoRow label="Idade"    value={calcIdade(user.data_nascimento)} />
                <InfoRow label="CPF"      value={user.cpf ? '****' + user.cpf.slice(-4) : '—'} mono />
              </>
            ) : (
              <>
                <EditRow label="Nome" value={editName} onChange={setEditName} />
                <InfoRow label="Email (não editável)" value={user.email} mono />
                <EditRow label="Username" value={editUsername} onChange={setEditUsername} placeholder="sem @, min 3 chars" prefix="@" />
                <EditRow label="Cidade" value={editCity} onChange={setEditCity} />
                <EditRow label="WhatsApp" value={editWhatsapp} onChange={setEditWhatsapp} placeholder="11999999999" />
                <InfoRow label="CPF (não editável)" value={user.cpf ? '****' + user.cpf.slice(-4) : '—'} mono />
              </>
            )}

            <h3 style={{ ...sectionTitle, marginTop: 28 }}>Assinatura</h3>
            <InfoRow label="Status" value={user.is_pro ? 'Pro ativo' : user.plano_efetivo === 'trial' ? `Trial (${user.trial_days_left} dias)` : 'Free'} />
            <InfoRow label="Plano" value={user.plano || '—'} />
            <InfoRow label="Pro expira em"   value={fmtDateTime(user.pro_expira_em)} />
            <InfoRow label="Trial expira em" value={fmtDateTime(user.trial_expires_at)} />

            {club && (
              <>
                <h3 style={{ ...sectionTitle, marginTop: 28 }}>Poké Creators Club</h3>
                <InfoRow label="Creator" value={club.membro ? 'Sim' : 'Não'} />
                {club.membro && <InfoRow label="Desde" value={fmtDateTime(club.desde)} />}
                {club.membro && club.origem && <InfoRow label="Origem" value={ORIGEM_MEMBRO[club.origem] || club.origem} />}
                {club.membro && <InfoRow label="Cadastro do Club" value={textoCadastroClub(club)} />}
              </>
            )}
          </div>

          {/* ── Ações administrativas ── */}
          <aside style={{ ...surface, position: 'sticky', top: 80 }}>
            <h3 style={sectionTitle}><IconBolt size={12} style={{ display: 'inline-block', verticalAlign: -2, marginRight: 3 }} />Ações rápidas</h3>

            <ActionButton label="Conceder Pro"    onClick={grantPro}    color="#f59e0b" busy={busy} />
            {user.is_pro && (
              <ActionButton label="Revogar Pro"   onClick={revokePro}   color="#ef4444" busy={busy} variant="outline" />
            )}
            {user.is_pro && (
              <ActionButton label="Enviar e-mail PRO" onClick={sendProEmail} color="#22c55e" busy={busy} variant="outline" />
            )}
            <ActionButton label="Estender trial"  onClick={extendTrial} color="#60a5fa" busy={busy} variant="outline" />
            <ActionButton label="+ Créditos scan" onClick={addCredits}  color="#22c55e" busy={busy} variant="outline" />
            <ActionButton label={user.separadores_desbloqueado ? 'Bloquear separadores' : 'Liberar separadores'} onClick={toggleSeparadores} color="#f59e0b" busy={busy} variant="outline" />
            {club && (club.membro
              ? <ActionButton label="Remover do Club" onClick={removerDoClub} color="#f59e0b" busy={busy} variant="outline" />
              : <ActionButton label="Marcar como Creator" onClick={marcarCreator} color="#f59e0b" busy={busy} variant="outline" />)}

            <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', margin: '16px 0', paddingTop: 16 }}>
              <h3 style={{ ...sectionTitle, fontSize: 10, marginBottom: 10 }}><IconWarning size={13} style={{ display: 'inline-block', verticalAlign: -2, marginRight: 3 }} />Zona perigosa</h3>

              {!user.is_suspended ? (
                <ActionButton label="Suspender conta" onClick={suspend} color="#f59e0b" busy={busy} variant="outline" />
              ) : (
                <ActionButton label="Reativar conta"  onClick={unsuspend} color="#22c55e" busy={busy} variant="outline" />
              )}
              <ActionButton label="Excluir conta"   onClick={deleteAccount} color="#ef4444" busy={busy} variant="outline" />
            </div>

            <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', marginTop: 14, marginBottom: 0, lineHeight: 1.5 }}>
              <b style={{ color: '#ef4444' }}>Excluir</b> é irreversível e apaga todos os dados do usuário (cartas, tickets, etc). Use para solicitações LGPD.
            </p>
          </aside>
        </div>
      )}

      {/* ── Aba: Coleção ── */}
      {tab === 'collection' && (
        <div style={surface}>
          {loadingCol ? (
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, padding: '40px 0', textAlign: 'center' }}>Carregando coleção...</p>
          ) : !collection || collection.cards.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center' }}>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)', margin: 0 }}>Este usuário não tem cartas cadastradas.</p>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 24, marginBottom: 18, paddingBottom: 16, borderBottom: '1px solid rgba(255,255,255,0.06)', flexWrap: 'wrap' }}>
                <MiniStat label="Total de cartas" value={collection.total_cards.toLocaleString('pt-BR')} />
                <MiniStat label="Valor estimado"  value={fmtBRL(collection.total_value)} highlight />
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th style={thTbl}>Carta</th>
                      <th style={{ ...thTbl, textAlign: 'center' }}>Qtd</th>
                      <th style={{ ...thTbl, textAlign: 'center' }}>Variante</th>
                      <th style={{ ...thTbl, textAlign: 'right' }}>Preço un.</th>
                      <th style={{ ...thTbl, textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {collection.cards.map(c => (
                      <tr key={c.id} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                        <td style={tdTbl}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                            {c.card_image && <img src={c.card_image} alt="" style={{ width: 28, height: 39, borderRadius: 3, objectFit: 'cover', flexShrink: 0 }} />}
                            <div style={{ minWidth: 0 }}>
                              <p style={{ fontSize: 13, color: '#f0f0f0', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 360 }}>
                                {c.card_name}
                              </p>
                              {c.set_name && <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', margin: 0 }}>{c.set_name}</p>}
                            </div>
                          </div>
                        </td>
                        <td style={{ ...tdTbl, textAlign: 'center', color: 'rgba(255,255,255,0.7)' }}>{c.quantity}</td>
                        <td style={{ ...tdTbl, textAlign: 'center', color: 'rgba(255,255,255,0.5)', fontSize: 12 }}>{c.variante || 'normal'}</td>
                        <td style={{ ...tdTbl, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'rgba(255,255,255,0.7)' }}>{fmtBRL(c.preco_unitario)}</td>
                        <td style={{ ...tdTbl, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#f59e0b', fontWeight: 700 }}>{fmtBRL(c.valor_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Aba: Pastas ── */}
      {tab === 'pastas' && (
        <div style={surface}>
          {loadingPastas ? (
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, padding: '40px 0', textAlign: 'center' }}>Carregando pastas...</p>
          ) : !pastas || pastas.pastas.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center' }}>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)', margin: 0 }}>Este usuário não tem pastas.</p>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 24, marginBottom: 18, paddingBottom: 16, borderBottom: '1px solid rgba(255,255,255,0.06)', flexWrap: 'wrap' }}>
                <MiniStat label="Total de pastas"  value={pastas.total.toLocaleString('pt-BR')} />
                <MiniStat label="Cartas em pastas" value={pastas.total_cards.toLocaleString('pt-BR')} />
                <MiniStat label="Valor estimado"   value={fmtBRL(pastas.total_value)} highlight />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14 }}>
                {pastas.pastas.map(p => (
                  <div key={p.id} style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ height: 96, background: p.imagem_url ? `center/cover no-repeat url(${p.imagem_url})` : 'linear-gradient(135deg, rgba(245,158,11,0.18), rgba(239,68,68,0.18))', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                      {!p.imagem_url && <span style={{ fontSize: 30, fontWeight: 900, color: 'rgba(255,255,255,0.25)' }}>{(p.nome || '?').charAt(0).toUpperCase()}</span>}
                      <div style={{ position: 'absolute', top: 8, right: 8, display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: 'calc(100% - 16px)' }}>
                        {p.destaque && <span style={badgePasta('#f59e0b')}>Destaque</span>}
                        {p.locked && <span style={badgePasta('#ef4444')}>Bloqueada</span>}
                        <span style={badgePasta(p.publico ? '#22c55e' : 'rgba(255,255,255,0.45)')}>{p.publico ? 'Pública' : 'Privada'}</span>
                      </div>
                    </div>
                    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                      <p style={{ fontSize: 14, fontWeight: 700, color: '#f0f0f0', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nome}</p>
                      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', margin: 0 }}>
                        {Number(p.qtd_cartas).toLocaleString('pt-BR')} carta{Number(p.qtd_cartas) !== 1 ? 's' : ''}
                      </p>
                      <p style={{ fontSize: 15, fontWeight: 800, color: '#f59e0b', margin: '2px 0 0' }}>{fmtBRL(Number(p.patrimonio))}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Aba: Anúncios ── */}
      {tab === 'anuncios' && (
        <div style={surface}>
          {loadingAnuncios ? (
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, padding: '40px 0', textAlign: 'center' }}>Carregando anúncios...</p>
          ) : !anuncios || anuncios.anuncios.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center' }}>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)', margin: 0 }}>Este usuário nunca postou anúncios.</p>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 24, marginBottom: 18, paddingBottom: 16, borderBottom: '1px solid rgba(255,255,255,0.06)', flexWrap: 'wrap' }}>
                <MiniStat label="Total"     value={anuncios.total.toString()} />
                <MiniStat label="Ativos"    value={anuncios.ativos.toString()}    highlight />
                <MiniStat label="Vendidos"  value={anuncios.vendidos.toString()}  />
                <MiniStat label="Removidos" value={anuncios.removidos.toString()} />
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th style={thTbl}>Carta</th>
                      <th style={{ ...thTbl, textAlign: 'center' }}>Variante</th>
                      <th style={{ ...thTbl, textAlign: 'center' }}>Cond.</th>
                      <th style={{ ...thTbl, textAlign: 'right' }}>Preço</th>
                      <th style={{ ...thTbl, textAlign: 'center' }}>Status</th>
                      <th style={{ ...thTbl, textAlign: 'right' }}>Postado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {anuncios.anuncios.map(a => {
                      const ST: Record<string, { label: string; color: string; bg: string; border: string }> = {
                        disponivel:    { label: 'Ativo',         color: '#60a5fa', bg: 'rgba(96,165,250,0.1)', border: 'rgba(96,165,250,0.3)' },
                        reservado:     { label: 'Reservado',     color: '#f59e0b', bg: 'rgba(245,158,11,0.1)', border: 'rgba(245,158,11,0.3)' },
                        em_negociacao: { label: 'Em negociação', color: '#f59e0b', bg: 'rgba(245,158,11,0.1)', border: 'rgba(245,158,11,0.3)' },
                        enviado:       { label: 'Enviado',       color: '#a855f7', bg: 'rgba(168,85,247,0.1)', border: 'rgba(168,85,247,0.3)' },
                        concluido:     { label: 'Vendido',       color: '#22c55e', bg: 'rgba(34,197,94,0.1)', border: 'rgba(34,197,94,0.3)' },
                        cancelado:     { label: 'Cancelado',     color: 'rgba(255,255,255,0.45)', bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.15)' },
                      }
                      const statusInfo = a.is_removido
                        ? { label: 'Removido', color: '#ef4444', bg: 'rgba(239,68,68,0.1)', border: 'rgba(239,68,68,0.3)' }
                        : (ST[a.status] || { label: a.status || 'Ativo', color: 'rgba(255,255,255,0.45)', bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.15)' })
                      return (
                        <tr key={a.id} style={{ borderTop: '1px solid rgba(255,255,255,0.05)', opacity: a.is_removido ? 0.55 : 1 }}>
                          <td style={tdTbl}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                              {a.card_image && <img src={a.card_image} alt="" style={{ width: 28, height: 39, borderRadius: 3, objectFit: 'cover', flexShrink: 0 }} />}
                              <div style={{ minWidth: 0 }}>
                                <p style={{ fontSize: 13, color: '#f0f0f0', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }}>
                                  {a.card_name}
                                </p>
                                {a.is_removido && a.removido_motivo && (
                                  <p style={{ fontSize: 11, color: '#ef4444', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }} title={a.removido_motivo}>
                                    Motivo: {a.removido_motivo}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td style={{ ...tdTbl, textAlign: 'center', color: 'rgba(255,255,255,0.5)', fontSize: 12 }}>{a.variante || 'normal'}</td>
                          <td style={{ ...tdTbl, textAlign: 'center', color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>{a.condicao || '—'}</td>
                          <td style={{ ...tdTbl, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#f59e0b', fontWeight: 700 }}>{fmtBRL(a.price)}</td>
                          <td style={{ ...tdTbl, textAlign: 'center' }}>
                            <span style={{
                              fontSize: 10, fontWeight: 800,
                              padding: '3px 8px', borderRadius: 100,
                              color: statusInfo.color, background: statusInfo.bg,
                              border: `1px solid ${statusInfo.border}`,
                              textTransform: 'uppercase', letterSpacing: '0.08em',
                              whiteSpace: 'nowrap',
                            }}>
                              {statusInfo.label}
                            </span>
                          </td>
                          <td style={{ ...tdTbl, textAlign: 'right', color: 'rgba(255,255,255,0.5)', fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDate(a.created_at)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Aba: Compras ── */}
      {tab === 'compras' && (
        <div style={surface}>
          {loadingCompras ? (
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, padding: '40px 0', textAlign: 'center' }}>Carregando compras...</p>
          ) : !compras || compras.compras.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center' }}>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)', margin: 0 }}>Este usuário ainda não fez compras.</p>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 24, marginBottom: 18, paddingBottom: 16, borderBottom: '1px solid rgba(255,255,255,0.06)', flexWrap: 'wrap' }}>
                <MiniStat label="Total de compras" value={compras.total.toString()} />
                <MiniStat label="Total gasto"      value={fmtBRL(compras.total_gasto)} highlight />
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th style={thTbl}>Carta</th>
                      <th style={thTbl}>Vendedor</th>
                      <th style={{ ...thTbl, textAlign: 'right' }}>Preço</th>
                      <th style={{ ...thTbl, textAlign: 'right' }}>Data</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compras.compras.map(c => (
                      <tr key={c.id} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                        <td style={tdTbl}>
                          <p style={{ fontSize: 13, color: '#f0f0f0', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }}>
                            {c.card_name || '—'}
                          </p>
                        </td>
                        <td style={tdTbl}>
                          {c.seller_id ? (
                            <Link href={`/admin/users/${c.seller_id}`} style={{ textDecoration: 'none', color: 'inherit', minWidth: 0 }}>
                              <p style={{ fontSize: 13, color: '#f0f0f0', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>
                                {c.seller_name || c.seller_email || '—'}
                              </p>
                              {c.seller_name && c.seller_email && (
                                <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>
                                  {c.seller_email}
                                </p>
                              )}
                            </Link>
                          ) : (
                            <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)' }}>—</span>
                          )}
                        </td>
                        <td style={{ ...tdTbl, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#f59e0b', fontWeight: 700 }}>{fmtBRL(c.price)}</td>
                        <td style={{ ...tdTbl, textAlign: 'right', color: 'rgba(255,255,255,0.5)', fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDateTime(c.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Aba: Atividades ── */}
      {tab === 'atividades' && (
        <div style={surface}>
          {loadingAtividades ? (
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, padding: '40px 0', textAlign: 'center' }}>Carregando atividades...</p>
          ) : !atividades || atividades.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center' }}>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.4)', margin: 0 }}>Nenhuma atividade registrada ainda.</p>
            </div>
          ) : (
            <>
              <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)', margin: '0 0 16px', lineHeight: 1.5 }}>
                Cartas adicionadas, pastas, anúncios, compras/vendas, tickets e indicações — o que já tem data confiável.
                Scan não entra aqui (não é logado individualmente hoje, só o saldo de créditos).
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {atividades.map((a, i) => {
                  const s = ATIVIDADE_STYLE[a.tipo] || ATIVIDADE_STYLE.default
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'flex-start', gap: 12,
                      padding: '10px 8px', borderTop: i > 0 ? '1px solid rgba(255,255,255,0.05)' : 'none',
                    }}>
                      <span style={{
                        width: 8, height: 8, borderRadius: '50%', background: s.color,
                        marginTop: 5, flexShrink: 0,
                      }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ fontSize: 13, color: '#f0f0f0', margin: 0, fontWeight: 600 }}>{a.titulo}</p>
                        {a.detalhe && (
                          <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)', margin: '2px 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {a.detalhe}
                          </p>
                        )}
                      </div>
                      <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', whiteSpace: 'nowrap', flexShrink: 0, paddingTop: 2 }}>
                        {fmtDateTime(a.quando)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}

      <style>{`
        @media (max-width: 768px) {
          .user-grid {
            grid-template-columns: 1fr !important;
          }
          aside[style*="position: sticky"] {
            position: static !important;
          }
        }
      `}</style>
    </div>
  )
}

// ─── Estilos ─────────────────────────────────────────────────────────────────

const surface: React.CSSProperties = {
  background: 'rgba(255,255,255,0.03)',
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: 16, padding: '24px 28px',
}

const sectionTitle: React.CSSProperties = {
  fontSize: 11, fontWeight: 800,
  textTransform: 'uppercase', letterSpacing: '0.1em',
  color: 'rgba(255,255,255,0.5)',
  margin: '0 0 16px',
}

const thTbl: React.CSSProperties = {
  padding: '10px 14px',
  fontSize: 10, fontWeight: 800,
  color: 'rgba(255,255,255,0.4)',
  textTransform: 'uppercase', letterSpacing: '0.08em',
  textAlign: 'left',
}
const tdTbl: React.CSSProperties = { padding: '10px 14px', verticalAlign: 'middle' }

const badgePasta = (color: string): React.CSSProperties => ({
  fontSize: 9, fontWeight: 800,
  padding: '2px 7px', borderRadius: 100,
  color: '#000', background: color,
  textTransform: 'uppercase', letterSpacing: '0.04em',
  whiteSpace: 'nowrap',
})

// ─── Componentes auxiliares ──────────────────────────────────────────────────

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} style={{
      padding: '10px 16px',
      background: 'transparent',
      border: 'none',
      borderBottom: active ? '2px solid #f59e0b' : '2px solid transparent',
      marginBottom: -1,
      color: active ? '#f59e0b' : 'rgba(255,255,255,0.5)',
      fontSize: 13, fontWeight: active ? 700 : 500,
      cursor: 'pointer',
      fontFamily: 'inherit',
    }}>
      {children}
    </button>
  )
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.07em', width: 160, flexShrink: 0 }}>
        {label}
      </div>
      <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.8)', fontFamily: mono ? 'monospace' : 'inherit', wordBreak: 'break-word' }}>
        {value}
      </div>
    </div>
  )
}

function EditRow({ label, value, onChange, placeholder, prefix }: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  prefix?: string
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.07em', width: 160, flexShrink: 0 }}>
        {label}
      </div>
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
        {prefix && <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13 }}>{prefix}</span>}
        <input
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          style={{
            flex: 1,
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 8, padding: '6px 10px',
            color: '#f0f0f0', fontSize: 13,
            outline: 'none', fontFamily: 'inherit',
          }}
        />
      </div>
    </div>
  )
}

function MiniStat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div>
      <p style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 4px', fontWeight: 700 }}>
        {label}
      </p>
      <p style={{
        fontSize: highlight ? 20 : 16,
        fontWeight: highlight ? 800 : 700,
        color: highlight ? '#f59e0b' : '#f0f0f0',
        margin: 0, letterSpacing: '-0.02em',
      }}>
        {value}
      </p>
    </div>
  )
}

function ActionButton({ label, onClick, color, busy, variant = 'solid' }: {
  label: string
  onClick: () => void
  color: string
  busy: boolean
  variant?: 'solid' | 'outline'
}) {
  const outline = variant === 'outline'
  return (
    <button onClick={onClick} disabled={busy} style={{
      display: 'block', width: '100%',
      background: outline ? 'transparent' : color,
      border: `1px solid ${outline ? color + '50' : color}`,
      color: outline ? color : '#000',
      padding: '10px 14px', borderRadius: 10,
      fontSize: 13, fontWeight: 800,
      cursor: busy ? 'not-allowed' : 'pointer',
      opacity: busy ? 0.5 : 1,
      marginBottom: 8,
      fontFamily: 'inherit', textAlign: 'center',
    }}>
      {label}
    </button>
  )
}
