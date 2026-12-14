import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Álbum do Club: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Álbum do Club', 'As cartas do Poké Creators Club, uma por missão cumprida.', '/album')
}
