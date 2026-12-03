'use client'

// Pecas compartilhadas da ficha do usuario no admin.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { dataLonga } from '@/lib/adminUsuarios'
import type { FichaUsuario } from '@/lib/adminFicha'

export const reais = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
export const numero = (v: number) => v.toLocaleString('pt-BR')
export const plural = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`
export const diasEntre = (de: string | number, ate: string | number) => Math.ceil((new Date(ate).getTime() - new Date(de).getTime()) / 86_400_000)

/** Ha quanto tempo alguem espera: "há 5 h", "há 2 dias". */
export function espera(iso: string | null): string {
  if (!iso) return ''
  const min = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000))
  if (min < 60) return `há ${min} min`
  if (min < 1440) return `há ${Math.floor(min / 60)} h`
  return `há ${plural(Math.floor(min / 1440), 'dia', 'dias')}`
}

export function nomePlano(u: FichaUsuario): string {
  if (u.plano_efetivo === 'trial') return 'Trial'
  if (u.plano_efetivo === 'pro') return u.pro_anual ? 'Pro anual' : 'Pro mensal'
  if (u.plano_efetivo === 'plus') return 'Plus'
  return u.pro_vencido ? 'Pro vencido' : 'Grátis'
}

export function seloPlano(u: FichaUsuario): { texto: string; tom: string } {
  if (u.plano_efetivo === 'trial') return { texto: `Trial · acaba em ${plural(u.trial_days_left, 'dia', 'dias')}`, tom: u.trial_days_left <= 3 ? 'ambar' : 'azul' }
  if (u.plano_efetivo !== 'free') return { texto: u.pro_expira_em ? `${nomePlano(u)} · até ${dataLonga(u.pro_expira_em)}` : nomePlano(u), tom: 'ambar' }
  if (u.pro_vencido) return { texto: `Pro vencido · ${dataLonga(u.pro_expira_em)}`, tom: 'vermelho' }
  const trialAcabou = u.trial_expires_at && new Date(u.trial_expires_at).getTime() < Date.now()
  return { texto: trialAcabou ? `Grátis · trial vencido em ${dataLonga(u.trial_expires_at)}` : 'Grátis', tom: '' }
}

export function origemDoPlano(u: FichaUsuario): string {
  if (u.pro_origem === 'assinatura') return 'Assinatura Stripe'
  if (u.plano_efetivo === 'trial') return 'Período de teste'
  if (u.plano_efetivo === 'free') return '—'
  return u.pro_origem === 'convite' ? 'Convite' : 'Sem assinatura gravada'
}

export function cotaScan(u: FichaUsuario): string {
  if (u.scan_cota === null) return 'cota não carregou'
  if (u.scan_cota < 0) return 'Ilimitado'
  if (u.scan_cota === 0) return 'Sem cota mensal'
  return `${u.scan_mensal_usados} de ${u.scan_cota} no mês`
}

export type Recurso<T> = { dados: T | null; erro: boolean; carregando: boolean; tentar: () => void }

/** Busca sob demanda: so quando `ativo`, de novo quando `versao` muda. Falha fica separada de vazio. */
export function useRecurso<T>(url: string, ativo: boolean, versao: number): Recurso<T> {
  const [dados, setDados] = useState<T | null>(null)
  const [erro, setErro] = useState(false)
  const [carregando, setCarregando] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  const pedido = useRef('')
  useEffect(() => {
    if (!ativo) return
    const chave = `${url}|${versao}|${tentativa}`
    if (pedido.current === chave) return
    pedido.current = chave
    setCarregando(true); setErro(false)
    fetch(url)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then(d => { if (pedido.current === chave) { setDados(d); setCarregando(false) } })
      .catch(() => { if (pedido.current === chave) { setErro(true); setCarregando(false) } })
  }, [url, ativo, versao, tentativa])
  return { dados, erro, carregando, tentar: () => setTentativa(t => t + 1) }
}

export function Carregando({ linhas = 4 }: { linhas?: number }) {
  return <div className="uf-esqueleto" aria-busy="true">{Array.from({ length: linhas }, (_, i) => <span key={i} />)}</div>
}

export function Falha({ texto, onTentar }: { texto: string; onTentar: () => void }) {
  return (
    <div className="uf-faixa erro" role="alert">
      <span>{texto}</span>
      <button className="uf-btn perigo" onClick={onTentar}>Tentar de novo</button>
    </div>
  )
}

export function Vazio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return <div className="uf-vazio"><p className="t">{titulo}</p>{children}</div>
}

/** Carregando, falha ou conteudo. Falha na atualizacao mantem o que ja estava na tela. */
export function Estado<T>({ r, oQue, children }: { r: Recurso<T>; oQue: string; children: (dados: T) => ReactNode }) {
  if (r.dados) return <>{r.erro && <Falha texto={`${oQue} não atualizou. Você está vendo os dados anteriores.`} onTentar={r.tentar} />}{children(r.dados)}</>
  if (r.erro) return <Falha texto={`${oQue} não carregou. O restante da ficha está certo.`} onTentar={r.tentar} />
  return <Carregando />
}

export const CSS_FICHA = `
.uf{display:flex;flex-direction:column;gap:14px;font-variant-numeric:tabular-nums;color:#f0f0f0}
.uf-btn{min-height:44px;border-radius:12px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:13px;font-weight:700;font-family:inherit;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.03);color:#f0f0f0;cursor:pointer;text-decoration:none;white-space:nowrap;transition:background .15s ease}
.uf-btn:hover{background:rgba(255,255,255,.07)}
.uf-btn:disabled{opacity:.4;cursor:not-allowed}
.uf-btn.pri,.uf-btn.pri:hover{background:linear-gradient(135deg,#f59e0b,#ef4444);border-color:transparent;color:#0a0a0a;font-weight:800}
.uf-btn.perigo{background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.35);color:#ef4444}
.uf-btn.ok{background:rgba(34,197,94,.1);border-color:rgba(34,197,94,.35);color:#22c55e}
.uf-btn.quadrado{width:44px;padding:0;flex-shrink:0}
.uf-btn.off{opacity:.4;pointer-events:none}

.uf-trilha{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.uf-volta{display:inline-flex;align-items:center;gap:6px;min-height:44px;font-size:13px;color:rgba(255,255,255,.52);text-decoration:none}
.uf-volta b{color:rgba(255,255,255,.74)}
.uf-fila{display:flex;align-items:center;gap:8px;font-size:12px;color:rgba(255,255,255,.52);font-variant-numeric:tabular-nums}
.uf-avatar{width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#f59e0b,#ef4444);color:#0a0a0a;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;flex-shrink:0;align-self:flex-start}
.uf-avatar.off{background:rgba(255,255,255,.08);color:rgba(255,255,255,.45)}
.uf-contato{display:flex;flex-wrap:wrap;align-items:center;gap:0 10px;min-width:0}
.uf-contato span{overflow-wrap:anywhere}
.uf-contato a{color:#60a5fa;text-decoration:none}
.uf-copiar{display:inline-flex;align-items:center;gap:8px;min-height:32px;background:transparent;border:0;padding:0;font:inherit;color:rgba(255,255,255,.74);cursor:pointer;text-align:left;overflow-wrap:anywhere}
.uf-copiar.ok{color:#22c55e}
.uf-selos{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.uf-selo{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.14);color:rgba(255,255,255,.74);white-space:nowrap;line-height:1.4}
.uf-selo.ambar{color:#f59e0b;background:rgba(245,158,11,.1);border-color:rgba(245,158,11,.28)}
.uf-selo.azul{color:#60a5fa;background:rgba(96,165,250,.1);border-color:rgba(96,165,250,.3)}
.uf-selo.vermelho{color:#ef4444;background:rgba(239,68,68,.1);border-color:rgba(239,68,68,.35)}
.uf-selo.verde{color:#22c55e;background:rgba(34,197,94,.08);border-color:rgba(34,197,94,.35)}
.uf-selo.creator{background:linear-gradient(135deg,#f59e0b,#ef4444);border-color:transparent;color:#0a0a0a}
.uf-topo-acoes{display:flex;gap:8px;flex-wrap:wrap}

.uf-faixa{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;border-radius:10px;padding:10px 12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.03);overflow-wrap:anywhere;white-space:pre-line}
.uf-faixa>span{flex:1;min-width:180px}
.uf-faixa.erro{color:#ef4444;border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.08)}
.uf-faixa.ok{color:#22c55e;border-color:rgba(34,197,94,.35);background:rgba(34,197,94,.08)}
.uf-esqueleto{display:flex;flex-direction:column;gap:8px}
.uf-esqueleto span{height:56px;border-radius:12px;background:linear-gradient(90deg,rgba(255,255,255,.03),rgba(255,255,255,.08),rgba(255,255,255,.03));background-size:200% 100%;animation:uf-brilho 1.4s ease infinite}
@keyframes uf-brilho{from{background-position:200% 0}to{background-position:-200% 0}}
.uf-vazio{border:1px dashed rgba(255,255,255,.14);border-radius:14px;padding:28px 20px;text-align:center;font-size:13px;color:rgba(255,255,255,.52);display:flex;flex-direction:column;align-items:center;gap:10px}
.uf-vazio p{margin:0;max-width:46ch}
.uf-vazio p.t{color:#f0f0f0;font-weight:700;font-size:14px}

.uf-atencao{border:1px solid rgba(245,158,11,.28);background:rgba(245,158,11,.05);border-radius:12px;overflow:hidden}
.uf-atencao>p{margin:0;display:flex;align-items:center;gap:8px;padding:10px 14px 4px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#f59e0b}
.uf-atencao .uf-item{display:flex;align-items:center;gap:12px;padding:10px 14px;border-top:1px solid rgba(255,255,255,.06);flex-wrap:wrap}
.uf-atencao .uf-item:first-of-type{border-top:0}

.uf-quatro{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.uf-bloco{text-align:left;display:flex;flex-direction:column;gap:4px;min-width:0;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px;color:#f0f0f0;font-family:inherit;cursor:pointer;transition:transform .15s ease,background .15s ease}
.uf-bloco:hover{transform:translateY(-2px);background:rgba(255,255,255,.05)}
.uf-bloco small{font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.52)}
.uf-bloco strong{font-size:20px;font-weight:800;letter-spacing:-.02em;line-height:1.25;margin-top:4px;overflow-wrap:anywhere}
.uf-bloco strong.ambar{color:#f59e0b}
.uf-bloco strong.vermelho{color:#ef4444}
.uf-bloco em{font-style:normal;font-size:12px;color:rgba(255,255,255,.74)}
.uf-bloco i{font-style:normal;font-size:11px;color:rgba(255,255,255,.45)}

.uf-grade{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px;align-items:start}
.uf-principal{display:flex;flex-direction:column;gap:12px;min-width:0}
.uf-abas{display:flex;gap:2px;border-bottom:1px solid rgba(255,255,255,.08);overflow-x:auto;scrollbar-width:none}
.uf-abas::-webkit-scrollbar{display:none}
.uf-abas{scroll-margin-top:72px}
.uf-abas button{min-height:44px;padding:0 14px;background:transparent;border:0;border-bottom:2px solid transparent;font-family:inherit;font-size:13px;font-weight:700;color:rgba(255,255,255,.52);cursor:pointer;display:inline-flex;align-items:center;gap:7px;white-space:nowrap;flex-shrink:0}
.uf-abas button.on{color:#f59e0b;border-bottom-color:#f59e0b}
.uf-conta{font-size:10px;font-weight:800;padding:1px 7px;border-radius:999px;background:rgba(255,255,255,.1);color:rgba(255,255,255,.62)}
.uf-conta.vermelho{background:#ef4444;color:#fff}
.uf-chips{display:flex;gap:8px;flex-wrap:wrap}
.uf-chip{min-height:36px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.08);background:transparent;font-size:12px;font-weight:700;font-family:inherit;color:rgba(255,255,255,.62);cursor:pointer;white-space:nowrap;transition:background .15s ease}
.uf-chip.on{color:#f59e0b;background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.4)}

.uf-caixa{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:6px 14px;min-width:0}
.uf-dia{margin:0;padding:12px 0 4px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.4)}
.uf-linha{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid rgba(255,255,255,.06);min-width:0;color:inherit;text-decoration:none;background:transparent;border-left:0;border-right:0;border-bottom:0;width:100%;text-align:left;font-family:inherit}
.uf-caixa>.uf-linha:first-child,.uf-dia+.uf-linha{border-top:0}
a.uf-linha,button.uf-linha{cursor:pointer}
a.uf-linha:hover .uf-t,button.uf-linha:hover .uf-t{color:#f59e0b}
.uf-ic{width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:rgba(255,255,255,.06);color:rgba(255,255,255,.62)}
.uf-ic.azul{background:rgba(96,165,250,.1);color:#60a5fa}
.uf-ic.ambar{background:rgba(245,158,11,.12);color:#f59e0b}
.uf-ic.vermelho{background:rgba(239,68,68,.12);color:#ef4444}
.uf-ic.verde{background:rgba(34,197,94,.1);color:#22c55e}
.uf-meio{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.uf-t{font-size:13px;font-weight:700;color:#f0f0f0;overflow-wrap:anywhere;transition:color .15s ease}
.uf-d{font-size:12px;color:rgba(255,255,255,.45);overflow-wrap:anywhere}
.uf-lado{flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:12px;color:rgba(255,255,255,.45);white-space:nowrap}
.uf-lado b{color:#f0f0f0;font-size:13px}
.uf-lado b.ambar{color:#f59e0b}
.uf-riscado .uf-lado b{text-decoration:line-through;color:rgba(255,255,255,.4)}
.uf-mini{width:28px;height:39px;border-radius:3px;object-fit:cover;flex-shrink:0;background:rgba(255,255,255,.06)}
.uf-mais{display:flex;justify-content:center;align-items:center;gap:12px;flex-wrap:wrap;font-size:12px;color:rgba(255,255,255,.45)}
.uf-numeros{display:flex;gap:28px;flex-wrap:wrap;padding:14px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:rgba(255,255,255,.03)}
.uf-numeros div{display:flex;flex-direction:column;gap:2px}
.uf-numeros small{font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.45)}
.uf-numeros strong{font-size:20px;font-weight:800;letter-spacing:-.02em}
.uf-numeros strong.ambar{color:#f59e0b}
.uf-titulo{margin:6px 0 0;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.45)}
.uf-pastas{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:10px}
.uf-pasta{border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:5px;min-width:0}

.uf-cabeca{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:0 0 6px}
.uf-cabeca h2{margin:0;font-size:14px;font-weight:800}
.uf-cabeca-botoes{display:flex;gap:8px;flex-wrap:wrap}
.uf-campos{margin:0;display:grid;grid-template-columns:minmax(110px,160px) minmax(0,1fr)}
.uf-campos dt,.uf-campos dd{padding:10px 0;border-top:1px solid rgba(255,255,255,.06);margin:0;font-size:13px}
.uf-campos dt{color:rgba(255,255,255,.45);padding-right:12px}
.uf-campos dd{overflow-wrap:anywhere}
.uf-campos dt:first-of-type,.uf-campos dd:first-of-type{border-top:0}
.uf-campos a{color:#60a5fa}
.uf-form{display:flex;flex-direction:column;gap:12px;padding:8px 0 12px}
.uf-form label{display:flex;flex-direction:column;gap:6px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.45)}
.uf-form input{min-height:48px;box-sizing:border-box;width:100%;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);padding:12px 14px;font-size:16px;font-family:inherit;color:#f0f0f0;letter-spacing:normal;text-transform:none;font-weight:400}
.uf-form input.ruim{border-color:rgba(239,68,68,.6)}
.uf-form small{font-size:12px;font-weight:400;letter-spacing:normal;text-transform:none;color:#ef4444}

.uf-aside{display:flex;flex-direction:column;gap:8px;min-width:0}
.uf-aside>h2{margin:0;min-height:44px;display:flex;align-items:center;gap:8px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.52)}
.uf-grupo{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:10px 0 0;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.45)}
.uf-grupo i{font-style:normal;text-transform:none;letter-spacing:0;font-size:11px}
.uf-grupo i.verde{color:#22c55e}
.uf-grupo i.ambar{color:#f59e0b}
.uf-acao{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:8px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);font-family:inherit;color:#f0f0f0;text-align:left;cursor:pointer;transition:background .15s ease,transform .15s ease}
.uf-acao:hover{background:rgba(255,255,255,.07);transform:translateY(-2px)}
.uf-acao:disabled{opacity:.4;cursor:not-allowed;transform:none}
.uf-acao .uf-t{display:block}
.uf-chave{width:38px;height:22px;border-radius:999px;background:rgba(255,255,255,.14);position:relative;flex-shrink:0;transition:background .15s ease}
.uf-chave::after{content:'';position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#f0f0f0;transition:left .15s ease}
.uf-chave.on{background:#22c55e}
.uf-chave.on::after{left:19px}
.uf-risco{margin-top:12px;border-top:1px solid rgba(255,255,255,.08);padding-top:12px;display:flex;flex-direction:column;gap:8px}
.uf-risco.aberta{border:1px solid rgba(239,68,68,.35);border-radius:12px;padding:8px}
.uf-risco>button.uf-abrir{display:flex;align-items:center;gap:8px;min-height:44px;background:transparent;border:0;padding:0 4px;font-family:inherit;font-size:12px;font-weight:700;color:rgba(255,255,255,.52);cursor:pointer;width:100%;text-align:left}

.uf-chips-folha{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.uf-barra{display:none}

@media (max-width:1080px){
  .uf-quatro{grid-template-columns:repeat(2,minmax(0,1fr))}
  .uf-grade{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:768px){
  .uf{gap:12px;padding-bottom:72px}
  .uf-topo-acoes{display:none}
  .uf-grade>.uf-aside{display:none}
  .uf-quatro{gap:8px}
  .uf-bloco{padding:10px 12px}
  .uf-bloco strong{font-size:17px}
  .uf-chip{min-height:44px}
  .uf-copiar{min-height:44px}
  .uf-contato a{display:inline-flex;align-items:center;min-height:44px}
  .uf-cabeca-botoes{display:none}
  .uf-campos{grid-template-columns:minmax(96px,120px) minmax(0,1fr)}
  .uf-atencao .uf-item .uf-btn{width:100%}
  .uf-barra{display:flex;gap:8px;position:fixed;left:0;right:0;bottom:57px;z-index:150;padding:10px 16px;background:rgba(8,10,15,.97);border-top:1px solid rgba(255,255,255,.1)}
  .uf-barra .uf-btn{flex:1}
  .uf-barra .uf-btn.quadrado{flex:0 0 44px}
}
@media (max-width:640px){
  .uf-trilha{flex-wrap:nowrap}
  .uf-volta{min-width:0}
  .uf-fila{flex-shrink:0}
  .uf-longe{display:none}
  .adm-page-head:has(>.uf-avatar){display:grid;grid-template-columns:auto minmax(0,1fr)}
  .adm-page-head:has(>.uf-avatar)>div:not(.uf-topo-acoes){display:contents}
  .adm-page-head:has(>.uf-avatar) .adm-page-h1{margin:0;font-size:22px;line-height:1.2;overflow-wrap:anywhere}
  .adm-page-head:has(>.uf-avatar) .adm-page-sub{grid-column:1/-1}
  .uf-avatar{width:48px;height:48px;font-size:18px}
}
@media (prefers-reduced-motion:reduce){.uf-esqueleto span{animation:none}.uf-bloco:hover,.uf-acao:hover{transform:none}}
`
