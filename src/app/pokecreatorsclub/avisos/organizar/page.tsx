import type { Metadata } from 'next'
import OrganizarAvisosClient from './OrganizarAvisosClient'
import { previaPcc } from '@/lib/pcc/previa'

// Area do organizador dos Avisos do Club (08/11/2026). So conta com o papel
// "avisos" consegue agir; o banco confere em cada acao. Sem indexacao.

export const metadata: Metadata = {
  title: 'Organizar avisos',
  robots: { index: false, follow: false },
  ...previaPcc('Organizar avisos', 'Os avisos da organização do Poké Creators Club.', '/avisos/organizar', 'avisos'),
}

export default function OrganizarAvisosPage() {
  return <OrganizarAvisosClient />
}
