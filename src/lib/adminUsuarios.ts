/**
 * src/lib/adminUsuarios.ts
 *
 * Regras da area de usuarios do admin, compartilhadas entre rota, lista e ficha. Puro: roda no servidor e no
 * navegador. As VISOES moram aqui para que o numero do topo, a lista e o CSV usem o mesmo predicado.
 * Datas sempre exibidas no horario de Brasilia.
 */
import { normalizeTier, resolvePlan } from '@/lib/plan'

export const FUSO = 'America/Sao_Paulo'
const DIA = 86_400_000

// users.created_at, user_cards.created_at e marketplace.created_at sao timestamp SEM fuso, gravados em UTC:
// sem o 'Z' o navegador le como hora local e um cadastro da noite aparece no dia seguinte.
export function comFuso(raw: string | null | undefined): string | null {
  if (!raw) return null
  if (/([Zz]|[+-]\d{2}(:?\d{2})?)$/.test(raw)) return raw
  return raw.replace(' ', 'T') + 'Z'
}

export function maisRecente(...datas: (string | null | undefined)[]): string | null {
  let melhor: string | null = null
  for (const d of datas) if (d && (!melhor || new Date(d).getTime() > new Date(melhor).getTime())) melhor = d
  return melhor
}

const parte = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, ...o })
export const dataCurta = (iso: string | null) => iso ? parte(iso, { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—'
export const dataLonga = (iso: string | null) => iso ? parte(iso, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'
export const hora = (iso: string | null) => iso ? parte(iso, { hour: '2-digit', minute: '2-digit' }) : ''
export const dataHora = (iso: string | null) => iso ? `${dataCurta(iso)} ${hora(iso)}` : '—'

// Numero do dia no calendario de Brasilia.
const diaNoFuso = (ms: number) => Math.floor(new Date(new Date(ms).toLocaleDateString('en-CA', { timeZone: FUSO }) + 'T00:00:00Z').getTime() / DIA)

/** "há 10 min", "há 4 h", "ontem", "há 3 dias". Conta dias de CALENDARIO: nunca devolve "há 0 dias". */
export function relativo(iso: string | null, agora = Date.now()): string {
  if (!iso) return ''
  const ms = new Date(iso).getTime()
  if (isNaN(ms)) return ''
  const min = Math.floor((agora - ms) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const dias = diaNoFuso(agora) - diaNoFuso(ms)
  if (dias <= 0) return `há ${Math.floor(min / 60)} h`
  if (dias === 1) return 'ontem'
  if (dias < 60) return `há ${dias} dias`
  if (dias < 365) return `há ${Math.floor(dias / 30)} meses`
  const anos = Math.floor(dias / 365)
  return `há ${anos} ${anos === 1 ? 'ano' : 'anos'}`
}

/** Idade curta de uma espera: "5h", "2d". */
export function idadeCurta(iso: string | null, agora = Date.now()): string {
  if (!iso) return ''
  const min = Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60_000))
  if (min < 60) return `${min}min`
  if (min < 1440) return `${Math.floor(min / 60)}h`
  return `${Math.floor(min / 1440)}d`
}

export type PlanoAdmin = 'pro' | 'plus' | 'trial' | 'free'

export interface SituacaoPlano {
  plano_efetivo: PlanoAdmin
  pro_anual: boolean
  pro_vencido: boolean
  trial_days_left: number
}

/** A mesma resolucao do app (resolvePlan): Pro vencido nao aparece como Pro e Plus nao aparece como Free. */
export function situacaoPlano(u: { is_pro?: boolean | null; plano?: string | null; pro_expira_em?: string | null; trial_expires_at?: string | null }): SituacaoPlano {
  const r = resolvePlan(u)
  const tier = normalizeTier(u.plano)
  const vencido = !!u.pro_expira_em && new Date(u.pro_expira_em).getTime() < Date.now() && (!!u.is_pro || tier !== 'free')
  const plano_efetivo: PlanoAdmin = r.isTrial ? 'trial' : r.tier === 'plus' ? 'plus' : r.isPaid ? 'pro' : 'free'
  return { plano_efetivo, pro_anual: r.tier === 'pro_anual', pro_vencido: vencido && !r.isPaid, trial_days_left: r.isTrial ? r.trialDaysLeft : 0 }
}

export interface UsuarioLista extends SituacaoPlano {
  id: string
  email: string
  display_name: string | null
  username: string | null
  city: string | null
  whatsapp: string | null
  is_suspended: boolean
  is_creator: boolean
  created_at: string
  ultima_atividade: string | null
  trial_expires_at: string | null
  pro_expira_em: string | null
  pro_origem: 'assinatura' | 'convite' | null
  marketing_aceito: boolean
  collection_count: number
  graded_count: number
  pastas_count: number
  anuncios_count: number
  lojas_count: number
  tickets_esperando: number
  esperando_desde: string | null
  esperando_ticket_id: string | null
}

export type Visao = 'todos' | 'esperando' | 'trial3' | 'novos' | 'pro' | 'ativos' | 'sumidos30' | 'nunca' | 'trial' | 'free' | 'sumidos90' | 'creators' | 'suspensos'
export type Ordem = 'nome' | 'plano' | 'colecao' | 'atividade' | 'cadastro' | 'espera'
export type Direcao = 'asc' | 'desc'

const diasAtras = (iso: string | null, agora: number) => iso ? (agora - new Date(iso).getTime()) / DIA : null
const trialAte = (u: UsuarioLista, agora: number) => u.trial_expires_at ? (new Date(u.trial_expires_at).getTime() - agora) / DIA : null

export const VISOES: Record<Visao, { rotulo: string; ordem: Ordem; dir: Direcao; vale: (u: UsuarioLista, agora: number) => boolean }> = {
  todos:     { rotulo: 'Todos', ordem: 'cadastro', dir: 'desc', vale: () => true },
  esperando: { rotulo: 'Esperando você', ordem: 'espera', dir: 'asc', vale: u => u.tickets_esperando > 0 },
  trial3:    { rotulo: 'Trial acaba em 3 dias', ordem: 'plano', dir: 'asc', vale: (u, t) => u.plano_efetivo === 'trial' && (trialAte(u, t) ?? 99) <= 3 },
  novos:     { rotulo: 'Novos 7 dias', ordem: 'cadastro', dir: 'desc', vale: (u, t) => (diasAtras(u.created_at, t) ?? 99) <= 7 },
  pro:       { rotulo: 'Pro', ordem: 'cadastro', dir: 'desc', vale: u => u.plano_efetivo === 'pro' },
  ativos:    { rotulo: 'Ativos 7 dias', ordem: 'atividade', dir: 'desc', vale: (u, t) => (diasAtras(u.ultima_atividade, t) ?? 99) <= 7 },
  sumidos30: { rotulo: 'Sumidos 30 dias', ordem: 'atividade', dir: 'desc', vale: (u, t) => (diasAtras(u.ultima_atividade, t) ?? 0) >= 30 },
  nunca:     { rotulo: 'Nunca entrou', ordem: 'cadastro', dir: 'desc', vale: u => !u.ultima_atividade },
  trial:     { rotulo: 'Trial', ordem: 'plano', dir: 'asc', vale: u => u.plano_efetivo === 'trial' },
  free:      { rotulo: 'Free', ordem: 'cadastro', dir: 'desc', vale: u => u.plano_efetivo === 'free' },
  sumidos90: { rotulo: 'Sumidos 90 dias', ordem: 'atividade', dir: 'desc', vale: (u, t) => (diasAtras(u.ultima_atividade, t) ?? 0) >= 90 },
  creators:  { rotulo: 'Creators', ordem: 'cadastro', dir: 'desc', vale: u => u.is_creator },
  suspensos: { rotulo: 'Suspensos', ordem: 'cadastro', dir: 'desc', vale: u => u.is_suspended },
}

const PESO_PLANO: Record<PlanoAdmin, number> = { pro: 3, plus: 2, trial: 1, free: 0 }

export function ordenar(lista: UsuarioLista[], ordem: Ordem, dir: Direcao): UsuarioLista[] {
  const s = dir === 'asc' ? 1 : -1
  const ms = (v: string | null) => v ? new Date(v).getTime() : null
  const valor = (u: UsuarioLista): number | string | null => {
    switch (ordem) {
      case 'nome': return (u.display_name || u.email).toLocaleLowerCase('pt-BR')
      // Dentro do trial o que importa e quem acaba antes.
      case 'plano': return u.plano_efetivo === 'trial' ? ms(u.trial_expires_at) : PESO_PLANO[u.plano_efetivo] * 1e14
      case 'colecao': return u.collection_count
      case 'atividade': return ms(u.ultima_atividade)
      case 'espera': return ms(u.esperando_desde)
      default: return ms(u.created_at)
    }
  }
  return [...lista].sort((a, b) => {
    const x = valor(a), y = valor(b)
    if (x === y) return 0
    if (x === null) return 1
    if (y === null) return -1
    return (x < y ? -1 : 1) * s
  })
}

export const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function casaBusca(u: UsuarioLista, termo: string): boolean {
  const q = semAcento(termo.trim())
  if (!q) return true
  if (q.startsWith('@')) return semAcento(u.username || '').includes(q.slice(1))
  if ([u.display_name, u.email, u.username, u.city].some(v => v && semAcento(v).includes(q))) return true
  const digitos = q.replace(/\D/g, '')
  return digitos.length >= 4 && /^[\d\s()+.-]+$/.test(q) && (u.whatsapp || '').replace(/\D/g, '').includes(digitos)
}

export function linkWhatsApp(numero: string | null): string | null {
  const d = (numero || '').replace(/\D/g, '')
  if (d.length < 10) return null
  return `https://wa.me/${d.length <= 11 ? '55' + d : d}`
}

/** CSV para planilha em portugues: ponto e virgula, BOM e celula que comeca como formula neutralizada. */
export function montarCSV(lista: UsuarioLista[]): string {
  const celula = (v: unknown) => {
    let s = String(v ?? '')
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  const cabecalho = ['Nome', 'E-mail', 'Usuario', 'WhatsApp', 'Cidade', 'Plano', 'Cartas', 'Ultima atividade', 'Cadastro', 'Aceita marketing']
  const linhas = lista.map(u => [
    u.display_name, u.email, u.username, u.whatsapp, u.city, u.plano_efetivo, u.collection_count,
    u.ultima_atividade ? dataHora(u.ultima_atividade) : '', dataHora(u.created_at), u.marketing_aceito ? 'sim' : 'nao',
  ])
  return '﻿' + [cabecalho, ...linhas].map(l => l.map(celula).join(';')).join('\r\n')
}
