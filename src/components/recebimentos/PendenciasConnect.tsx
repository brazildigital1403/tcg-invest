import type { CSSProperties } from 'react'
import { resumoPendencias, type RecusaConnect } from '@/lib/connect-status'

/**
 * O que a Stripe ainda quer, com nome de gente. Usado pelas duas telas de
 * recebimento: a da loja (/minha-loja/[id]/pagamentos) e a de quem vende sem
 * loja (/recebimentos).
 *
 * ★ Nao mostra contagem, mostra os ITENS, e separa duas situacoes que pedem
 * acoes diferentes: o que voltou RECUSADO (a pessoa ja preencheu, entao a tela
 * diz o motivo) e o que FALTA preencher.
 *
 * Nada a mostrar = nao renderiza. Em 27/09/2026 uma conta em analise foi
 * classificada como restrita e o lojista leu "a Stripe precisa de mais 0
 * informacao(oes)"; a raiz foi corrigida em `connect-status.ts` (gotcha 3) e
 * aqui fica a segunda tranca.
 */
export default function PendenciasConnect({
  campos,
  recusas,
  aceitaComprovante,
}: {
  campos?: string[]
  recusas?: RecusaConnect[]
  aceitaComprovante?: boolean
}) {
  const { motivos, faltam } = resumoPendencias(campos || [], recusas || [])
  if (motivos.length === 0 && faltam.length === 0) return null

  return (
    <div style={S.caixa}>
      {motivos.length > 0 && (
        <div>
          <p style={S.titulo}>O que não foi confirmado</p>
          <ul style={S.lista}>
            {motivos.map(m => <li key={m} style={S.item}>{m}</li>)}
          </ul>
        </div>
      )}
      {faltam.length > 0 && (
        <div>
          {motivos.length > 0 && <p style={S.titulo}>O que falta preencher</p>}
          <ul style={S.lista}>
            {faltam.map(f => <li key={f} style={S.item}>{f}</li>)}
          </ul>
        </div>
      )}
      {motivos.length > 0 && aceitaComprovante && (
        <p style={S.dica}>
          Se os dados já estiverem certos, envie à Stripe um comprovante de endereço recente, no seu
          nome e com o mesmo endereço do cadastro. Use o PDF original ou uma foto nítida e inteira:
          captura de tela não é aceita.
        </p>
      )}
    </div>
  )
}

const S: Record<string, CSSProperties> = {
  caixa: { margin: '0 auto 16px', maxWidth: 400, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 12 },
  titulo: { margin: '0 0 6px', fontSize: 13, fontWeight: 700, color: 'var(--bx-text)' },
  lista: { margin: 0, padding: '0 0 0 20px', listStyle: 'disc', display: 'flex', flexDirection: 'column', gap: 6, color: '#f59e0b' },
  item: { fontSize: 13, lineHeight: 1.45, color: 'var(--bx-text-2)' },
  dica: { margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--bx-text-2)' },
}
