// Calendario da trend no Feed do Club (03/12/2026, pedido da Mika, mockup aprovado pelo Du).
// Etapa 1: inscricoes ("Quero participar"), lista de espera, a organizacao monta e publica, e todo
// mundo le, com ou sem conta. Tudo passa pelas funcoes club_trend_* (migration
// 20261203100000_club_trend_calendario.sql); o navegador nunca le tabela.
// Etapa 2: quem tem a vez envia o post (link e imagem) ou avisa que nao consegue postar; a organizacao
// chama alguem da lista de espera (migration 20261203150000_club_trend_etapa2.sql).
// Etapa 3: o calendario alimenta o carrossel de Trends da casa (club_trends_lista) e a organizacao
// le o historico de participacao (migration 20261203170000_club_trend_etapa3.sql).
// Quem participa aparece pelo @ (como no Feed); nome solto so para quem a organizacao digitou.

import { erroFeed } from './feed'

export type Fase = 'inscricoes' | 'montando' | 'publicado'

export type VezPublica = {
  /** AAAA-MM-DD, relogio de Brasilia. */
  dia: string
  /** HH:MM, relogio de Brasilia. */
  hora: string
  arroba: string | null
  nome: string | null
  vaga: boolean
  eu: boolean
  /** So vem na vez de quem esta olhando. */
  id: string | null
  /** 'ausente' so chega para a propria pessoa; para o resto a vez segue 'marcada'. */
  situacao: 'marcada' | 'postou' | 'ausente'
  /** Link do post enviado. */
  post: string | null
  /** Imagem enviada com o post (caminho no bucket club-fotos). */
  imagem: string | null
}

export type TrendAtual = {
  id: string
  titulo: string
  /** Caminho da capa no bucket club-fotos (trendcal/...). */
  capa: string | null
  fase: Fase
  inicio: string
  inscricoes_ate: string | null
  atualizado_em: string | null
  /** Hoje no relogio de Brasilia, vindo do banco. */
  hoje: string
  inscritos: number
  espera: number
  /** Ate 5 @ de quem quer participar, do mais recente para o mais antigo. */
  rostos: string[]
  minha: 'inscrito' | 'espera' | null
  vezes: VezPublica[]
}

export type PessoaOrg = { user_id: string; arroba: string; em: string }
export type VezOrg = {
  dia: string; hora: string; user_id: string | null; arroba: string | null; nome: string | null
  /** Vem do banco; a vez que a tela monta ainda nao tem. */
  id?: string; situacao?: 'marcada' | 'postou' | 'ausente'; post?: string | null; ausente_em?: string | null; motivo?: string | null
}
export type TrendOrg = {
  hoje: string
  trend: {
    id: string; titulo: string; capa: string | null; cal_status: 'inscricoes' | 'publicado' | 'encerrado'
    inicio: string; inscricoes_ate: string | null; atualizado_em: string | null
    horarios: string[]
    inscritos: PessoaOrg[]
    espera: PessoaOrg[]
    vezes: VezOrg[]
  } | null
}

/** Historico de participacao nas trends de calendario (so a organizacao le). */
export type HistoricoTrend = {
  trends: { id: string; titulo: string; inicio: string; cal_status: 'publicado' | 'encerrado'; na_casa?: boolean; vezes: number; postaram: number }[]
  /** atrasou: link enviado mais de 2 horas depois da hora da vez. */
  pessoas: { arroba: string; trends: number; postou: number; atrasou?: number; avisou: number; nao_postou: number; a_postar: number }[]
}

/** Quem ocupa uma vez na montagem: membro (com @), nome digitado ou vaga aberta. */
export type Ocupante =
  | { t: 'membro'; user_id: string; arroba: string }
  | { t: 'nome'; nome: string }
  | { t: 'vaga' }

export const BUCKET_TREND = 'club-fotos'
export const URL_TREND = 'https://bynx.gg/pokecreatorsclub/feed?trend=1'
export const HORARIOS_PADRAO = ['10:00', '15:00', '18:00']

const dataDe = (dia: string) => new Date(`${dia}T12:00:00Z`)
const fmtDia = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
const fmtDiaCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long' })

/** "sexta, 4 de dezembro" (sem o "-feira"). */
export function diaExtenso(dia: string): string {
  return fmtDia.format(dataDe(dia)).replace('-feira', '')
}
/** "Sexta, 4 de dezembro". */
export const diaTitulo = (dia: string) => { const d = diaExtenso(dia); return d.charAt(0).toUpperCase() + d.slice(1) }
/** "4 de dezembro". */
export const diaCurto = (dia: string) => fmtDiaCurto.format(dataDe(dia))

/** "15h" ou "15h30". */
export function horaCurta(hora: string): string {
  const [h, m] = hora.split(':')
  return `${Number(h)}h${m && m !== '00' ? m : ''}`
}

/** "3 de dezembro, às 9h" no relogio de Brasilia. */
export function quandoAtualizou(iso: string): string {
  const d = new Date(iso)
  const dia = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: 'numeric', month: 'long' }).format(d)
  const hm = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  return `${dia}, às ${horaCurta(hm)}`
}

/** "HH:MM" de agora no relogio de Brasilia. */
export function horaBrasilia(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
}

