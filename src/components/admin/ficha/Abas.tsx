'use client'

// Conteudo das abas da ficha do usuario.

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { IconCollection, IconTag, IconWallet, IconChat, IconBell, IconStar, IconEye, IconChevronRight, IconLoja } from '@/components/ui/Icons'
import { FUSO, comFuso, dataCurta, dataLonga, dataHora, hora } from '@/lib/adminUsuarios'
import { PEDIDO_STATUS, PEDIDO_PAGO, type Ficha, type FichaTicket, type Evento, type GrupoEvento } from '@/lib/adminFicha'
import { ORIGEM_MEMBRO } from '@/lib/pcc/membro'
import { Estado, Vazio, nomePlano, origemDoPlano, cotaScan, numero, plural, reais, espera, type Recurso } from './comum'
import { patchUsuario, type Aviso } from './Acoes'

export type Colecao = { cards: { id: string; card_name: string; card_image: string | null; variante: string | null; quantity: number; set_name: string | null; preco_unitario: number; valor_total: number }[]; total_cards: number; total_value: number }
export type Pastas = { pastas: { id: string; nome: string; publico: boolean; destaque: boolean; locked: boolean; qtd_cartas: number; patrimonio: number }[]; total: number }
export type Anuncios = { anuncios: { id: string; card_name: string; card_image: string | null; price: number; status: string; variante: string | null; condicao: string | null; created_at: string; removido_em: string | null; removido_motivo: string | null }[] }
export type Compras = { compras: { id: string; seller_id: string | null; seller_name: string | null; seller_email: string | null; card_name: string | null; price: number; status: string; created_at: string }[]; total: number }
export type Historico = { eventos: Evento[]; desde: string | null }

function MostrarMais({ total, visiveis, passo, onMais }: { total: number; visiveis: number; passo: number; onMais: () => void }) {
  if (total <= visiveis) return null
  return <div className="uf-mais"><span>Mostrando {numero(visiveis)} de {numero(total)}</span><button className="uf-btn" onClick={onMais}>Mostrar mais {numero(Math.min(passo, total - visiveis))}</button></div>
}

// ─── Historico ──────────────────────────────────────────────────────────────

const diaDe = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: FUSO })

function rotuloDia(iso: string): string {
  const ms = new Date(iso).getTime()
  const outroAno = diaDe(ms).slice(0, 4) !== diaDe(Date.now()).slice(0, 4)
  const data = new Date(ms).toLocaleDateString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', ...(outroAno ? { year: 'numeric' } : {}) })
  if (diaDe(ms) === diaDe(Date.now())) return `Hoje · ${data}`
  if (diaDe(ms) === diaDe(Date.now() - 86_400_000)) return `Ontem · ${data}`
  const semana = new Date(ms).toLocaleDateString('pt-BR', { timeZone: FUSO, weekday: 'long' }).replace('-feira', '')
  return `${semana[0].toUpperCase()}${semana.slice(1)} · ${data}`
}

const ICONE_EVENTO: Record<Evento['tipo'], { icone: ReactNode; tom: string }> = {
  carta: { icone: <IconCollection size={16} />, tom: 'azul' },
  pasta: { icone: <IconCollection size={16} />, tom: '' },
  anuncio: { icone: <IconTag size={16} />, tom: 'ambar' },
  compra: { icone: <IconWallet size={16} />, tom: 'verde' },
  venda: { icone: <IconWallet size={16} />, tom: 'verde' },
  ticket: { icone: <IconChat size={16} />, tom: 'vermelho' },
  mensagem: { icone: <IconChat size={16} />, tom: 'vermelho' },
  email: { icone: <IconBell size={16} />, tom: '' },
  indicacao: { icone: <IconStar size={16} />, tom: 'verde' },
  watchlist: { icone: <IconEye size={16} />, tom: '' },
}

const FILTROS: { v: GrupoEvento | 'tudo'; rotulo: string }[] = [
  { v: 'tudo', rotulo: 'Tudo' }, { v: 'colecao', rotulo: 'Coleção' }, { v: 'dinheiro', rotulo: 'Dinheiro' }, { v: 'suporte', rotulo: 'Suporte' }, { v: 'email', rotulo: 'E-mails' },
]

