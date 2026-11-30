'use client'

// Marketplace dentro do Club (28/11/2026, mockups v3 aprovados). O card avulso do Feed e o MESMO do Marketplace
// (components/marketplace/CardsVenda). Os CARROSSEIS usam o tile simples da home (30/11/2026, pedido do Du: menos
// poluicao na tela): foto, nome e preco, e o tile inteiro leva ao anuncio ou ao produto, nunca direto ao checkout.
// Selo "Venda na Bynx" uma vez por bloco, so texto. Sem itens que passem na regra, nada aparece.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabaseClient'
import { track, type OrigemClubOferta } from '@/lib/analytics'
import { AnuncioCard, ProdutoCard } from '@/components/marketplace/CardsVenda'
import { carregarVitrine, embaralhar, type ItemVenda } from '@/lib/pcc/ofertas'

/**
 * Itens compraveis do Marketplace (null enquanto carrega), EMBARALHADOS a cada abertura da pagina: quem volta ve
 * outros produtos (pedido do Du, 28/11). A leitura e uma so (memo em lib/pcc/ofertas); o sorteio e por tela.
 */
export function useVitrine(): ItemVenda[] | null {
  const [itens, setItens] = useState<ItemVenda[] | null>(null)
  useEffect(() => {
    let vivo = true
    carregarVitrine().then(v => { if (vivo) setItens(embaralhar(v)) })
    return () => { vivo = false }
  }, [])
  return itens
}

/** Quem esta logado: o card do Marketplace nao oferece "Comprar" no proprio anuncio. */
function useEu(): string | null {
  const [eu, setEu] = useState<string | null>(null)
  useEffect(() => { supabase.auth.getSession().then(({ data }) => setEu(data.session?.user.id ?? null)) }, [])
  return eu
}

const nada = () => {}

/** Um card do Marketplace, com o clique do Comprar medido por bloco. */
export function CardVenda({ item, bloco }: { item: ItemVenda; bloco: OrigemClubOferta }) {
  const eu = useEu()
  const medir = () => track({ name: 'club_oferta_clique', properties: { bloco, tipo: item.ehProduto ? 'produto' : 'anuncio', preco: item.price } })
  return item.ehProduto
    ? <ProdutoCard card={item} comprar44 onComprar={medir} />
    : <AnuncioCard card={item} userId={eu} userWhatsapp={null} onAction={nada} railMode comprar44 onComprar={medir} />
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Tile simples do carrossel (o mesmo formato da faixa de selados da home): foto, nome e preco. */
export function TileVenda({ item, bloco }: { item: ItemVenda; bloco: OrigemClubOferta }) {
  const href = item.ehProduto ? `/produto/${item.slug}` : `/anuncio/${item.slug || item.id}`
  const foto: string | undefined = (Array.isArray(item.fotos) && item.fotos[0]) || item.card_image || undefined
  const nome: string = item.card_name || 'Item à venda'
  const medir = () => track({ name: 'club_oferta_clique', properties: { bloco, tipo: item.ehProduto ? 'produto' : 'anuncio', preco: item.price } })
  return (
    <Link href={href} className="mkv-tile" onClick={medir}>
      <span className="mkv-foto">{foto ? <img loading="lazy" decoding="async" src={foto} alt={nome} /> : null}</span>
      <span className="mkv-nome">{nome}</span>
      <span className="mkv-preco">{brl(item.price)}</span>
    </Link>
  )
}

export function SeloVenda() {
  return <span className="mkv-selo">Venda na Bynx</span>
}

/** Trilho horizontal de cards do Marketplace com titulo, frase e o selo. */
export function TrilhoVenda({ titulo, frase, itens, bloco, verMais = true, className = '' }: {
  titulo: string; frase?: string; itens: ItemVenda[]; bloco: OrigemClubOferta; verMais?: boolean; className?: string
}) {
  if (!itens.length) return null
  return (
    <section className={`mkv ${className}`} aria-label={titulo}>
      <div className="mkv-cab">
        <div className="mkv-tx">
          <h2 className="mkv-h">{titulo}</h2>
          {frase && <p className="mkv-f">{frase}</p>}
        </div>
        <SeloVenda />
      </div>
      <div className="mkv-trilho">
        {itens.map(i => <div key={i.id} className="mkv-it"><TileVenda item={i} bloco={bloco} /></div>)}
        {verMais && <Link href="/marketplace" className="mkv-mais">Ver o Marketplace</Link>}
      </div>
      <style>{CV_CSS}</style>
    </section>
  )
}

export const CV_CSS = `
.mkv{display:flex;flex-direction:column;gap:12px;min-width:0;margin-top:12px}
.as-sheet .mkv{margin-top:0}
.mkv-cab{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.mkv-tx{display:flex;flex-direction:column;gap:4px;min-width:0}
.mkv-h{margin:0;font-size:17px;font-weight:800;letter-spacing:-.01em;color:var(--bx-text)}
.mkv-f{margin:0;font-size:13px;line-height:1.45;color:var(--bx-text-2)}
.mkv-selo{flex:none;display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;border:1px solid var(--bx-border-2);background:var(--bx-surface-2);font-size:11.5px;font-weight:700;color:var(--bx-text-2);white-space:nowrap}
.mkv-trilho{display:flex;gap:10px;overflow-x:auto;margin:0 -16px;padding:2px 16px 6px;scroll-snap-type:x proximity;scroll-padding-inline:16px;scrollbar-width:none;align-items:stretch}
.mkv-trilho::-webkit-scrollbar{display:none}
.mkv-it{flex:none;width:150px;scroll-snap-align:start;display:flex}
.mkv-it>*{width:100%}
.mkv-tile{display:flex;flex-direction:column;gap:2px;padding:10px;border-radius:14px;border:1px solid var(--bx-border);background:var(--bx-surface);color:inherit;text-decoration:none;transition:transform .2s ease,border-color .2s ease}
.mkv-tile:hover{transform:translateY(-2px);border-color:var(--bx-border-2)}
.mkv-foto{display:block;height:140px}
.mkv-foto img{width:100%;height:100%;object-fit:contain;display:block}
.mkv-nome{margin-top:8px;font-size:12px;font-weight:700;line-height:1.3;text-align:center;color:var(--bx-text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:31px}
.mkv-preco{font-size:12px;font-weight:700;text-align:center;color:var(--bx-text-2);font-variant-numeric:tabular-nums}
@media (prefers-reduced-motion:reduce){.mkv-tile{transition:none}.mkv-tile:hover{transform:none}}
.mkv-mais{flex:none;width:120px;display:flex;align-items:center;justify-content:center;text-align:center;padding:12px;border-radius:14px;border:1px dashed var(--bx-border-2);color:var(--bx-text-2);font-size:13px;font-weight:700;text-decoration:none;min-height:44px}
.mkv-mais:hover{color:var(--bx-text);border-color:var(--bx-text-3)}
@media (min-width:769px) and (max-width:1023px){ .mkv-trilho{margin:0 -24px;padding-left:24px;padding-right:24px} }
@media (min-width:1024px){ .mkv{margin-top:28px} .as-sheet .mkv{margin-top:0} .mkv-trilho{margin:0;padding:2px 0 6px} .mkv-it{width:166px} .mkv-foto{height:150px} }
`
