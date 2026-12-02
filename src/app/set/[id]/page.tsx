/**
 * src/app/set/[id]/page.tsx
 *
 * SERVER COMPONENT (S38: SEO Fase 2 — Páginas de Set).
 *
 * Cria uma página indexável por SET de Pokémon TCG. Cobre dois tipos:
 *  1. Sets oficiais: IDs como `sv4`, `base1`, `swsh1` — pegam metadata
 *     de pokemon_sets (logo, name_pt, series, release_date).
 *  2. Sets especiais/Liga-only: IDs como `paf`, `mep`, `par` — fallback usa
 *     o set_name das próprias cartas (já com nome completo, ex: "Black & White").
 *
 * SEO bem feito por set:
 * - Title: "Fenda Paradoxal (Paradox Rift) (2023) — 266 cartas | Bynx"
 * - Description: "Fenda Paradoxal: 266 cartas Pokémon TCG da série
 *   Scarlet & Violet. Valor total catalogado: R$ 8.598,70..."
 * - canonical: https://bynx.gg/set/sv4
 * - OG image: logo do set (quando oficial)
 * - Schema.org CollectionPage + ItemList das primeiras 20 cartas
 *
 * Long-tail SEO esperado: "destinos de paldea", "fenda paradoxal cartas",
 * "set scarlet violet brasil", "lista cartas obsidiana em chamas", etc.
 */

import type { Metadata } from 'next'
import { getServiceSupabase } from '@/lib/supabaseServer'
import { serieExibicao, nomeSetSemCadastro } from '@/lib/setExibicao'
import { notFound, permanentRedirect } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { Fragment, cache } from 'react'
import PublicHeader from '@/components/ui/PublicHeader'
import PublicFooter from '@/components/ui/PublicFooter'
import MercadoLivre from '@/components/ui/MercadoLivre'
import { getMlAfiliadoLink, getMlAfiliadoProdutos } from '@/lib/mlAfiliado'
import Breadcrumb from '@/components/ui/Breadcrumb'
import MarcarAsQueTenho from '@/components/colecao/MarcarAsQueTenho'
import { IconCollection } from '@/components/ui/Icons'
import { numeroSobreTotal } from '@/lib/numeroCarta'

// ISR: regenera a cada 6h. Após o rename dos sets, os títulos precisam
// refletir o nome novo sem esperar 24h; preços/contagens também mudam.
//
// ★ 10/09/2026: era 3600 (1h). A matview `mv_set_index_stats` atualiza de
// hora em hora, mas o dado que ela serve — contagem e valor total do set —
// nao muda de forma que alguem perceba dentro de 6h. Colar o ISR no ciclo da
// matview so pagava write pra reescrever a mesma pagina. Redeploy continua
// furando o ISR, entao subir set novo aparece na hora como sempre.
export const revalidate = 21600

// Mesma contencao da /carta (incidente 29/07/2026): rota dinamica sem teto de
// duracao segurava conexao do Postgres por 300s sob carga.
export const maxDuration = 20

// Sem generateStaticParams o Next trata a rota como on-demand e responde
// `no-store` — o `revalidate` acima nao tem efeito nenhum. Ver o comentario
// longo em carta/[id]/page.tsx. Lista vazia: nada prerenderizado no build
// (zero leitura da tabela de 187 MB), mas cada set visitado fica cacheado.
export async function generateStaticParams() {
  return []
}

export const dynamicParams = true

// ─── Tipos ─────────────────────────────────────────────────────────────────

type SetData = {
  id: string
  name: string
  namePt: string | null
  series: string | null
  printedTotal: number | null
  releaseDate: string | null
  logoUrl: string | null
  isLigaOnly: boolean
  cardsCount: number
  totalValueBrl: number
}

type CardLite = {
  id: string
  slug: string | null
  name: string
  number: string | null
  image_small: string | null
  rarity: string | null
  preco_min: number | null
}

// ─── Fetch server-side (com ISR cache) ─────────────────────────────────────

/**
 * ★ `cache()`: rodava duas vezes por revalidacao (generateMetadata + pagina),
 * e uma das duas consultas bate em `pokemon_cards` -- a view sobre a tabela de
 * 187 MB. Esta e a rota que ja estourou o `statement_timeout` de 8s do
 * `authenticator`; fazer o trabalho duas vezes aqui e o oposto do que se quer.
 */