export function AbaHistorico({ r, irPara }: { r: Recurso<Historico>; irPara: (aba: 'colecao' | 'negocios' | 'suporte') => void }) {
  const [filtro, setFiltro] = useState<GrupoEvento | 'tudo'>('tudo')
  const [mostrar, setMostrar] = useState(30)
  return (
    <>
      <div className="uf-chips">
        {FILTROS.map(f => <button key={f.v} className={`uf-chip${filtro === f.v ? ' on' : ''}`} aria-pressed={filtro === f.v} onClick={() => { setFiltro(f.v); setMostrar(30) }}>{f.rotulo}</button>)}
      </div>
      <Estado r={r} oQue="O histórico">
        {d => {
          const lista = d.eventos.filter(e => filtro === 'tudo' || e.grupo === filtro)
          if (!lista.length) return <Vazio titulo={filtro === 'tudo' ? 'Nenhuma atividade registrada' : 'Nada neste filtro'}><p>{d.desde ? `O histórico completo vai até ${dataLonga(d.desde)}. O que é mais antigo está nas outras abas.` : 'Cartas, anúncios, pedidos, suporte e e-mails aparecem aqui.'}</p></Vazio>
          let anterior = ''
          return (
            <>
              <div className="uf-caixa">
                {lista.slice(0, mostrar).map((e, i) => {
                  const dia = rotuloDia(e.quando)
                  const novoDia = dia !== anterior
                  anterior = dia
                  const ic = ICONE_EVENTO[e.tipo]
                  const dentro = (
                    <>
                      <span className={`uf-ic${ic.tom ? ` ${ic.tom}` : ''}`}>{ic.icone}</span>
                      <span className="uf-meio"><span className="uf-t">{e.titulo}</span>{e.detalhe && <span className="uf-d">{e.detalhe}</span>}</span>
                      <span className="uf-lado">{hora(e.quando)}</span>
                      {(e.href || e.aba) && <IconChevronRight size={14} color="rgba(255,255,255,.3)" />}
                    </>
                  )
                  return (
                    <div key={`${e.tipo}-${e.quando}-${i}`}>
                      {novoDia && <p className="uf-dia">{dia}</p>}
                      {e.href ? <Link className="uf-linha" href={e.href}>{dentro}</Link>
                        : e.aba ? <button type="button" className="uf-linha" onClick={() => irPara(e.aba as 'colecao')}>{dentro}</button>
                          : <div className="uf-linha">{dentro}</div>}
                    </div>
                  )
                })}
              </div>
              <MostrarMais total={lista.length} visiveis={Math.min(mostrar, lista.length)} passo={30} onMais={() => setMostrar(m => m + 30)} />
              {d.desde && mostrar >= lista.length && <div className="uf-mais">O histórico completo vai até {dataLonga(d.desde)}. O que é mais antigo está nas outras abas.</div>}
            </>
          )
        }}
      </Estado>
    </>
  )
}

// ─── Colecao ────────────────────────────────────────────────────────────────

