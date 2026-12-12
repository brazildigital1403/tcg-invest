// Trends do Poke Creators Club (11/11/2026, mockup "Trends na home"). A home mostra o
// que o grupo esta fazendo agora: cada trend e um carrossel com o post de cada
// creator, na ordem combinada. O navegador nunca le as tabelas: tudo vem da funcao
// club_trends_lista (leitura publica, so do que esta publicado).

/** Carta favorita do creator (trend Treinadores). */
export type TrendCarta = { nome: string; imagem: string | null; slug?: string | null; id?: string | null }

export type TrendPost = {
  nome: string
  /** Nome da pessoa por tras do perfil, quando e diferente do nome do card. */
  pessoa: string | null
  /** 'video' vem das trends de calendario: post fora do Instagram (TikTok, YouTube, Twitch). */
  tipo: 'post' | 'reel' | 'video'
  link: string
  /** Caminho da capa no bucket club-fotos; sem capa, o card usa a inicial do nome. */
  capa: string | null
  /** As 3 cartas em ordem; posicao sem nome vem null (a tela mostra a carta virada). */
  cartas?: (TrendCarta | null)[] | null
}

export type Trend = {
  id: string
  slug: string
  titulo: string
  /** Rotulo curto do chip e do filtro (Halloween). */
  tema: string
  postaram: number
  total: number
  /** Quem ainda vai postar: aparece so como nome, no ultimo card. */
  aguardando: string[]
  posts: TrendPost[]
}

export const BUCKET_CAPAS = 'club-fotos'

/** So abre link das quatro redes vindo do banco (as trends de calendario trazem as outras tres); o resto vira "sem link". */
export const linkSeguro = (url: string) => /^https:\/\/(www\.)?(instagram\.com|tiktok\.com|youtube\.com|twitch\.tv)\//.test(url) ? url : null

/** Nome da rede do link, para o texto de acessibilidade. */
export const redeDoLink = (url: string) => /tiktok\.com/.test(url) ? 'TikTok' : /youtube\.com/.test(url) ? 'YouTube' : /twitch\.tv/.test(url) ? 'Twitch' : 'Instagram'
