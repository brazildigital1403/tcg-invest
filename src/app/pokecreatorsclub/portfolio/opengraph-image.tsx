import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Meu portfólio: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Meu portfólio', 'O seu portfólio de criador no Poké Creators Club.', '/portfolio')
}