export function AbaColecao({ ficha, colecao, pastas }: { ficha: Ficha; colecao: Recurso<Colecao>; pastas: Recurso<Pastas> }) {
  const [parte, setParte] = useState<'cartas' | 'pastas'>('cartas')
  const [mostrar, setMostrar] = useState(50)
  const { resumo } = ficha
  return (
    <>
      <div className="uf-numeros">
        <div><small>Cartas</small><strong>{numero(resumo.cartas)}</strong></div>
        <div><small>Valor estimado</small><strong className="ambar">{colecao.dados ? reais(colecao.dados.total_value) : colecao.erro ? 'Não carregou' : '...'}</strong></div>
        <div><small>Graduadas</small><strong>{numero(resumo.graduadas)}</strong></div>
      </div>
      <div className="uf-chips">
        <button className={`uf-chip${parte === 'cartas' ? ' on' : ''}`} aria-pressed={parte === 'cartas'} onClick={() => setParte('cartas')}>Cartas</button>
        <button className={`uf-chip${parte === 'pastas' ? ' on' : ''}`} aria-pressed={parte === 'pastas'} onClick={() => setParte('pastas')}>Pastas {numero(resumo.pastas)}</button>
      </div>
      {parte === 'cartas' ? (
        <Estado r={colecao} oQue="A coleção">
          {d => !d.cards.length ? <Vazio titulo="Nenhuma carta ainda"><p>Quando a pessoa adicionar a primeira, ela aparece aqui.</p></Vazio> : (
            <>
              <div className="uf-caixa">
                {d.cards.slice(0, mostrar).map(c => (
                  <div className="uf-linha" key={c.id}>
                    {c.card_image ? <img className="uf-mini" src={c.card_image} alt="" loading="lazy" /> : <span className="uf-mini" />}
                    <span className="uf-meio"><span className="uf-t">{c.card_name}</span><span className="uf-d">{[c.set_name, c.variante && c.variante !== 'normal' ? c.variante : '', `${c.quantity} un.`].filter(Boolean).join(' · ')}</span></span>
                    <span className="uf-lado"><b className="ambar">{reais(c.valor_total)}</b>{c.quantity > 1 && <span>{reais(c.preco_unitario)} cada</span>}</span>
                  </div>
                ))}
              </div>
              <MostrarMais total={d.cards.length} visiveis={Math.min(mostrar, d.cards.length)} passo={50} onMais={() => setMostrar(m => m + 50)} />
            </>
          )}
        </Estado>
      ) : (
        <Estado r={pastas} oQue="A lista de pastas">
          {d => !d.pastas.length ? <Vazio titulo="Nenhuma pasta"><p>A pessoa ainda não organizou cartas em pastas.</p></Vazio> : (
            <div className="uf-pastas">
              {d.pastas.map(p => (
                <div className="uf-pasta" key={p.id}>
                  <span className="uf-t">{p.nome}</span>
                  <span className="uf-d">{plural(Number(p.qtd_cartas), 'carta', 'cartas')}</span>
                  <b style={{ color: '#f59e0b', fontSize: 15 }}>{reais(Number(p.patrimonio))}</b>
                  <div className="uf-selos" style={{ marginTop: 2 }}>
                    <span className={`uf-selo${p.publico ? ' verde' : ''}`}>{p.publico ? 'Pública' : 'Privada'}</span>
                    {p.destaque && <span className="uf-selo ambar">Destaque</span>}
                    {p.locked && <span className="uf-selo vermelho">Bloqueada</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Estado>
      )}
    </>
  )
}

// ─── Negocios ───────────────────────────────────────────────────────────────

const STATUS_ANUNCIO: Record<string, string> = { disponivel: 'Ativo', reservado: 'Reservado', em_negociacao: 'Em negociação', enviado: 'Enviado', concluido: 'Vendido', cancelado: 'Cancelado' }

export function AbaNegocios({ ficha, anuncios, compras }: { ficha: Ficha; anuncios: Recurso<Anuncios>; compras: Recurso<Compras> }) {
  const [nPedidos, setNPedidos] = useState(20)
  const [nAnuncios, setNAnuncios] = useState(20)
  const { pedidos, lojas, resumo } = ficha
  const vendas = pedidos.filter(p => p.papel === 'venda' && PEDIDO_PAGO.includes(p.status))
  const comprasPagas = pedidos.filter(p => p.papel === 'compra' && PEDIDO_PAGO.includes(p.status))
  const totalVendas = vendas.reduce((s, p) => s + p.valor_cents - p.reembolsado_cents, 0) / 100
  return (
    <>
      {lojas.map(l => (
        <div className="uf-caixa" key={l.id}>
          <Link className="uf-linha" href={`/admin/lojas/${l.id}`}>
            <span className="uf-ic ambar"><IconLoja size={16} /></span>
            <span className="uf-meio"><span className="uf-t">{l.nome}</span><span className="uf-d">{[l.plano ? `Plano ${l.plano}` : '', l.status].filter(Boolean).join(' · ')}</span></span>
            <span className="uf-lado">Abrir loja</span>
            <IconChevronRight size={14} color="rgba(255,255,255,.3)" />
          </Link>
        </div>
      ))}
      <div className="uf-numeros">
        <div><small>Vendas pagas</small><strong>{numero(vendas.length)}</strong></div>
        <div><small>Compras pagas</small><strong>{numero(comprasPagas.length)}</strong></div>
        <div><small>Anúncios ativos</small><strong>{numero(resumo.anuncios_ativos)}</strong></div>
        <div><small>Recebido em vendas</small><strong className="ambar">{reais(totalVendas)}</strong></div>
      </div>

      <p className="uf-titulo">Pedidos pelo checkout</p>
      {!pedidos.length ? <Vazio titulo="Nenhum pedido ainda"><p>Compras e vendas feitas pelo checkout da Bynx aparecem aqui.</p></Vazio> : (
        <>
          <div className="uf-caixa">
            {pedidos.slice(0, nPedidos).map(p => (
              <div className={`uf-linha${['cancelado', 'reembolsado'].includes(p.status) ? ' uf-riscado' : ''}`} key={p.id}>
                <span className={`uf-ic${p.papel === 'venda' ? ' verde' : ' azul'}`}><IconWallet size={16} /></span>
                <span className="uf-meio">
                  <span className="uf-t">{p.item || 'Item'}</span>
                  <span className="uf-d">{[p.papel === 'venda' ? 'Venda' : 'Compra', p.numero ? `pedido ${p.numero}` : '', PEDIDO_STATUS[p.status] || p.status, p.disputa ? 'com reclamação' : '', p.rastreio ? `rastreio ${p.rastreio}` : ''].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="uf-lado"><b>{reais(p.valor_cents / 100)}</b><span>{dataCurta(p.criado_em)}</span></span>
              </div>
            ))}
          </div>
          <MostrarMais total={pedidos.length} visiveis={Math.min(nPedidos, pedidos.length)} passo={20} onMais={() => setNPedidos(n => n + 20)} />
        </>
      )}

      <p className="uf-titulo">Anúncios</p>
      <Estado r={anuncios} oQue="A lista de anúncios">
        {d => !d.anuncios.length ? <Vazio titulo="Nenhum anúncio"><p>A pessoa nunca anunciou no marketplace.</p></Vazio> : (
          <>
            <div className="uf-caixa">
              {d.anuncios.slice(0, nAnuncios).map(a => (
                <div className={`uf-linha${a.removido_em ? ' uf-riscado' : ''}`} key={a.id}>
                  {a.card_image ? <img className="uf-mini" src={a.card_image} alt="" loading="lazy" /> : <span className="uf-mini" />}
                  <span className="uf-meio"><span className="uf-t">{a.card_name}</span><span className="uf-d">{[a.removido_em ? `Removido${a.removido_motivo ? `: ${a.removido_motivo}` : ''}` : STATUS_ANUNCIO[a.status] || a.status, a.variante && a.variante !== 'normal' ? a.variante : '', a.condicao].filter(Boolean).join(' · ')}</span></span>
                  <span className="uf-lado"><b>{reais(Number(a.price))}</b><span>{dataCurta(comFuso(a.created_at))}</span></span>
                </div>
              ))}
            </div>
            <MostrarMais total={d.anuncios.length} visiveis={Math.min(nAnuncios, d.anuncios.length)} passo={20} onMais={() => setNAnuncios(n => n + 20)} />
          </>
        )}
      </Estado>

      {(compras.erro || !!compras.dados?.total) && (
        <>
          <p className="uf-titulo">Compras combinadas fora do checkout</p>
          <Estado r={compras} oQue="A lista de compras combinadas">
            {d => (
              <div className="uf-caixa">
                {d.compras.map(c => {
                  const dentro = (
                    <>
                      <span className="uf-ic"><IconTag size={16} /></span>
                      <span className="uf-meio"><span className="uf-t">{c.card_name || 'Item'}</span><span className="uf-d">{[`de ${c.seller_name || c.seller_email || 'vendedor removido'}`, STATUS_ANUNCIO[c.status] || c.status].join(' · ')}</span></span>
                      <span className="uf-lado"><b>{reais(Number(c.price))}</b><span>{dataCurta(comFuso(c.created_at))}</span></span>
                    </>
                  )
                  return c.seller_id ? <Link className="uf-linha" key={c.id} href={`/admin/users/${c.seller_id}`}>{dentro}</Link> : <div className="uf-linha" key={c.id}>{dentro}</div>
                })}
              </div>
            )}
          </Estado>
        </>
      )}
    </>
  )
}

// ─── Suporte ────────────────────────────────────────────────────────────────

function situacaoTicket(t: FichaTicket): { texto: string; selo: string; tom: string } {
  if (t.vez === 'encerrado') return { texto: `Encerrado · aberto em ${dataLonga(t.criado_em)}`, selo: 'Encerrado', tom: '' }
  if (t.vez === 'sua') return { texto: `Sem resposta ${espera(t.desde)} · desde ${dataHora(t.desde)}`, selo: 'Sua vez', tom: 'vermelho' }
  return { texto: `Aberto · última mensagem em ${dataHora(t.ultima_em || t.criado_em)}`, selo: 'Vez da pessoa', tom: 'azul' }
}

export function AbaSuporte({ ficha, novaConversa }: { ficha: Ficha; novaConversa: () => void }) {
  const peso = { sua: 0, dele: 1, encerrado: 2 }
  const lista = [...ficha.tickets].sort((a, b) => peso[a.vez] - peso[b.vez])
  return (
    <>
      {!lista.length ? <Vazio titulo="Nenhuma conversa de suporte"><p>Dá para começar uma agora; a pessoa recebe por e-mail.</p></Vazio> : (
        <div className="uf-caixa">
          {lista.map(t => {
            const s = situacaoTicket(t)
            return (
              <Link className="uf-linha" key={t.id} href={`/admin/tickets/${t.id}`}>
                <span className={`uf-ic${s.tom ? ` ${s.tom}` : ''}`}><IconChat size={16} /></span>
                <span className="uf-meio"><span className="uf-t">{t.assunto || 'Sem assunto'}</span><span className="uf-d">{s.texto}</span></span>
                <span className={`uf-selo${s.tom ? ` ${s.tom}` : ''}`}>{s.selo}</span>
              </Link>
            )
          })}
        </div>
      )}
      <div><button className="uf-btn" onClick={novaConversa}><IconChat size={16} />Nova conversa</button></div>
    </>
  )
}

// ─── Cadastro ───────────────────────────────────────────────────────────────

type Campos = { name: string; username: string; city: string; whatsapp: string }

const camposDe = (f: Ficha): Campos => ({ name: f.user.display_name || '', username: f.user.username || '', city: f.user.city || '', whatsapp: f.user.whatsapp || '' })

function Linhas({ itens }: { itens: [string, ReactNode][] }) {
  return <dl className="uf-campos">{itens.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl>
}

export function AbaCadastro({ ficha, editando, setEditando, feito }: { ficha: Ficha; editando: boolean; setEditando: (v: boolean) => void; feito: (a: Aviso) => void }) {
  const { user: u, club } = ficha
  const [form, setForm] = useState<Campos>(() => camposDe(ficha))
  const [erros, setErros] = useState<Partial<Campos> & { geral?: string }>({})
  const [rodando, setRodando] = useState(false)

  function editar() { setForm(camposDe(ficha)); setErros({}); setEditando(true) }

  async function salvar() {
    const antes = camposDe(ficha)
    const limpo: Campos = { name: form.name.trim(), username: form.username.trim().replace(/^@/, '').toLowerCase(), city: form.city.trim(), whatsapp: form.whatsapp.trim() }
    // Vai e e validado so o que mudou: um dado antigo fora do formato nao trava o resto.
    const mudou = (Object.keys(limpo) as (keyof Campos)[]).filter(k => limpo[k] !== antes[k])
    if (!mudou.length) { setEditando(false); return }
    const novos: Partial<Campos> = {}
    if (mudou.includes('username') && limpo.username && !/^[a-z0-9_-]{3,30}$/.test(limpo.username)) novos.username = 'Use de 3 a 30 caracteres: letras, números, hífen ou sublinhado.'
    const digitos = limpo.whatsapp.replace(/\D/g, '')
    if (mudou.includes('whatsapp') && limpo.whatsapp && !/^\d{10,11}$/.test(digitos)) novos.whatsapp = 'Informe DDD e número: 10 ou 11 dígitos.'
    setErros(novos)
    if (Object.keys(novos).length) return
    setRodando(true)
    const valor = Object.fromEntries(mudou.map(k => [k, k === 'whatsapp' ? digitos : limpo[k]]))
    const r = await patchUsuario(u.id, 'edit_profile', valor)
    setRodando(false)
    if (r.erro) { setErros(r.erro.toLowerCase().includes('username') ? { username: r.erro } : { geral: r.erro }); return }
    setEditando(false)
    feito({ tom: 'ok', texto: 'Dados atualizados.' })
  }

  const campo = (k: keyof Campos, rotulo: string, extra?: { modo?: 'numeric' | 'tel'; dica?: string }) => (
    <label key={k}>{rotulo}
      <input value={form[k]} className={erros[k] ? 'ruim' : undefined} aria-invalid={!!erros[k]} inputMode={extra?.modo} placeholder={extra?.dica} autoCapitalize={k === 'username' ? 'off' : undefined} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
      {erros[k] && <small role="alert">{erros[k]}</small>}
    </label>
  )

  const botoes = (
    <>
      <button className="uf-btn" onClick={() => setEditando(false)} disabled={rodando}>Cancelar</button>
      <button className="uf-btn pri" onClick={salvar} disabled={rodando}>{rodando ? 'Salvando...' : 'Salvar alterações'}</button>
    </>
  )

  return (
    <>
      <div className="uf-caixa" style={{ paddingTop: 12 }}>
        <div className="uf-cabeca">
          <h2>Dados cadastrais</h2>
          {editando ? <div className="uf-cabeca-botoes">{botoes}</div> : <button className="uf-btn" onClick={editar}>Editar</button>}
        </div>
        {editando ? (
          <div className="uf-form">
            {erros.geral && <div className="uf-faixa erro" role="alert">{erros.geral}</div>}
            {campo('name', 'Nome')}
            {campo('username', 'Username')}
            {campo('city', 'Cidade')}
            {campo('whatsapp', 'WhatsApp', { modo: 'tel', dica: '11999999999' })}
            <Linhas itens={[['E-mail', `${u.email} · não editável`], ['CPF', u.cpf_mascarado]]} />
          </div>
        ) : (
          <Linhas itens={[
            ['Nome', u.display_name], ['E-mail', u.email], ['Username', u.username && `@${u.username}`], ['Cidade', u.city], ['WhatsApp', u.whatsapp],
            ['Instagram', u.instagram && `@${u.instagram.replace(/^@/, '')}`], ['TikTok', u.tiktok && `@${u.tiktok.replace(/^@/, '')}`],
            ['Idade', u.idade !== null ? `${u.idade} anos` : null], ['CPF', u.cpf_mascarado],
          ]} />
        )}
      </div>

      <div className="uf-caixa" style={{ paddingTop: 12 }}>
        <div className="uf-cabeca">
          <h2>Assinatura</h2>
          {u.assinatura_link && <a className="uf-btn" href={u.assinatura_link} target="_blank" rel="noopener noreferrer">Abrir na Stripe</a>}
        </div>
        <Linhas itens={[
          ['Plano', nomePlano(u)], ['Origem', origemDoPlano(u)], ['Válido até', u.pro_expira_em ? dataHora(u.pro_expira_em) : null],
          ['Trial', u.trial_expires_at ? `${new Date(u.trial_expires_at).getTime() > Date.now() ? 'Acaba em' : 'Encerrado em'} ${dataHora(u.trial_expires_at)}` : null],
          ['Scan', `${cotaScan(u)} · ${plural(u.scan_creditos, 'avulso guardado', 'avulsos guardados')}`],
        ]} />
      </div>

      <div className="uf-caixa" style={{ paddingTop: 12 }}>
        <div className="uf-cabeca"><h2>Origem e consentimento</h2></div>
        <Linhas itens={[
          ['Cadastro', `${dataHora(u.created_at)}${u.origem_cadastro ? ` · veio de ${u.origem_cadastro}` : ''}`],
          ['Marketing', u.marketing_aceito ? 'Aceitou receber e-mails' : 'Não aceitou'],
          ['Perfil público', u.perfil_publico ? 'Ligado' : 'Desligado'],
          ['Endereço', u.endereco || 'Não preenchido'],
        ]} />
      </div>

      {club && (
        <div className="uf-caixa" style={{ paddingTop: 12 }}>
          <div className="uf-cabeca"><h2>Poké Creators Club</h2></div>
          <Linhas itens={[
            ['Creator', club.membro ? 'Sim' : 'Não'],
            ...(club.membro ? [
              ['Desde', club.desde ? dataHora(club.desde) : null],
              ['Origem', club.origem ? ORIGEM_MEMBRO[club.origem] || club.origem : null],
              ['Cadastro do Club', club.faltam.length ? `Falta ${club.faltam.map(f => f === 'instagram' ? 'o @ do Instagram' : 'o WhatsApp').join(' e ')}` : 'Completo (@ e WhatsApp)'],
            ] as [string, ReactNode][] : []),
          ]} />
        </div>
      )}

      {editando && <div className="uf-barra">{botoes}</div>}
    </>
  )
}
