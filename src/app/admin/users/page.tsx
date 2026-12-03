'use client'

/**
 * Lista de usuarios do admin: achar, triar e agir (mockup aprovado em 03/12/2026).
 * Os numeros do topo SAO os filtros; contagem, lista e CSV usam o mesmo predicado (lib/adminUsuarios).
 * O recorte vive no endereco (?v=&q=&ord=&dir=), para voltar da ficha no mesmo lugar.
 * Acoes aqui sao so as sem risco; revogar, suspender e excluir moram na ficha.
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { AdminPage } from '@/components/admin/AdminPage'
import { AdminFolha } from '@/components/admin/AdminFolha'
import NovaConversaModal from '@/components/admin/NovaConversaModal'
import { IconSearch, IconWhatsApp, IconCopy, IconChat, IconDownload, IconCheck, IconClose } from '@/components/ui/Icons'
import {
  VISOES, ordenar, casaBusca, linkWhatsApp, montarCSV, relativo, idadeCurta, dataCurta, dataHora, hora,
  type UsuarioLista, type Visao, type Ordem, type Direcao,
} from '@/lib/adminUsuarios'

const POR_VEZ = 50
const DIA = 86_400_000

// Ultima carga: voltar da ficha mostra a lista na hora, enquanto atualiza por baixo.
let ultimaCarga: { users: UsuarioLista[]; total: number; em: number } | null = null

const guardar = (chave: string, valor: string) => { try { sessionStorage.setItem(chave, valor) } catch {} }
const lembrar = (chave: string) => { try { return sessionStorage.getItem(chave) } catch { return null } }

const COLUNAS: { rotulo: string; ordem: Ordem }[] = [
  { rotulo: 'Pessoa', ordem: 'nome' },
  { rotulo: 'Plano', ordem: 'plano' },
  { rotulo: 'Coleção', ordem: 'colecao' },
  { rotulo: 'Última atividade', ordem: 'atividade' },
  { rotulo: 'Cadastro', ordem: 'cadastro' },
]

const ORDENS_CELULAR: { valor: string; rotulo: string }[] = [
  { valor: 'cadastro.desc', rotulo: 'Mais novos' },
  { valor: 'cadastro.asc', rotulo: 'Mais antigos' },
  { valor: 'atividade.desc', rotulo: 'Vistos há pouco' },
  { valor: 'atividade.asc', rotulo: 'Sumidos há mais tempo' },
  { valor: 'colecao.desc', rotulo: 'Mais cartas' },
  { valor: 'plano.asc', rotulo: 'Prazo do trial' },
  { valor: 'espera.asc', rotulo: 'Espera mais longa' },
  { valor: 'nome.asc', rotulo: 'Nome' },
]

function plano(u: UsuarioLista): { texto: string; classe: string; linha: string } {
  if (u.plano_efetivo === 'trial') {
    const urgente = u.trial_days_left <= 3
    return { texto: u.trial_days_left <= 1 ? 'Trial · 1 dia' : `Trial · ${u.trial_days_left} dias`, classe: urgente ? 'urg' : 'trial', linha: `acaba ${dataCurta(u.trial_expires_at).slice(0, 5)} ${hora(u.trial_expires_at)}` }
  }
  if (u.plano_efetivo === 'pro' || u.plano_efetivo === 'plus') {
    const origem = u.pro_origem === 'assinatura' ? 'Assinante' : u.pro_origem === 'convite' ? 'Convite' : u.plano_efetivo === 'pro' ? (u.pro_anual ? 'Anual' : 'Mensal') : ''
    const ate = u.pro_expira_em ? `até ${dataCurta(u.pro_expira_em)}` : ''
    return { texto: u.plano_efetivo === 'pro' ? 'Pro' : 'Plus', classe: 'pro', linha: [origem, ate].filter(Boolean).join(' · ') }
  }
  if (u.pro_vencido) return { texto: 'Pro vencido', classe: 'venc', linha: `venceu ${dataCurta(u.pro_expira_em)}` }
  return { texto: 'Free', classe: 'free', linha: '' }
}

function iniciais(u: UsuarioLista) {
  const p = (u.display_name || u.email).trim().split(/\s+/)
  return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase()
}

function Pessoa({ u, onAbrir, extra }: { u: UsuarioLista; onAbrir: () => void; extra?: React.ReactNode }) {
  return (
    <div className={`au-pessoa${u.is_suspended ? ' apagada' : ''}`}>
      <span className="au-av">{iniciais(u)}</span>
      <div className="au-quem">
        <div className="au-nl">
          <Link className="au-nm" href={`/admin/users/${u.id}`} onClick={onAbrir}>{u.display_name || u.email}</Link>
          {u.is_creator && <span className="au-selo creator">Creator</span>}
          {u.lojas_count > 0 && <span className="au-selo loja">Loja</span>}
          {u.is_suspended && <span className="au-selo susp">Suspenso</span>}
        </div>
        <div className="au-email">{u.email}</div>
      </div>
      {extra}
    </div>
  )
}

function Sinais({ u }: { u: UsuarioLista }) {
  return (
    <div className="au-sinais">
      {u.tickets_esperando > 0 && u.esperando_ticket_id && (
        <Link className="au-espera" href={`/admin/tickets/${u.esperando_ticket_id}`}>Esperando {idadeCurta(u.esperando_desde)}</Link>
      )}
      {u.anuncios_count > 0 && <span className="au-sig azul">{u.anuncios_count} {u.anuncios_count === 1 ? 'anúncio' : 'anúncios'}</span>}
      {!linkWhatsApp(u.whatsapp) && <span className="au-sig">Sem WhatsApp</span>}
    </div>
  )
}

function UsuariosView() {
  const router = useRouter()
  const params = useSearchParams()

  const visaoDaUrl = (): Visao => {
    const v = params.get('v')
    if (v && v in VISOES) return v as Visao
    // Links antigos (?filter=) continuam valendo.
    const antigo: Record<string, Visao> = { pro: 'pro', trial: 'trial', free: 'free', creator: 'creators', suspended: 'suspensos' }
    return antigo[params.get('filter') || ''] || 'todos'
  }
  const visao = visaoDaUrl()
  const ordem = (params.get('ord') as Ordem) || VISOES[visao].ordem
  const dir = (params.get('dir') as Direcao) || (params.get('ord') ? 'desc' : VISOES[visao].dir)

  const [q, setQ] = useState(params.get('q') || '')
  const [users, setUsers] = useState<UsuarioLista[] | null>(ultimaCarga?.users || null)
  const [total, setTotal] = useState(ultimaCarga?.total || 0)
  const [em, setEm] = useState<number | null>(ultimaCarga?.em || null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<'' | 'sessao' | 'falha'>('')
  const [mostrar, setMostrar] = useState(POR_VEZ)
  const [aviso, setAviso] = useState<{ tom: 'ok' | 'erro'; texto: string } | null>(null)
  const [copiado, setCopiado] = useState<string | null>(null)
  const [conversa, setConversa] = useState<UsuarioLista | null>(null)
  const [maisTrial, setMaisTrial] = useState<UsuarioLista | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [erroTrial, setErroTrial] = useState('')
  const [exportar, setExportar] = useState(false)
  const [soMarketing, setSoMarketing] = useState(true)
  const campo = useRef<HTMLInputElement>(null)
  const restaurado = useRef(false)

  const gravar = useCallback((v: Visao, texto: string, o?: Ordem, d?: Direcao) => {
    const p = new URLSearchParams()
    if (v !== 'todos') p.set('v', v)
    if (texto) p.set('q', texto)
    if (o) { p.set('ord', o); p.set('dir', d || 'desc') }
    const s = p.toString()
    window.history.replaceState(null, '', s ? `/admin/users?${s}` : '/admin/users')
  }, [])

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const res = await fetch('/api/admin/users?page=1&perPage=2000')
      if (res.status === 401) { setErro('sessao'); return }
      if (!res.ok) { setErro('falha'); return }
      const d = await res.json()
      const agora = Date.now()
      ultimaCarga = { users: d.users || [], total: d.total || 0, em: agora }
      setUsers(ultimaCarga.users); setTotal(ultimaCarga.total); setEm(agora)
    } catch {
      setErro('falha')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  // Voltando da ficha: devolve quantas linhas estavam abertas e a rolagem.
  useEffect(() => {
    if (restaurado.current || !users) return
    restaurado.current = true
    if (lembrar('adm-users-voltando') !== '1') return
    guardar('adm-users-voltando', '')
    setMostrar(Number(lembrar('adm-users-n')) || POR_VEZ)
    const y = Number(lembrar('adm-users-y')) || 0
    if (y) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)))
  }, [users])

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement
      if (e.key !== '/' || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return
      e.preventDefault(); campo.current?.focus()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])

  const agora = em || Date.now()
  const contagem = useMemo(() => {
    const c = {} as Record<Visao, number>
    for (const k of Object.keys(VISOES) as Visao[]) c[k] = users ? users.filter(u => VISOES[k].vale(u, agora)).length : 0
    return c
  }, [users, agora])
  const assinantes = users?.filter(u => u.plano_efetivo === 'pro' && u.pro_origem === 'assinatura').length || 0

  const lista = useMemo(() => {
    if (!users) return []
    return ordenar(users.filter(u => VISOES[visao].vale(u, agora) && casaBusca(u, q)), ordem, dir)
  }, [users, visao, q, ordem, dir, agora])
  const foraDaVisao = useMemo(() => (users && q && visao !== 'todos' && !lista.length) ? users.filter(u => casaBusca(u, q)).length : 0, [users, q, visao, lista.length])
  const visiveis = lista.slice(0, mostrar)
  const ehTrial = visao === 'trial' || visao === 'trial3'
  const n = (v: Visao) => users ? contagem[v].toLocaleString('pt-BR') : '—'

  function trocarVisao(v: Visao) { setMostrar(POR_VEZ); gravar(v, q) }
  function buscar(texto: string) { setQ(texto); setMostrar(POR_VEZ); gravar(visao, texto, params.get('ord') as Ordem || undefined, dir) }
  function trocarOrdem(o: Ordem) {
    const d: Direcao = o === ordem ? (dir === 'asc' ? 'desc' : 'asc') : (o === 'nome' || o === 'plano' || o === 'espera' ? 'asc' : 'desc')
    gravar(visao, q, o, d)
  }

  // Antes de sair para a ficha: guarda o recorte, a posicao e a fila (para anterior e proxima).
  function sair() {
    guardar('adm-users-volta', window.location.pathname + window.location.search)
    guardar('adm-users-voltando', '1')
    guardar('adm-users-n', String(mostrar))
    guardar('adm-users-y', String(window.scrollY))
    guardar('adm-users-fila', JSON.stringify({ rotulo: VISOES[visao].rotulo, ids: lista.map(u => u.id) }))
  }

  function clicarLinha(e: MouseEvent, u: UsuarioLista) {
    if ((e.target as HTMLElement).closest('a,button') || window.getSelection()?.toString()) return
    sair()
    if (e.metaKey || e.ctrlKey) window.open(`/admin/users/${u.id}`, '_blank')
    else router.push(`/admin/users/${u.id}`)
  }

  async function copiar(u: UsuarioLista) {
    try {
      await navigator.clipboard.writeText(u.email)
      setCopiado(u.id)
      setTimeout(() => setCopiado(c => c === u.id ? null : c), 1800)
    } catch {
      setAviso({ tom: 'erro', texto: `Não deu para copiar. E-mail: ${u.email}` })
    }
  }

  const fimAtual = maisTrial?.trial_expires_at && new Date(maisTrial.trial_expires_at).getTime() > Date.now() ? maisTrial.trial_expires_at : null
  const fimNovo = maisTrial ? new Date((fimAtual ? new Date(fimAtual).getTime() : Date.now()) + 7 * DIA).toISOString() : null

  async function darMaisSete() {
    if (!maisTrial || salvando) return
    setSalvando(true); setErroTrial('')
    try {
      const res = await fetch(`/api/admin/users/${maisTrial.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'extend_trial', value: 7 }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setErroTrial(d.error || 'Não deu para estender o trial.'); return }
      setAviso({ tom: 'ok', texto: `Trial de ${maisTrial.display_name || maisTrial.email} estendido até ${dataHora(d.applied?.trial_expires_at || fimNovo)}.` })
      setMaisTrial(null)
      carregar()
    } catch {
      setErroTrial('Erro de rede. Recarregue antes de tentar de novo, para não somar duas vezes.')
    } finally {
      setSalvando(false)
    }
  }

  const paraExportar = soMarketing ? lista.filter(u => u.marketing_aceito) : lista
  function baixar() {
    const url = URL.createObjectURL(new Blob([montarCSV(paraExportar)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = `usuarios-${visao}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    setExportar(false)
  }

  // Funcoes que devolvem JSX (e nao componentes declarados aqui dentro): senao cada render remonta os botoes.
  function acoes(u: UsuarioLista) {
    const wa = linkWhatsApp(u.whatsapp)
    return (
      <div className="au-botoes">
        {ehTrial && <button className="au-mais7" onClick={() => { setErroTrial(''); setMaisTrial(u) }}>+7 dias</button>}
        {wa
          ? <a className="au-ic" href={wa} target="_blank" rel="noopener noreferrer" aria-label="Abrir WhatsApp" title="Abrir WhatsApp"><IconWhatsApp size={17} /></a>
          : <span className="au-ic off" title="Sem WhatsApp" aria-hidden="true"><IconWhatsApp size={17} /></span>}
        {!ehTrial && (
          <button className={`au-ic${copiado === u.id ? ' ok' : ''}`} onClick={() => copiar(u)} aria-label="Copiar e-mail" title={copiado === u.id ? 'E-mail copiado' : 'Copiar e-mail'}>
            {copiado === u.id ? <IconCheck size={17} /> : <IconCopy size={17} />}
          </button>
        )}
        <button className="au-ic" onClick={() => setConversa(u)} aria-label="Nova conversa" title="Nova conversa"><IconChat size={17} /></button>
      </div>
    )
  }

  const bloco = (v: Visao, tom?: 'aviso' | 'critico', rotulo?: string) => (
    <button key={v} className={`au-bloco${visao === v ? ' on' : ''}${tom && contagem[v] > 0 ? ` ${tom}` : ''}`} aria-pressed={visao === v} onClick={() => trocarVisao(visao === v ? 'todos' : v)}>
      <strong>{n(v)}</strong><em>{rotulo || VISOES[v].rotulo}</em>
    </button>
  )
  const chip = (v: Visao) => (
    <button key={v} className={`au-chip${visao === v ? ' on' : ''}`} aria-pressed={visao === v} onClick={() => trocarVisao(visao === v ? 'todos' : v)}>{VISOES[v].rotulo} <i>{n(v)}</i></button>
  )

  const primeiraCarga = !users && carregando

  return (
    <AdminPage
      titulo="Usuários"
      largura="larga"
      subtitulo={users
        ? `${total.toLocaleString('pt-BR')} contas · ${n('novos')} novas em 7 dias${em ? ` · atualizado às ${hora(new Date(em).toISOString())}` : ''}`
        : carregando ? 'Carregando contas...' : 'Sem dados nesta tentativa'}
      acao={
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="au-btn quadrado" onClick={carregar} disabled={carregando} aria-label="Atualizar" title="Atualizar">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className={carregando ? 'au-gira' : undefined}><path d="M17 10a7 7 0 11-2.2-5.1" /><path d="M15.5 2v3.5H12" /></svg>
          </button>
          <button className="au-btn" onClick={() => setExportar(true)} disabled={!users || !lista.length} aria-label="Exportar CSV"><IconDownload size={17} /><span className="au-so-pc">Exportar CSV</span></button>
        </div>
      }
    >
      <div className="au">
        {erro === 'sessao' ? (
          <div className="au-vazio">
            <p className="t">Sessão expirada</p>
            <p>Entre de novo no admin. Você volta para este mesmo recorte.</p>
            <a className="au-btn pri" href={`/admin/login?next=${encodeURIComponent('/admin/users' + (typeof window !== 'undefined' ? window.location.search : ''))}`}>Entrar de novo</a>
          </div>
        ) : (
          <>
            {erro === 'falha' && (
              <div className="au-faixa erro" role="alert">
                <span>{users ? `Não foi possível atualizar. Você está vendo os dados das ${hora(new Date(agora).toISOString())}.` : 'Não foi possível carregar os usuários.'}</span>
                <button className="au-btn perigo" onClick={carregar}>Tentar de novo</button>
              </div>
            )}
            {aviso && (
              <div className={`au-faixa ${aviso.tom}`} role="status">
                <span>{aviso.texto}</span>
                <button className="au-x" onClick={() => setAviso(null)} aria-label="Fechar aviso"><IconClose size={16} /></button>
              </div>
            )}
            {users && total > users.length && (
              <div className="au-faixa erro"><span>A tela carrega até {users.length.toLocaleString('pt-BR')} contas e existem {total.toLocaleString('pt-BR')}: busca e números não cobrem as mais antigas.</span></div>
            )}

            <div className="au-visoes">
              <div className="au-grupo atencao"><p>Agir hoje</p><div>{bloco('esperando', 'critico')}{bloco('trial3', 'aviso')}</div></div>
              <div className="au-grupo"><p>Base</p><div>{bloco('todos')}{bloco('novos')}{bloco('pro', undefined, `Pro · ${users ? assinantes : '—'} ${assinantes === 1 ? 'assinante' : 'assinantes'}`)}</div></div>
              <div className="au-grupo"><p>Atividade</p><div>{bloco('ativos')}{bloco('sumidos30')}{bloco('nunca')}</div></div>
            </div>

            <div className="au-tres">{bloco('esperando', 'critico')}{bloco('trial3', 'aviso', 'Trial em 3 dias')}{bloco('novos')}</div>

            <div className="au-chips">
              <small>Também</small>
              <span className="au-so-celular">{(['todos', 'pro', 'ativos', 'sumidos30', 'nunca'] as Visao[]).map(chip)}</span>
              {(['trial', 'free', 'sumidos90', 'creators', 'suspensos'] as Visao[]).map(chip)}
            </div>

            <label className="au-busca">
              <IconSearch size={18} color="rgba(255,255,255,0.45)" />
              <input ref={campo} value={q} onChange={e => buscar(e.target.value)} placeholder="Nome, e-mail, @, WhatsApp ou cidade" aria-label="Buscar usuários" />
              {q ? <button type="button" className="au-x" onClick={() => buscar('')} aria-label="Limpar busca"><IconClose size={16} /></button> : <kbd>/</kbd>}
            </label>

            <div className="au-linha">
              <span><b>{VISOES[visao].rotulo}</b> · {users ? `${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'conta' : 'contas'}` : '—'}</span>
              <select className="au-ordem" value={`${ordem}.${dir}`} onChange={e => { const [o, d] = e.target.value.split('.'); gravar(visao, q, o as Ordem, d as Direcao) }} aria-label="Ordenar">
                {!ORDENS_CELULAR.some(o => o.valor === `${ordem}.${dir}`) && <option value={`${ordem}.${dir}`}>Outra ordem</option>}
                {ORDENS_CELULAR.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
              </select>
            </div>

            {primeiraCarga ? (
              <div className="au-esqueleto" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <span key={i} />)}</div>
            ) : users && !lista.length ? (
              <div className="au-vazio">
                <p className="t">{q ? `Nada para “${q}” em ${VISOES[visao].rotulo}` : `Ninguém em ${VISOES[visao].rotulo} agora`}</p>
                {foraDaVisao > 0 && <p>A busca encontra {foraDaVisao} {foraDaVisao === 1 ? 'conta' : 'contas'} fora desta visão.</p>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  {foraDaVisao > 0 && <button className="au-btn pri" onClick={() => gravar('todos', q)}>Buscar em todas as contas ({foraDaVisao})</button>}
                  {q && <button className="au-btn" onClick={() => buscar('')}>Limpar busca</button>}
                  {!q && visao !== 'todos' && <button className="au-btn" onClick={() => trocarVisao('todos')}>Ver todas as contas</button>}
                </div>
              </div>
            ) : users ? (
              <>
                <div className="au-tabela">
                  <table>
                    <colgroup><col style={{ width: '26%' }} /><col style={{ width: '15%' }} /><col style={{ width: '14%' }} /><col style={{ width: '12%' }} /><col style={{ width: '9%' }} /><col /></colgroup>
                    <thead>
                      <tr>
                        {COLUNAS.map(c => (
                          <th key={c.ordem} aria-sort={ordem === c.ordem ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                            <button onClick={() => trocarOrdem(c.ordem)}>{c.rotulo}{ordem === c.ordem && <svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={dir === 'asc' ? 'M5 12l5-5 5 5' : 'M5 8l5 5 5-5'} /></svg>}</button>
                          </th>
                        ))}
                        <th style={{ textAlign: 'right' }}>Sinais e ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visiveis.map(u => {
                        const p = plano(u)
                        const novo = agora - new Date(u.created_at).getTime() <= 7 * DIA
                        const sumido = !!u.ultima_atividade && agora - new Date(u.ultima_atividade).getTime() >= 30 * DIA
                        const sub = u.collection_count === 0 ? 'ainda sem carta' : [u.graded_count ? `${u.graded_count} ${u.graded_count === 1 ? 'graduada' : 'graduadas'}` : '', u.pastas_count ? `${u.pastas_count} ${u.pastas_count === 1 ? 'pasta' : 'pastas'}` : ''].filter(Boolean).join(' · ')
                        return (
                          <tr key={u.id} onClick={e => clicarLinha(e, u)}>
                            <td><Pessoa u={u} onAbrir={sair} /></td>
                            <td><span className={`au-plano ${p.classe}`}>{p.texto}</span>{p.linha && <div className="au-l2">{p.linha}</div>}</td>
                            <td><div className={`au-num${u.collection_count ? '' : ' zero'}`}>{u.collection_count.toLocaleString('pt-BR')}</div>{sub && <div className={`au-l2${!u.collection_count && novo ? ' ambar' : ''}`}>{sub}</div>}</td>
                            <td>{u.ultima_atividade
                              ? <><div className="au-l1">{dataHora(u.ultima_atividade)}</div><div className={`au-l2${sumido ? ' ambar' : ''}`}>{relativo(u.ultima_atividade, agora)}</div></>
                              : <div className="au-l1 zero">Nunca entrou</div>}</td>
                            <td><div className="au-l1 suave">{dataCurta(u.created_at)}</div><div className="au-l2">{hora(u.created_at)}</div></td>
                            <td><div className="au-fim"><Sinais u={u} />{acoes(u)}</div></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="au-cartoes">
                  {visiveis.map(u => {
                    const p = plano(u)
                    return (
                      <article key={u.id} className="au-cartao" onClick={e => clicarLinha(e, u)}>
                        <Pessoa u={u} onAbrir={sair} extra={<span className={`au-plano ${p.classe}`}>{p.texto}</span>} />
                        <div className="au-info">
                          <span>{u.ultima_atividade ? <><i>Atividade </i>{dataHora(u.ultima_atividade)}</> : <i>Nunca entrou</i>}</span>
                          <span><i>{relativo(u.ultima_atividade, agora)}</i></span>
                          <span>{u.collection_count ? `${u.collection_count.toLocaleString('pt-BR')} cartas` : 'Ainda sem carta'}</span>
                          <span><i>{ehTrial ? p.linha : `desde ${dataCurta(u.created_at)}`}</i></span>
                        </div>
                        <div className="au-pe"><Sinais u={u} />{acoes(u)}</div>
                      </article>
                    )
                  })}
                </div>

                {lista.length > visiveis.length && (
                  <div className="au-mais"><span>Mostrando {visiveis.length} de {lista.length.toLocaleString('pt-BR')}</span><button className="au-btn" onClick={() => setMostrar(m => m + POR_VEZ)}>Carregar mais {Math.min(POR_VEZ, lista.length - visiveis.length)}</button></div>
                )}
              </>
            ) : null}
          </>
        )}
      </div>

      <NovaConversaModal aberto={!!conversa} onFechar={() => setConversa(null)} emailFixo={conversa?.email} nomeFixo={conversa?.display_name || undefined} />

      <AdminFolha
        aberto={!!maisTrial} titulo="Dar mais 7 dias de trial" travado={salvando} onFechar={() => setMaisTrial(null)}
        subtitulo={maisTrial && `${maisTrial.display_name || ''} · ${maisTrial.email}`}
        acoes={<><button className="adf-btn" onClick={() => setMaisTrial(null)} disabled={salvando}>Cancelar</button><button className="adf-btn pri" onClick={darMaisSete} disabled={salvando}>{salvando ? 'Salvando...' : 'Dar +7 dias'}</button></>}
      >
        <dl className="adf-antes"><dt>Hoje</dt><dd>{fimAtual ? `acaba ${dataHora(fimAtual)}` : 'trial encerrado'}</dd><dt>Depois</dt><dd className="novo">acaba {dataHora(fimNovo)}</dd></dl>
        <p>Não muda plano pago nem créditos de scan e não envia e-mail. Pela tela não há como encurtar depois.</p>
        {erroTrial && <div className="adf-erro" role="alert">{erroTrial}</div>}
      </AdminFolha>

      <AdminFolha
        aberto={exportar} titulo="Exportar CSV" onFechar={() => setExportar(false)}
        subtitulo={`Visão ${VISOES[visao].rotulo}${q ? `, busca “${q}”` : ', sem busca aplicada'}.`}
        acoes={<><button className="adf-btn" onClick={() => setExportar(false)}>Cancelar</button><button className="adf-btn pri" onClick={baixar} disabled={!paraExportar.length}>Baixar {paraExportar.length} {paraExportar.length === 1 ? 'linha' : 'linhas'}</button></>}
      >
        <dl className="adf-antes"><dt>Leva</dt><dd>nome, e-mail, @, WhatsApp, cidade, plano, cartas, atividade, cadastro, aceite</dd><dt>Fora</dt><dd>CPF e data de nascimento</dd></dl>
        <label className="adf-marca"><input type="checkbox" checked={soMarketing} onChange={e => setSoMarketing(e.target.checked)} /><span>Somente quem aceita e-mail de marketing ({lista.filter(u => u.marketing_aceito).length} contas)</span></label>
        <p>O arquivo tem dado pessoal. Guarde só pelo tempo necessário.</p>
      </AdminFolha>

      <style>{CSS}</style>
    </AdminPage>
  )
}

const CSS = `
.au{display:flex;flex-direction:column;gap:14px;font-variant-numeric:tabular-nums}
.au-btn{min-height:44px;border-radius:12px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:13px;font-weight:700;font-family:inherit;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.03);color:#f0f0f0;cursor:pointer;text-decoration:none;white-space:nowrap;transition:background .15s ease}
.au-btn:hover{background:rgba(255,255,255,.06)}
.au-btn:disabled{opacity:.45;cursor:not-allowed}
.au-btn.quadrado{width:44px;padding:0}
.au-btn.pri,.au-btn.pri:hover{background:linear-gradient(135deg,#f59e0b,#ef4444);border-color:transparent;color:#0a0a0a;font-weight:800}
.au-btn.perigo{background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.35);color:#ef4444}
.au-gira{animation:au-gira .9s linear infinite}
@keyframes au-gira{to{transform:rotate(360deg)}}
.au-faixa{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px;border-radius:10px;padding:10px 12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.03);color:#f0f0f0;overflow-wrap:anywhere}
.au-faixa>span{flex:1;min-width:180px}
.au-faixa.erro{color:#ef4444;border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.08)}
.au-faixa.ok{color:#22c55e;border-color:rgba(34,197,94,.35);background:rgba(34,197,94,.08)}
.au-x{width:44px;height:44px;flex-shrink:0;border:0;background:transparent;color:inherit;border-radius:8px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}

.au-visoes{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr) minmax(0,3fr);gap:16px}
.au-grupo>p{margin:0 0 6px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.45)}
.au-grupo>div{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px}
.au-bloco{text-align:left;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);border-radius:12px;padding:10px 12px;min-width:0;min-height:84px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;color:#f0f0f0;font-family:inherit;cursor:pointer;transition:transform .15s ease,background .15s ease,border-color .15s ease}
.au-bloco:hover{transform:translateY(-2px);background:rgba(255,255,255,.05)}
.au-bloco strong{font-size:24px;font-weight:800;letter-spacing:-.03em;line-height:1}
.au-bloco em{font-style:normal;font-size:12px;color:rgba(255,255,255,.62);line-height:1.25}
.au-bloco.aviso strong{color:#f59e0b}
.au-bloco.critico{border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.07)}
.au-bloco.critico strong{color:#ef4444}
.au-bloco.on{background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.5)}
.au-bloco.on em{color:#f0f0f0;font-weight:700}
.au-tres{display:none;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}

.au-chips{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.au-chips>small{font-size:12px;color:rgba(255,255,255,.45)}
.au-chip{height:36px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.08);background:transparent;font-size:12px;font-weight:700;font-family:inherit;color:rgba(255,255,255,.62);display:inline-flex;align-items:center;gap:7px;white-space:nowrap;cursor:pointer;flex-shrink:0;transition:background .15s ease}
.au-chip i{font-style:normal;font-weight:800;color:rgba(255,255,255,.45)}
.au-chip.on,.au-chip.on i{color:#f59e0b}
.au-chip.on{background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.4)}
.au-so-celular{display:none}

.au-busca{height:48px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);display:flex;align-items:center;gap:10px;padding:0 4px 0 14px;transition:border-color .15s ease}
.au-busca:focus-within{border-color:rgba(245,158,11,.55)}
.au-busca input{flex:1;min-width:0;height:100%;background:transparent;border:0;outline:0;font-size:16px;font-family:inherit;color:#f0f0f0}
.au-busca kbd{font-family:inherit;font-size:11px;font-weight:700;color:rgba(255,255,255,.45);border:1px solid rgba(255,255,255,.14);border-radius:6px;padding:2px 8px;margin-right:10px}
.au-linha{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:rgba(255,255,255,.45)}
.au-linha b{color:#f0f0f0}
.au-ordem{display:none;min-height:44px;border-radius:10px;border:1px solid rgba(255,255,255,.08);background:#0d0f14;color:#f0f0f0;font-size:13px;font-weight:700;font-family:inherit;padding:0 10px}

.au-tabela{border:1px solid rgba(255,255,255,.08);border-radius:12px;background:rgba(255,255,255,.02);overflow:hidden}
.au-tabela table{width:100%;border-collapse:collapse;table-layout:fixed}
.au-tabela th{padding:11px 10px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.45);text-align:left;white-space:nowrap;border-bottom:1px solid rgba(255,255,255,.08);overflow:hidden}
.au-tabela th button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.au-tabela th button:focus-visible{outline:2px solid #f59e0b;outline-offset:2px}
.au-tabela th[aria-sort] button{color:#f59e0b}
.au-tabela td{padding:11px 10px;vertical-align:middle;border-top:1px solid rgba(255,255,255,.05);height:64px;overflow:hidden}
.au-tabela tbody tr{cursor:pointer;transition:background .15s ease}
.au-tabela tbody tr:first-child td{border-top:0}
.au-tabela tbody tr:hover{background:rgba(255,255,255,.045)}
.au-tabela tbody tr:hover .au-nm{color:#f59e0b}

.au-pessoa{display:flex;align-items:center;gap:10px;min-width:0}
.au-av{width:34px;height:34px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.08);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:rgba(255,255,255,.62);flex-shrink:0}
.au-quem{min-width:0;flex:1}
.au-nl{display:flex;align-items:center;gap:6px;min-width:0}
.au-nm{font-size:13px;font-weight:700;color:#f0f0f0;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.au-email{font-size:12px;color:rgba(255,255,255,.45);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.au-pessoa.apagada .au-nm{color:rgba(255,255,255,.45)}
.au-selo{font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:2px 7px;border-radius:999px;flex-shrink:0;line-height:1.4}
.au-selo.creator{background:linear-gradient(135deg,#f59e0b,#ef4444);color:#0a0a0a}
.au-selo.loja{border:1px solid rgba(96,165,250,.35);color:#60a5fa;background:rgba(96,165,250,.08)}
.au-selo.susp{border:1px solid rgba(239,68,68,.35);color:#ef4444;background:rgba(239,68,68,.1)}
.au-plano{display:inline-block;font-size:11px;font-weight:800;padding:3px 10px;border-radius:999px;border:1px solid;white-space:nowrap;line-height:1.5;flex-shrink:0}
.au-plano.pro{color:#f59e0b;background:rgba(245,158,11,.1);border-color:rgba(245,158,11,.28)}
.au-plano.trial{color:#60a5fa;background:rgba(96,165,250,.1);border-color:rgba(96,165,250,.28)}
.au-plano.urg{color:#f59e0b;border-color:rgba(245,158,11,.55)}
.au-plano.free{color:rgba(255,255,255,.62);background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.12)}
.au-plano.venc{color:#ef4444;background:rgba(239,68,68,.08);border-color:rgba(239,68,68,.35)}
.au-l1{font-size:12px;color:#f0f0f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.au-l1.suave{color:rgba(255,255,255,.62)}
.au-l2{font-size:11px;color:rgba(255,255,255,.45);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.au-l2.ambar{color:#f59e0b}
.au-num{font-size:14px;font-weight:700;color:#f0f0f0}
.au-num.zero,.au-l1.zero{color:rgba(255,255,255,.3)}
.au-fim{display:flex;align-items:center;justify-content:flex-end;gap:8px}
.au-sinais{display:flex;flex-direction:column;align-items:flex-end;gap:4px;min-width:0;flex:1;overflow:hidden}
.au-sig{font-size:11px;color:rgba(255,255,255,.45);white-space:nowrap}
.au-sig.azul{color:#60a5fa;font-weight:700}
.au-espera{font-size:11px;font-weight:700;white-space:nowrap;color:#ef4444;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.35);border-radius:999px;padding:3px 9px;text-decoration:none}
.au-botoes{display:flex;gap:6px;flex-shrink:0}
.au-ic{width:36px;height:36px;border-radius:10px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:rgba(255,255,255,.62);cursor:pointer;padding:0;transition:background .15s ease,border-color .15s ease,color .15s ease}
.au-ic:hover{background:rgba(245,158,11,.1);border-color:rgba(245,158,11,.35);color:#f59e0b}
.au-ic.off{opacity:.3;cursor:default;pointer-events:none}
.au-ic.ok{color:#22c55e;border-color:rgba(34,197,94,.35);background:rgba(34,197,94,.08)}
.au-mais7{height:36px;border-radius:10px;padding:0 12px;border:1px solid rgba(245,158,11,.4);background:rgba(245,158,11,.1);color:#f59e0b;font-size:12px;font-weight:800;font-family:inherit;white-space:nowrap;cursor:pointer}
.au-cartoes{display:none}
.au-mais{display:flex;justify-content:center;align-items:center;gap:14px;flex-wrap:wrap;font-size:12px;color:rgba(255,255,255,.45)}
.au-vazio{border:1px dashed rgba(255,255,255,.14);border-radius:14px;padding:32px 20px;text-align:center;font-size:14px;color:rgba(255,255,255,.62);display:flex;flex-direction:column;align-items:center;gap:12px;overflow-wrap:anywhere}
.au-vazio p{margin:0;max-width:46ch}
.au-vazio p.t{color:#f0f0f0;font-weight:700}
.au-esqueleto{display:flex;flex-direction:column;gap:8px}
.au-esqueleto span{height:64px;border-radius:12px;background:linear-gradient(90deg,rgba(255,255,255,.03),rgba(255,255,255,.08),rgba(255,255,255,.03));background-size:200% 100%;animation:au-brilho 1.4s ease infinite}
@keyframes au-brilho{from{background-position:200% 0}to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.au-esqueleto span,.au-gira{animation:none}.au-bloco:hover{transform:none}}

/* A tabela precisa de uns 1000 px uteis; abaixo disso (menu lateral aberto em tela menor) entram os cartoes. */
@media (max-width:1240px){
  .au-tabela{display:none}
  .au-cartoes{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:10px}
  .au-ordem{display:block}
  .au-ic,.au-mais7{height:44px;border-radius:12px}
  .au-ic{width:44px}
}
.au-cartao{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 12px 10px;cursor:pointer;min-width:0}
.au-cartao .au-pessoa{align-items:flex-start}
.au-cartao .au-nm{font-size:14px}
.au-info{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;margin-top:10px;font-size:12px;color:rgba(255,255,255,.7)}
.au-info span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.au-info span:nth-child(even){text-align:right}
.au-info i{font-style:normal;color:rgba(255,255,255,.45)}
.au-pe{display:flex;align-items:center;gap:8px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,.05)}
.au-pe .au-sinais{align-items:flex-start}
@media (max-width:1240px) and (min-width:769px){.au-visoes{grid-template-columns:minmax(0,1fr)}}
@media (max-width:768px){
  .au{gap:10px}
  .au-busca{order:-3}
  .au-faixa{order:-4}
  .au-visoes{display:none}
  .au-tres{display:grid;order:-2}
  .au-tres .au-bloco{min-height:64px;padding:9px 10px}
  .au-tres .au-bloco strong{font-size:20px}
  .au-tres .au-bloco em{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .au-chips{order:-1;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px}
  .au-chips::-webkit-scrollbar{display:none}
  .au-chips>small{display:none}
  .au-so-celular{display:contents}
  .au-chip{height:44px}
  .au-busca kbd{display:none}
  .au-so-pc{display:none}
}
`

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<div style={{ padding: 40, color: 'rgba(255,255,255,0.45)' }}>Carregando...</div>}>
      <UsuariosView />
    </Suspense>
  )
}
