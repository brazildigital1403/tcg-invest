'use client'

/**
 * src/components/home/Leque.tsx
 *
 * Leque de cartas da Home (receita do LequeCartas das Metas, em px por carta). Cada leque nasce de uma
 * "receita" (largura da carta do centro, das laterais, passo, rotacao, descida): o numero de cartas decide
 * a geometria, entao 1, 2 ou 5 cartas ficam bem desenhadas. A arte vai por next/image (fill + sizes), com
 * `priority` so nas primeiras cartas acima da dobra. Sem imagem a carta vira um verso neutro (nunca quadrado
 * cinza quebrado). O brilho holografico (so na carta do centro) segue o ponteiro, sem animacao temporizada.
 */

import { useEffect, useState, type CSSProperties } from 'react'
import Image from 'next/image'
import { ATIVOS } from '@/lib/home'
import { IconPokeball } from '@/components/ui/Icons'

export type CartaLeque = {
  src?: string | null
  nome?: string
  /** So no leque da Meta: "tem" ganha o check; "falta" fica cinza e tracejada. */
  estado?: 'tem' | 'falta'
  /** Carta de verso (sem arte): com o logo do Club ou com a pokebola. */
  verso?: 'club' | 'bola'
}

type Receita = { wc: number; ws: number; step: number; rot: number; dy: number[] }

/** Receitas aprovadas no mockup (px a 375 de largura). `dy[k]` e a descida da carta a k posicoes do centro. */
export const RECEITAS = {
  faixaM: { wc: 73.4, ws: 60.5, step: 43.2, rot: 9, dy: [0, 26.8] },
  faixaD: { wc: 96, ws: 78, step: 56, rot: 8, dy: [0, 16, 34] },
  meta: { wc: 68, ws: 56, step: 52, rot: 7, dy: [0, 22.8, 28.8] },
  novo: { wc: 82, ws: 62, step: 46, rot: 8, dy: [0, 37.9, 47.9] },
  club: { wc: 60, ws: 54, step: 43, rot: 9, dy: [0, 13.4] },
} satisfies Record<string, Receita>

export type NomeReceita = keyof typeof RECEITAS

const ALTURA = 342 / 245 // proporcao da carta
type Slot = { l: number; t: number; w: number; r: number; z: number }

function slots(n: number, rc: Receita): { w: number; h: number; s: Slot[] } {
  const total = (n - 1) * rc.step + rc.wc
  const s: Slot[] = []
  for (let i = 0; i < n; i++) {
    const d = i - (n - 1) / 2
    const k = Math.round(Math.abs(d))
    const w = k === 0 ? rc.wc : rc.ws
    s.push({
      w,
      l: total / 2 + d * rc.step - w / 2,
      t: rc.dy[Math.min(k, rc.dy.length - 1)],
      r: Math.sign(d) * rc.rot * Math.abs(d) * (k > 1 ? 1 : 1),
      z: 10 - k,
    })
  }
  const h = Math.max(...s.map(x => x.t + x.w * ALTURA))
  return { w: total, h, s }
}

const px = (v: number) => `calc(${v.toFixed(1)}px*var(--fs,1))`

export default function Leque({ receita, cartas, prioridade = 0, rotulo }: {
  receita: NomeReceita
  cartas: CartaLeque[]
  /** Quantas cartas, do inicio, entram com priority (acima da dobra). */
  prioridade?: number
  rotulo?: string
}) {
  if (cartas.length === 0) return null
  const rc: Receita = RECEITAS[receita]
  const g = slots(cartas.length, rc)
  const centro = Math.floor((cartas.length - 1) / 2)
  return (
    <div className="hm-lq" style={{ width: px(g.w), height: px(g.h) }} role="img" aria-label={rotulo || 'Cartas'}>
      {cartas.map((c, i) => {
        const sl = g.s[i]
        const estilo = { left: px(sl.l), top: px(sl.t), width: px(sl.w), height: px(sl.w * ALTURA), '--r': `${sl.r.toFixed(1)}deg`, '--z': sl.z } as CSSProperties
        const holo = i === centro && !!c.src && c.estado !== 'falta'
        const cls = ['hm-lc', c.estado === 'falta' ? 'hm-lc-falta' : '', c.verso ? 'hm-lc-verso' : '', !c.src && !c.verso ? 'hm-lc-vazio' : '', holo ? 'hm-holo' : ''].filter(Boolean).join(' ')
        return (
          <span
            key={i}
            className={cls}
            style={estilo}
            onPointerMove={holo ? e => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`) } : undefined}
          >
            {c.src && !c.verso && (
              <span className="hm-lc-img">
                <Image src={c.src} alt={c.nome || ''} fill sizes={`${Math.ceil(sl.w * 2)}px`} priority={i < prioridade} />
              </span>
            )}
            {c.verso === 'club' && <Image src={ATIVOS.logoClub} alt="" width={438} height={218} />}
            {c.verso === 'bola' && <IconPokeball size={40} color="currentColor" strokeWidth={0.7} />}
            {!c.src && !c.verso && <IconPokeball size={40} color="currentColor" strokeWidth={0.7} />}
            {c.estado === 'tem' && (
              <b className="hm-ck" aria-label="Você tem"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10l4.5 4.5L16 6" /></svg></b>
            )}
          </span>
        )
      })}
    </div>
  )
}

/** Verdadeiro a partir de 1024 px (quando a Home vira grade). So no navegador, depois dos dados: sem risco de hidratacao. */
export function useDesktop(): boolean {
  const [d, setD] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const m = window.matchMedia('(min-width: 1024px)')
    const f = () => setD(m.matches)
    f()
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return d
}
