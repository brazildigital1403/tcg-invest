'use client'

/**
 * CardItem — Componente padrão de exibição de carta Pokémon
 * Usado em: Minha Coleção, Anunciar, Marketplace, Pokédex
 */

import { ReactNode } from 'react'
import Image from 'next/image'
import { GRADUADORA_MAP, isNotaTop, notaCurta } from '@/lib/graduadoras'
import { IconHistory, IconShield } from '@/components/ui/Icons'
import { ehVerificada } from '@/lib/origemCarta'
import { CAMPO_VALOR } from '@/lib/calcPatrimonio'
import { numeroSobreTotal } from '@/lib/numeroCarta'

// Rotulo de set para exibicao: troca o prefixo "Liga BR" por "Set"
// "Liga BR — MEP" -> "Set MEP" ; "Liga BR" -> "Set" ; demais nomes inalterados
function setLabel(s?: string | null): string {
  if (!s) return ''
  return s.replace(/^Liga BR\s*[—-]\s*/i, 'Set ').replace(/^Liga BR\b/i, 'Set')
}

export interface CardPrice {
  preco_normal?: any
  preco_min?: any
  preco_medio?: any
  preco_max?: any
  preco_foil?: any
  preco_foil_min?: any
  preco_foil_medio?: any
  preco_foil_max?: any
  preco_promo?: any
  preco_promo_min?: any
  preco_promo_medio?: any
  preco_promo_max?: any
  preco_reverse?: any
  preco_reverse_min?: any
  preco_reverse_medio?: any
  preco_reverse_max?: any
  preco_pokeball?: any
  preco_pokeball_min?: any
  preco_pokeball_medio?: any
  preco_pokeball_max?: any
  price_usd_normal?: any
  price_usd_holofoil?: any
  price_usd_reverse?: any
  price_eur_normal?: any
  price_eur_holofoil?: any
}

export interface CardItemData {
  id: string
  card_name?: string
  name?: string // pokemon_cards format
  card_id?: string
  number?: string // pokemon_cards format
  card_image?: string
  image_small?: string // pokemon_cards format
  image_large?: string
  rarity?: string
  set_name?: string
  set_total?: number | string
  quantity?: number
  variante?: string
  idioma?: string
  condicoes?: Record<string, number> | null
  price?: CardPrice // joined price data
  /** Selo de graduadora (PSA/BGS/CGC/...) — slug que indexa `GRADUADORA_MAP`. */
  graduada?: boolean | null
  graduadora?: string | null
  nota?: number | null
  black_label?: boolean
  valor_graduada?: number | null
  /**
   * Ultima venda REGISTRADA da carta — preco realizado, nao pedido.
   *
   * Opcional de proposito: a maioria das cartas nao tem esse dado, e a linha
   * some quando falta (grade cheia de "—" parece produto quebrado). Nunca
   * misturar com preco_medio: um e o que pediram, o outro e o que pagaram.
   *
   * Nao pressupor que toda carta com isto tambem tem preco do Liga (variante
   * `availableVariants`) — ha carta com um e sem o outro. Por isso renderiza
   * como bloco proprio, nao colado na tabela de variantes.
   */
  ultima_venda?: UltimaVenda | null
  /**
   * De onde a carta veio: `declarada` (o dono informou), `scan` ou `compra`.
   * As duas ultimas ganham o selo de verificada — ver `src/lib/origemCarta.ts`.
   * Ausente em carta de catalogo (Pokedex, Metas), que nao e de ninguem.
   */
  origem?: string | null
  origem_em?: string | null
}

export interface UltimaVenda {
  /** Em CENTAVOS (espelha `ultima_venda_cents` do banco) — dividir por 100 antes de formatar. */
  valor?: any
  variante?: string | null
  condicao?: string | null
  idioma?: string | null
  /**
   * Quando o VALOR mudou pela ultima vez na nossa observacao — nao a data da
   * venda, que a origem nao expoe. E a unica coisa honesta que temos pra dizer
   * ao usuario quao recente e o numero.
   */
  atualizado_em?: string | null
}

/**
 * Monta o objeto `ultima_venda` a partir de uma row flat do banco
 * (`ultima_venda_cents`, `ultima_venda_variante`, ...), do jeito que
 * `pokemon_cards`/`user_cards` joined devolvem. Centralizado aqui pra quem
 * chama <CardItem> nao repetir os 5 nomes de campo em 3 lugares diferentes
 * e divergir com o tempo.
 */
