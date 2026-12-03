'use client'

// Folha de confirmacao do /admin: janela no computador, folha de baixo no celular. Para decisoes que precisam
// mostrar o antes e o depois, listar o alcance ou pedir um campo, o que o useAppModal nao comporta.

import { useEffect, type ReactNode } from 'react'

export function AdminFolha({ aberto, titulo, subtitulo, onFechar, travado, children, acoes }: {
  aberto: boolean
  titulo: string
  subtitulo?: ReactNode
  onFechar: () => void
  /** Enquanto a acao roda, Esc e o fundo nao fecham. */
  travado?: boolean
  children?: ReactNode
  acoes: ReactNode
}) {
  useEffect(() => {
    if (!aberto) return
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !travado) onFechar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [aberto, travado, onFechar])

  if (!aberto) return null
  return (
    <div className="adf-fundo" onClick={() => { if (!travado) onFechar() }}>
      <div className="adf" role="dialog" aria-modal="true" aria-label={titulo} onClick={e => e.stopPropagation()}>
        <div className="adf-alca" />
        <h3>{titulo}</h3>
        {subtitulo && <p className="adf-sub">{subtitulo}</p>}
        {children}
        <div className="adf-acoes">{acoes}</div>
      </div>
      <style>{`
        .adf-fundo{position:fixed;inset:0;background:rgba(8,10,15,.78);z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px}
        .adf{width:100%;max-width:460px;max-height:calc(100dvh - 32px);overflow:auto;background:#12141b;border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,.55);color:#f0f0f0;font-size:13px;line-height:1.5;overflow-wrap:anywhere}
        .adf-alca{display:none}
        .adf h3{margin:0 0 4px;font-size:17px;font-weight:800;letter-spacing:-.01em}
        .adf p{margin:0;color:rgba(255,255,255,.62)}
        .adf .adf-sub{margin:0}
        .adf-antes{display:grid;grid-template-columns:64px minmax(0,1fr);gap:8px 10px;margin:14px 0;padding:12px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:rgba(255,255,255,.03);font-variant-numeric:tabular-nums}
        .adf-antes dt{color:rgba(255,255,255,.45);font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;align-self:center}
        .adf-antes dd{margin:0}
        .adf-antes dd.novo{color:#f59e0b;font-weight:800}
        .adf-lista{margin:12px 0 0;padding:0;list-style:none;border:1px solid rgba(255,255,255,.08);border-radius:12px}
        .adf-lista li{padding:10px 12px;border-top:1px solid rgba(255,255,255,.08);color:rgba(255,255,255,.75)}
        .adf-lista li:first-child{border-top:0}
        .adf-rotulo{display:block;margin:14px 0 6px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.45)}
        .adf-campo{display:block;width:100%;box-sizing:border-box;min-height:48px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);padding:12px 14px;font-size:16px;font-family:inherit;color:#f0f0f0}
        .adf-marca{display:flex;gap:10px;align-items:center;min-height:44px;margin-top:6px;cursor:pointer}
        .adf-marca input{width:20px;height:20px;accent-color:#f59e0b;flex-shrink:0}
        .adf-erro{margin-top:12px;color:#ef4444;border:1px solid rgba(239,68,68,.35);background:rgba(239,68,68,.08);border-radius:10px;padding:10px 12px;white-space:pre-line}
        .adf-acoes{display:flex;gap:8px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap}
        .adf-btn{min-height:44px;border-radius:12px;padding:0 18px;font-size:13px;font-weight:700;font-family:inherit;cursor:pointer;border:1px solid rgba(255,255,255,.14);background:transparent;color:#f0f0f0;transition:background .15s ease,opacity .15s ease}
        .adf-btn:hover{background:rgba(255,255,255,.05)}
        .adf-btn:disabled{opacity:.4;cursor:not-allowed}
        .adf-btn.pri,.adf-btn.pri:hover{background:linear-gradient(135deg,#f59e0b,#ef4444);border-color:transparent;color:#0a0a0a;font-weight:800}
        .adf-btn.perigo{background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.35);color:#ef4444}
        @media (max-width:640px){
          .adf-fundo{align-items:flex-end;padding:0}
          .adf{max-width:none;border-radius:18px 18px 0 0;border-width:1px 0 0;background:#0d0f14;padding:10px 16px calc(20px + env(safe-area-inset-bottom,0px));max-height:92dvh}
          .adf-alca{display:block;width:40px;height:4px;border-radius:99px;background:rgba(255,255,255,.18);margin:0 auto 14px}
          .adf-acoes .adf-btn{flex:1}
        }
      `}</style>
    </div>
  )
}
