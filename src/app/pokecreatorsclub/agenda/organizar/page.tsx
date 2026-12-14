import type { Metadata } from 'next'
import OrganizarClient from './OrganizarClient'
import { previaPcc } from '@/lib/pcc/previa'

// Area do organizador da Agenda do Club (08/11/2026). So conta com o papel
// "agenda" consegue agir; o banco confere em cada acao. Sem indexacao.

export const metadata: Metadata = {
  title: 'Organizar agenda',
  robots: { index: false, follow: false },
  ...previaPcc('Organizar agenda', 'Lives, collabs, feiras e as datas do Poké Creators Club.', '/agenda/organizar', 'agenda'),
}

export default function OrganizarPage() {
  return <OrganizarClient />
}
