/**
 * /conta-suspensa
 *
 * Para onde o middleware leva a conta suspensa. Diz o que aconteceu e como contestar (Termos). Sem motivo:
 * ele e interno. Fora do AppLayout de proposito, porque a pessoa nao tem mais acesso ao app.
 */
import type { Metadata } from 'next'
import Link from 'next/link'
import { IconShield } from '@/components/ui/Icons'
import { CONTATO_SUSPENSAO } from '@/lib/suspensao'

export const metadata: Metadata = { title: 'Conta suspensa', robots: { index: false, follow: false } }

export default function ContaSuspensaPage() {
  return (
    <main
      className="bx-gutter"
      style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bx-bg)', color: '#f0f0f0', fontFamily: 'var(--font-dm-sans), system-ui, sans-serif', paddingTop: 40, paddingBottom: 40 }}
    >
      <div style={{ width: '100%', maxWidth: 440, textAlign: 'center' }}>
        <IconShield size={40} color="#f59e0b" style={{ display: 'block', margin: '0 auto' }} />
        <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.03em', margin: '16px 0 10px' }}>Sua conta está suspensa</h1>
        <p style={{ fontSize: 15, lineHeight: 1.65, color: 'rgba(255,255,255,.65)', margin: 0 }}>
          Enquanto a suspensão valer, o acesso às áreas da sua conta e as compras ficam bloqueados.
        </p>
        <p style={{ fontSize: 15, lineHeight: 1.65, color: 'rgba(255,255,255,.65)', margin: '12px 0 0' }}>
          Se você acredita que houve um engano, ou tem um pedido em andamento, escreva para a gente pelo e-mail da sua conta.
        </p>
        <p style={{ fontSize: 18, fontWeight: 800, margin: '20px 0 0', userSelect: 'all' }}>{CONTATO_SUSPENSAO}</p>
        <a
          href={`mailto:${CONTATO_SUSPENSAO}?subject=${encodeURIComponent('Contestação de suspensão')}`}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 14, borderRadius: 12, background: 'linear-gradient(135deg,#f59e0b,#ef4444)', color: '#000', fontWeight: 800, fontSize: 15, textDecoration: 'none' }}
        >
          Contestar a suspensão
        </a>
        <Link href="/" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: 8, color: 'rgba(255,255,255,.6)', fontSize: 14, fontWeight: 700, textDecoration: 'none' }}>
          Ir para a página inicial
        </Link>
      </div>
    </main>
  )
}
