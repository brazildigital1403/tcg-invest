'use client'

// Proximo passo do laudo: escolha fechada + complemento opcional. Usado no
// pedido do admin e na aba de laudo do medidor de centralizacao.

import { PROXIMOS_PASSOS, separarPasso, juntarPasso } from '@/lib/servicos'

export default function CampoProximoPasso({ valor, onChange, classe }: {
  valor: string; onChange: (v: string) => void; classe: string
}) {
  const { opcao, complemento } = separarPasso(valor)
  const livre = !opcao && !!complemento
  return (
    <>
      <select className={classe} value={opcao} onChange={e => onChange(juntarPasso(e.target.value, complemento))}>
        <option value="">Escolha</option>
        {PROXIMOS_PASSOS.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
      <input className={classe} style={{ marginTop: 6 }} placeholder="Complemento (opcional), sem citar nota" maxLength={200}
        value={complemento} onChange={e => onChange(juntarPasso(opcao, e.target.value))} />
      {livre && <small>Texto antigo, fora da lista. Escolha uma opção acima.</small>}
    </>
  )
}