const fetchSetData = cache(async function fetchSetData(
  id: string,
): Promise<{ set: SetData | null; cards: CardLite[] }> {
  const sb = getServiceSupabase()
  if (!sb) {
    return { set: null, cards: [] }
  }

  // As duas queries nao dependem uma da outra — em serie eram dois RTTs
  // empilhados pra Supabase sa-east-1.
  //
  // O limite era 500, com o comentario "maior set tem ~300 cartas, sobra
  // folga". Envelheceu: em 28/07/2026 tres sets passavam de 500 e 286 cartas
  // estavam INVISIVEIS na pagina do proprio set (mc perdia 266, sv1 13,
  // svp 7). Teto novo em 1000, com folga de 234 sobre o maior set de hoje.
  // Quando encostar de novo, a saida e paginar — nao subir o numero pela
  // terceira vez.
  const [setRes, cardsRes] = await Promise.all([
    sb
      .from('pokemon_sets')
      .select('id, name, name_pt, series, printed_total, release_date, logo_url')
      .eq('id', id)
      .maybeSingle(),
    sb
      .from('pokemon_cards')
      .select('id, slug, name, number, image_small, rarity, preco_min, set_name')
      .eq('set_id', id)
      .order('number', { ascending: true, nullsFirst: false })
      .limit(1000),
  ])

  const officialSet = setRes.data
  const cardsRaw = cardsRes.data

  const cards = (cardsRaw || []) as Array<CardLite & { set_name?: string }>

  if (cards.length === 0 && !officialSet) {
    return { set: null, cards: [] }
  }

  // Determina natureza do set
  const firstSetName = cards[0]?.set_name
  const isLigaOnly = !officialSet

  // Calcula valor total catalogado
  const totalValueBrl = cards.reduce(
    (sum, c) => sum + (Number(c.preco_min) || 0),
    0,
  )

  // Compõe SetData
  const setData: SetData = officialSet
    ? {
        id: officialSet.id,
        name: officialSet.name,
        namePt: officialSet.name_pt,
        series: serieExibicao(officialSet.series),
        printedTotal: officialSet.printed_total,
        releaseDate: officialSet.release_date,
        logoUrl: officialSet.logo_url,
        isLigaOnly: false,
        cardsCount: cards.length,
        totalValueBrl,
      }
    : {
        id,
        name: nomeSetSemCadastro(firstSetName, id),
        namePt: null,
        series: null,
        printedTotal: null,
        releaseDate: null,
        logoUrl: null,
        isLigaOnly,
        cardsCount: cards.length,
        totalValueBrl,
      }

  // Remove o set_name auxiliar antes de retornar
  const cleanCards: CardLite[] = cards.map(({ set_name, ...rest }) => rest)

  return { set: setData, cards: cleanCards }
})

// ─── Set do fornecedor esvaziado pela dedup (14/10/2026) ──────────────────
// Os 71 set_id com prefixo "liga-" eram uma importacao antiga das mesmas cartas
// do set sem prefixo (liga-15b x 15b). A dedup esconde a copia e grava o de->para
// em `dedup_liga_map` (o mesmo mapa que a pagina da carta ja usa). Quando o set
// fica sem carta visivel, a URL antiga vai com 301 para o set onde as cartas
// ficaram, em vez de virar 404. So roda no caminho de "nao achei carta".
// Vale para qualquer set_id que o mapa conheca, nao so os "liga-": a dedup no
// mesmo idioma (cec -> sm12, 14/10/2026) usa o mesmo caminho.
async function destinoDeSetRemovido(id: string): Promise<string | null> {
  const sb = getServiceSupabase()
  if (!sb) return null
  const { data: mapa } = await sb.from('dedup_liga_map').select('cat_id').eq('set_id', id).limit(200)
  const ids = (mapa || []).map(m => m.cat_id).filter(Boolean) as string[]
  if (ids.length === 0) return null
  const { data: cartas } = await sb.from('pokemon_cards').select('set_id').in('id', ids)
  const cont = new Map<string, number>()
  for (const c of cartas || []) if (c.set_id) cont.set(c.set_id, (cont.get(c.set_id) || 0) + 1)
  let melhor: string | null = null
  for (const [setId, n] of cont) if (!melhor || n > (cont.get(melhor) || 0)) melhor = setId
  return melhor && melhor !== id ? melhor : null
}

// ─── Helper ────────────────────────────────────────────────────────────────

const formatBRL = (v: number) =>
  `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`

