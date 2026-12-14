import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Criador do Club: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Criador do Club', 'O portfólio de conteúdo de um criador do Poké Creators Club.', '/criador')
}
