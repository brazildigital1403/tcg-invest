'use client'

// Um pedido do servico de bancada, do orcamento a entrega.
//
// Em cima: quem e o cliente e como falar com ele (WhatsApp so aparece como
// atalho se ele consentiu). Depois: a acao que o status atual pede (orcar,
// registrar aceite, receber, mover na bancada, enviar), o pagamento Pix, as
// cartas (fotos do cliente, custodia, midias de entrada/saida e laudo) e a
// linha do tempo. Enquanto a pagina do cliente (F9) nao existe, o aceite
// combinado por WhatsApp e registrado aqui.

import { use, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabaseClient'
import {
  STATUS_SERVICO, TRANSICOES_ADMIN, MIDIAS_ADMIN, CAMPOS_LAUDO, SERVICOS, PRECOS, PRAZOS, CORREIOS_VD, taxaValorDeclaradoCents, OBJETIVOS, ROTULO_GRADUADORA, GRADUADORAS,
  STATUS_RELATORIO, FOTOS_ENTRADA, FOTOS_SAIDA, brl, numeroServico, fmtDataHoraBRT, fmtDataHoraAnoBRT, turnoServico, ROTULO_VALOR_DECLARADO, etapaDevida, type FichaCondicao, type SlotFoto, avisoRastreio,
} from '@/lib/servicos'
import FichaCondicaoForm from '@/components/servicos/admin/FichaCondicao'
import ChecklistFotos from '@/components/servicos/admin/ChecklistFotos'
import PropostaEditor, { type Procedimento } from '@/components/servicos/admin/PropostaEditor'
import { useAvisoNaoSalvo } from '@/components/servicos/admin/useAvisoNaoSalvo'
import CampoProximoPasso from '@/components/servicos/admin/CampoProximoPasso'
import { IconChevronLeft, IconWhatsApp, IconCheck, IconClose, IconUpload, IconWarning, IconHistory, IconTruck } from '@/components/ui/Icons'
import GaleriaMidias from '@/components/servicos/GaleriaMidias'
import Rastreio from '@/components/servicos/Rastreio'

type Sol = {
  id: string; numero: number; servico: string; prazo: string; status: string
  valor_declarado_cents: number; orcamento_cents: number | null; seguro_cents: number | null
  frete_volta_cents: number | null; total_cents: number | null; orcamento_obs: string | null
  pagamento_metodo: string | null; pago_em: string | null; whatsapp: string | null; whatsapp_consentido: boolean
  rastreio_ida: string | null; rastreio_volta: string | null; lacre_volta: string | null; created_at: string
  objetivo: string | null; objetivo_outro: string | null; graduadora_alvo: string | null
  proposta_enviada_em: string | null; proposta_aceita_em: string | null
}
type Item = {
  id: string; nome: string; card_id: string | null; queixas: string[]; obs: string | null
  valor_declarado_cents: number; custodia: string | null; aceito: boolean | null; recusa_motivo: string | null
  laudo: Record<string, string> | null
  ficha_entrada: FichaCondicao | null; ficha_saida: FichaCondicao | null
}
type Evento = { id: string; status: string; nota: string | null; created_at: string }
type Midia = { id: string; item_id: string | null; tipo: string; posicao: string | null; mime: string; tamanho: number; url: string | null }
type Proc = Procedimento & { id: string; item_id: string; decisao: string }
type Pagamento = {
  id: string; etapa: 'sinal' | 'servico' | 'integral'; valor_cents: number; metodo: string | null; pago_em: string | null
  reembolsado_cents?: number; reembolsado_em?: string | null
}
const ROTULO_ETAPA: Record<string, string> = { sinal: 'Sinal (valor declarado + frete)', servico: 'Serviço', integral: 'Pagamento integral' }
type Dados = {
  solicitacao: Sol; cliente: { name: string; email: string } | null; itens: Item[]; eventos: Evento[]; midias: Midia[]
  procedimentos: Proc[]; pendencias_entrada: string[]; pendencias_saida: string[]
  fila_expresso?: { id: string; numero: number }[]
  pagamentos: Pagamento[]
}

const ROTULO_MIDIA: Record<string, string> = {
  cliente_frente: 'Frente (cliente)', cliente_verso: 'Verso (cliente)', cliente_extra: 'Extra (cliente)',
  ...Object.fromEntries(MIDIAS_ADMIN.map(m => [m.tipo, m.rotulo])),
}

function reais(cents: number | null | undefined) { return cents == null ? '—' : `R$ ${brl(cents / 100)}` }
function paraCents(v: string) {
  const n = Number(v.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}
function formatarWhats(d: string) { return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d }

export default function AdminServicoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [dados, setDados] = useState<Dados | null>(null)
  const [erroCarga, setErroCarga] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; t: string } | null>(null)

  const carregar = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/servicos/${id}`, { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setErroCarga(d.error || 'Não deu para carregar o pedido.'); return }
      setErroCarga('')
      setDados(d)
    } catch { setErroCarga('Sem conexão com o servidor.') }
  }, [id])
  useEffect(() => { carregar() }, [carregar])

  async function acao(payload: Record<string, unknown>, rotulo: string, sucesso: string) {
    setOcupado(rotulo); setMsg(null)
    try {
      const r = await fetch(`/api/admin/servicos/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg({ tipo: 'erro', t: d.error || 'Não deu certo.' }); return false }
      setMsg({ tipo: 'ok', t: sucesso })
      await carregar()
      return true
    } catch { setMsg({ tipo: 'erro', t: 'Sem conexão com o servidor.' }); return false }
    finally { setOcupado('') }
  }

  // Envio puro de UMA midia: url assinada, upload direto no bucket e registro.
  // Nao mexe no `ocupado` nem recarrega: quem chama decide quando recarregar
  // (o checklist de fotos recarrega uma vez so, no fim do lote). Lanca erro.
  async function enviarMidia(tipo: string, itemId: string | null, file: File, posicao: string | null = null) {
    const post = async (payload: Record<string, unknown>, falha: string) => {
      let r: Response
      try {
        r = await fetch(`/api/admin/servicos/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      } catch { throw new Error('Sem conexão com o servidor.') }
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || falha)
      return d
    }
    const d = await post({ acao: 'midia_url', tipo, item_id: itemId, mime: file.type }, 'Não deu para preparar o envio.')
    const { error } = await supabase.storage.from('servico-midias').uploadToSignedUrl(d.path, d.token, file, { contentType: file.type })
    if (error) throw new Error('O arquivo não subiu. Tente de novo.')
    await post({ acao: 'midia_confirmar', tipo, item_id: itemId, posicao, path: d.path }, 'Não deu para registrar o arquivo.')
  }

  // Uploads avulsos (video, laudo, arquivos do pedido): um arquivo por vez.
  async function subirMidia(tipo: string, itemId: string | null, file: File, posicao: string | null = null) {
    const chave = posicao ? `midia-${tipo}-${posicao}` : `midia-${tipo}-${itemId}`
    if (file.size > 50 * 1024 * 1024) {
      setMsg({ tipo: 'erro', t: `O arquivo tem ${Math.round(file.size / 1048576)} MB e o limite é 50 MB. Grave ou exporte em resolução menor (1080p) em vez de cortar o vídeo: a abertura precisa aparecer inteira.` })
      return
    }
    setOcupado(chave); setMsg(null)
    try {
      await enviarMidia(tipo, itemId, file, posicao)
      setMsg({ tipo: 'ok', t: 'Arquivo enviado.' })
      await carregar()
    } catch (e) { setMsg({ tipo: 'erro', t: e instanceof Error ? e.message : 'Não deu certo.' }) }
    finally { setOcupado('') }
  }

  if (erroCarga) return <div className="sv-adm"><style>{CSS}</style><p className="ad-erro">{erroCarga}</p><button type="button" className="ad-bt" onClick={carregar}>Tentar de novo</button></div>
  if (!dados) return <div className="sv-adm"><style>{CSS}</style><p className="ad-muted">Carregando...</p></div>

  const { solicitacao: s, cliente, itens, eventos, midias, procedimentos, pendencias_entrada, pendencias_saida, pagamentos, fila_expresso } = dados
  const objetivo = OBJETIVOS.find(o => o.id === s.objetivo)?.rotulo
  const vez = turnoServico(s.status, s.proposta_aceita_em)
  // Confirmar Pix so na etapa devida; sem etapa devida (ja na bancada), libera as abertas.
  const devida = etapaDevida(s.status, !!s.proposta_aceita_em, pagamentos)

  return (
    <div className="sv-adm">
      <style>{CSS}</style>
      <Link href="/admin/servicos" className="ad-voltar"><IconChevronLeft size={16} /> Serviços</Link>

      <header className="ad-topo">
        <div>
          <h1>{numeroServico(s.numero)} <span className={`ad-pill ad-pill-${vez}`}>{STATUS_SERVICO[s.status] || s.status}</span></h1>
          <p className="ad-muted">
            {SERVICOS.find(x => x.id === s.servico)?.nome} · {itens.length} {itens.length === 1 ? 'carta' : 'cartas'} · prazo {s.prazo === 'expresso' ? 'expresso' : 'padrão'} · pedido em {fmtDataHoraBRT.format(new Date(s.created_at))}
          </p>
          {s.status === 'aguardando_orcamento' && (
            <p className={`ad-muted${Date.now() > new Date(s.created_at).getTime() + 48 * 3600e3 ? ' ad-atrasado' : ''}`}>Orçar até {fmtDataHoraBRT.format(new Date(new Date(s.created_at).getTime() + 48 * 3600e3))}</p>
          )}
          {!!fila_expresso?.length && (
            <p className="ad-aviso"><IconWarning size={14} /> Fila: este cliente tem expresso em andamento ({fila_expresso.map(e => <Link key={e.id} href={`/admin/servicos/${e.id}`}>{numeroServico(e.numero)}</Link>).reduce<React.ReactNode[]>((a, el, i) => (i ? [...a, ', ', el] : [el]), [])}). Este pedido só entra na bancada depois que o expresso for enviado.</p>
          )}
          {objetivo && (
            <p className={`ad-objetivo${s.objetivo === 'graduacao' ? ' ad-objetivo-grad' : ''}`}>
              Objetivo: <b>{s.objetivo === 'outro' ? s.objetivo_outro : objetivo}</b>
              {s.objetivo === 'graduacao' && <> · graduadora: <b>{ROTULO_GRADUADORA[s.graduadora_alvo || ''] || s.graduadora_alvo}</b></>}
            </p>
          )}
          {(STATUS_RELATORIO as readonly string[]).includes(s.status) && (
            <a className="ad-bt ad-bt-pri ad-relatorio" href={`/admin/servicos/${s.id}/relatorio`} target="_blank" rel="noopener">Gerar relatório</a>
          )}
          {['orcado', 'aceito'].includes(s.status) && (
            <a className="ad-bt ad-relatorio" href={`/admin/servicos/${s.id}/guia`} target="_blank" rel="noopener">Guia de envio (PDF)</a>
          )}
        </div>
        <div className="ad-cliente">
          <b>{cliente?.name || 'Cliente'}</b>
          <a href={`mailto:${cliente?.email}`}>{cliente?.email}</a>
          {s.whatsapp && (s.whatsapp_consentido
            ? <a className="ad-bt ad-bt-whats" href={`https://wa.me/55${s.whatsapp}`} target="_blank" rel="noopener"><IconWhatsApp size={15} /> {formatarWhats(s.whatsapp)}</a>
            : <span className="ad-muted">{formatarWhats(s.whatsapp)} (sem consentimento para WhatsApp)</span>)}
        </div>
      </header>

      <div className="ad-toast" aria-live="polite" role="status">
        {msg && <p className={msg.tipo === 'ok' ? 'ad-ok' : 'ad-erro'}>{msg.t} <button type="button" className="ad-toast-x" aria-label="Fechar aviso" onClick={() => setMsg(null)}><IconClose size={14} /></button></p>}
      </div>

      <div className="ad-grid">
        <div className="ad-col">
          {['aguardando_orcamento', 'orcado'].includes(s.status) && (
            <Orcamento sol={s} itens={itens} ocupado={!!ocupado} enviar={p => acao({ acao: 'orcar', ...p }, 'orcar', 'Orçamento salvo.')} />
          )}

          <section className="ad-card">
            <h2>Cartas</h2>
            <div className="ad-itens">
              {itens.map((it, i) => (
                <CartaAdmin
                  key={it.id}
                  idx={i}
                  pedidoId={s.id}
                  item={it}
                  status={s.status}
                  servico={s.servico}
                  midias={midias.filter(m => m.item_id === it.id)}
                  procs={procedimentos.filter(p => p.item_id === it.id)}
                  ocupado={ocupado}
                  subir={(tipo, f, posicao) => subirMidia(tipo, it.id, f, posicao)}
                  enviarFoto={(slot, f) => enviarMidia(slot.tipo, it.id, f, slot.posicao)}
                  recarregar={carregar}
                  salvarLaudo={laudo => acao({ acao: 'laudo', item_id: it.id, laudo }, `laudo-${it.id}`, 'Laudo salvo.')}
                  salvarFicha={(lado, ficha) => acao({ acao: 'ficha', item_id: it.id, lado, ficha }, `ficha-${lado}-${it.id}`, 'Ficha salva.')}
                  salvarProcs={lista => acao({ acao: 'procedimentos', item_id: it.id, procedimentos: lista }, `procs-${it.id}`, 'Proposta da carta salva.')}
                />
              ))}
            </div>
          </section>

          <section className="ad-card">
            <h2>Arquivos do pedido</h2>
            <div className="ad-midias">
              <GaleriaMidias midias={paraGaleria(midias.filter(m => !m.item_id))} tamanho={92} />
              {!midias.some(m => !m.item_id) && <p className="ad-muted" style={{ margin: 0 }}>Nenhum ainda.</p>}
            </div>
            <div className="ad-uploads">
              {MIDIAS_ADMIN.filter(m => !m.porItem).map(m => (
                <BotaoUpload key={m.tipo} rotulo={m.rotulo} ocupado={ocupado === `midia-${m.tipo}-null`} aceitar={m.tipo === 'video_abertura' ? 'video/mp4,video/quicktime' : 'image/*'} onFile={f => subirMidia(m.tipo, null, f)} />
              ))}
            </div>
          </section>
        </div>

        <aside className="ad-col ad-lado">
          <FalarComCliente
            status={s.status}
            ocupado={!!ocupado}
            enviar={texto => acao({ acao: 'atualizacao', texto }, 'atualizacao', 'Atualização enviada ao cliente por e-mail e no sino.')}
            lembrar={() => acao({ acao: 'lembrar' }, 'lembrar', 'Lembrete enviado ao cliente.')}
          />
          <Acoes
            sol={s}
            ocupado={ocupado}
            pendencias={s.status === 'recebida' ? pendencias_entrada : pendencias_saida}
            procs={procedimentos}
            pagamentos={pagamentos}
            cobrancaEnviada={eventos.some(e => e.status === 'cobranca_servico')}
            cobrarServico={valor => acao({ acao: 'cobrar_servico', valor_cents: valor }, 'cobrar_servico', 'Cobrança do serviço enviada ao cliente.')}
            mover={(para, extra) => {
              // A carta pode chegar antes do Pix: deixa marcar, mas avisa.
              const primeira = pagamentos.find(p => p.etapa === 'integral' || p.etapa === 'sinal')
              if (para === 'recebida' && primeira && !primeira.pago_em
                && !confirm(`O pagamento ${primeira.etapa === 'sinal' ? 'do sinal' : 'do orçamento'} ainda não foi confirmado. Marcar a carta como recebida mesmo assim?`)) return Promise.resolve(false)
              return acao({ acao: 'status', para, ...extra }, `status-${para}`, `Status: ${STATUS_SERVICO[para]}.`)
            }}
            enviarProposta={() => {
              // Aviso, nao trava: dano marcado na ficha de entrada sem procedimento na proposta.
              const soltos = itens.filter(i => i.aceito !== false
                && ((i.ficha_entrada?.danos_frente?.length || 0) + (i.ficha_entrada?.danos_verso?.length || 0)) > 0
                && !procedimentos.some(p => p.item_id === i.id))
              if (soltos.length && !confirm(`${soltos.map(i => i.nome).join(', ')}: tem dano marcado na ficha de entrada e nenhum procedimento na proposta. O termo diz que o cliente foi informado da condição. Enviar mesmo assim?`)) return Promise.resolve(false)
              return acao({ acao: 'enviar_proposta' }, 'enviar_proposta', 'Proposta enviada ao cliente.')
            }}
          />

          <section className="ad-card">
            <h2>Valores</h2>
            <dl className="ad-dl">
              <div><dt>Declarado</dt><dd>{reais(s.valor_declarado_cents)}</dd></div>
              <div><dt>Serviço</dt><dd>{reais(s.orcamento_cents)}</dd></div>
              <div><dt>{ROTULO_VALOR_DECLARADO}</dt><dd>{reais(s.seguro_cents)}</dd></div>
              <div><dt>Frete de volta</dt><dd>{reais(s.frete_volta_cents)}</dd></div>
              <div className="ad-total"><dt>Total</dt><dd>{reais(s.total_cents)}</dd></div>
            </dl>
            {s.orcamento_obs && <p className="ad-obs">{s.orcamento_obs}</p>}
            {pagamentos.length > 0 ? (
              <div className="ad-pags">
                {pagamentos.map(pg => (
                  <div key={pg.id} className={`ad-pag${pg.pago_em ? ' ad-pag-ok' : ''}`}>
                    <div><b>{ROTULO_ETAPA[pg.etapa]}</b><span>{reais(pg.valor_cents)}</span></div>
                    {pg.pago_em
                      ? <small><IconCheck size={12} /> {pg.metodo === 'stripe' ? 'Cartão' : 'Pix'} em {fmtDataHoraBRT.format(new Date(pg.pago_em))}</small>
                      : (devida ? devida.etapa === pg.etapa : ['em_bancada', 'descansando', 'pronta'].includes(s.status)) && (
                        <button type="button" className="ad-bt" disabled={!!ocupado}
                          onClick={() => confirm(`Confirmar que o Pix de ${reais(pg.valor_cents)} (${ROTULO_ETAPA[pg.etapa].toLowerCase()}) caiu?`) && acao({ acao: 'pagamento', etapa: pg.etapa }, `pagamento-${pg.etapa}`, 'Pagamento confirmado.')}>
                          {ocupado === `pagamento-${pg.etapa}` ? 'Salvando...' : 'Confirmar Pix'}
                        </button>
                      )}
                    {pg.pago_em && (
                      <Estorno pg={pg} ocupado={ocupado}
                        estornar={(valor, motivo) => acao(
                          { acao: 'estornar', pagamento_id: pg.id, valor_cents: valor, motivo, ...(pg.metodo === 'pix_manual' ? { pix_devolvido: true } : {}) },
                          `estorno-${pg.id}`,
                          pg.metodo === 'stripe' ? 'Estorno feito na Stripe e registrado.' : 'Devolução por Pix registrada.',
                        )} />
                    )}
                  </div>
                ))}
              </div>
            ) : s.pago_em
              ? <p className="ad-ok" style={{ margin: 0 }}><IconCheck size={14} /> Pago via Pix em {fmtDataHoraBRT.format(new Date(s.pago_em))}</p>
              : s.total_cents != null && ['orcado', 'aceito', 'recebida', 'proposta', 'em_bancada', 'descansando', 'pronta'].includes(s.status) && (
                <button type="button" className="ad-bt" disabled={!!ocupado} onClick={() => confirm('Confirmar que o Pix deste pedido caiu?') && acao({ acao: 'pagamento' }, 'pagamento', 'Pagamento registrado.')}>
                  Registrar pagamento via Pix
                </button>
              )}
            {(s.rastreio_ida || s.rastreio_volta) && (
              <dl className="ad-dl" style={{ marginTop: 12 }}>
                {s.rastreio_ida && <div className="ad-rz"><dt>Rastreio ida</dt><dd><Rastreio codigo={s.rastreio_ida} /></dd></div>}
                {s.rastreio_volta && <div className="ad-rz"><dt>Rastreio volta</dt><dd><Rastreio codigo={s.rastreio_volta} /></dd></div>}
                {s.lacre_volta && <div><dt>Lacre</dt><dd>{s.lacre_volta}</dd></div>}
              </dl>
            )}
          </section>

          <section className="ad-card">
            <h2>Linha do tempo</h2>
            <ol className="ad-tl">
              {[...eventos].reverse().map(e => (
                <li key={e.id}>
                  <b>{STATUS_SERVICO[e.status] || (e.status === 'fotos_completas' ? 'Fotos recebidas' : e.status)}</b>
                  {e.nota && <span>{e.nota}</span>}
                  <small>{fmtDataHoraBRT.format(new Date(e.created_at))}</small>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  )
}

// ── Estorno de uma etapa paga ───────────────────────────────────────────────
// Cartao: o servidor cria o refund na Stripe e so depois grava. Pix: a Bynx
// devolve pelo banco e aqui so registra. Nada muda o status do pedido.

function Estorno({ pg, ocupado, estornar }: {
  pg: Pagamento; ocupado: string
  estornar: (valorCents: number, motivo: string) => Promise<boolean>
}) {
  const ja = pg.reembolsado_cents || 0
  const restante = pg.valor_cents - ja
  const cartao = pg.metodo === 'stripe'
  const [aberto, setAberto] = useState(false)
  const [valor, setValor] = useState(brl(restante / 100))
  const [motivo, setMotivo] = useState('')
  const valorCents = paraCents(valor)
  const valorOk = Number.isInteger(valorCents) && valorCents > 0 && valorCents <= restante
  const rotulo = `estorno-${pg.id}`

  async function enviar() {
    if (!valorOk || motivo.trim().length < 3) return
    const pergunta = cartao
      ? `Estornar ${reais(valorCents)} no cartão do cliente? Isso não pode ser desfeito.`
      : `Confirmar que você já devolveu ${reais(valorCents)} por Pix ao cliente? O registro não pode ser desfeito.`
    if (!confirm(pergunta)) return
    if (await estornar(valorCents, motivo.trim())) { setAberto(false); setMotivo('') }
  }

  return (
    <>
      {ja > 0 && (
        <small className="ad-estornado">
          <IconHistory size={12} /> {cartao ? 'Estornado' : 'Devolvido por Pix'} {reais(ja)}
          {pg.reembolsado_em ? ` em ${fmtDataHoraAnoBRT.format(new Date(pg.reembolsado_em))}` : ''}
          {ja < pg.valor_cents ? ` (resta ${reais(restante)})` : ''}
        </small>
      )}
      {restante > 0 && (pg.metodo === 'stripe' || pg.metodo === 'pix_manual') && (
        aberto ? (
          <div className="ad-estorno">
            {!cartao && (
              <p className="ad-aviso"><IconWarning size={14} /> Estorno de Pix é manual: devolva pelo banco primeiro. Aqui só se registra a devolução.</p>
            )}
            <label><span>Valor (máximo {reais(restante)})</span>
              <input className="ad-in" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} />
            </label>
            <label><span>Motivo (fica no registro interno, o cliente não vê)</span>
              <input className="ad-in" value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} placeholder="Ex.: carta recusada na chegada" />
            </label>
            {!valorOk && valor.trim() !== '' && <p className="ad-erro" style={{ margin: 0 }}>Valor entre R$ 0,01 e {reais(restante)}.</p>}
            <div className="ad-estorno-bts">
              <button type="button" className="ad-bt" disabled={ocupado === rotulo} onClick={() => setAberto(false)}>Cancelar</button>
              <button type="button" className="ad-bt ad-bt-perigo" disabled={!!ocupado || !valorOk || motivo.trim().length < 3} onClick={enviar}>
                {ocupado === rotulo ? 'Estornando...' : cartao ? `Estornar ${valorOk ? reais(valorCents) : ''}` : 'Registrar devolução'}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="ad-bt ad-bt-perigo ad-bt-estorno" disabled={!!ocupado}
            onClick={() => { setValor(brl(restante / 100)); setAberto(true) }}>
            {cartao ? 'Estornar' : 'Registrar devolução do Pix'}
          </button>
        )
      )}
    </>
  )
}

// ── Orcamento ───────────────────────────────────────────────────────────────

function Orcamento({ sol, itens, ocupado, enviar }: {
  sol: Sol; itens: Item[]; ocupado: boolean
  enviar: (p: Record<string, unknown>) => Promise<boolean>
}) {
  // Taxa de valor declarado dos Correios na volta (coluna seguro_cents, nome antigo).
  // Sugestao pela tarifa de balcao; o admin corrige se postar por contrato.
  const sugestaoSeguro = taxaValorDeclaradoCents(sol.valor_declarado_cents)
  const acimaSedex = sol.valor_declarado_cents > CORREIOS_VD.tetoSedexCents
  const acimaPac = sol.valor_declarado_cents > CORREIOS_VD.tetoPacCents
  const [decisao, setDecisao] = useState<Record<string, { aceito: boolean; motivo: string }>>(() =>
    Object.fromEntries(itens.map(i => [i.id, { aceito: i.aceito !== false, motivo: i.recusa_motivo || '' }])))
  const [servico, setServico] = useState(sol.orcamento_cents != null ? brl(sol.orcamento_cents / 100) : '')
  const [seguro, setSeguro] = useState(sol.seguro_cents != null ? brl(sol.seguro_cents / 100) : sugestaoSeguro != null ? brl(sugestaoSeguro / 100) : '')
  const [frete, setFrete] = useState(sol.frete_volta_cents != null ? brl(sol.frete_volta_cents / 100) : '')
  const [obs, setObs] = useState(sol.orcamento_obs || '')
  const [inicial] = useState(() => JSON.stringify([servico, seguro, frete, obs, decisao]))
  useAvisoNaoSalvo(JSON.stringify([servico, seguro, frete, obs, decisao]) !== inicial)
  // Cotacao da volta pelo Melhor Envio (envelope A4 com relatorio; so le).
  type OpcaoVolta = { id: number; nome: string; empresa: string; prazoDias: number; freteCents: number; valorDeclaradoCents: number; pesoG: number }
  const [cot, setCot] = useState<{ carregando: boolean; erro: string; opcoes: OpcaoVolta[]; cep: string; escolhida: number | null }>({ carregando: false, erro: '', opcoes: [], cep: '', escolhida: null })
  async function cotarVolta() {
    const aceitas = itens.filter(i => decisao[i.id]?.aceito !== false)
    setCot(c => ({ ...c, carregando: true, erro: '' }))
    try {
      const r = await fetch(`/api/admin/servicos/${sol.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'cotar_frete', cartas: aceitas.length || 1, valor_declarado_cents: aceitas.reduce((t, i) => t + i.valor_declarado_cents, 0) }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setCot(c => ({ ...c, carregando: false, erro: d.error || 'Não foi possível cotar.' })); return }
      setCot({ carregando: false, erro: (d.opcoes || []).length ? '' : 'Nenhuma opção para esse CEP.', opcoes: d.opcoes || [], cep: d.cep_destino || '', escolhida: null })
    } catch {
      setCot(c => ({ ...c, carregando: false, erro: 'Sem conexão.' }))
    }
  }
  function usarOpcao(o: OpcaoVolta) {
    setFrete(brl(o.freteCents / 100))
    setSeguro(brl(o.valorDeclaradoCents / 100))
    setCot(c => ({ ...c, escolhida: o.id }))
  }

  const todasRecusadas = itens.every(i => decisao[i.id]?.aceito === false)
  const total = useMemo(() => {
    const v = [servico, seguro, frete].map(x => (x ? paraCents(x) : 0))
    return v.some(Number.isNaN) ? null : v.reduce((a, b) => a + b, 0)
  }, [servico, seguro, frete])

  return (
    <section className="ad-card ad-card-acao">
      <h2>{sol.status === 'orcado' ? 'Revisar orçamento' : 'Orçar'}</h2>
      <p className="ad-muted" style={{ marginTop: -6 }}>Recuse a carta que precisaria de tinta, cola ou corte, e diga o porquê. O cliente vê o motivo.</p>
      <div className="ad-orc-itens">
        {itens.map((i, k) => {
          const d = decisao[i.id]
          return (
            <div key={i.id} className="ad-orc-item">
              <div className="ad-orc-l"><b>{k + 1}. {i.nome}</b><small>declarado {reais(i.valor_declarado_cents)}</small></div>
              <div className="ad-toggle">
                <button type="button" className={d.aceito ? 'on' : ''} onClick={() => setDecisao(x => ({ ...x, [i.id]: { ...d, aceito: true } }))}><IconCheck size={13} /> Tratar</button>
                <button type="button" className={!d.aceito ? 'on off' : ''} onClick={() => setDecisao(x => ({ ...x, [i.id]: { ...d, aceito: false } }))}><IconClose size={13} /> Recusar</button>
              </div>
              {!d.aceito && (
                <input className="ad-in ad-orc-motivo" placeholder="Motivo da recusa (o cliente vê)" value={d.motivo} maxLength={300}
                  onChange={e => setDecisao(x => ({ ...x, [i.id]: { ...d, motivo: e.target.value } }))} />
              )}
            </div>
          )
        })}
      </div>

      {!todasRecusadas && sol.prazo === 'expresso' && PRECOS?.expresso != null && (
        <p className="ad-aviso"><IconWarning size={14} /> Pedido expresso: inclua R$ {brl(PRECOS.expresso)} no valor do serviço. A volta vai por SEDEX (considere no frete) e a carta precisa ser postada em até {PRAZOS.expressoDiasUteis} dias úteis após a chegada.</p>
      )}
      {!todasRecusadas && (
        <div className="ad-valores">
          <label><span>Serviço</span><input className="ad-in" inputMode="decimal" placeholder="0,00" value={servico} onChange={e => setServico(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          <label><span>Valor declarado Correios (use Cotar frete)</span><input className="ad-in" inputMode="decimal" placeholder="0,00" value={seguro} onChange={e => setSeguro(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          <label><span>Frete de volta</span><input className="ad-in" inputMode="decimal" placeholder="0,00" value={frete} onChange={e => setFrete(e.target.value.replace(/[^\d.,]/g, ''))} /></label>
          <div className="ad-total-orc"><span>Total</span><b>{total == null ? 'valor inválido' : reais(total)}</b></div>
        </div>
      )}
      {!todasRecusadas && (
        <div className="ad-cot">
          <button type="button" className="ad-bt" disabled={cot.carregando} onClick={cotarVolta}>
            <IconTruck size={15} /> {cot.carregando ? 'Cotando...' : cot.opcoes.length ? 'Cotar de novo' : 'Cotar frete de volta'}
          </button>
          {cot.erro && <p className="ad-muted">{cot.erro}</p>}
          {cot.opcoes.length > 0 && (
            <>
              <p className="ad-muted">Envelope A4 com relatório, {cot.opcoes[0].pesoG} g, até o CEP {cot.cep}{sol.prazo === 'expresso' ? ' · só SEDEX (expresso)' : ''}. Escolher preenche o frete e o valor declarado.</p>
              <ul className="ad-cot-l">
                {cot.opcoes.map(o => (
                  <li key={o.id}>
                    <button type="button" className={cot.escolhida === o.id ? 'on' : ''} onClick={() => usarOpcao(o)}>
                      <b>{o.empresa} {o.nome}</b>
                      <span>{o.prazoDias} {o.prazoDias === 1 ? 'dia útil' : 'dias úteis'}</span>
                      <span>frete {reais(o.freteCents)} + valor declarado {reais(o.valorDeclaradoCents)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {!todasRecusadas && acimaSedex && (
        <p className="ad-aviso"><IconWarning size={14} /> Valor declarado acima do teto do SEDEX ({reais(CORREIOS_VD.tetoSedexCents)}, vigente desde {CORREIOS_VD.vigencia}): os Correios não aceitam declarar esse valor. Combine a entrega com o cliente antes de orçar.</p>
      )}
      {!todasRecusadas && !acimaSedex && acimaPac && (
        <p className="ad-aviso"><IconWarning size={14} /> Acima do teto do PAC ({reais(CORREIOS_VD.tetoPacCents)}): a volta precisa ir por SEDEX. Considere isso no frete.</p>
      )}
      <textarea className="ad-in" rows={3} placeholder="Observação para o cliente (opcional)" value={obs} maxLength={2000} onChange={e => setObs(e.target.value)} />
      <button
        type="button"
        className={`ad-bt ad-bt-pri${todasRecusadas ? ' ad-bt-perigo' : ''}`}
        disabled={ocupado || (!todasRecusadas && (!servico || total == null))}
        onClick={() => {
          if (todasRecusadas && !confirm('Recusar o pedido inteiro? Nenhuma carta será tratada.')) return
          enviar({
            itens: itens.map(i => ({ id: i.id, aceito: decisao[i.id].aceito, recusa_motivo: decisao[i.id].motivo })),
            orcamento_cents: servico ? paraCents(servico) : null,
            seguro_cents: seguro ? paraCents(seguro) : null,
            frete_volta_cents: frete ? paraCents(frete) : null,
            obs,
          })
        }}
      >
        {todasRecusadas ? 'Recusar o pedido' : sol.status === 'orcado' ? 'Atualizar orçamento' : 'Salvar orçamento'}
      </button>
      {sol.status === 'aguardando_orcamento' && (
        <p className="ad-muted" style={{ margin: 0 }}>Ao salvar, o cliente recebe o orçamento por e-mail e no sino. Se quiser, avise também pelo WhatsApp.</p>
      )}
    </section>
  )
}

// ── Acoes de status ─────────────────────────────────────────────────────────

const ROTULO_ACAO: Record<string, string> = {
  aceito: 'Registrar aceite do cliente',
  recusado_cliente: 'Cliente recusou',
  recebida: 'Carta chegou',
  em_bancada: 'Levar para a bancada',
  descansando: 'Em descanso',
  pronta: 'Pronta',
  enviada: 'Enviar de volta',
  entregue: 'Entregue',
  devolvida_sem_servico: 'Devolver sem serviço',
  cancelado: 'Cancelar pedido',
}
const PERIGO = ['cancelado', 'recusado_cliente', 'devolvida_sem_servico']

function Acoes({ sol, ocupado, pendencias, procs, pagamentos, cobrancaEnviada, cobrarServico, mover, enviarProposta }: {
  sol: Sol; ocupado: string; pendencias: string[]; procs: Proc[]; pagamentos: Pagamento[]
  cobrancaEnviada: boolean; cobrarServico: (valor: number) => Promise<boolean>
  mover: (para: string, extra?: Record<string, unknown>) => Promise<boolean>
  enviarProposta: () => Promise<boolean>
}) {
  const [nota, setNota] = useState('')
  const [rastreio, setRastreio] = useState('')
  const [lacre, setLacre] = useState('')
  const preGrading = sol.servico === 'pre_grading'
  // Bancada a partir da chegada so no pre-grading; no resto, a proposta vem antes.
  const opcoes = (TRANSICOES_ADMIN[sol.status] || []).filter(p => !(sol.status === 'recebida' && p === 'em_bancada' && !preGrading))
  const aprovados = procs.filter(p => p.decisao === 'aprovado').length
  const aberto = (e: string) => pagamentos.some(pg => pg.etapa === e && !pg.pago_em)
  const bancadaSemPagamento = (sol.status === 'proposta' && aberto('servico')) || (sol.status === 'recebida' && aberto('integral'))
  const pagServico = pagamentos.find(pg => pg.etapa === 'servico' && !pg.pago_em)
  const recusados = procs.filter(p => p.decisao === 'recusado').length
  const [valorServico, setValorServico] = useState(pagServico ? brl(pagServico.valor_cents / 100) : '')
  const mostraCobranca = sol.status === 'proposta' && !!sol.proposta_aceita_em && !!pagServico && aprovados > 0
  if (!opcoes.length) return null

  return (
    <section className="ad-card ad-card-acao">
      <h2>Próximo passo</h2>
      {pendencias.length > 0 && (
        <div className="ad-pend">
          <b>Antes de seguir, falta:</b>
          <ul>{pendencias.map(p => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      {mostraCobranca && (
        <div className="ad-cobranca">
          <b>Cobrança do serviço</b>
          <span className="ad-muted" style={{ margin: 0 }}>
            {cobrancaEnviada
              ? 'Enviada ao cliente. Se mudar o valor, a cobrança é reenviada.'
              : recusados > 0
                ? `O cliente recusou ${recusados} ${recusados === 1 ? 'procedimento' : 'procedimentos'}. Confira o valor antes de cobrar.`
                : 'Confira o valor e envie a cobrança.'}
          </span>
          <div className="ad-cobranca-lin">
            <span>R$</span>
            <input className="ad-in" inputMode="decimal" value={valorServico} onChange={e => setValorServico(e.target.value.replace(/[^\d.,]/g, ''))} />
            <button type="button" className="ad-bt ad-bt-pri" disabled={!!ocupado || !(paraCents(valorServico) > 0)}
              onClick={() => confirm(`Enviar ao cliente a cobrança do serviço de R$ ${valorServico}?`) && cobrarServico(paraCents(valorServico))}>
              {ocupado === 'cobrar_servico' ? 'Enviando...' : cobrancaEnviada ? 'Reenviar com este valor' : 'Enviar cobrança'}
            </button>
          </div>
        </div>
      )}
      {opcoes.includes('em_bancada') && bancadaSemPagamento && (
        <p className="ad-aviso"><IconWarning size={14} /> A bancada só libera depois do pagamento {sol.status === 'proposta' ? 'do serviço' : ''} confirmado, no quadro Valores.</p>
      )}
      {sol.status === 'aceito' && aberto('sinal') && (
        <p className="ad-aviso"><IconWarning size={14} /> O cliente só vê o endereço depois do sinal confirmado.</p>
      )}
      {sol.status === 'recebida' && !preGrading && (
        <>
          <p className="ad-muted" style={{ margin: 0 }}>Preencha a ficha, tire as fotos de entrada e monte a proposta de cada carta. O cliente decide antes de você tocar nela.</p>
          <button type="button" className="ad-bt ad-bt-pri" disabled={!!ocupado || pendencias.length > 0} onClick={() => confirm('Enviar a proposta de tratamento ao cliente? Depois disso ela não pode ser editada.') && enviarProposta()}>
            {ocupado === 'enviar_proposta' ? 'Enviando...' : 'Enviar proposta ao cliente'}
          </button>
        </>
      )}
      {sol.status === 'proposta' && (
        <p className="ad-muted" style={{ margin: 0 }}>
          {sol.proposta_aceita_em
            ? `O cliente respondeu: ${aprovados} ${aprovados === 1 ? 'procedimento aprovado' : 'procedimentos aprovados'}.`
            : 'Aguardando o cliente decidir a proposta.'}
        </p>
      )}
      {sol.status === 'aceito' && !sol.rastreio_ida && (
        <p className="ad-muted" style={{ marginTop: -6 }}>O cliente ainda não informou o rastreio de ida.</p>
      )}
      {opcoes.includes('recebida') && (
        <p className="ad-aviso"><IconWarning size={14} /> Ao marcar a chegada, cada carta aceita ganha o número de custódia. Filme a abertura do pacote antes.</p>
      )}
      {opcoes.includes('enviada') && !sol.pago_em && (
        <p className="ad-aviso"><IconWarning size={14} /> O envio de volta só libera depois do pagamento registrado, no quadro Valores.</p>
      )}
      {(opcoes.includes('enviada') || opcoes.includes('devolvida_sem_servico')) && (
        <div className="ad-valores">
          <label><span>Rastreio da volta</span><input className="ad-in" value={rastreio} onChange={e => setRastreio(e.target.value)} placeholder="AA123456789BR" /></label>
          <label><span>Lacre</span><input className="ad-in" value={lacre} onChange={e => setLacre(e.target.value)} placeholder="opcional" /></label>
        </div>
      )}
      {(opcoes.includes('enviada') || opcoes.includes('devolvida_sem_servico')) && avisoRastreio(rastreio) && (
        <p className="ad-aviso"><IconWarning size={14} /> {avisoRastreio(rastreio)}</p>
      )}
      <input className="ad-in" value={nota} onChange={e => setNota(e.target.value)} placeholder="Nota para a linha do tempo (opcional)" maxLength={500} />
      <div className="ad-acoes">
        {opcoes.map(para => (
          <button
            key={para}
            type="button"
            className={`ad-bt${PERIGO.includes(para) ? ' ad-bt-perigo' : ' ad-bt-pri'}`}
            disabled={!!ocupado
              || (para === 'enviada' && (!rastreio.trim() || !sol.pago_em))
              || (para === 'devolvida_sem_servico' && !rastreio.trim())
              || (para === 'em_bancada' && sol.status === 'proposta' && (!sol.proposta_aceita_em || !aprovados))
              || (para === 'em_bancada' && bancadaSemPagamento)
              || (para === 'em_bancada' && sol.status === 'recebida' && pendencias.length > 0)
              || (para === 'pronta' && pendencias.length > 0)}
            onClick={async () => {
              if (PERIGO.includes(para) && !confirm(`${ROTULO_ACAO[para]}? Isso encerra o pedido.`)) return
              const ok = await mover(para, { nota, rastreio_volta: rastreio, lacre_volta: lacre })
              if (ok) { setNota(''); setRastreio(''); setLacre('') }
            }}
          >
            {ocupado === `status-${para}` ? 'Salvando...' : ROTULO_ACAO[para] || STATUS_SERVICO[para]}
          </button>
        ))}
      </div>
    </section>
  )
}

// ── Falar com o cliente ─────────────────────────────────────────────────────
// Recado livre (e-mail + sino + linha do tempo) e lembrete da etapa em que o
// pedido espera o cliente. Pedido em standby (#S-0006) usa o recado.

const LEMBRAVEL = ['orcado', 'aceito', 'proposta']

function FalarComCliente({ status, ocupado, enviar, lembrar }: {
  status: string; ocupado: boolean
  enviar: (texto: string) => Promise<boolean>; lembrar: () => Promise<boolean>
}) {
  const [texto, setTexto] = useState('')
  const [revisar, setRevisar] = useState(false)
  useAvisoNaoSalvo(!!texto.trim())
  if (['cancelado', 'recusado_cliente', 'recusado_bynx', 'entregue'].includes(status)) return null
  const t = texto.trim()
  return (
    <section className="ad-card">
      <h2>Falar com o cliente</h2>
      <p className="ad-muted">Vai por e-mail, aparece no sino e no topo do pedido como Recado da Bynx.</p>
      <textarea className="ad-in" rows={4} maxLength={1500} value={texto} onChange={e => { setTexto(e.target.value); setRevisar(false) }} placeholder="Ex.: a carta está em observação depois da prensa. Aviso assim que tiver novidade." />
      {revisar && t.length >= 10 && (
        <div className="ad-previa"><b>O cliente vai ler:</b>{t.split(/\n\s*\n/).map((par, i) => <p key={i}>{par}</p>)}</div>
      )}
      <div className="ad-acoes">
        {!revisar
          ? <button type="button" className="ad-bt ad-bt-pri" disabled={ocupado || t.length < 10} onClick={() => setRevisar(true)}>Revisar recado</button>
          : <button type="button" className="ad-bt ad-bt-pri" disabled={ocupado} onClick={async () => { if (await enviar(t)) { setTexto(''); setRevisar(false) } }}>Enviar ao cliente</button>}
        {LEMBRAVEL.includes(status) && (
          <button type="button" className="ad-bt" disabled={ocupado} onClick={() => { if (confirm('Reenviar ao cliente o aviso desta etapa?')) lembrar() }}>Lembrar o cliente</button>
        )}
      </div>
    </section>
  )
}

// ── Uma carta ───────────────────────────────────────────────────────────────

function CartaAdmin({ idx, pedidoId, item, status, servico, midias, procs, ocupado, subir, enviarFoto, recarregar, salvarLaudo, salvarFicha, salvarProcs }: {
  idx: number; pedidoId: string; item: Item; status: string; servico: string; midias: Midia[]; procs: Proc[]; ocupado: string
  subir: (tipo: string, f: File, posicao?: string | null) => void
  enviarFoto: (slot: SlotFoto, f: File) => Promise<void>
  recarregar: () => Promise<void>
  salvarLaudo: (laudo: Record<string, string>) => Promise<boolean>
  salvarFicha: (lado: 'entrada' | 'saida', ficha: FichaCondicao) => Promise<boolean>
  salvarProcs: (lista: Procedimento[]) => Promise<boolean>
}) {
  const chegou = ['recebida', 'proposta', 'em_bancada', 'descansando', 'pronta', 'enviada', 'entregue', 'devolvida_sem_servico'].includes(status)
  const naBancada = ['em_bancada', 'descansando', 'pronta', 'enviada', 'entregue'].includes(status)
  const tratada = procs.some(p => p.decisao === 'aprovado')
  const [laudo, setLaudo] = useState<Record<string, string>>(item.laudo || {})
  useAvisoNaoSalvo(CAMPOS_LAUDO.some(c => (laudo[c.k] || '') !== ((item.laudo?.[c.k] as string | undefined) || '')))
  const [abrirLaudo, setAbrirLaudo] = useState(!!item.laudo)

  return (
    <article className={`ad-item${item.aceito === false ? ' ad-item-recusado' : ''}`}>
      <div className="ad-item-topo">
        <div>
          <b>{idx + 1}. {item.nome}</b>
          <small>
            declarado {reais(item.valor_declarado_cents)}
            {item.card_id && <> · <a href={`/carta/${item.card_id}`} target="_blank" rel="noopener">ver no catálogo</a></>}
          </small>
        </div>
        {item.custodia && <span className="ad-custodia">{item.custodia}</span>}
      </div>
      {item.aceito === false && <p className="ad-erro" style={{ margin: 0 }}>Recusada: {item.recusa_motivo}</p>}
      {(item.queixas.length > 0 || item.obs) && (
        <p className="ad-queixas">{item.queixas.join(' · ')}{item.obs ? `${item.queixas.length ? ' — ' : ''}${item.obs}` : ''}</p>
      )}

      <div className="ad-midias">
        {/* So fotos do cliente e extras (dano, processo, rasante, laudo): as fotos do
            protocolo aparecem nos checklists de entrada e saida logo abaixo. */}
        <GaleriaMidias midias={paraGaleria(midias.filter(m => !(m.posicao && TIPOS_CHECKLIST.has(m.tipo))))} tamanho={92} />
      </div>

      {item.aceito !== false && chegou && (
        <div className="ad-fase">
          <span className="ad-fase-h">Entrada</span>
          <FichaCondicaoForm titulo="Ficha de entrada" valor={item.ficha_entrada} ocupado={!!ocupado} onSalvar={f => salvarFicha('entrada', f)} />
          <ChecklistFotos titulo="Fotos de entrada" slots={FOTOS_ENTRADA} midias={midias} enviar={enviarFoto} aoConcluir={recarregar} />
          {servico !== 'pre_grading' && (
            <PropostaEditor procs={procs} editavel={status === 'recebida'} ocupado={!!ocupado} onSalvar={salvarProcs} />
          )}
        </div>
      )}

      {item.aceito !== false && naBancada && tratada && (
        <div className="ad-fase">
          <span className="ad-fase-h">Saída</span>
          <FichaCondicaoForm titulo="Ficha de saída" valor={item.ficha_saida} ocupado={!!ocupado} onSalvar={f => salvarFicha('saida', f)} />
          <ChecklistFotos titulo="Fotos de saída" slots={FOTOS_SAIDA} midias={midias} enviar={enviarFoto} aoConcluir={recarregar} />
        </div>
      )}

      {item.aceito !== false && (
        <>
          <div className="ad-uploads">
            {MIDIAS_ADMIN.filter(m => m.porItem && ['entrada_rasante', 'entrada_dano', 'processo', 'saida_rasante', 'laudo'].includes(m.tipo)).map(m => (
              <BotaoUpload key={m.tipo} rotulo={m.rotulo} ocupado={ocupado === `midia-${m.tipo}-${item.id}`} aceitar={m.tipo === 'laudo' ? 'image/*,application/pdf' : 'image/*'} onFile={f => subir(m.tipo, f)} />
            ))}
          </div>

          <div className="ad-links-laudo">
            <button type="button" className="ad-link" onClick={() => setAbrirLaudo(v => !v)}>{abrirLaudo ? 'Fechar laudo' : item.laudo ? 'Ver laudo' : 'Escrever laudo'}</button>
            {servico !== 'restauracao' && chegou && (
              <Link className="ad-link" href={`/admin/centralizacao?pedido=${pedidoId}&item=${item.id}`}>
                {item.laudo?.centralizacao_frente ? 'Medir centralização de novo' : 'Medir centralização'}
              </Link>
            )}
          </div>
          {abrirLaudo && (
            <div className="ad-laudo">
              {servico !== 'restauracao' && (
                <p className="ad-muted ad-laudo-largo" style={{ margin: 0 }}>
                  Para liberar o Pronta: faixa provável (intervalo, como 8 a 9), graduadora e centralização da frente e do verso. O arquivo anexado como laudo não substitui o preenchimento.
                </p>
              )}
              {CAMPOS_LAUDO.map(c => (
                <label key={c.k} className={c.k === 'caderno' ? 'ad-laudo-largo' : ''}>
                  <span>{c.rotulo}</span>
                  {c.k === 'caderno'
                    ? <textarea className="ad-in" rows={3} placeholder={c.ex} value={laudo[c.k] || ''} onChange={e => setLaudo(l => ({ ...l, [c.k]: e.target.value }))} />
                    : c.k === 'proximo_passo'
                      ? <CampoProximoPasso classe="ad-in" valor={laudo[c.k] || ''} onChange={v => setLaudo(l => ({ ...l, [c.k]: v }))} />
                    : c.k === 'graduadora'
                      ? (
                        <select className="ad-in" value={laudo[c.k] || ''} onChange={e => setLaudo(l => ({ ...l, [c.k]: e.target.value }))}>
                          <option value="">Escolha</option>
                          {GRADUADORAS.map(g => <option key={g.nome} value={g.nome}>{g.nome}</option>)}
                          {laudo[c.k] && !GRADUADORAS.some(g => g.nome === laudo[c.k]) && <option value={laudo[c.k]}>{laudo[c.k]} (fora da lista)</option>}
                        </select>
                      )
                      : <input className="ad-in" placeholder={c.k === 'faixa_nota' ? '8 a 9 ou 8,5 a 9' : c.ex} value={laudo[c.k] || ''} onChange={e => setLaudo(l => ({ ...l, [c.k]: e.target.value }))} />}
                </label>
              ))}
              <button type="button" className="ad-bt ad-bt-pri ad-laudo-largo" disabled={!!ocupado} onClick={() => salvarLaudo(laudo)}>
                {ocupado === `laudo-${item.id}` ? 'Salvando...' : 'Salvar laudo'}
              </button>
            </div>
          )}
        </>
      )}
    </article>
  )
}

// Tipos do protocolo fotografico: com posicao, vivem nos checklists, nao na galeria.
const TIPOS_CHECKLIST = new Set([...FOTOS_ENTRADA, ...FOTOS_SAIDA].map(f => f.tipo))

function paraGaleria(ms: Midia[]) {
  return ms.map(m => ({ id: m.id, url: m.url, mime: m.mime, rotulo: ROTULO_MIDIA[m.tipo] || m.tipo }))
}

function BotaoUpload({ rotulo, ocupado, aceitar, onFile }: { rotulo: string; ocupado: boolean; aceitar: string; onFile: (f: File) => void }) {
  return (
    <label className={`ad-up${ocupado ? ' ad-up-ocupado' : ''}`}>
      <input type="file" accept={aceitar} disabled={ocupado} onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
      <IconUpload size={14} /> {ocupado ? 'Enviando...' : rotulo}
    </label>
  )
}

const CSS = `
.sv-adm{padding:28px 24px 64px;max-width:1200px;margin:0 auto;font-family:var(--font-dm-sans),system-ui,sans-serif;color:var(--bx-text)}
.ad-voltar{display:inline-flex;align-items:center;gap:4px;min-height:36px;font-size:13px;color:var(--bx-text-2);text-decoration:none;margin-bottom:8px}
.ad-topo{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;margin-bottom:18px}
.ad-topo h1{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:26px;font-weight:800;letter-spacing:-0.03em;margin:0 0 6px;font-variant-numeric:tabular-nums}
.ad-cliente{display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:13px;text-align:right}
.ad-cliente a{color:var(--bx-text-2)}
.ad-muted{font-size:13px;color:var(--bx-text-3);margin:0 0 4px;line-height:1.5}
.ad-pill{font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px;letter-spacing:0}
.ad-pill-bynx{color:var(--ac-1);background:rgba(var(--ac-1-rgb),.12)}
.ad-pill-cliente{color:var(--bx-blue);background:color-mix(in srgb,var(--bx-blue) 12%,transparent)}
.ad-pill-fim{color:var(--bx-text-3);background:var(--bx-surface-2)}
.ad-grid{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:16px;align-items:start}
.ad-cobranca{display:grid;gap:8px;padding:12px;border-radius:10px;border:1px solid rgba(var(--ac-1-rgb),.4);background:var(--bx-bg)}
.ad-cobranca > b{font-size:13.5px}
.ad-cobranca-lin{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;align-items:center;font-size:14px;color:var(--bx-text-2)}
.ad-pags{display:grid;gap:8px}
.ad-pag{display:grid;gap:6px;padding:10px 12px;border-radius:10px;border:1px solid var(--bx-border-2);background:var(--bx-bg)}
.ad-pag > div{display:flex;justify-content:space-between;gap:10px;font-size:13.5px}
.ad-pag span{font-variant-numeric:tabular-nums;font-weight:700}
.ad-pag small{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--bx-green)}
.ad-pag-ok{border-color:color-mix(in srgb,var(--bx-green) 35%,transparent)}
.ad-pag small.ad-estornado{color:var(--bx-text-2)}
.ad-estorno{display:grid;gap:8px;padding-top:8px;border-top:1px solid var(--bx-border-2)}
.ad-estorno label{display:grid;gap:4px;font-size:12px;color:var(--bx-text-2)}
.ad-estorno-bts{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.ad-bt-estorno{min-height:34px;font-size:12.5px;justify-self:start}
.ad-objetivo{font-size:13px;color:var(--bx-text-2);margin:4px 0 0}
.ad-objetivo-grad b{color:var(--ac-1)}
.ad-pend{padding:10px 12px;border-radius:10px;background:color-mix(in srgb,var(--bx-red) 7%,transparent);border:1px solid color-mix(in srgb,var(--bx-red) 26%,transparent);font-size:13px}
.ad-pend ul{margin:6px 0 0;padding-left:18px;display:grid;gap:2px;color:var(--bx-text-2)}
.ad-fase{display:grid;gap:10px;padding-top:10px;border-top:1px solid var(--bx-border)}
.ad-fase-h{font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--bx-text-3)}
.ad-col{display:grid;gap:16px;min-width:0}
.ad-card{border-radius:14px;border:1px solid var(--bx-border);background:var(--bx-surface);padding:18px;display:grid;gap:12px;min-width:0}
.ad-card h2{font-size:15px;font-weight:800;margin:0}
.ad-card-acao{border-color:rgba(var(--ac-1-rgb),.35)}
.ad-in{width:100%;min-height:44px;border-radius:9px;border:1px solid var(--bx-border-2);background:var(--bx-bg);color:var(--bx-text);padding:9px 11px;font:inherit;font-size:16px;color-scheme:dark}
.ad-in:focus{outline:none;border-color:rgba(var(--ac-1-rgb),.7)}
textarea.ad-in{resize:vertical}
.ad-previa{margin-top:10px;padding:10px 12px;border-radius:9px;border:1px solid var(--bx-border-2);font-size:13px;display:flex;flex-direction:column;gap:6px}
.ad-previa p{margin:0;white-space:pre-wrap}
.ad-atrasado{color:var(--bx-red)}
.ad-bt{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 14px;border-radius:9px;border:1px solid var(--bx-border-2);background:var(--bx-surface-2);color:var(--bx-text);font:inherit;font-size:13px;font-weight:700;cursor:pointer;text-decoration:none;transition:opacity .15s ease}
.ad-bt:disabled{opacity:.5;cursor:not-allowed}
.ad-bt-pri{background:var(--ac-grad);color:var(--bx-brand-ink);border-color:transparent}
.ad-bt-perigo{background:transparent;color:var(--bx-red);border-color:color-mix(in srgb,var(--bx-red) 40%,transparent)}
.ad-bt-whats{min-height:34px;font-size:12.5px}
.ad-links-laudo{display:flex;flex-wrap:wrap;gap:4px 18px;align-items:center}
.ad-link{justify-self:start;min-height:32px;padding:0;border:0;background:none;color:var(--bx-text-2);font:inherit;font-size:13px;font-weight:700;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.ad-acoes{display:flex;flex-wrap:wrap;gap:8px}
.ad-ok{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--bx-green);margin:0 0 12px}
.ad-erro{font-size:13px;color:var(--bx-red);margin:0 0 12px}
.ad-aviso{display:flex;gap:6px;align-items:flex-start;font-size:12.5px;line-height:1.45;color:var(--bx-text-2);margin:0}
.ad-cot{display:grid;gap:8px}
.ad-cot .ad-bt{justify-self:start;display:inline-flex;align-items:center;gap:6px}
.ad-cot-l{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.ad-cot-l button{width:100%;display:grid;grid-template-columns:1fr auto;gap:2px 10px;text-align:left;padding:10px 12px;border-radius:10px;border:1px solid var(--bx-border);background:var(--bx-surface);color:var(--bx-text);font:inherit;font-size:13px;cursor:pointer;transition:border-color .15s ease,background .15s ease}
.ad-cot-l button:hover{border-color:var(--bx-border-2);background:var(--bx-surface-2)}
.ad-cot-l button.on{border-color:rgba(var(--ac-1-rgb),.6)}
.ad-cot-l button span{color:var(--bx-text-2);font-size:12.5px}
.ad-cot-l button span:last-child{grid-column:1 / -1}
.ad-aviso svg{flex-shrink:0;margin-top:2px;color:var(--ac-1)}
.ad-obs{font-size:13px;line-height:1.5;color:var(--bx-text-2);margin:0;padding:10px 12px;border-radius:9px;background:var(--bx-surface-2);white-space:pre-wrap}

.ad-orc-itens{display:grid;gap:8px}
.ad-orc-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;align-items:center;padding:10px 12px;border-radius:10px;background:var(--bx-bg);border:1px solid var(--bx-border)}
.ad-orc-l b{display:block;font-size:14px}
.ad-orc-l small{font-size:12px;color:var(--bx-text-3)}
.ad-orc-motivo{grid-column:1 / -1}
.ad-toggle{display:flex;border-radius:9px;overflow:hidden;border:1px solid var(--bx-border-2)}
.ad-toggle button{display:inline-flex;align-items:center;gap:4px;min-height:44px;padding:0 10px;border:0;background:transparent;color:var(--bx-text-3);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
.ad-toggle button.on{background:color-mix(in srgb,var(--bx-green) 14%,transparent);color:var(--bx-green)}
.ad-toggle button.on.off{background:color-mix(in srgb,var(--bx-red) 14%,transparent);color:var(--bx-red)}
.ad-valores{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;align-items:end}
.ad-valores label{display:grid;gap:4px;font-size:12px;font-weight:600;color:var(--bx-text-2)}
.ad-total-orc{display:grid;gap:4px;font-size:12px;color:var(--bx-text-2);padding-bottom:9px}
.ad-total-orc b{font-size:18px;color:var(--bx-text);font-variant-numeric:tabular-nums}

.ad-dl{display:grid;gap:6px;margin:0}
.ad-dl div{display:flex;justify-content:space-between;gap:10px;font-size:13.5px}
.ad-dl dt{color:var(--bx-text-3)}
.ad-dl dd{margin:0;font-variant-numeric:tabular-nums;text-align:right}
.ad-rz{flex-direction:column;align-items:flex-start}
.ad-rz dd{text-align:left}
.ad-total{padding-top:6px;border-top:1px solid var(--bx-border);font-weight:800}

.ad-itens{display:grid;gap:12px}
.ad-item{display:grid;gap:10px;padding:14px;border-radius:12px;background:var(--bx-bg);border:1px solid var(--bx-border)}
.ad-item-recusado{opacity:.75}
.ad-item-topo{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.ad-item-topo b{display:block;font-size:15px}
.ad-item-topo small{font-size:12px;color:var(--bx-text-3)}
.ad-item-topo a{color:var(--bx-text-2)}
.ad-custodia{font-size:12px;font-weight:800;letter-spacing:.04em;padding:4px 9px;border-radius:8px;border:1px solid rgba(var(--ac-1-rgb),.45);color:var(--ac-1);font-variant-numeric:tabular-nums;white-space:nowrap}
.ad-queixas{font-size:13px;color:var(--bx-text-2);margin:0}
.ad-midias{display:flex;flex-wrap:wrap;gap:8px}
.ad-uploads{display:flex;flex-wrap:wrap;gap:6px}
.ad-up{position:relative;display:inline-flex;align-items:center;gap:5px;min-height:44px;padding:0 10px;border-radius:8px;border:1px dashed var(--bx-border-2);font-size:12px;font-weight:600;color:var(--bx-text-2);cursor:pointer}
.ad-up:hover{border-color:rgba(var(--ac-1-rgb),.6);color:var(--bx-text)}
.ad-up input{position:absolute;inset:0;opacity:0;cursor:pointer}
.ad-up-ocupado{opacity:.6;cursor:progress}
.ad-laudo{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ad-laudo label{display:grid;gap:4px;font-size:12px;font-weight:600;color:var(--bx-text-2)}
.ad-laudo-largo{grid-column:1 / -1}
.ad-relatorio{margin-top:10px}

.ad-tl{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.ad-tl li{display:grid;gap:2px;padding-left:12px;border-left:2px solid var(--bx-border-2)}
.ad-tl li:first-child{border-left-color:var(--ac-1)}
.ad-tl b{font-size:13.5px}
.ad-tl span{font-size:12.5px;color:var(--bx-text-2);line-height:1.45}
.ad-tl small{font-size:11px;color:var(--bx-text-3);font-variant-numeric:tabular-nums}

.ad-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom, 0px));z-index:60;width:min(560px,calc(100% - 32px));pointer-events:none}
.ad-toast p{pointer-events:auto;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin:0;padding:12px 14px;border-radius:10px;background:var(--bx-surface-2);border:1px solid var(--bx-border-2);box-shadow:0 8px 24px rgba(0,0,0,.35)}
.ad-toast-x{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;margin:-6px -6px -6px 0;border:0;background:transparent;color:inherit;cursor:pointer}
@media (max-width:980px){ .ad-grid{grid-template-columns:1fr} .ad-lado{order:-1} }
@media (max-width:640px){
  .sv-adm{padding:20px 16px 48px}
  .ad-cliente{align-items:flex-start;text-align:left}
  .ad-laudo{grid-template-columns:1fr}
}
`
