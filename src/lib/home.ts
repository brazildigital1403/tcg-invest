/**
 * src/lib/home.ts
 *
 * Funcoes PURAS da Home interna (rota /dashboard-financeiro, aba "Inicio").
 * Nada aqui toca banco nem navegador: o que a Home le e como ela decide o que
 * mostrar fica separado, para dar para testar sem montar a tela.
 *
 * Mockup aprovado pelo Du em 29/11/2026 (direcao A, Cockpit).
 */

export type PontoSerie = { valor: number; recorded_at: string }

export const brl = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

/** "18.472,30", sem o simbolo (o R$ vai em corpo menor na faixa). */
export const numeroBrl = (v: number) =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v || 0)

/** "2026-11-29" -> "29/11". */
export const diaMes = (iso: string) => {
  const [, m, d] = String(iso).slice(0, 10).split('-')
  return d && m ? `${d}/${m}` : ''
}

export const primeiroNome = (nome?: string | null) => {
  const n = (nome || '').trim().split(/\s+/)[0]
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : ''
}

const DIA_MS = 86_400_000
const tsDia = (iso: string) => Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z')

// ─── Faixa de patrimonio ────────────────────────────────────────────────────

/**
 * Ponto de comparacao para a variacao de 7 dias: o ultimo snapshot que tenha
 * 7 dias ou mais de idade em relacao ao mais recente, aceitando ate 3 dias de
 * folga (o cron pode falhar um dia). `serie` vem em ordem DECRESCENTE de data.
 */
export function pontoBase(serie: PontoSerie[]): PontoSerie | null {
  if (serie.length < 2) return null
  const alvo = tsDia(serie[0].recorded_at) - 7 * DIA_MS
  const piso = alvo - 3 * DIA_MS
  for (const p of serie.slice(1)) {
    const t = tsDia(p.recorded_at)
    if (t <= alvo && t >= piso) return p
  }
  return null
}

export type Variacao = { pct: number; abs: number; base: number; desde: string }

/**
 * Variacao de 7 dias. So existe quando nenhuma carta entrou na colecao depois
 * do ponto de comparacao: o snapshot guarda so o valor (nao a contagem), entao
 * carta nova viraria "alta" que e so compra. Sem base confiavel, devolve null e
 * a tela mostra so o valor e a data.
 */
export function variacaoSete(serie: PontoSerie[], cartasNovasDesdeABase: number): Variacao | null {
  const base = pontoBase(serie)
  if (!base || cartasNovasDesdeABase > 0) return null
  const atual = Number(serie[0].valor)
  const antes = Number(base.valor)
  if (!(antes > 0) || !Number.isFinite(atual)) return null
  return { pct: ((atual - antes) / antes) * 100, abs: atual - antes, base: antes, desde: base.recorded_at }
}

export const pctTexto = (v: number, casas = 1) =>
  `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(casas).replace('.', ',')}%`

// ─── Fila "Precisa de voce" ─────────────────────────────────────────────────

/**
 * Tipos de aviso que pedem ACAO de quem le. Status (valorizacao, enviado,
 * recebido, carta_adicionada, novidade, boas_vindas, cancelado) continuam so no
 * sino: a fila filtra o que e acao e o sino segue sendo o historico.
 */
export const TIPOS_ACAO = ['venda', 'interesse', 'mensagem', 'watch_listada', 'avaliacao', 'aviso', 'leilao'] as const

const PLURAL: Record<string, string> = {
  venda: 'vendas para acompanhar',
  interesse: 'pessoas interessadas nos seus anúncios',
  mensagem: 'mensagens novas',
  watch_listada: 'cartas da sua lista apareceram no Mercado',
  avaliacao: 'avaliações esperando você',
  aviso: 'avisos novos',
  leilao: 'avisos de leilão',
}

export type AvisoCru = {
  id: string
  type: string
  title: string | null
  message: string | null
  created_at: string
  data?: { link?: string | null; anuncio_id?: string | null; card_id?: string | null } | null
}

export type ItemFila = {
  chave: string
  tipo: string
  titulo: string
  texto: string | null
  href: string
  ids: string[]
  contagem: number
  /** Id da carta do catalogo (so em watch_listada), para buscar a arte do primeiro item da fila. */
  cardId?: string | null
}

/** Mesmo destino que o sino do AppLayout resolve ao tocar no aviso. */
export function destinoDoAviso(n: AvisoCru): string | null {
  const link = n?.data?.link || (n?.type === 'watch_listada' && n?.data?.anuncio_id ? `/anuncio/${n.data.anuncio_id}` : null)
  return link ? String(link) : null
}