export function montarUltimaVenda(row: any): UltimaVenda | null {
  if (row?.ultima_venda_cents == null) return null
  return {
    valor: row.ultima_venda_cents,
    variante: row.ultima_venda_variante ?? null,
    condicao: row.ultima_venda_condicao ?? null,
    idioma: row.ultima_venda_idioma ?? null,
    atualizado_em: row.ultima_venda_atualizado_em ?? null,
  }
}

interface CardItemProps {
  card: CardItemData
  // Modo de exibição
  mode?: 'collection' | 'select' | 'readonly'
  // Variante atual
  variante?: string
  onVarianteChange?: (variante: string) => void
  // Quantidade
  onQuantityChange?: (delta: number) => void
  // Seleção (modo select)
  selected?: boolean
  onSelect?: () => void
  // Remoção
  // onRemove saiu: excluir carta agora e so pelo CardDetailModal (botao
  // "Remover"). Ver o comentario na linha da quantidade, mais abaixo.
  // Extra badge ou ação
  badge?: ReactNode
  // Slot extra no rodapé do card (ex: editor de condição)
  footerSlot?: ReactNode
  /**
   * Mostra a variante ao lado do número. Quem chama liga isto quando a MESMA
   * carta aparece na listagem em mais de uma pilha -- aí os dois cartões ficam
   * com nome, número, arte e selo de idioma idênticos, e o único sinal era o
   * ponto de 7px na mini-tabela de preços. Pilhas separadas por variante só
   * existem desde 14/10/2026.
   */
  marcarVariante?: boolean
  // Câmbio para estimativas USD/EUR
  exchangeRate?: { usd: number; eur: number }
  // Esconde a mini-tabela de variantes/preço (fica só o badge de preço na
  // imagem). Usar quando o card renderiza estreito demais pros 242px que a
  // tabela precisa (ex: grade de 2 colunas da Pokedex em mobile) -- ali ela
  // cortava sem nenhuma pista de que dava pra arrastar (auditoria 02/08/2026).
  hidePriceTable?: boolean
  // Esconde o selo de idioma. O selo assume 'pt' quando a carta nao tem
  // idioma, o que e certo para carta da colecao, mas errado para carta que a
  // pessoa NAO tem (grade das Metas: "PT" aparecia ate em meta so em japones).
  ocultarIdioma?: boolean
  // Esconde a linha "Sem preço disponível". Opcional, default false (nada
  // muda para quem ja usa o CardItem). Usar quando o valor da carta vem por
  // outro slot e a linha contradiz a tela — caso da vitrine de leiloes, em
  // que o lance atual entra pelo `badge` e o relogio pelo `footerSlot`.
  ocultarSemPreco?: boolean
}

// ── Utilitários ──────────────────────────────────────────────────────────────

const n = (v: any): number | null => {
  const f = parseFloat(String(v))
  return isNaN(f) || f <= 0 ? null : f
}

const fmt = (v: any): string | null => {
  const num = n(v)
  if (!num) return null
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(num)
}

// Valor compacto sem simbolo (mini-tabela de precos, evita encavalar valores expressivos)
const fmtC = (v: any): string | null => {
  const num = n(v)
  if (!num) return null
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num)
}

const rarityColor = (r: string) => {
  if (!r) return null
  if (r.includes('Secret') || r.includes('Special') || r.includes('Hyper')) return '#f59e0b'
  if (r.includes('Holo') || r.includes('Ultra') || r.includes('Rainbow') || r.includes('Full Art')) return '#a855f7'
  if (r.includes('Rare')) return '#60a5fa'
  return null
}

// Qual dos tres valores da faixa representa a carta. A REGRA vive em
// lib/calcPatrimonio (CAMPO_VALOR) -- aqui so se le, nunca se decide.
// A cascata de USD/EUR abaixo continua local de proposito: ela escolhe a
// cotacao POR VARIANTE (foil -> holofoil, reverse -> reverse), nuance que a
// lib de patrimonio nao tem.
const valorDaFaixa = (f: { min: number | null; med: number | null; max: number | null }) =>
  CAMPO_VALOR === 'min' ? f.min : CAMPO_VALOR === 'max' ? f.max : f.med