// ─── generateMetadata (key pro SEO) ────────────────────────────────────────

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const { set } = await fetchSetData(id)

  if (!set || set.cardsCount === 0) {
    return {
      title: 'Set não encontrado',
      description: 'Este set não foi encontrado na Bynx.',
      alternates: { canonical: `https://bynx.gg/set/${id}` },
      robots: { index: false, follow: false },
    }
  }

  // Display name: "Fenda Paradoxal (Paradox Rift)" se tem PT, "Paradox Rift" só
  const displayName = set.namePt ? `${set.namePt} (${set.name})` : set.name

  // Ano: " (2023)" se tem release_date, "" se não
  const yearStr = set.releaseDate ? ` (${set.releaseDate.slice(0, 4)})` : ''

  const title = `${displayName}${yearStr} — ${set.cardsCount} cartas`

  const valueStr =
    set.totalValueBrl > 0
      ? ` Valor total catalogado: ${formatBRL(set.totalValueBrl)}.`
      : ''

  const seriesStr = set.series ? ` da série ${set.series}` : ''

  const description = `${displayName}: ${set.cardsCount} cartas Pokémon TCG${seriesStr}.${valueStr} Veja todas as cartas, preços em reais por variante e adicione à sua coleção na Bynx.`

  // Imagem: opengraph-image.tsx / twitter-image.tsx desta pasta. Antes era o
  // logo do set, que o WhatsApp cortava (formato largo) ou o og-image generico.
  return {
    title,
    description,
    alternates: { canonical: `https://bynx.gg/set/${id}` },
    openGraph: {
      title: `${title} | Bynx`,
      description,
      url: `https://bynx.gg/set/${id}`,
      type: 'website',
      siteName: 'Bynx',
      locale: 'pt_BR',
    },
    twitter: {
      card: 'summary_large_image',
      site: '@bynxgg',
      title: `${title} | Bynx`,
      description,
    },
  }
}

// ─── Page Component ────────────────────────────────────────────────────────

