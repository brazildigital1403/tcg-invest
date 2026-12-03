/**
 * src/lib/adminFicha.ts
 *
 * Formato do que a ficha do usuario (/admin/users/[id]) recebe das rotas. Puro: rota e tela leem daqui.
 */
import type { SituacaoPlano } from '@/lib/adminUsuarios'
import type { CadastroClub } from '@/lib/pcc/membro'

export interface FichaUsuario extends SituacaoPlano {
  id: string
  email: string
  display_name: string | null
  username: string | null
  city: string | null
  whatsapp: string | null
  instagram: string | null
  tiktok: string | null
  idade: number | null
  /** Ja chega mascarado: o CPF inteiro nao sai do servidor. */
  cpf_mascarado: string | null
  endereco: string | null
  perfil_publico: boolean
  created_at: string
  ultima_atividade: string | null
  ultimo_login: string | null
  plano: string | null
  is_pro: boolean
  trial_expires_at: string | null
  pro_expira_em: string | null
  pro_origem: 'assinatura' | 'convite' | null
  /** Link do painel da Stripe; so existe quando ha assinatura gravada. */
  assinatura_link: string | null
  is_suspended: boolean
  suspended_at: string | null
  suspended_reason: string | null
  separadores_desbloqueado: boolean
  scan_creditos: number
  scan_mensal_usados: number
  /** -1 e ilimitado; null quando o banco nao respondeu. */
  scan_cota: number | null
  marketing_aceito: boolean
  origem_cadastro: string | null
}

export interface FichaTicket {
  id: string
  assunto: string | null
  status: string
  criado_em: string
  ultima_em: string | null
  vez: 'sua' | 'dele' | 'encerrado'
  /** Mensagem mais antiga da pessoa ainda sem resposta. */
  desde: string | null
}

export interface FichaPedido {
  id: string
  numero: number | null
  papel: 'compra' | 'venda'
  item: string | null
  status: string
  valor_cents: number
  reembolsado_cents: number
  criado_em: string
  pago_em: string | null
  enviado_em: string | null
  rastreio: string | null
  disputa: boolean
}

export interface FichaLoja { id: string; nome: string; slug: string | null; plano: string | null; status: string | null }

export interface Ficha {
  user: FichaUsuario
  resumo: { cartas: number; graduadas: number; pastas: number; anuncios_ativos: number; anuncios_total: number }
  tickets: FichaTicket[]
  pedidos: FichaPedido[]
  lojas: FichaLoja[]
  ultimo_email_pro: string | null
  /** null: o banco nao respondeu, e o bloco do Club some. */
  club: CadastroClub | null
}

export type GrupoEvento = 'colecao' | 'dinheiro' | 'suporte' | 'email' | 'outros'

export interface Evento {
  tipo: 'carta' | 'pasta' | 'anuncio' | 'compra' | 'venda' | 'ticket' | 'mensagem' | 'email' | 'indicacao' | 'watchlist'
  grupo: GrupoEvento
  quando: string
  titulo: string
  detalhe?: string
  /** Destino do toque: uma tela ou uma aba da propria ficha. */
  href?: string
  aba?: 'colecao' | 'negocios' | 'suporte'
}

export const PEDIDO_STATUS: Record<string, string> = {
  aguardando_pagamento: 'Aguardando pagamento',
  pago: 'Pago, sem envio',
  cancelando: 'Cancelando',
  enviado: 'Enviado',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
  reembolsado: 'Reembolsado',
}

/** Pedidos em que o dinheiro entrou e nao voltou. */
export const PEDIDO_PAGO = ['pago', 'cancelando', 'enviado', 'entregue']

export const TICKET_ENCERRADO = ['resolved', 'closed']