const VARIANTS = [
  { key: 'normal', label: 'Normal', color: 'var(--bx-text)',
    priceKey: (p: CardPrice) => ({ min: n(p.preco_min), med: n(p.preco_medio), max: n(p.preco_max) }) },
  { key: 'foil', label: 'Foil', color: '#f59e0b',
    priceKey: (p: CardPrice) => ({ min: n(p.preco_foil_min), med: n(p.preco_foil_medio), max: n(p.preco_foil_max) }) },
  { key: 'promo', label: 'Promo', color: '#a855f7',
    priceKey: (p: CardPrice) => ({ min: n(p.preco_promo_min), med: n(p.preco_promo_medio), max: n(p.preco_promo_max) }) },
  { key: 'reverse', label: 'Reverse', color: '#60a5fa',
    priceKey: (p: CardPrice) => ({ min: n(p.preco_reverse_min), med: n(p.preco_reverse_medio), max: n(p.preco_reverse_max) }) },
  { key: 'pokeball', label: 'Pokeball', color: '#22c55e',
    priceKey: (p: CardPrice) => ({ min: n(p.preco_pokeball_min), med: n(p.preco_pokeball_medio), max: n(p.preco_pokeball_max) }) },
]

// Cor do selo por familia de idioma. pt = cinza discreto (default do mercado BR),
// idiomas estrangeiros ganham cor propria pra saltar no grid.
const IDIOMA_COR: Record<string, string> = {
  pt: '#9ca3af', en: '#60a5fa', jp: '#f472b6', es: '#f59e0b', fr: '#a855f7',
  de: '#94a3b8', it: '#22c55e', cn: '#ef4444', kr: '#818cf8',
}

// ── Componente ───────────────────────────────────────────────────────────────