export default async function SetPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { set, cards } = await fetchSetData(id)

  if (!set || cards.length === 0) {
    const destino = await destinoDeSetRemovido(id)
    if (destino) permanentRedirect(`/set/${destino}`)
    notFound()
  }

  // Link de afiliado do Mercado Livre (lacrado deste set; cai no 'default' se nao houver)
  const mlLink = await getMlAfiliadoLink(set.id)
  const mlProdutos = await getMlAfiliadoProdutos(set.id)

  // ─── Schema.org CollectionPage + ItemList (rich snippet no Google) ─
  const collectionSchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: set.namePt || set.name,
    description: `Set ${set.name} com ${set.cardsCount} cartas Pokémon TCG`,
    url: `https://bynx.gg/set/${set.id}`,
    inLanguage: 'pt-BR',
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: set.cardsCount,
      // Limit 20: rich snippet do Google mostra até 10, vamos com 20 pra
      // dar mais sinal de hierarquia sem sobrecarregar payload.
      itemListElement: cards.slice(0, 20).map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `https://bynx.gg/carta/${c.slug || c.id}`,
        name: c.name,
      })),
    },
  }

  // Trilha (breadcrumb): Inicio > Pokedex > Set
  const breadcrumbItems: { name: string; href: string }[] = [
    { name: 'Início', href: '/' },
    { name: 'Sets', href: '/set' },
    { name: set.namePt || set.name, href: `/set/${set.id}` },
  ]

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: `https://bynx.gg${it.href}`,
    })),
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />

      <div
        style={{
          minHeight: '100vh',
          background: '#080a0f',
          color: '#f0f0f0',
          fontFamily: "'DM Sans', system-ui, sans-serif",
        }}
      >
        <PublicHeader />

        <main className="bx-gutter" style={{ maxWidth: 1100, margin: '0 auto', padding: '32px 20px 80px' }}>
          <Breadcrumb items={breadcrumbItems} />
          {/* Hero do set */}
          <div
            style={{
              display: 'flex',
              gap: 24,
              marginBottom: 32,
              alignItems: 'center',
              flexWrap: 'wrap',
              padding: '24px 0',
              borderBottom: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            {set.logoUrl && (
              <img
                src={set.logoUrl}
                alt={'Logo do set ' + (set.namePt || set.name) + ' — Pokémon TCG'}
                style={{
                  height: 80,
                  maxWidth: 200,
                  objectFit: 'contain',
                  filter: 'drop-shadow(0 0 24px rgba(245,158,11,0.2))',
                }}
              />
            )}
            <div style={{ flex: 1, minWidth: 240 }}>
              <h1
                style={{
                  fontSize: 36,
                  fontWeight: 900,
                  letterSpacing: '-0.04em',
                  marginBottom: 6,
                  lineHeight: 1.1,
                }}
              >
                {set.namePt || set.name}
              </h1>
              {set.namePt && (
                <p
                  style={{
                    fontSize: 15,
                    color: 'rgba(255,255,255,0.5)',
                    marginBottom: 10,
                  }}
                >
                  {set.name}
                </p>
              )}
              <p
                style={{
                  fontSize: 13,
                  color: 'rgba(255,255,255,0.55)',
                  marginBottom: 8,
                }}
              >
                {set.cardsCount} cartas
                {set.series ? ` · ${set.series}` : ''}
                {set.releaseDate ? ` · ${set.releaseDate.slice(0, 4)}` : ''}
                {set.isLigaOnly ? ' · Coleção especial' : ''}
              </p>
              {set.totalValueBrl > 0 && (
                <p
                  style={{
                    fontSize: 14,
                    color: '#f59e0b',
                    fontWeight: 800,
                    marginTop: 8,
                  }}
                >
                  Valor total catalogado: {formatBRL(set.totalValueBrl)}
                </p>
              )}
            </div>
            {/* Progresso e "Marcar as que tenho": so no cliente, so logado. Nao toca em cache nem SEO. */}
            <MarcarAsQueTenho setId={set.id} total={set.cardsCount} />
          </div>

          {/* Grid de cartas (ML afiliado entra na 2a linha, via Fragment abaixo) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
              gap: 14,
            }}
          >
            {cards.map((card, idx) => (
              <Fragment key={card.id}>
                {idx === 6 && mlLink && (
                  <div style={{ gridColumn: '1 / -1', margin: '6px 0' }}>
                    <MercadoLivre
                      variante="card"
                      url={mlLink.url}
                      titulo={mlLink.titulo}
                      subtitulo={mlLink.subtitulo}
                      produtos={mlProdutos}
                    />
                  </div>
                )}
                <Link
                  key={card.id}
                href={`/carta/${card.slug || card.id}`}
                style={{
                  textDecoration: 'none',
                  color: 'inherit',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 12,
                  padding: 10,
                  display: 'block',
                  transition: 'transform 0.15s ease, border-color 0.15s ease',
                }}
              >
                {card.image_small ? (
                  /* next/image: esta grade chega a 766 cartas num set so. As
                     cartas do nosso storage do Supabase ja sao JPEG de ~350 px
                     (31-37 KB) e o otimizador entregava 22-27 KB — o ganho era
                     pequeno e cada imagem era cobrada como transformacao. Por
                     isso `unoptimized` so nessas (02/12/2026). As do
                     pokemontcg.io seguem otimizadas: o original de la e PNG de
                     ~162 KB. Continua lazy — so as visiveis baixam. */
                  <Image
                    src={card.image_small}
                    alt={card.name + (card.number ? ' ' + numeroSobreTotal(card.number, set.printedTotal) : '') + ' — ' + (set.namePt || set.name)}
                    width={245}
                    height={342}
                    unoptimized={card.image_small.includes('/storage/v1/object/public/')}
                    loading="lazy"
                    sizes="(max-width: 768px) 30vw, 160px"
                    style={{
                      width: '100%',
                      height: 'auto',
                      borderRadius: 8,
                      display: 'block',
                      marginBottom: 8,
                      aspectRatio: '63/88',
                      objectFit: 'cover',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      aspectRatio: '63/88',
                      borderRadius: 8,
                      marginBottom: 8,
                      background: 'rgba(255,255,255,0.04)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 32,
                      opacity: 0.3,
                    }}
                  >
                    <IconCollection size={30} color="rgba(255,255,255,0.3)" />
                  </div>
                )}
                <p
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    marginBottom: 2,
                    lineHeight: 1.2,
                  }}
                >
                  {card.name}
                </p>
                <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>
                  {card.number && set.printedTotal
                    ? numeroSobreTotal(card.number, set.printedTotal)
                    : card.number
                      ? `#${card.number}`
                      : ''}
                  {card.rarity ? ` · ${card.rarity}` : ''}
                </p>
                {card.preco_min && Number(card.preco_min) > 0 && (
                  <p
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: '#60a5fa',
                      marginTop: 4,
                    }}
                  >
                    {formatBRL(Number(card.preco_min))}
                  </p>
                )}
                </Link>
              </Fragment>
            ))}
            {cards.length <= 6 && mlLink && (
              <div style={{ gridColumn: '1 / -1', margin: '6px 0' }}>
                <MercadoLivre
                  variante="card"
                  url={mlLink.url}
                  titulo={mlLink.titulo}
                  subtitulo={mlLink.subtitulo}
                  produtos={mlProdutos}
                />
              </div>
            )}
          </div>

          {/* CTA footer */}
          <div
            style={{
              textAlign: 'center',
              paddingTop: 48,
              marginTop: 32,
              borderTop: '1px solid rgba(255,255,255,0.06)',
            }}
          >
            <p
              style={{
                fontSize: 13,
                color: 'rgba(255,255,255,0.3)',
                marginBottom: 14,
              }}
            >
              Gerencie toda sua coleção {set.namePt || set.name} como portfólio
              financeiro
            </p>
            <Link
              href={`/?auth=signup&next=${encodeURIComponent(`/set/${set.id}`)}`}
              style={{
                background: 'linear-gradient(135deg, #f59e0b, #ef4444)',
                color: '#000',
                padding: '12px 28px',
                borderRadius: 12,
                fontWeight: 700,
                fontSize: 14,
                textDecoration: 'none',
                display: 'inline-block',
              }}
            >
              Criar conta grátis na Bynx →
            </Link>
          </div>
        </main>
        <PublicFooter />
      </div>
    </>
  )
}
