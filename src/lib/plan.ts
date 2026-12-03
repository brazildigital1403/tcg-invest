// src/lib/plan.ts
// Fonte UNICA de verdade dos planos da Bynx.
// PURO: nao importa supabase nem nada de DB -> usavel no server e no client, e testavel.
// Tiers canonicos: free | plus | pro | pro_anual
// Aliases legados aceitos no campo users.plano: 'mensal' -> pro, 'anual' -> pro_anual.

export type PlanTier = 'free' | 'plus' | 'pro' | 'pro_anual'

export interface PlanCaps {
  tier: PlanTier
  label: string
  isPaid: boolean              // plus, pro, pro_anual
  isPro: boolean               // features Pro de verdade: pro, pro_anual (e trial)
  limiteCartas: number         // soft cap de cartas na colecao
  limitePastas: number         // pastas (fichario)
  limiteAnuncios: number       // anuncios ativos no marketplace
  podeDashboard: boolean       // tela Dashboard
  catalogoCompleto: boolean    // catalogo LOGADO in-app completo (Pokedex hoje; vale por jogo — publica nao e afetada)
  podeExportar: boolean        // exportar PDF / CSV
  /**
   * Creditos de Scan IA por mes. Infinity = ilimitado.
   *
   * ★ ATENCAO: este campo e DOCUMENTACAO, nao o gate. Quem decide de verdade e
   * a funcao `scan_cota_mensal(plano, is_pro, pro_expira_em, trial_expires_at)`
   * no Postgres, chamada por `decrement_scan_credits`, `get_scan_status` e
   * `restore_scan_credit`. Mudar o numero aqui NAO libera nem bloqueia nada.
   *
   * Ate 20/09/2026 a matriz vivia copiada nas tres funcoes e o Plus nao estava
   * em nenhuma — foi assim que ele nasceu pago e sem Scan. Se mudar a cota,
   * mude na funcao do banco e reflita aqui, nesta ordem.
   */
  scansMes: number
  separadoresLiberados: boolean// separadores liberados (vs avulso)
  masterSetsLiberados: boolean // todos os Master Sets liberados (vs avulso)
  paginasLendariasLiberadas: boolean // Paginas Lendarias (fundo continuo) liberadas (vs avulso)
  /**
   * Medicoes da previa de centralizacao (/centralizacao) por 24 h corridas.
   * Infinity = ilimitado. O gate de verdade e a rota /api/centralizacao, que le
   * este numero. Decisao do Du (12/10/2026): 20 por dia, ilimitado no Pro.
   */
  centralizacaoDia: number
}

// Precos de referencia (centralizados; a UI e o Stripe leem daqui)
export const PLAN_PRECOS = {
  plus:      { mensal: 14.90 },
  pro:       { mensal: 29.90 },
  pro_anual: { anual:  249.00 },
} as const

const MATRIZ: Record<PlanTier, Omit<PlanCaps, 'tier'>> = {
  free: {
    label: 'Grátis',
    isPaid: false, isPro: false,
    limiteCartas: 100, limitePastas: 1, limiteAnuncios: 3,
    // ★ 21/09/2026 (decisao do Du): Pokedex completa liberada no Gratis. A trava
    //   era uma parede de papel -- as paginas publicas (/pokemon, /set, /carta)
    //   sempre mostraram o catalogo inteiro sem login, entao quem se cadastrava
    //   no Gratis via MENOS que um visitante deslogado. E a Pokedex e ferramenta
    //   de ATIVACAO: termina em "+ Adicionar a Colecao", e a trava bloqueava
    //   antes das cartas aparecerem -- justo o gargalo medido (mediana de 1
    //   carta). O gate em pokedex/page.tsx segue no lugar: fechar de novo e
    //   trocar este true por false. Baseline em scratchpad/tenho-falta.
    // ★ 29/11/2026 (decisao do Du): a Home interna (Inicio, /dashboard-financeiro) abre para TODOS.
    //   Era false e a tela redirecionava o Gratis para a Colecao. Gate so DENTRO de modulo (o Historico),
    //   como convite. Reverter a tela inteira nao e trocar este valor: os 5 pontos que liam o campo sairam.
    podeDashboard: true, catalogoCompleto: true, podeExportar: false,
    scansMes: 0, separadoresLiberados: false, masterSetsLiberados: false,
    paginasLendariasLiberadas: false,
    centralizacaoDia: 20,
  },
  plus: {
    label: 'Plus',
    isPaid: true, isPro: false,
    limiteCartas: 500, limitePastas: Infinity, limiteAnuncios: Infinity,
    podeDashboard: true, catalogoCompleto: true, podeExportar: false,
    // ★ 20/09/2026: o Plus passou a ter Scan. Era 0, e o plano de ENTRADA sem
    //   a feature que da nome a tela principal era o erro de empacotamento
    //   mais caro do produto — no mercado o scan e isca.
    //   A cota e de 100 SCANS, nao cartas: uma foto com varias cartas conta
    //   um scan so (a rota scan-cards debita uma vez por requisicao).
    scansMes: 100, separadoresLiberados: false, masterSetsLiberados: false,
    paginasLendariasLiberadas: false,
    centralizacaoDia: 20,
  },
  pro: {
    label: 'Pro',
    isPaid: true, isPro: true,
    limiteCartas: Infinity, limitePastas: Infinity, limiteAnuncios: Infinity,
    podeDashboard: true, catalogoCompleto: true, podeExportar: true,
    scansMes: Infinity, separadoresLiberados: true, masterSetsLiberados: false,
    paginasLendariasLiberadas: false,
    centralizacaoDia: Infinity,
  },
  pro_anual: {
    label: 'Pro Anual',
    isPaid: true, isPro: true,
    limiteCartas: Infinity, limitePastas: Infinity, limiteAnuncios: Infinity,
    podeDashboard: true, catalogoCompleto: true, podeExportar: true,
    scansMes: Infinity, separadoresLiberados: true, masterSetsLiberados: true,
    paginasLendariasLiberadas: true,
    centralizacaoDia: Infinity,
  },
}

