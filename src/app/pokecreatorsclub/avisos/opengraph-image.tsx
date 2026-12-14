import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Avisos do Club: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Avisos do Club', 'Os avisos da organização do Poké Creators Club.', '/avisos')
}