export default function CardItem({
  card,
  mode = 'collection',
  variante: varianteProp,
  onVarianteChange,
  onQuantityChange,
  selected,
  onSelect,
  badge,
  footerSlot,
  marcarVariante,
  exchangeRate = { usd: 6.0, eur: 6.5 },
  hidePriceTable = false,
  ocultarIdioma = false,
  ocultarSemPreco = false,
}: CardItemProps) {
  const variante = varianteProp || card.variante || 'normal'
  const idioma = (card.idioma || 'pt').toLowerCase()
  const idiomaCor = ocultarIdioma ? null : (IDIOMA_COR[idioma] || '#9ca3af')
  const image = card.card_image || card.image_large || card.image_small
  const name = card.card_name?.replace(/\s*\([^)]*\)\s*$/, '') || card.name || '—'
  const setName = setLabel(card.set_name)
  // Numero impresso: o CATALOGO manda (number + set_total, que desde o #505 e o
  // total impresso). O "(NNN/TTT)" do nome e so reserva: em user_cards e
  // marketplace ele e foto do momento em que a carta entrou e envelhece
  // (12/10/2026: 2.868 cartas de 182 usuarios com o total antigo no nome).
  // Nunca exibe o id interno do fornecedor.
  const _printed = String(card.card_name || card.name || '').match(/\((\d+)\/(\d+)\)/)
  const rawNum = card.number || card.card_id?.split('/')?.[0]
  const total = card.price?.set_total || card.set_total
  const temNumCatalogo = !!rawNum && !String(rawNum).toLowerCase().startsWith('liga')
  const number = temNumCatalogo
    ? (total ? numeroSobreTotal(String(rawNum).padStart(String(total).length, '0'), total) : String(rawNum))
    : _printed
      ? `${_printed[1]}/${_printed[2]}`
      : ''
  const rColor = rarityColor(card.rarity || '')
  const imgAlt = name + (number ? ' ' + number : '') + (setName ? ' — ' + setName : '')
  const price = card.price

  // Variantes com preço disponível
  const availableVariants = price
    ? VARIANTS.filter(v => {
        const { min, med, max } = v.priceKey(price)
        return min || med || max
      })
    : []

  // Melhor preço estimado (USD/EUR)
  const getBestEstimate = (): { valor: number; tipo: string } | null => {
    if (!price) return null
    const variantPrice = VARIANTS.find(v => v.key === variante)?.priceKey(price)
    const brl = variantPrice ? valorDaFaixa(variantPrice) : null
    if (brl) return null // tem BRL, não precisa de estimativa

    const usdFoil = n(price.price_usd_holofoil)
    const usdNorm = n(price.price_usd_normal)
    const usdRev = n(price.price_usd_reverse)
    let usdVal = 0
    if (variante === 'foil' && usdFoil) usdVal = usdFoil
    else if (variante === 'reverse' && usdRev) usdVal = usdRev
    else usdVal = Math.max(usdNorm || 0, usdFoil || 0)
    if (usdVal > 0) return { valor: usdVal * exchangeRate.usd, tipo: 'USD' }

    const eurVal = Math.max(n(price.price_eur_normal) || 0, n(price.price_eur_holofoil) || 0)
    if (eurVal > 0) return { valor: eurVal * exchangeRate.eur, tipo: 'EUR' }

    return null
  }

  const estimate = getBestEstimate()
  // ultima_venda.valor vem em CENTAVOS do banco; fmtC espera reais.
  const ultimoVendidoFmt = card.ultima_venda?.valor != null
    ? fmtC(Number(card.ultima_venda.valor) / 100)
    : null
  const curVariant = VARIANTS.find(v => v.key === variante)
  const curPrices = curVariant && price ? curVariant.priceKey(price) : { min: null, med: null, max: null }
  const isValuable = (valorDaFaixa(curPrices) || estimate?.valor || 0) > 100
  const qty = card.quantity || 1
  const verificada = ehVerificada(card.origem)
  const grad = card.graduada && card.graduadora ? GRADUADORA_MAP[card.graduadora] : null
  const gradCor = grad?.cor || '#f59e0b'
  const gradTop = grad ? isNotaTop(card.nota, card.black_label) : false

  return (
    <div
      onClick={mode === 'select' ? onSelect : undefined}
      style={{
        background: selected ? 'rgba(245,158,11,0.06)' : isValuable ? 'rgba(245,158,11,0.03)' : 'rgba(255,255,255,0.02)',
        border: selected
          ? '1.5px solid rgba(245,158,11,0.5)'
          : isValuable ? '1px solid rgba(245,158,11,0.2)' : '1px solid rgba(255,255,255,0.07)',
        borderRadius: 18, overflow: 'hidden', display: 'flex', flexDirection: 'column',
        cursor: mode === 'select' ? 'pointer' : 'default',
        boxShadow: grad
          ? (gradTop
            ? `inset 0 0 0 2px ${gradCor}, inset 0 0 0 5px rgba(255,255,255,0.06), 0 0 22px -2px ${gradCor}`
            : `inset 0 0 0 2px ${gradCor}, inset 0 0 0 5px rgba(255,255,255,0.06)`)
          : undefined,
        transition: 'all 0.15s', fontFamily: "'DM Sans', system-ui, sans-serif",
      }}
    >
      {/* ── IMAGEM ── */}
      <div
        onClick={mode === 'collection' ? onSelect : undefined}
        style={{ position: 'relative', cursor: mode === 'collection' && onSelect ? 'pointer' : 'default' }}
      >
        {grad && (
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 9px', background: card.black_label ? '#0a0a0a' : gradCor }}>
            <span style={{ fontSize: 9, fontWeight: 800, color: card.black_label ? '#e8c878' : '#fff', letterSpacing: '0.03em' }}>{grad.curto}</span>
            <span style={{ fontSize: 10, fontWeight: 800, color: card.black_label ? '#e8c878' : '#fff' }}>{notaCurta(card.nota, card.black_label)}</span>
          </div>
        )}
        {image ? (
          /* next/image em vez de <img>: as imagens de listagem do catalogo
             oficial pesam ~184 KB cada (medido 28/07/2026) e sao servidas no
             tamanho original. O otimizador entrega ~15 KB de WebP no tamanho
             que a grade realmente usa.

             width/height sao a proporcao da carta (245x342), nao o tamanho
             final — o `style` manda no layout e mantem o comportamento fluido
             que a grade ja tinha.

             ATENCAO: o host precisa estar no `remotePatterns` do
             next.config.ts, senao a imagem some. A lista la foi levantada do
             banco; set novo com host novo exige atualizar.

             ★ 02/12/2026 — `unoptimized` SO nas cartas do nosso storage do
             Supabase. Os originais ja sao JPEG de ~350 px (31-37 KB) e o
             otimizador entregava 22-27 KB: o corte custa ~12 KB por carta e
             zera a conta de Image Optimization dessas imagens (~US$ 23-26/mes
             de ~US$ 36). As do pokemontcg.io ficam otimizadas: os originais de
             la sao PNG de ~162 KB, e a diferenca ali e de 9x. */
          <Image
            src={image}
            alt={imgAlt}
            width={245}
            height={342}
            unoptimized={image.includes('/storage/v1/object/public/')}
            loading="lazy"
            sizes="(max-width: 768px) 45vw, 200px"
            style={{ width: '100%', height: 'auto', display: 'block', borderRadius: '18px 18px 0 0' }}
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
          />
        ) : (
          <div style={{ width: '100%', paddingBottom: '140%', position: 'relative', background: 'var(--bx-surface)', borderRadius: '18px 18px 0 0' }}>
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <svg width="40" height="40" viewBox="0 0 100 100" fill="none" style={{ opacity: 0.15, color: '#fff' }}>
                <circle cx="50" cy="50" r="48" stroke="currentColor" strokeWidth="4"/>
                <path d="M2 50h96" stroke="currentColor" strokeWidth="4"/>
                <circle cx="50" cy="50" r="14" fill="currentColor" stroke="rgba(15,17,20,1)" strokeWidth="4"/>
              </svg>
              <p style={{ fontSize: 10, color: 'rgba(255,255,255,0.2)', textAlign: 'center', fontWeight: 600 }}>Set</p>
            </div>
          </div>
        )}

        {/* Badge de preço flutuante (preço a direita pra nao tampar o numero da carta) */}
        <div style={{ position: 'absolute', bottom: 8, left: 8, right: 8, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
          {/* ★ Selo de carta verificada — canto INFERIOR ESQUERDO.
              E a unica zona livre em todo estado do CardItem: o topo esquerdo
              e do idioma, o topo direito da selecao, e a barra superior some
              em favor da graduadora. Entra como primeiro filho desta linha
              (com `marginRight: auto`) em vez de um absolute proprio: assim
              ele empurra quantidade e valor em vez de sobrepor quando o card
              estreita.
              Com mais de uma copia o texto sai e fica so o escudo — no
              celular a grade tem ~168px e "Verificada" + "×2" + valor nao
              cabem na mesma linha. */}
          {verificada && (
            <div
              title="Carta verificada pela Bynx"
              aria-label="Carta verificada pela Bynx"
              style={{
                marginRight: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4,
                background: 'rgba(4,8,6,0.78)', backdropFilter: 'blur(8px)',
                border: '1px solid rgba(34,197,94,0.32)', borderRadius: 8,
                padding: qty > 1 ? '4px 5px' : '4px 7px',
                fontSize: 10.5, fontWeight: 700, color: 'var(--bx-green)',
              }}
            >
              <IconShield size={12} color="var(--bx-green)" strokeWidth={1.8} />
              {qty > 1 ? '' : 'Verificada'}
            </div>
          )}
          {qty > 1 && (
            <div style={{ background: 'rgba(245,158,11,0.9)', backdropFilter: 'blur(8px)', borderRadius: 8, padding: '4px 7px', fontSize: 11, fontWeight: 800, color: '#000' }}>
              ×{qty}
            </div>
          )}
          {badge}
          {grad ? (
            card.valor_graduada ? (
              <div style={{ background: gradCor, backdropFilter: 'blur(8px)', borderRadius: 8, padding: '4px 8px', fontSize: 12, fontWeight: 800, color: '#fff', letterSpacing: '-0.01em' }}>
                {fmt(card.valor_graduada)}
              </div>
            ) : null
          ) : (valorDaFaixa(curPrices) || estimate) ? (
            <div style={{ background: estimate && !valorDaFaixa(curPrices) ? 'rgba(96,165,250,0.9)' : 'rgba(0,0,0,0.82)', backdropFilter: 'blur(8px)', borderRadius: 8, padding: '4px 8px', fontSize: 12, fontWeight: 800, color: '#fff', letterSpacing: '-0.01em' }}>
              {estimate && !valorDaFaixa(curPrices) ? '~' : ''}{fmt(valorDaFaixa(curPrices) || estimate?.valor)}
            </div>
          ) : null}
        </div>

        {/* Check de seleção */}
        {selected && (
          <div style={{ position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: '50%', background: 'var(--bx-brand)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="11" height="11" viewBox="0 0 20 20" fill="none">
              <path d="M4 10l4.5 4.5L16 6" stroke="#000" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
        )}

        {/* Selo de idioma — sempre visivel; pt em cinza discreto, estrangeiros com cor */}
        {idiomaCor && (
          <div style={{ position: 'absolute', top: 8, left: 8, fontSize: 10, fontWeight: 700, letterSpacing: '0.03em', padding: '3px 7px', borderRadius: 6, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)', border: `1px solid ${idiomaCor}`, color: idiomaCor }}>
            {idioma.toUpperCase()}
          </div>
        )}

        {/* Dot de raridade (escondido em slab graduado pra nao colidir com a barra) */}
        {rColor && !grad && (
          <div style={{ position: 'absolute', top: 8, left: selected ? 36 : (idiomaCor ? 44 : 8), width: 8, height: 8, borderRadius: '50%', background: rColor, boxShadow: `0 0 6px ${rColor}` }} />
        )}
      </div>

      {/* ── INFO ── */}
      <div style={{ padding: '10px 12px 12px', flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {/* Nome + número */}
        <div>
          <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--bx-text)', lineHeight: 1.3, marginBottom: 1 }}>{name}</p>
          {(number || setName || marcarVariante) && (
            <p style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <span>{number ? number : ''}{number && setName ? ' · ' : ''}{setName}</span>
              {marcarVariante && (
                <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--ac-1)', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 5, padding: '1px 6px' }}>
                  {variante || 'normal'}
                </span>
              )}
            </p>
          )}
        </div>

        {/* Condição (slot) — logo abaixo do número/coleção */}
        {footerSlot && (
          <div>{footerSlot}</div>
        )}

        {/* Seletor de variante com preços — só em modo collection */}
        {mode !== 'readonly' && !hidePriceTable && availableVariants.length > 0 && (
          <div style={{ background: 'rgba(255,255,255,0.02)', borderRadius: 10, overflowX: 'auto', WebkitOverflowScrolling: 'touch', border: '1px solid rgba(255,255,255,0.06)' }}>
            {/* Header */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 56px 56px 56px', minWidth: 242, padding: '4px 8px', borderBottom: '1px solid var(--bx-surface-2)' }}>
              <span style={{ fontSize: 8, color: 'rgba(255,255,255,0.2)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Tipo</span>
              {['Mín','Méd','Máx'].map(l => (
                <span key={l} style={{ fontSize: 8, color: 'rgba(255,255,255,0.2)', textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{l}</span>
              ))}
            </div>
            {availableVariants.map(v => {
              const { min, med, max } = v.priceKey(price!)
              const isActive = variante === v.key
              return (
                <button
                  key={v.key}
                  onClick={(e) => { e.stopPropagation(); onVarianteChange?.(v.key) }}
                  style={{
                    width: '100%', minWidth: 242, display: 'grid', gridTemplateColumns: '1fr 56px 56px 56px',
                    padding: '7px 6px', cursor: 'pointer',
                    background: isActive ? `${v.color}15` : 'transparent',
                    border: 'none', borderBottom: '1px solid rgba(255,255,255,0.04)',
                    transition: 'background 0.15s', alignItems: 'center', fontFamily: 'inherit',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: isActive ? v.color : 'rgba(255,255,255,0.1)', boxShadow: isActive ? `0 0 6px ${v.color}` : 'none', transition: 'all 0.15s' }} />
                    <span style={{ fontSize: 10, color: isActive ? v.color : 'rgba(255,255,255,0.4)', fontWeight: isActive ? 700 : 500 }}>{v.label}</span>
                  </span>
                  <span style={{ fontSize: 10, color: isActive ? '#22c55e' : 'rgba(255,255,255,0.25)', fontWeight: isActive ? 700 : 400, textAlign: 'center', whiteSpace: 'nowrap' }}>{fmtC(min) || '—'}</span>
                  <span style={{ fontSize: 10, color: isActive ? v.color : 'rgba(255,255,255,0.3)', fontWeight: isActive ? 800 : 400, textAlign: 'center', whiteSpace: 'nowrap' }}>{fmtC(med) || '—'}</span>
                  <span style={{ fontSize: 10, color: isActive ? '#f59e0b' : 'rgba(255,255,255,0.25)', fontWeight: isActive ? 700 : 400, textAlign: 'center', whiteSpace: 'nowrap' }}>{fmtC(max) || '—'}</span>
                </button>
              )
            })}
          </div>
        )}

        {/* Estimativa USD/EUR — quando não tem BRL */}
        {availableVariants.length === 0 && estimate && (
          <div style={{ textAlign: 'center', fontSize: 10, padding: '4px 0', color: 'rgba(96,165,250,0.7)', fontWeight: 600 }}>
            ~{fmt(estimate.valor)} <span style={{ fontSize: 9, color: 'rgba(96,165,250,0.4)' }}>({estimate.tipo})</span>
          </div>
        )}

        {/* Sem preço */}
        {!ocultarSemPreco && availableVariants.length === 0 && !estimate && !ultimoVendidoFmt && (
          <div style={{ textAlign: 'center', fontSize: 10, color: 'rgba(255,255,255,0.15)', padding: '4px 0' }}>
            Sem preço disponível
          </div>
        )}

        {/* Último vendido — preco REALIZADO, nao pedido. Bloco proprio: uma
            carta pode ter isto sem ter preco do Liga (availableVariants), ou
            vice-versa. Roxo CRAVADO de proposito (nao var(--ac-2), que aqui
            seria vermelho — cor de erro/queda, errada pra dado neutro).
            Confirmado: CardItem so roda em contexto App (Pokedex, Colecao,
            AnunciarModal) -- nunca dentro da Loja, que usa roxo como accent
            proprio; se isso mudar, revisar a cor. */}
        {/* ★ O rotulo e o valor ficavam lado a lado num space-between, os dois
            com nowrap e nenhum podendo cortar: a caixa do rotulo encolhia, o
            texto continuava desenhado inteiro, e o numero caia POR CIMA da
            palavra. Medido em 375px: a faixa tem 141px, sobram 123 uteis, e o
            rotulo com o icone pede 97 -- restavam 20px para o numero. So valor
            abaixo de R$ 10 cabia; 33,4% das cartas com venda saiam quebradas
            (de R$ 100 pra cima invadia de 9 a 26px, e a maior venda da base e
            de R$ 26.000). Empilhado, o valor fica com a largura toda: cabe
            qualquer numero e ainda sobe de 10 para 14px. */}
        {ultimoVendidoFmt && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1, padding: '6px 9px', borderRadius: 8, background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.18)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
              <span style={{ color: '#a855f7', display: 'flex', flexShrink: 0 }}><IconHistory size={11} /></span>
              <span style={{ fontSize: 8.5, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>Último vendido</span>
            </span>
            <span style={{ fontSize: 14, fontWeight: 800, color: '#a855f7', letterSpacing: '-0.015em', lineHeight: 1.15, whiteSpace: 'nowrap' }}>R$ {ultimoVendidoFmt}</span>
          </div>
        )}

        {/* Quantidade — só em modo collection.
            O X de excluir SAIU daqui: ficava a 6px do "+", ambos 28x28, e o
            dedo que ia somar uma copia apagava a carta. Medido em 375px:
            - 53..81   + 108..136   X 142..170, container de 117px sem folga.
            Expandir so a area de toque piorava — com 6px de folga as areas se
            sobrepoem em 10px e quem ganha o trecho e o X, que vem depois no DOM.
            Excluir agora e so pelo CardDetailModal, que ja tinha o botao
            "Remover". Sem o X sobram 34px e os dois botoes cabem em 44x44,
            o minimo de alvo de toque (WCAG 2.5.5 / HIG). */}
        {mode === 'collection' && onQuantityChange && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
            {/* Desabilitado em 1: descer daqui apagava a carta, e exclusao
                agora e so pelo modal. Mesma regra que o CardDetailModal ja
                aplica ("remocao total fica no botao Remover"). */}
            <button
              disabled={qty <= 1}
              title={qty <= 1 ? 'Para remover a carta, abra os detalhes' : undefined}
              onClick={(e) => { e.stopPropagation(); if (qty > 1) onQuantityChange(-1) }}
              style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--bx-text)', width: 44, height: 44, borderRadius: 8, cursor: qty <= 1 ? 'default' : 'pointer', opacity: qty <= 1 ? 0.35 : 1, fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'opacity 0.15s ease' }}
            >−</button>
            <span style={{ fontSize: 12, color: 'var(--bx-text)', fontWeight: 600, flex: 1, textAlign: 'center' }}>{qty}×</span>
            <button onClick={(e) => { e.stopPropagation(); onQuantityChange(1) }} style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--bx-text)', width: 44, height: 44, borderRadius: 8, cursor: 'pointer', fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>+</button>
          </div>
        )}
      </div>
    </div>
  )
}