// Normaliza o valor cru de users.plano (incl. aliases legados) -> tier canonico.
export function normalizeTier(plano: string | null | undefined): PlanTier {
  switch ((plano || '').toLowerCase().trim()) {
    case 'plus': return 'plus'
    case 'pro':
    case 'mensal': return 'pro'
    case 'pro_anual':
    case 'anual': return 'pro_anual'
    default: return 'free'
  }
}

// Capabilities de um tier.
export function getPlanCaps(tier: PlanTier): PlanCaps {
  return { tier, ...MATRIZ[tier] }
}

// Valor de users.plano ao CONCEDER Pro pelo admin. Quem ja e anual (e nao venceu) continua anual, qualquer
// que seja o prazo somado: ate 03/12/2026 dar 1 mes rebaixava para mensal e tirava os beneficios do anual.
export function planoAoConceder(
  row: { plano?: string | null; pro_expira_em?: string | null },
  meses: number,
): string {
  const vencido = row.pro_expira_em ? new Date(row.pro_expira_em).getTime() < Date.now() : false
  if (!vencido && normalizeTier(row.plano) === 'pro_anual') return row.plano as string
  return meses >= 12 ? 'anual' : 'mensal'
}

export interface ResolvedPlan {
  caps: PlanCaps
  tier: PlanTier
  isTrial: boolean
  trialDaysLeft: number
  isPaid: boolean
  isPro: boolean
}

// Resolve a partir de uma linha crua de users.
// Regra do trial reverso: durante o trial ativo, acesso Pro COMPLETO (caps de 'pro').
export function resolvePlan(row: {
  is_pro?: boolean | null
  plano?: string | null
  pro_expira_em?: string | null
  trial_expires_at?: string | null
} | null | undefined): ResolvedPlan {
  const now = Date.now()
  const tier = normalizeTier(row?.plano)
  const expirou = row?.pro_expira_em ? new Date(row.pro_expira_em).getTime() < now : false

  // 1) Plano pago ativo (plus, pro, pro_anual) e nao expirado.
  //    Plus e pago com is_pro=false -> por isso a chave e o `plano`, nao o is_pro.
  if (tier !== 'free' && !expirou) {
    const caps = getPlanCaps(tier)
    return { caps, tier, isTrial: false, trialDaysLeft: 0, isPaid: true, isPro: caps.isPro }
  }

  // 2) Compat: is_pro=true sem plano canonico (grant manual antigo) -> trata como pro
  if (row?.is_pro && !expirou && tier === 'free') {
    const caps = getPlanCaps('pro')
    return { caps, tier: 'pro', isTrial: false, trialDaysLeft: 0, isPaid: true, isPro: true }
  }

  // 3) Trial reverso ativo -> Pro completo
  //    ★ Menos no Scan: o banco da 10/mes ao trial (scan_cota_mensal), nao
  //      ilimitado. Como `scansMes` aqui e so documentacao, o caps de 'pro'
  //      abaixo diz Infinity e quem manda e a funcao do Postgres.
  if (row?.trial_expires_at) {
    const exp = new Date(row.trial_expires_at).getTime()
    if (exp > now) {
      const daysLeft = Math.ceil((exp - now) / 86400000)
      const caps = getPlanCaps('pro')
      return { caps, tier: 'pro', isTrial: true, trialDaysLeft: daysLeft, isPaid: false, isPro: true }
    }
  }

  // 4) Free
  const caps = getPlanCaps('free')
  return { caps, tier: 'free', isTrial: false, trialDaysLeft: 0, isPaid: false, isPro: false }
}
