import type { Metadata } from 'next'
import OrganizarAlbumClient from './OrganizarAlbumClient'
import { previaPcc } from '@/lib/pcc/previa'

// Área de quem organiza o álbum do Club (21/11/2026). Só conta com o papel "colecao" consegue
// agir; o banco confere em cada ação. Fora do AppLayout, sem indexação e fora do sitemap.

export const metadata: Metadata = {
  title: 'Organizar álbum',
  robots: { index: false, follow: false },
  ...previaPcc('Organizar álbum', 'As cartas do Poké Creators Club, uma por missão cumprida.', '/album/organizar', 'album'),
}

export default function OrganizarAlbumPage() {
  return <OrganizarAlbumClient />
}
