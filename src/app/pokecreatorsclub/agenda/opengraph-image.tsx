import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Agenda do Club: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Agenda do Club', 'Lives, collabs, feiras e as datas do Poké Creators Club.', '/agenda')
}