/** Soma dias a uma data AAAA-MM-DD. */
export function somarDias(dia: string, n: number): string {
  const d = dataDe(dia)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Como a pessoa aparece na lista: @ do membro, nome digitado ou "Vaga aberta". */
export function nomeDaVez(v: { arroba: string | null; nome: string | null }): string {
  return v.arroba ? `@${v.arroba}` : v.nome || 'Vaga aberta'
}

/** Agrupa as vezes por dia, na ordem. */
export function porDia<T extends { dia: string }>(vezes: T[]): { dia: string; vezes: T[] }[] {
  const dias: { dia: string; vezes: T[] }[] = []
  for (const v of vezes) {
    const ult = dias[dias.length - 1]
    if (ult && ult.dia === v.dia) ult.vezes.push(v)
    else dias.push({ dia: v.dia, vezes: [v] })
  }
  return dias
}

/**
 * A fila vira calendario: os horarios do dia se repetem, um dia depois do outro, a partir do inicio.
 * A ordem da fila e a unica coisa que a organizacao mexe.
 */
export function gerarVezes(fila: Ocupante[], inicio: string, horarios: string[]): (VezOrg & { ocupante: Ocupante })[] {
  const hs = [...horarios].sort()
  if (!inicio || hs.length === 0) return []
  return fila.map((o, i) => ({
    dia: somarDias(inicio, Math.floor(i / hs.length)),
    hora: hs[i % hs.length],
    user_id: o.t === 'membro' ? o.user_id : null,
    arroba: o.t === 'membro' ? o.arroba : null,
    nome: o.t === 'nome' ? o.nome : null,
    ocupante: o,
  }))
}

/** Texto do calendario para colar no grupo. */
export function textoCalendario(titulo: string, vezes: { dia: string; hora: string; arroba: string | null; nome: string | null }[]): string {
  const blocos = porDia(vezes).map(d => [diaTitulo(d.dia), ...d.vezes.map(v => `${horaCurta(v.hora)} · ${nomeDaVez(v)}`)].join('\n'))
  return [`Calendário da trend: ${titulo}`, ...blocos, `Horários de Brasília. O calendário atualizado fica neste link:\n${URL_TREND}`].join('\n\n')
}

/** Convite para as inscricoes, para colar no grupo. */
export function textoConvite(titulo: string, inicio: string, ate: string | null): string {
  return [
    `Nova trend no Club: ${titulo}.`,
    `Começa em ${diaExtenso(inicio)}.${ate ? ` Quem quiser participar toca em "Quero participar" até ${diaExtenso(ate)}.` : ' Quem quiser participar toca em "Quero participar".'}`,
    URL_TREND,
  ].join('\n\n')
}

/**
 * Pede para o servidor mandar os e-mails dos avisos que a acao acabou de gerar. Nao espera nem
 * mostra erro: o aviso do sino ja saiu, e o que ficar na fila sai na proxima chamada.
 */
export function dispararEmailsTrend(token: string | null | undefined): void {
  if (!token) return
  fetch('/api/pcc/trend/emails', { method: 'POST', headers: { authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {})
}

/** Mensagens das funcoes do banco em texto para a pessoa. */
export function erroTrend(msg?: string | null): string {
  const m = msg || ''
  if (m.includes('nao_logado')) return 'Entre na sua conta para continuar.'
  if (m.includes('nao_membro')) return 'Para participar, entre no Club primeiro.'
  if (m.includes('sem_instagram')) return 'Falta o seu @ do Instagram no cadastro do Club.'
  if (m.includes('sem_papel')) return 'Só a organização do feed pode fazer isso.'
  if (m.includes('trend_nao_encontrada')) return 'Essa trend não está mais aberta.'
  if (m.includes('ja_tem_trend')) return 'Já existe uma trend aberta. Encerre a atual antes de abrir outra.'
  if (m.includes('ja_tem_vez')) return 'Você já tem uma vez no calendário.'
  if (m.includes('ja_publicado')) return 'O calendário já foi publicado. Publique as alterações.'
  if (m.includes('titulo_invalido')) return 'O nome da trend tem de 3 a 60 letras.'
  if (m.includes('data_invalida')) return 'Confira as datas: o começo é de hoje em diante e as inscrições fecham antes do começo.'
  if (m.includes('capa_invalida')) return 'Não deu para usar essa capa. Envie a imagem de novo.'
  if (m.includes('sem_vezes')) return 'Coloque pelo menos uma pessoa no calendário antes de publicar.'
  if (m.includes('vez_repetida')) return 'Tem dois nomes no mesmo dia e horário.'
  if (m.includes('vez_invalida')) return 'Alguma vez do calendário não está certa. Confira os nomes e tente de novo.'
  if (m.includes('vez_nao_encontrada')) return 'Essa vez mudou. Abra o calendário de novo.'
  if (m.includes('ainda_nao')) return 'Dá para enviar o post a partir da hora da sua vez.'
  if (m.includes('nome_solto')) return 'Só entra no calendário quem está no Club. Tire os nomes digitados e publique de novo.'
  if (m.includes('imagem_invalida')) return 'Não deu para usar essa imagem. Envie de novo.'
  if (m.includes('ja_postou')) return 'Você já enviou o post dessa vez.'
  if (m.includes('vez_passou')) return 'Essa vez já passou.'
  if (m.includes('fora_da_espera')) return 'Essa pessoa não está mais na lista de espera.'
  // O post da vez entra pelo Feed: os erros de link sao os de la.
  return erroFeed(msg)
}