/**
 * O tipo `aviso` e um saco de gatos (medido em 29/11: 201 "Complete o seu endereco", orcamento, pagamento,
 * prazo... junto de "Seu post recebeu apoio", "O mes da sua loja", "Estorno registrado"). So entram na fila
 * os `aviso` cujo titulo pede acao; o resto continua no sino. Lista de PADROES de titulo (sem acento, em
 * minusculas), conservadora de proposito: titulo novo que peca acao nao aparece ate ser incluido aqui, mas
 * segue no sino; o erro contrario (informativo na fila) faria "Precisa de voce" perder o sentido.
 */
const AVISO_PEDE_ACAO = [
  'endereco', 'seu orcamento chegou', 'enviar a sua carta', 'prestes a expirar', 'concluir o pagamento',
  'cnpj', 'saldo baixo', 'plano pro termina', 'ninguem consegue comprar', 'falta um passo',
]
/** Avisos que valem ate a pessoa resolver (um cadastro incompleto nao "vence"). Os demais so entram ate 30 dias. */
const AVISO_PERSISTENTE = ['endereco', 'cnpj', 'falta um passo', 'ninguem consegue comprar']
const JANELA_FILA_MS = 30 * 86_400_000
const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const avisoPedeAcao = (titulo: string | null) => {
  const t = semAcento(titulo || '')
  return AVISO_PEDE_ACAO.some(p => t.includes(p))
}
const avisoPersistente = (titulo: string | null) => {
  const t = semAcento(titulo || '')
  return AVISO_PERSISTENTE.some(p => t.includes(p))
}

/**
 * Agrupa: `aviso` por TITULO (cada titulo e uma coisa diferente a fazer), os demais tipos por tipo (o mais
 * recente de cada grupo manda o destino e o texto). Grupo sem nenhum aviso com destino fica de fora: linha
 * que nao leva a lugar nenhum e ruido. `avisos` vem do mais novo para o mais antigo.
 */
export function montarFila(avisos: AvisoCru[], agora: number = Date.now()): ItemFila[] {
  const grupos = new Map<string, AvisoCru[]>()
  for (const n of avisos) {
    if (!(TIPOS_ACAO as readonly string[]).includes(n.type)) continue
    if (n.type === 'aviso' && !avisoPedeAcao(n.title)) continue
    // Aviso velho que nao persiste deixa de ser "precisa de voce": segue no sino, mas a fila fala do que esta vivo.
    if (agora - new Date(n.created_at).getTime() > JANELA_FILA_MS && !(n.type === 'aviso' && avisoPersistente(n.title))) continue
    const chave = n.type === 'aviso' ? `aviso|${n.title}` : n.type
    const arr = grupos.get(chave) || []
    arr.push(n)
    grupos.set(chave, arr)
  }
  const itens: ItemFila[] = []
  for (const [chave, lista] of grupos) {
    const comLink = lista.find(n => destinoDoAviso(n))
    if (!comLink) continue
    const tipo = comLink.type
    const contagem = lista.length
    // Aviso: o proprio titulo ja diz o que fazer, repetido ou nao. Demais tipos: titulo no singular, ou "N coisas" no plural.
    const proprio = tipo === 'aviso' || contagem === 1
    itens.push({
      chave,
      tipo,
      titulo: proprio ? (comLink.title || PLURAL[tipo]) : `${contagem} ${PLURAL[tipo] || 'avisos novos'}`,
      texto: proprio ? (comLink.message || null) : (comLink.title || null),
      href: destinoDoAviso(comLink)!,
      ids: lista.map(n => n.id),
      contagem,
      cardId: tipo === 'watch_listada' ? (comLink.data?.card_id ?? null) : null,
    })
  }
  // Ordem pelo aviso mais novo de cada grupo (a ordem de insercao do Map ja segue isso).
  return itens
}

// ─── Continuar ticando e meta ───────────────────────────────────────────────

export type SetTicar = {
  set_id: string
  name: string | null
  name_pt: string | null
  logo_url: string | null
  release_date: string | null
  total: number | null
  tenho: number
}

export const nomeDoSet = (s: SetTicar) => (s.name_pt || s.name || s.set_id || '').trim()

/** Sets em andamento (falta carta), do mais perto de fechar para o mais longe. */
export function setsEmAndamento(sets: SetTicar[], max = 3): SetTicar[] {
  return sets
    .filter(s => Number(s.total) > 0 && s.tenho > 0 && s.tenho < Number(s.total))
    .sort((a, b) => b.tenho / Number(b.total) - a.tenho / Number(a.total))
    .slice(0, max)
}

export const percentual = (parte: number, todo: number) => (todo > 0 ? Math.min(100, Math.round((parte / todo) * 100)) : 0)

type MetaBase = { total: number | null; tenho: number | null; concluida_em: string | null }

