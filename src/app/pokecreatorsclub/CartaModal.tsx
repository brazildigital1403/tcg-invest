'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import dynamic from 'next/dynamic'
import type { TrendCarta } from '@/lib/pcc/trends'

const CardDetailModal = dynamic(() => import('@/app/pokedex/CardDetailModal'), { ssr: false })

// O mesmo detalhe de carta da Pokedex, sem "Suas copias". Vai num portal no body: dentro da
// secao a pele da trend troca os acentos e o modal perderia a cor.
export default function CartaModal({ cartas, inicio, onClose }: { cartas: TrendCarta[]; inicio: number; onClose: () => void }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [dados, setDados] = useState<any[] | null>(null)
  const [i, setI] = useState(inicio)
  const [variante, setVariante] = useState('normal')
  const [mobile, setMobile] = useState(false)

  useEffect(() => {
    let vivo = true
    const ids = cartas.map(c => c.id)
    // Sem os dados, a pagina da carta continua sendo o caminho.
    const pagina = () => { window.location.href = `/carta/${cartas[inicio].slug}` }
    fetch('/api/cards/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, full: true }) })
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(j => {
        const lista = ids.map(id => j.cards.find((c: { id: string }) => c.id === id))
        if (!vivo) return
        if (lista.some(c => !c)) pagina()
        else setDados(lista)
      })
      .catch(() => { if (vivo) pagina() })
    return () => { vivo = false }
  }, [cartas, inicio])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 859px)')
    setMobile(mq.matches)
    const foco = document.activeElement as HTMLElement | null
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', tecla)
    return () => {
      window.removeEventListener('keydown', tecla)
      document.body.style.overflow = antes
      foco?.focus()
    }
  }, [onClose])

  return createPortal(
    <div style={{ fontFamily: "var(--font-dm-sans), 'DM Sans', sans-serif", color: 'var(--bx-text)' }}>
      {dados
        ? <CardDetailModal
            card={dados[i]} cardIndex={i} cards={dados} isMobile={mobile}
            selectedVariante={variante} setSelectedVariante={setVariante}
            onClose={onClose} onNavigate={(_c, idx) => { setI(idx); setVariante('normal') }}
          />
        : <div onClick={onClose} role="status" style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,.82)', fontSize: 14, fontWeight: 700 }}>Abrindo a carta…</div>}
    </div>,
    document.body,
  )
}
