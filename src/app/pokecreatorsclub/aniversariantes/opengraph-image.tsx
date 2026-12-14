import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Aniversariantes: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Aniversariantes', 'Quem faz aniversário no Poké Creators Club.', '/aniversariantes')
}
