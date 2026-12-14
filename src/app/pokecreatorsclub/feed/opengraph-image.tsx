import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Feed do Club: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Feed do Club', 'Os posts dos creators do Poké Creators Club, para descobrir e apoiar.', '/feed')
}