/** A meta aberta que esta mais perto de fechar. */
export function metaMaisProxima<T extends MetaBase>(metas: T[]): T | null {
  const abertas = metas.filter(m => Number(m.total) > 0 && m.tenho != null && Number(m.tenho) < Number(m.total) && !m.concluida_em)
  if (abertas.length === 0) return null
  return abertas.sort((a, b) => Number(b.tenho) / Number(b.total) - Number(a.tenho) / Number(a.total))[0]
}

// ─── Em movimento ───────────────────────────────────────────────────────────

export type Mover = {
  window_days: number
  direction: 'up' | 'down'
  card_id: string
  name: string
  set_name: string | null
  image_small: string | null
  preco_atual: number | null
  pct: number | null
  slug: string | null
}

/** 3 maiores altas e 2 maiores quedas da janela de 7 dias (a ordem vem da RPC). */
export function escolherMovers(rows: Mover[]): Mover[] {
  const sete = rows.filter(r => r.window_days === 7 && r.preco_atual != null && r.pct != null)
  return [...sete.filter(r => r.direction === 'up').slice(0, 3), ...sete.filter(r => r.direction === 'down').slice(0, 2)]
}

export const limparNomeCarta = (raw: string | null) =>
  (raw || '')
    .replace(/&amp;/g, '&').replace(/&gt;/g, '>').replace(/&lt;/g, '<')
    .replace(/\s*\([^)]*\/[^)]*\)\s*$/, '')
    .trim()

// ─── Club ───────────────────────────────────────────────────────────────────

type EventoMin = { titulo: string; inicio_data: string; fim_data: string; hora_inicio: string | null; status: string }

/** Proximo evento publicado da agenda (hoje ou depois). `hojeIso` e a data de Brasilia. */
export function proximoEvento<T extends EventoMin>(eventos: T[], hojeIso: string): T | null {
  const futuros = eventos
    .filter(e => e.status === 'publicado' && (e.fim_data || e.inicio_data) >= hojeIso)
    .sort((a, b) => (a.inicio_data + (a.hora_inicio || '')).localeCompare(b.inicio_data + (b.hora_inicio || '')))
  return futuros[0] || null
}

// ─── Contexto de medicao ────────────────────────────────────────────────────

/** Faixa de cartas usada nos eventos de analytics (nunca o numero exato). */
export const faixaDeCartas = (n: number): 'zero' | 'ate_10' | 'mais_de_10' => (n <= 0 ? 'zero' : n <= 10 ? 'ate_10' : 'mais_de_10')

// ─── Ativos estaticos que a Home usa (ja existem em public/; nenhum host novo) ───────────────

export const ATIVOS = {
  logoClub: '/amigo-secreto/poke-creators-club.png',
  cartaAmigoSecreto: '/pokecreatorsclub/carta-amigo-secreto.webp',
  cartaAniversariantes: '/pokecreatorsclub/carta-aniversariantes.webp',
  selos: {
    agenda: '/pokecreatorsclub/selo-agenda.webp',
    avisos: '/pokecreatorsclub/selo-avisos.webp',
    feed: '/pokecreatorsclub/selo-feed.webp',
  },
  torneio: '/pokecreatorsclub/torneio/logo.webp',
  // Adesivos 3D do Poke Fan Fest, na paleta da Bynx (hoje so apareciam na campanha encerrada).
  adesivos: {
    colecao: '/eventos/pokefanfest/colecao.png',
    scan: '/eventos/pokefanfest/scan.png',
    dashboard: '/eventos/pokefanfest/dashboard.png',
    sets: '/eventos/pokefanfest/sets.png',
  },
  relatorioRestauracao: '/servicos/relatorio-exemplo/pagina-1-560.webp',
  relatorioPreGrading: '/servicos/relatorio-pre-grading/pagina-1-560.webp',
} as const

// ─── Club ─────────────────────────────────────────────────────────────────────

/** Eventos publicados nos proximos `dias` dias (para o selo da Agenda). */
export function eventosNoPeriodo<T extends { status: string; inicio_data: string; fim_data: string }>(eventos: T[], hojeIso: string, dias = 30): number {
  const fim = new Date(Date.parse(`${hojeIso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)
  return eventos.filter(e => e.status === 'publicado' && (e.fim_data || e.inicio_data) >= hojeIso && e.inicio_data <= fim).length
}

// ─── Leques ──────────────────────────────────────────────────────────────────

/** Cartas com arte (sem repetir a mesma arte) para um leque, na ordem recebida. */
export function cartasComArte<T extends { src?: string | null }>(itens: T[], max: number): T[] {
  const vistas = new Set<string>()
  const out: T[] = []
  for (const it of itens) {
    if (!it.src || vistas.has(it.src)) continue
    vistas.add(it.src)
    out.push(it)
    if (out.length >= max) break
  }
  return out
}
