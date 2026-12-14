import { arteDoClub, tamanho } from '@/lib/pcc/ogClub'

export const alt = 'Meu link: Poké Creators Club'
export const size = tamanho
export const contentType = 'image/png'

export default function Image() {
  return arteDoClub('Meu link', 'O seu endereço no Poké Creators Club e quantas pessoas chegaram por ele.', '/meu-link')
}
