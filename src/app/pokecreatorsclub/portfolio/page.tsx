import type { Metadata } from 'next'
import PortfolioClient from './PortfolioClient'
import { previaPcc } from '@/lib/pcc/previa'

// Meu portfólio (Fase 2 do Álbum do Club). Página ESTÁTICA: tudo é lido no navegador pelas funções
// club_portfolio_*. Segue o resto do Club: fora do AppLayout, sem indexação e fora do sitemap.

export const metadata: Metadata = {
  title: 'Meu portfólio',
  description: 'O seu portfólio de criador no Poké Creators Club.',
  robots: { index: false, follow: false },
  ...previaPcc('Meu portfólio', 'O seu portfólio de criador no Poké Creators Club.', '/portfolio', 'portfolio'),
}

export default function PortfolioPage() {
  return <PortfolioClient />
}
