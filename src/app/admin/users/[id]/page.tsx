'use client'

/**
 * Ficha do usuario no admin (mockup aprovado em 03/12/2026).
 * Topo: quem e, plano ate quando, visto quando e o que esta pendente. Acoes agrupadas por risco, cada
 * mudanca numa folha com antes e depois. A aba vive no endereco (?aba=) e a fila vem da lista.
 */

import { Suspense, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { AdminPage } from '@/components/admin/AdminPage'
import NovaConversaModal from '@/components/admin/NovaConversaModal'
import { IconChevronLeft, IconChevronRight, IconWhatsApp, IconChat, IconCopy, IconCheck, IconWarning, IconBox, IconBolt, IconClose, IconLoja } from '@/components/ui/Icons'
import { linkWhatsApp, dataCurta, dataLonga, dataHora, hora, relativo, maisRecente } from '@/lib/adminUsuarios'
import { PEDIDO_PAGO, type Ficha } from '@/lib/adminFicha'
import { CSS_FICHA, Carregando, Vazio, useRecurso, nomePlano, seloPlano, cotaScan, numero, plural, reais, diasEntre, espera } from '@/components/admin/ficha/comum'
import { ListaAcoes, Folhas, type QualFolha, type Aviso } from '@/components/admin/ficha/Acoes'
import { AbaHistorico, AbaColecao, AbaNegocios, AbaSuporte, AbaCadastro, type Colecao, type Pastas, type Anuncios, type Compras, type Historico } from '@/components/admin/ficha/Abas'

type Aba = 'historico' | 'colecao' | 'negocios' | 'suporte' | 'cadastro'
const ABAS: Aba[] = ['historico', 'colecao', 'negocios', 'suporte', 'cadastro']

const lembrar = (chave: string) => { try { return sessionStorage.getItem(chave) } catch { return null } }
const guardar = (chave: string, valor: string) => { try { sessionStorage.setItem(chave, valor) } catch {} }

function lerFila(id: string): { rotulo: string; ids: string[]; i: number } | null {
  try {
    const f = JSON.parse(lembrar('adm-users-fila') || 'null')
    const i = f?.ids?.indexOf(id) ?? -1
    return i >= 0 ? { rotulo: f.rotulo, ids: f.ids, i } : null
  } catch {
    return null
  }
}

function FichaView({ id }: { id: string }) {
  const router = useRouter()
  const params = useSearchParams()
  const daUrl = params.get('aba') as Aba | null

  const [ficha, setFicha] = useState<Ficha | null>(null)
  const [falha, setFalha] = useState<'' | 'sessao' | 'inexistente' | 'falha'>('')
  const [aba, setAba] = useState<Aba>(daUrl && ABAS.includes(daUrl) ? daUrl : 'historico')
  const [versao, setVersao] = useState(0)
  const [folha, setFolha] = useState<QualFolha | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [conversa, setConversa] = useState(false)
  const [editando, setEditando] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [fila, setFila] = useState<ReturnType<typeof lerFila>>(null)
  const [volta, setVolta] = useState('/admin/users')
  const pedido = useRef(0)
  const abasRef = useRef<HTMLDivElement>(null)

  const carregar = useCallback(async () => {
    const meu = ++pedido.current
    try {
      const res = await fetch(`/api/admin/users/${id}`)
      if (meu !== pedido.current) return
      if (res.status === 401) return setFalha('sessao')
      if (res.status === 404) return setFalha('inexistente')
      if (!res.ok) return setFalha('falha')
      const d = await res.json()
      if (meu !== pedido.current) return
      setFicha(d); setFalha('')
    } catch {
      if (meu === pedido.current) setFalha('falha')
    }
  }, [id])

  useEffect(() => { carregar() }, [carregar])
  // No celular as abas rolam de lado: a aba escolhida precisa estar visivel.
  useEffect(() => {
    const lista = abasRef.current
    const on = lista?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (lista && on) lista.scrollLeft += on.getBoundingClientRect().left - lista.getBoundingClientRect().left - 48
  }, [aba, ficha])
  useEffect(() => { setFila(lerFila(id)); setVolta(lembrar('adm-users-volta') || '/admin/users') }, [id])

  const pronta = !!ficha
  const colecao = useRecurso<Colecao>(`/api/admin/users/${id}/collection`, pronta, versao)
  const historico = useRecurso<Historico>(`/api/admin/users/${id}/atividades`, pronta && aba === 'historico', versao)
  const pastas = useRecurso<Pastas>(`/api/admin/users/${id}/pastas`, pronta && aba === 'colecao', versao)
  const anuncios = useRecurso<Anuncios>(`/api/admin/users/${id}/anuncios`, pronta && aba === 'negocios', versao)
  const compras = useRecurso<Compras>(`/api/admin/users/${id}/compras`, pronta && aba === 'negocios', versao)

  function irPara(nova: Aba) {
    setAba(nova); setEditando(false)
    window.history.replaceState(null, '', nova === 'historico' ? `/admin/users/${id}` : `/admin/users/${id}?aba=${nova}`)
  }

  // Atalho de fora das abas: troca e leva a tela ate la.
  function levarPara(nova: Aba) {
    irPara(nova)
    requestAnimationFrame(() => abasRef.current?.scrollIntoView({ block: 'start' }))
  }

  function feito(a: Aviso) {
    setFolha(null)
    // O botao do aviso vale uma vez: o aviso sai antes de a acao rodar.
    setAviso(a.botao ? { ...a, botao: { rotulo: a.botao.rotulo, fazer: () => { setAviso(null); a.botao!.fazer() } } } : a)
    setVersao(v => v + 1)
    carregar()
  }

  function sair() {
    guardar('adm-users-voltando', '1')
    router.push(volta)
  }

  async function copiar(email: string) {
    try {
      await navigator.clipboard.writeText(email)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 1800)
    } catch {
      setAviso({ tom: 'erro', texto: `Não deu para copiar. E-mail: ${email}` })
    }
  }

  const vizinho = (passo: number) => {
    const alvo = fila?.ids[fila.i + passo]
    return () => { if (alvo) router.replace(`/admin/users/${alvo}${aba === 'historico' ? '' : `?aba=${aba}`}`) }
  }

  const trilha = (
    <div className="uf-trilha">
      <Link className="uf-volta" href={volta}><IconChevronLeft size={16} />Usuários{fila && <> · <b>{fila.rotulo}</b></>}</Link>
      {fila && fila.ids.length > 1 && (
        <div className="uf-fila">
          <span>{numero(fila.i + 1)} de {numero(fila.ids.length)}<span className="uf-longe"> nesta fila</span></span>
          <button className="uf-btn quadrado" onClick={vizinho(-1)} disabled={fila.i === 0} aria-label="Conta anterior"><IconChevronLeft size={16} /></button>
          <button className="uf-btn quadrado" onClick={vizinho(1)} disabled={fila.i === fila.ids.length - 1} aria-label="Próxima conta"><IconChevronRight size={16} /></button>
        </div>
      )}
    </div>
  )

  if (!ficha) {
    return (
      <AdminPage titulo={falha === 'inexistente' ? 'Usuário não encontrado' : 'Ficha do usuário'} antes={trilha}>
        <div className="uf">
          {falha === 'sessao' ? <Vazio titulo="Sua sessão expirou"><a className="uf-btn pri" href={`/admin/login?next=${encodeURIComponent(`/admin/users/${id}`)}`}>Entrar de novo</a></Vazio>
            : falha === 'inexistente' ? <Vazio titulo="Essa conta não existe"><p>Ela pode ter sido excluída.</p><Link className="uf-btn" href={volta}>Voltar para Usuários</Link></Vazio>
              : falha === 'falha' ? <Vazio titulo="Não foi possível carregar este usuário"><button className="uf-btn pri" onClick={() => { setFalha(''); carregar() }}>Tentar de novo</button></Vazio>
                : <Carregando linhas={5} />}
        </div>
        <style>{CSS_FICHA}</style>
      </AdminPage>
    )
  }

  const u = ficha.user
  const { resumo, tickets, pedidos, lojas, club } = ficha
  const nome = u.display_name || 'Sem nome'
  const wa = linkWhatsApp(u.whatsapp)
  const selo = seloPlano(u)
  const visto = maisRecente(u.ultima_atividade, u.ultimo_login)
  const abertos = tickets.filter(t => t.vez !== 'encerrado').length
  const suaVez = tickets.filter(t => t.vez === 'sua')
  const comprasPagas = pedidos.filter(p => p.papel === 'compra' && PEDIDO_PAGO.includes(p.status)).length
  const vendasPagas = pedidos.filter(p => p.papel === 'venda' && PEDIDO_PAGO.includes(p.status)).length

  // ─── Pede atencao: so o que tem pendencia, cada linha com destino ─────────
  const atencao: { chave: string; icone: ReactNode; tom: string; titulo: string; detalhe: string; botao: ReactNode }[] = []
  if (u.is_suspended) atencao.push({ chave: 'susp', icone: <IconWarning size={16} />, tom: 'vermelho', titulo: `Suspensa em ${dataHora(u.suspended_at)}`, detalhe: u.suspended_reason ? `Motivo: ${u.suspended_reason}` : 'Sem motivo registrado', botao: <button className="uf-btn ok" onClick={() => setFolha('reativar')}>Reativar conta</button> })
  for (const t of suaVez) atencao.push({ chave: t.id, icone: <IconChat size={16} />, tom: 'vermelho', titulo: `Suporte esperando sua resposta ${espera(t.desde)}`, detalhe: `“${t.assunto || 'Sem assunto'}” · sem resposta desde ${dataHora(t.desde)}`, botao: <Link className="uf-btn" href={`/admin/tickets/${t.id}`}>Responder<IconChevronRight size={14} /></Link> })
  for (const p of pedidos) {
    if (p.disputa) atencao.push({ chave: `d${p.id}`, icone: <IconWarning size={16} />, tom: 'vermelho', titulo: 'Pedido com reclamação aberta', detalhe: `${p.numero ? `Pedido ${p.numero} · ` : ''}${p.item || 'Item'} · ${reais(p.valor_cents / 100)}`, botao: <Link className="uf-btn" href="/admin/reclamacoes">Abrir Proteção Bynx<IconChevronRight size={14} /></Link> })
    else if (p.papel === 'venda' && p.status === 'pago') {
      const dias = Math.floor((Date.now() - new Date(p.pago_em || p.criado_em).getTime()) / 86_400_000)
      atencao.push({ chave: `v${p.id}`, icone: <IconBox size={16} />, tom: 'ambar', titulo: dias < 1 ? 'Venda paga hoje, sem envio' : `Venda paga há ${plural(dias, 'dia', 'dias')}, sem envio`, detalhe: `${p.numero ? `Pedido ${p.numero} · ` : ''}${p.item || 'Item'} · ${reais(p.valor_cents / 100)}`, botao: <button className="uf-btn" onClick={() => levarPara('negocios')}>Ver pedido<IconChevronRight size={14} /></button> })
    }
  }
  if (u.pro_vencido) atencao.push({ chave: 'venc', icone: <IconWarning size={16} />, tom: 'ambar', titulo: `Pro vencido em ${dataLonga(u.pro_expira_em)}`, detalhe: 'A conta está sem os recursos pagos', botao: <button className="uf-btn" onClick={() => setFolha('conceder')}>Conceder Pro</button> })
  if (u.plano_efetivo === 'trial' && u.trial_days_left <= 3) atencao.push({ chave: 'trial', icone: <IconBolt size={16} />, tom: 'ambar', titulo: `Trial acaba em ${plural(u.trial_days_left, 'dia', 'dias')}`, detalhe: `Em ${dataHora(u.trial_expires_at)}`, botao: <button className="uf-btn" onClick={() => setFolha('trial')}>Estender trial</button> })

  const restante = u.plano_efetivo === 'trial' ? `Faltam ${plural(u.trial_days_left, 'dia', 'dias')}`
    : u.plano_efetivo !== 'free' ? (u.pro_expira_em ? `Faltam ${plural(Math.max(0, diasEntre(Date.now(), u.pro_expira_em)), 'dia', 'dias')}` : 'Sem data de fim')
      : u.pro_vencido ? `Venceu em ${dataLonga(u.pro_expira_em)}` : u.trial_expires_at ? `Trial encerrado em ${dataLonga(u.trial_expires_at)}` : 'Sem plano pago'

  const abas: { v: Aba; rotulo: string; conta?: number; vermelho?: boolean }[] = [
    { v: 'historico', rotulo: 'Histórico' },
    { v: 'colecao', rotulo: 'Coleção', conta: resumo.cartas },
    { v: 'negocios', rotulo: 'Negócios', conta: pedidos.length + resumo.anuncios_ativos },
    { v: 'suporte', rotulo: 'Suporte', conta: suaVez.length || undefined, vermelho: true },
    { v: 'cadastro', rotulo: 'Cadastro' },
  ]

  const contato = (
    <>
      <div className="uf-contato">
        <button className={`uf-copiar${copiado ? ' ok' : ''}`} onClick={() => copiar(u.email)} title="Copiar e-mail">{u.email}{copiado ? <IconCheck size={14} /> : <IconCopy size={14} />}</button>
        {u.username && <span>@{u.username}</span>}
        {u.city && <span>{u.city}</span>}
        {u.username && u.perfil_publico && <a href={`/perfil/${u.username}`} target="_blank" rel="noopener noreferrer">Perfil público</a>}
      </div>
      <div className="uf-selos">
        {u.is_suspended && <span className="uf-selo vermelho">Suspensa</span>}
        <span className={`uf-selo ${selo.tom}`}>{selo.texto}</span>
        {club?.membro && <span className="uf-selo creator">Creator</span>}
        {lojas.length > 0 && <span className="uf-selo"><IconLoja size={12} />Dono de loja</span>}
      </div>
    </>
  )

  return (
    <AdminPage
      titulo={nome}
      antes={trilha}
      avatar={<span className={`uf-avatar${u.is_suspended ? ' off' : ''}`}>{(u.display_name || u.email).charAt(0).toUpperCase()}</span>}
      subtitulo={contato}
      acao={
        <div className="uf-topo-acoes">
          {wa ? <a className="uf-btn" href={wa} target="_blank" rel="noopener noreferrer"><IconWhatsApp size={16} />WhatsApp</a>
            : <span className="uf-btn off"><IconWhatsApp size={16} />Sem WhatsApp</span>}
          <button className="uf-btn pri" onClick={() => setConversa(true)}><IconChat size={16} />Enviar mensagem</button>
        </div>
      }
    >
      <div className="uf">
        {falha && (
          <div className="uf-faixa erro" role="alert">
            <span>{falha === 'sessao' ? 'Sua sessão expirou. Entre de novo no admin.' : falha === 'inexistente' ? 'Essa conta não existe mais.' : 'A ficha não atualizou. Você está vendo os dados anteriores.'}</span>
            <button className="uf-btn perigo" onClick={carregar}>Tentar de novo</button>
          </div>
        )}
        {aviso && (
          <div className={`uf-faixa ${aviso.tom}`} role="status">
            <span>{aviso.texto}</span>
            {aviso.botao && <button className="uf-btn" onClick={aviso.botao.fazer}>{aviso.botao.rotulo}</button>}
            <button className="uf-btn quadrado" onClick={() => setAviso(null)} aria-label="Fechar aviso"><IconClose size={15} /></button>
          </div>
        )}

        {atencao.length > 0 && (
          <div className="uf-atencao">
            <p><IconWarning size={13} />Pede atenção · {atencao.length}</p>
            {atencao.map(a => (
              <div className="uf-item" key={a.chave}>
                <span className={`uf-ic ${a.tom}`}>{a.icone}</span>
                <span className="uf-meio" style={{ minWidth: 180 }}><span className="uf-t">{a.titulo}</span><span className="uf-d">{a.detalhe}</span></span>
                {a.botao}
              </div>
            ))}
          </div>
        )}

        <div className="uf-quatro">
          <button className="uf-bloco" onClick={() => levarPara('cadastro')}>
            <small>Plano</small>
            <strong className={u.pro_vencido ? 'vermelho' : u.plano_efetivo !== 'free' ? 'ambar' : undefined}>{nomePlano(u)}</strong>
            <em>{restante}</em>
            <i>{u.pro_origem === 'assinatura' ? 'Assinatura Stripe' : u.pro_origem === 'convite' ? 'Veio por convite' : 'Sem assinatura'} · scan: {cotaScan(u).toLowerCase()}</i>
          </button>
          <button className="uf-bloco" onClick={() => levarPara('historico')}>
            <small>Visto por último</small>
            <strong>{visto ? relativo(visto).replace(/^./, c => c.toUpperCase()) : 'Nunca entrou'}</strong>
            <em>{u.ultimo_login ? `Último login ${dataCurta(u.ultimo_login)}, ${hora(u.ultimo_login)}` : 'Sem login registrado'}</em>
            <i>Conta desde {dataLonga(u.created_at)}{u.origem_cadastro ? ` · ${u.origem_cadastro}` : ''}</i>
          </button>
          <button className="uf-bloco" onClick={() => levarPara('colecao')}>
            <small>Coleção</small>
            <strong>{plural(resumo.cartas, 'carta', 'cartas')}</strong>
            <em>{!resumo.cartas ? 'Ainda sem carta' : colecao.dados ? `${reais(colecao.dados.total_value)} estimados` : colecao.erro ? 'Valor não carregou' : 'Calculando o valor...'}</em>
            <i>{resumo.graduadas ? plural(resumo.graduadas, 'graduada', 'graduadas') : 'Sem graduadas'} · {plural(resumo.pastas, 'pasta', 'pastas')}</i>
          </button>
          <button className="uf-bloco" onClick={() => levarPara(pedidos.length || lojas.length ? 'negocios' : 'suporte')}>
            <small>Relação</small>
            <strong>{abertos} / {plural(tickets.length, 'ticket', 'tickets')}</strong>
            <em>{comprasPagas || vendasPagas ? `${plural(comprasPagas, 'compra paga', 'compras pagas')} · ${plural(vendasPagas, 'venda paga', 'vendas pagas')}` : 'Nenhum pedido pago'}</em>
            <i>{lojas.length ? `${lojas[0].nome}${lojas.length > 1 ? ` e mais ${lojas.length - 1}` : ''} · ` : ''}{plural(resumo.anuncios_ativos, 'anúncio no ar', 'anúncios no ar')}</i>
          </button>
        </div>

        <div className="uf-grade">
          <div className="uf-principal">
            <div className="uf-abas" role="tablist" ref={abasRef}>
              {abas.map(a => (
                <button key={a.v} role="tab" aria-selected={aba === a.v} className={aba === a.v ? 'on' : undefined} onClick={() => irPara(a.v)}>
                  {a.rotulo}{!!a.conta && <span className={`uf-conta${a.vermelho ? ' vermelho' : ''}`}>{numero(a.conta)}</span>}
                </button>
              ))}
            </div>
            {aba === 'historico' && <AbaHistorico r={historico} irPara={levarPara} />}
            {aba === 'colecao' && <AbaColecao ficha={ficha} colecao={colecao} pastas={pastas} />}
            {aba === 'negocios' && <AbaNegocios ficha={ficha} anuncios={anuncios} compras={compras} />}
            {aba === 'suporte' && <AbaSuporte ficha={ficha} novaConversa={() => setConversa(true)} />}
            {aba === 'cadastro' && <AbaCadastro ficha={ficha} editando={editando} setEditando={setEditando} feito={feito} />}
          </div>

          <aside className="uf-aside">
            <h2><IconBolt size={14} />Ações na conta</h2>
            <ListaAcoes ficha={ficha} abrir={setFolha} comRiscoAberto={u.is_suspended} />
          </aside>
        </div>

        {!editando && (
          <div className="uf-barra">
            {wa ? <a className="uf-btn quadrado" href={wa} target="_blank" rel="noopener noreferrer" aria-label="Abrir WhatsApp"><IconWhatsApp size={18} /></a>
              : <span className="uf-btn quadrado off" aria-hidden="true"><IconWhatsApp size={18} /></span>}
            <button className="uf-btn pri" onClick={() => setConversa(true)}>Mensagem</button>
            <button className="uf-btn" onClick={() => setFolha('acoes')}>Ações</button>
          </div>
        )}
      </div>

      <Folhas qual={folha} ficha={ficha} abrir={setFolha} fechar={() => setFolha(null)} feito={feito} sair={sair} />
      <NovaConversaModal aberto={conversa} onFechar={() => setConversa(false)} emailFixo={u.email} nomeFixo={u.display_name || undefined} onCriado={() => { setVersao(v => v + 1); carregar() }} />
      <style>{CSS_FICHA}</style>
    </AdminPage>
  )
}

function ComChave({ id }: { id: string }) {
  // A chave zera o estado ao andar na fila: nada da conta anterior sobra na tela.
  return <FichaView key={id} id={id} />
}

export default function AdminUserDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return (
    <Suspense fallback={<div style={{ padding: 40, color: 'rgba(255,255,255,0.45)' }}>Carregando...</div>}>
      <ComChave id={id} />
    </Suspense>
  )
}
