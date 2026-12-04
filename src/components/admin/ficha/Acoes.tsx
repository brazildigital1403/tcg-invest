'use client'

// Acoes na conta, agrupadas por risco, e a folha de cada uma: toda mudanca mostra o antes e o depois.

import { useEffect, useState, type ReactNode } from 'react'
import { AdminFolha } from '@/components/admin/AdminFolha'
import { IconBell, IconClock, IconScan, IconCard, IconStar, IconPlus, IconClose, IconShield, IconWarning, IconTrash, IconChevronRight, IconChevronDown } from '@/components/ui/Icons'
import { normalizeTier, planoAoConceder, resolvePlan, getPlanCaps } from '@/lib/plan'
import { dataLonga, dataHora } from '@/lib/adminUsuarios'
import { ORIGEM_MEMBRO } from '@/lib/pcc/membro'
import type { Ficha } from '@/lib/adminFicha'
import { nomePlano, numero, plural } from './comum'

export type QualFolha = 'conceder' | 'revogar' | 'creditos' | 'trial' | 'suspender' | 'reativar' | 'separadores' | 'club' | 'email' | 'excluir' | 'acoes'

export type Aviso = { tom: 'ok' | 'erro'; texto: string; botao?: { rotulo: string; fazer: () => void } }

const REDE = 'Erro de rede. Recarregue a ficha antes de repetir, para não aplicar duas vezes.'

export async function patchUsuario(id: string, action: string, value?: unknown): Promise<{ erro: string; d?: any }> {
  try {
    const res = await fetch(`/api/admin/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, value }) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return { erro: res.status === 401 ? 'Sua sessão expirou. Entre de novo no admin.' : d.error || 'Não foi possível gravar. Nada mudou.' }
    return { erro: '', d }
  } catch {
    return { erro: REDE }
  }
}

async function enviarEmailPro(id: string): Promise<{ erro: string; para?: string }> {
  try {
    const res = await fetch(`/api/admin/users/${id}/send-pro-email`, { method: 'POST' })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return { erro: String(d.error || '').startsWith('O e-mail') ? d.error : `O e-mail não saiu.${d.error ? ` Motivo: ${d.error}` : ''}` }
    return { erro: '', para: d.to }
  } catch {
    return { erro: 'Erro de rede no envio. Confira no Resend antes de repetir.' }
  }
}

/** O que dizer sobre o aviso por e-mail depois de suspender ou reativar. */
const sobreAviso = (d: any, para: string) => d?.email === 'enviado' ? ` Aviso enviado para ${para}.` : ' O e-mail de aviso não saiu: avise a pessoa por outro canal.'

const quem = (f: Ficha) => f.user.display_name || f.user.email
const temPagoGravado = (f: Ficha) => f.user.is_pro || normalizeTier(f.user.plano) !== 'free'

// ─── Lista de acoes (coluna no computador, folha no celular) ────────────────

export function ListaAcoes({ ficha, travado, abrir, comRiscoAberto }: { ficha: Ficha; travado?: boolean; abrir: (f: QualFolha) => void; comRiscoAberto?: boolean }) {
  const { user: u, club } = ficha
  const [risco, setRisco] = useState(!!comRiscoAberto)
  const ehPro = u.plano_efetivo === 'pro'
  const caps = resolvePlan(u).caps

  const acao = (qual: QualFolha, icone: ReactNode, titulo: string, sub: string, extra?: { desligada?: boolean; chave?: boolean; tom?: string }) => (
    <button key={qual} type="button" className="uf-acao" disabled={travado || extra?.desligada} onClick={() => abrir(qual)} role={extra?.chave === undefined ? undefined : 'switch'} aria-checked={extra?.chave}>
      <span className={`uf-ic${extra?.tom ? ` ${extra.tom}` : ''}`}>{icone}</span>
      <span className="uf-meio"><span className="uf-t">{titulo}</span><span className="uf-d">{sub}</span></span>
      {extra?.chave === undefined ? <IconChevronRight size={15} color="rgba(255,255,255,.35)" /> : <span className={`uf-chave${extra.chave ? ' on' : ''}`} />}
    </button>
  )

  return (
    <>
      <p className="uf-grupo">E-mail <i>não muda a conta</i></p>
      {acao('email', <IconBell size={17} />, 'Enviar boas-vindas Pro', !ehPro ? 'Só para quem está no Pro' : ficha.ultimo_email_pro ? `Último envio em ${dataLonga(ficha.ultimo_email_pro)}` : 'Sem envio registrado', { desligada: !ehPro })}

      <p className="uf-grupo">Cortesias <i className="verde">não cobram nada</i></p>
      {acao('trial', <IconClock size={17} />, 'Estender trial', ehPro || u.plano_efetivo === 'plus' ? 'Sem efeito enquanto o plano pago valer' : u.plano_efetivo === 'trial' ? `Acaba em ${dataLonga(u.trial_expires_at)}` : 'Trial encerrado')}
      {acao('creditos', <IconScan size={17} />, 'Créditos de scan', `Saldo avulso: ${numero(u.scan_creditos)}`)}
      {acao('separadores', <IconCard size={17} />, 'Separadores de fichário', u.separadores_desbloqueado ? 'Cortesia ligada na conta' : caps.separadoresLiberados ? 'Liberados pelo plano' : 'Bloqueados', { chave: u.separadores_desbloqueado })}
      {club && acao('club', <IconStar size={17} />, 'Poké Creators Club', club.membro ? (club.desde ? `Creator desde ${dataLonga(club.desde)}` : 'É Creator') : 'Não é Creator', { chave: club.membro })}

      <p className="uf-grupo">Plano <i className="ambar">mexe em dinheiro</i></p>
      {acao('conceder', <IconPlus size={17} />, 'Conceder Pro', u.pro_expira_em && new Date(u.pro_expira_em).getTime() > Date.now() ? 'Soma meses à validade atual' : 'Conta a partir de hoje', { tom: 'ambar' })}
      {temPagoGravado(ficha) && acao('revogar', <IconClose size={17} />, 'Revogar Pro', u.assinatura_link ? 'Tem assinatura na Stripe' : 'A conta volta ao Grátis')}

      <div className={`uf-risco${risco ? ' aberta' : ''}`}>
        <button type="button" className="uf-abrir" aria-expanded={risco} onClick={() => setRisco(r => !r)}>
          <IconShield size={16} /> Zona de risco · {u.is_suspended ? 'reativar' : 'suspender'} ou excluir
          <IconChevronDown size={14} style={{ marginLeft: 'auto', transform: risco ? 'rotate(180deg)' : undefined }} />
        </button>
        {risco && (
          <>
            {u.is_suspended
              ? acao('reativar', <IconShield size={17} />, 'Reativar conta', `Suspensa em ${dataLonga(u.suspended_at)}`, { tom: 'verde' })
              : acao('suspender', <IconWarning size={17} />, 'Suspender conta', 'Dá para reativar depois', { tom: 'vermelho' })}
            {acao('excluir', <IconTrash size={17} />, 'Excluir conta', 'Definitivo. Confere os vínculos antes', { tom: 'vermelho' })}
          </>
        )}
      </div>
    </>
  )
}

// ─── Folhas ─────────────────────────────────────────────────────────────────

interface Base {
  ficha: Ficha
  fechar: () => void
  feito: (aviso: Aviso) => void
}

function Antes({ linhas }: { linhas: { rotulo: string; de: ReactNode; para: ReactNode }[] }) {
  return (
    <dl className="adf-antes">
      {linhas.map(l => (
        <div key={l.rotulo} style={{ display: 'contents' }}>
          <dt>{l.rotulo}</dt>
          <dd><span style={{ color: 'rgba(255,255,255,.5)' }}>{l.de}</span> → <b style={{ color: '#f59e0b' }}>{l.para}</b></dd>
        </div>
      ))}
    </dl>
  )
}

function Rodape({ rodando, fechar, rotulo, onFazer, desligado, tom = 'pri' }: { rodando: boolean; fechar: () => void; rotulo: string; onFazer: () => void; desligado?: boolean; tom?: 'pri' | 'perigo' }) {
  return (
    <>
      <button className="adf-btn" onClick={fechar} disabled={rodando}>Cancelar</button>
      <button className={`adf-btn ${tom}`} onClick={onFazer} disabled={rodando || desligado}>{rodando ? 'Aguarde...' : rotulo}</button>
    </>
  )
}

const Erro = ({ texto }: { texto: string }) => texto ? <div className="adf-erro" role="alert">{texto}</div> : null

function Escolhas({ opcoes, valor, onEscolher }: { opcoes: { v: string; rotulo: string }[]; valor: string; onEscolher: (v: string) => void }) {
  return (
    <div className="uf-chips-folha">
      {opcoes.map(o => <button key={o.v} type="button" className={`uf-chip${valor === o.v ? ' on' : ''}`} aria-pressed={valor === o.v} onClick={() => onEscolher(o.v)}>{o.rotulo}</button>)}
    </div>
  )
}

const inteiro = (s: string, min: number, max: number) => /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max ? Number(s) : null

function FolhaConceder({ ficha, fechar, feito }: Base) {
  const u = ficha.user
  const [escolha, setEscolha] = useState('1')
  const [outro, setOutro] = useState('')
  const [avisar, setAvisar] = useState(false)
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState('')
  const meses = inteiro(escolha === 'outro' ? outro : escolha, 1, 60)
  const vigente = !!u.pro_expira_em && new Date(u.pro_expira_em).getTime() > Date.now()
  const fim = new Date(vigente ? u.pro_expira_em as string : Date.now())
  if (meses) fim.setMonth(fim.getMonth() + meses)
  const anualHoje = vigente && normalizeTier(u.plano) === 'pro_anual'
  const novoPlano = meses && normalizeTier(planoAoConceder(u, meses)) === 'pro_anual' ? 'Pro anual' : 'Pro mensal'

  async function fazer() {
    if (!meses) return
    setRodando(true); setErro('')
    const r = await patchUsuario(u.id, 'grant_pro', meses)
    if (r.erro) { setErro(r.erro); setRodando(false); return }
    const base = `Pro concedido por ${plural(meses, 'mês', 'meses')}.`
    if (!avisar) return feito({ tom: 'ok', texto: base })
    const envio = await enviarEmailPro(u.id)
    if (!envio.erro) return feito({ tom: 'ok', texto: `${base} E-mail enviado para ${envio.para || u.email}.` })
    const reenviar = async () => {
      const de_novo = await enviarEmailPro(u.id)
      feito(de_novo.erro ? { tom: 'erro', texto: de_novo.erro, botao: { rotulo: 'Reenviar', fazer: reenviar } } : { tom: 'ok', texto: 'E-mail enviado.' })
    }
    feito({ tom: 'erro', texto: `${base} ${envio.erro}`, botao: { rotulo: 'Reenviar', fazer: reenviar } })
  }

  return (
    <AdminFolha aberto titulo={`Conceder Pro a ${quem(ficha)}`} subtitulo={u.email} travado={rodando} onFechar={fechar}
      acoes={<Rodape rodando={rodando} fechar={fechar} onFazer={fazer} desligado={!meses} rotulo={meses ? `Conceder ${plural(meses, 'mês', 'meses')}` : 'Conceder'} />}>
      <Escolhas valor={escolha} onEscolher={setEscolha} opcoes={[{ v: '1', rotulo: '1 mês' }, { v: '3', rotulo: '3 meses' }, { v: '6', rotulo: '6 meses' }, { v: '12', rotulo: '12 meses' }, { v: 'outro', rotulo: 'Outro' }]} />
      {escolha === 'outro' && <><label className="adf-rotulo" htmlFor="uf-meses">Quantos meses (1 a 60)</label><input id="uf-meses" className="adf-campo" inputMode="numeric" value={outro} onChange={e => setOutro(e.target.value)} autoFocus /></>}
      <Antes linhas={[
        { rotulo: 'Plano', de: nomePlano(u), para: meses ? novoPlano : '—' },
        { rotulo: 'Validade', de: u.pro_expira_em ? dataLonga(u.pro_expira_em) : 'sem data', para: meses ? dataLonga(fim.toISOString()) : '—' },
      ]} />
      <p>Nada é cobrado nem alterado na Stripe.{anualHoje ? ' O anual continua anual.' : ''}{u.assinatura_link ? ' Como há assinatura, o próximo aviso da Stripe pode regravar a validade.' : ''}</p>
      <label className="adf-marca"><input type="checkbox" checked={avisar} onChange={e => setAvisar(e.target.checked)} /><span>Enviar o e-mail de boas-vindas Pro depois de conceder</span></label>
      <Erro texto={erro} />
    </AdminFolha>
  )
}

function FolhaRevogar({ ficha, fechar, feito }: Base) {
  const u = ficha.user
  const [cancelei, setCancelei] = useState(false)
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState('')
  const depois = resolvePlan({ is_pro: false, plano: 'free', pro_expira_em: null, trial_expires_at: u.trial_expires_at })
  const limite = (n: number) => Number.isFinite(n) ? `${numero(n)} cartas` : 'Ilimitado'

  async function fazer() {
    setRodando(true); setErro('')
    const r = await patchUsuario(u.id, 'revoke_pro')
    if (r.erro) { setErro(r.erro); setRodando(false); return }
    feito({ tom: 'ok', texto: 'Pro revogado.' })
  }

  return (
    <AdminFolha aberto titulo={`Revogar o Pro de ${quem(ficha)}`} subtitulo={u.email} travado={rodando} onFechar={fechar}
      acoes={<Rodape rodando={rodando} fechar={fechar} onFazer={fazer} rotulo="Revogar Pro" tom="perigo" desligado={!!u.assinatura_link && !cancelei} />}>
      {u.assinatura_link && (
        <div className="adf-erro">Existe assinatura na Stripe. Revogar aqui não cancela a cobrança, e o aviso da Stripe pode religar o Pro. <a href={u.assinatura_link} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', fontWeight: 700 }}>Abrir assinatura na Stripe</a></div>
      )}
      <Antes linhas={[
        { rotulo: 'Plano', de: nomePlano(u), para: depois.isTrial ? `Trial até ${dataLonga(u.trial_expires_at)}` : 'Grátis' },
        { rotulo: 'Limite', de: limite(resolvePlan(u).caps.limiteCartas), para: limite(depois.isTrial ? depois.caps.limiteCartas : getPlanCaps('free').limiteCartas) },
      ]} />
      <p>{ficha.resumo.cartas ? `As ${numero(ficha.resumo.cartas)} cartas continuam na conta.` : 'A conta continua como está.'}</p>
      {u.assinatura_link && <label className="adf-marca"><input type="checkbox" checked={cancelei} onChange={e => setCancelei(e.target.checked)} /><span>Já cancelei a assinatura na Stripe</span></label>}
      <Erro texto={erro} />
    </AdminFolha>
  )
}

function FolhaCreditos({ ficha, fechar, feito }: Base) {
  const u = ficha.user
  const [modo, setModo] = useState('somar')
  const [qtd, setQtd] = useState('10')
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState('')
  const somar = modo === 'somar'
  const n = inteiro(qtd, somar ? 1 : 0, somar ? 1000 : 10000)
  const depois = n === null ? null : somar ? u.scan_creditos + n : n

  async function fazer() {
    if (n === null) return
    setRodando(true); setErro('')
    const antes = u.scan_creditos
    const r = await patchUsuario(u.id, somar ? 'add_scan_credits' : 'set_scan_credits', n)
    if (r.erro) { setErro(`${r.erro}\nO saldo na tela continua ${antes}.`); setRodando(false); return }
    const novo = r.d?.applied?.scan_creditos ?? depois
    feito({
      tom: 'ok', texto: `Saldo avulso agora: ${novo}.`,
      botao: { rotulo: 'Desfazer', fazer: async () => { const v = await patchUsuario(u.id, 'set_scan_credits', antes); feito(v.erro ? { tom: 'erro', texto: v.erro } : { tom: 'ok', texto: `Saldo de volta a ${antes}.` }) } },
    })
  }

  return (
    <AdminFolha aberto titulo={`Créditos de scan de ${quem(ficha)}`} subtitulo={`Saldo avulso atual: ${u.scan_creditos}`} travado={rodando} onFechar={fechar}
      acoes={<Rodape rodando={rodando} fechar={fechar} onFazer={fazer} desligado={n === null || depois === u.scan_creditos} rotulo={n === null ? 'Gravar' : somar ? `Adicionar ${n}` : `Ajustar para ${n}`} />}>
      <Escolhas valor={modo} onEscolher={m => { setModo(m); setQtd(m === 'somar' ? '10' : String(u.scan_creditos)) }} opcoes={[{ v: 'somar', rotulo: 'Adicionar' }, { v: 'ajustar', rotulo: 'Ajustar saldo' }]} />
      {somar && <Escolhas valor={qtd} onEscolher={setQtd} opcoes={['5', '10', '50'].map(v => ({ v, rotulo: v }))} />}
      <label className="adf-rotulo" htmlFor="uf-creditos">{somar ? 'Quantidade (1 a 1000)' : 'Novo saldo (0 a 10000)'}</label>
      <input id="uf-creditos" className="adf-campo" inputMode="numeric" value={qtd} onChange={e => setQtd(e.target.value)} />
      <Antes linhas={[{ rotulo: 'Saldo', de: u.scan_creditos, para: depois ?? '—' }]} />
      <p>Só o saldo avulso muda; a cota mensal do plano fica igual.{u.scan_cota !== null && u.scan_cota < 0 ? ' Hoje a conta tem scan ilimitado, então o avulso fica guardado.' : ''}</p>
      <Erro texto={erro} />
    </AdminFolha>
  )
}

function FolhaTrial({ ficha, fechar, feito }: Base) {
  const u = ficha.user
  const [escolha, setEscolha] = useState('7')
  const [outro, setOutro] = useState('')
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState('')
  const dias = inteiro(escolha === 'outro' ? outro : escolha, 1, 365)
  const vigente = !!u.trial_expires_at && new Date(u.trial_expires_at).getTime() > Date.now()
  const fim = new Date(vigente ? u.trial_expires_at as string : Date.now())
  if (dias) fim.setDate(fim.getDate() + dias)
  const pago = u.plano_efetivo === 'pro' || u.plano_efetivo === 'plus'

  async function fazer() {
    if (!dias) return
    setRodando(true); setErro('')
    const r = await patchUsuario(u.id, 'extend_trial', dias)
    if (r.erro) { setErro(r.erro); setRodando(false); return }
    feito({ tom: 'ok', texto: `Trial estendido até ${dataHora(r.d?.applied?.trial_expires_at || fim.toISOString())}.` })
  }

  return (
    <AdminFolha aberto titulo={`Estender o trial de ${quem(ficha)}`} subtitulo={u.email} travado={rodando} onFechar={fechar}
      acoes={<Rodape rodando={rodando} fechar={fechar} onFazer={fazer} desligado={!dias} rotulo={dias ? `Dar +${plural(dias, 'dia', 'dias')}` : 'Estender'} />}>
      <Escolhas valor={escolha} onEscolher={setEscolha} opcoes={[{ v: '7', rotulo: '7 dias' }, { v: '15', rotulo: '15 dias' }, { v: '30', rotulo: '30 dias' }, { v: 'outro', rotulo: 'Outro' }]} />
      {escolha === 'outro' && <><label className="adf-rotulo" htmlFor="uf-dias">Quantos dias (1 a 365)</label><input id="uf-dias" className="adf-campo" inputMode="numeric" value={outro} onChange={e => setOutro(e.target.value)} autoFocus /></>}
      <Antes linhas={[{ rotulo: 'Trial', de: vigente ? `acaba ${dataHora(u.trial_expires_at)}` : 'encerrado', para: dias ? `acaba ${dataHora(fim.toISOString())}` : '—' }]} />
      <p>{pago ? 'A conta está em plano pago: o trial só passa a valer se o pago acabar antes. ' : ''}Não envia e-mail. Pela tela não há como encurtar depois.</p>
      <Erro texto={erro} />
    </AdminFolha>
  )
}

function FolhaSuspender({ ficha, fechar, feito }: Base) {
  const u = ficha.user
  const [motivo, setMotivo] = useState('')
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState('')
  const [abertos, setAbertos] = useState<string[] | null>(null)
  const [falhou, setFalhou] = useState('')
  const [tentativa, setTentativa] = useState(0)
  const anuncios = ficha.resumo.anuncios_ativos

  // O que esta em aberto aparece antes do botao: suspender nao resolve nada disso sozinho.
  useEffect(() => {
    let vivo = true
    setAbertos(null); setFalhou('')
    fetch(`/api/admin/users/${u.id}/compromissos`)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!vivo) return
        if (r.ok && Array.isArray(d.itens)) setAbertos(d.itens)
        else setFalhou(d.error || 'Não deu para conferir o que está em aberto.')
      })
      .catch(() => { if (vivo) setFalhou('Erro de rede ao conferir o que está em aberto.') })
    return () => { vivo = false }
  }, [u.id, tentativa])

  async function fazer() {
    setRodando(true); setErro('')
    const r = await patchUsuario(u.id, 'suspend', { reason: motivo })
    if (r.erro) { setErro(r.erro); setRodando(false); return }
    feito({
      tom: r.d?.email === 'enviado' ? 'ok' : 'erro', texto: `Conta suspensa.${sobreAviso(r.d, u.email)}${anuncios ? ` ${plural(anuncios, 'anúncio continua', 'anúncios continuam')} no ar, sem compra pela Bynx.` : ''}`,
      botao: { rotulo: 'Desfazer', fazer: async () => { const v = await patchUsuario(u.id, 'unsuspend'); feito(v.erro ? { tom: 'erro', texto: v.erro } : { tom: v.d?.email === 'enviado' ? 'ok' : 'erro', texto: `Conta reativada.${sobreAviso(v.d, u.email)}` }) } },
    })
  }

  return (
    <AdminFolha aberto titulo={`Suspender a conta de ${quem(ficha)}`} subtitulo={u.email} travado={rodando} onFechar={fechar}
      acoes={<Rodape rodando={rodando} fechar={fechar} onFazer={fazer} desligado={!abertos && !falhou} rotulo="Suspender conta" tom="perigo" />}>
      <span className="adf-rotulo">Em aberto agora</span>
      {!abertos && !falhou && <p style={{ marginTop: 0 }}>Conferindo pedidos, leilões, assinatura e loja...</p>}
      {falhou && <><div className="adf-erro" role="alert">{falhou} Confira à mão antes de suspender.</div><button type="button" className="adf-btn" style={{ marginTop: 10 }} onClick={() => setTentativa(t => t + 1)}>Tentar de novo</button></>}
      {abertos && (abertos.length
        ? <ul className="adf-lista" style={{ marginTop: 0 }}>{abertos.map(a => <li key={a}>{a}</li>)}</ul>
        : <p style={{ marginTop: 0 }}>Nenhum pedido pago, leilão, assinatura ou loja em aberto.</p>)}
      <label className="adf-rotulo" htmlFor="uf-motivo">Motivo · opcional, fica só no admin</label>
      <textarea id="uf-motivo" className="adf-campo" rows={3} maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)} />
      <ul className="adf-lista">
        <li><b>Bloqueia:</b> o login, as áreas logadas do app, comprar e vender pela Bynx, dar lance e abrir recebimentos.</li>
        <li><b>Quem já está logado:</b> o acesso atual vale até vencer, em até 1 hora.</li>
        <li><b>Não bloqueia ainda:</b> {anuncios === 1 ? 'a exibição do único anúncio no ar' : anuncios ? `a exibição dos ${numero(anuncios)} anúncios no ar` : 'a exibição de anúncios, loja e perfil'}, mensagens e gravação direta no banco.</li>
        <li>A pessoa recebe um e-mail com o canal de contestação, sem o motivo. Reativar também avisa.</li>
      </ul>
      <Erro texto={erro} />
    </AdminFolha>
  )
}

/** Reativar, separadores, Club e e-mail: uma troca de estado com o antes e o depois. */
function FolhaSimples({ ficha, qual, fechar, feito }: Base & { qual: 'reativar' | 'separadores' | 'club' | 'email' }) {
  const u = ficha.user
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState('')
  const liberar = !u.separadores_desbloqueado
  const marcar = !ficha.club?.membro

  type Caso = { titulo: string; rotulo: string; linha: { rotulo: string; de: ReactNode; para: ReactNode }; nota: string; acao: string; valor?: unknown; ok: string; desfazer: { acao: string; valor?: unknown; ok: string } | null }
  const casos: Record<typeof qual, Caso> = {
    reativar: { titulo: `Reativar a conta de ${quem(ficha)}`, rotulo: 'Reativar conta', linha: { rotulo: 'Conta', de: 'Suspensa', para: 'Ativa' }, nota: 'A pessoa volta a entrar, usar o app, comprar, vender e dar lances. Ela recebe um e-mail avisando.', acao: 'unsuspend', ok: 'Conta reativada.', desfazer: null },
    separadores: { titulo: `${liberar ? 'Liberar' : 'Bloquear'} os separadores de ${quem(ficha)}`, rotulo: liberar ? 'Liberar separadores' : 'Tirar cortesia', linha: { rotulo: 'Cortesia', de: liberar ? 'Desligada' : 'Ligada', para: liberar ? 'Ligada' : 'Desligada' }, nota: 'Quem tem plano que já inclui os separadores continua com eles.', acao: 'set_separadores', valor: liberar, ok: liberar ? 'Separadores liberados.' : 'Cortesia dos separadores desligada.', desfazer: { acao: 'set_separadores', valor: !liberar, ok: 'Separadores como antes.' } },
    club: { titulo: marcar ? `Marcar ${quem(ficha)} como Creator` : `Tirar ${quem(ficha)} do Club`, rotulo: marcar ? 'Marcar como Creator' : 'Remover do Club', linha: { rotulo: 'Club', de: marcar ? 'Não é Creator' : `Creator${ficha.club?.origem ? ` · ${ORIGEM_MEMBRO[ficha.club.origem]}` : ''}`, para: marcar ? 'Creator' : 'Fora do Club' }, nota: marcar ? 'A conta passa a aparecer na visão Creators. A mudança fica registrada.' : 'A conta continua na Bynx. A pessoa pode entrar de novo pelo botão do Club. A mudança fica registrada.', acao: marcar ? 'club_marcar' : 'club_remover', valor: undefined, ok: marcar ? 'Marcado como Creator.' : 'Removido do Club.', desfazer: { acao: marcar ? 'club_remover' : 'club_marcar', ok: 'Club como antes.' } },
    email: { titulo: 'Enviar o e-mail de boas-vindas Pro', rotulo: 'Enviar e-mail', linha: { rotulo: 'Envio', de: ficha.ultimo_email_pro ? `último em ${dataHora(ficha.ultimo_email_pro)}` : 'sem registro', para: 'novo envio agora' }, nota: `Vai para ${u.email}. É o mesmo e-mail de quem assina pelo checkout, no texto do ${nomePlano(u)}. Não muda a conta.`, acao: '', valor: undefined, ok: '', desfazer: null },
  }
  const c = casos[qual]

  async function fazer() {
    setRodando(true); setErro('')
    if (qual === 'email') {
      const envio = await enviarEmailPro(u.id)
      if (envio.erro) { setErro(envio.erro); setRodando(false); return }
      return feito({ tom: 'ok', texto: `E-mail Pro enviado para ${envio.para || u.email}.` })
    }
    const r = await patchUsuario(u.id, c.acao, c.valor)
    if (r.erro) { setErro(r.erro); setRodando(false); return }
    const d = c.desfazer
    if (qual === 'reativar') return feito({ tom: r.d?.email === 'enviado' ? 'ok' : 'erro', texto: `${c.ok}${sobreAviso(r.d, u.email)}` })
    feito({ tom: 'ok', texto: c.ok, botao: d ? { rotulo: 'Desfazer', fazer: async () => { const v = await patchUsuario(u.id, d.acao, d.valor); feito(v.erro ? { tom: 'erro', texto: v.erro } : { tom: 'ok', texto: d.ok }) } } : undefined })
  }

  return (
    <AdminFolha aberto titulo={c.titulo} subtitulo={u.email} travado={rodando} onFechar={fechar} acoes={<Rodape rodando={rodando} fechar={fechar} onFazer={fazer} rotulo={c.rotulo} />}>
      <Antes linhas={[c.linha]} />
      <p>{c.nota}</p>
      <Erro texto={erro} />
    </AdminFolha>
  )
}

function FolhaExcluir({ ficha, fechar, suspender, sair }: Base & { suspender: () => void; sair: () => void }) {
  const u = ficha.user
  const [bloqueios, setBloqueios] = useState<string[] | null>(null)
  const [falhou, setFalhou] = useState('')
  const [tentativa, setTentativa] = useState(0)
  const [digitado, setDigitado] = useState('')
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState('')
  const [fim, setFim] = useState<'' | 'ok' | 'incompleta'>('')

  // Antes de qualquer pergunta: o que impede a exclusao.
  useEffect(() => {
    let vivo = true
    setBloqueios(null); setFalhou('')
    fetch(`/api/admin/users/${u.id}/exclusao`)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!vivo) return
        if (r.ok && Array.isArray(d.bloqueios)) setBloqueios(d.bloqueios)
        else setFalhou(d.error || 'Não deu para conferir os vínculos da conta.')
      })
      .catch(() => { if (vivo) setFalhou('Erro de rede ao conferir a conta.') })
    return () => { vivo = false }
  }, [u.id, tentativa])

  const bate = digitado.trim().toLowerCase() === u.email.toLowerCase()

  async function excluir() {
    if (!bate) return
    setRodando(true); setErro('')
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmEmail: digitado.trim() }) })
      const d = await res.json().catch(() => ({}))
      if (res.ok) setFim('ok')
      else if (Array.isArray(d.bloqueios)) setBloqueios(d.bloqueios)
      else if (String(d.error || '').startsWith('Exclusão incompleta')) { setErro(d.error); setFim('incompleta') }
      else setErro(d.error || 'Não foi possível excluir.')
    } catch {
      setErro('Erro de rede durante a exclusão. Feche e recarregue a ficha para ver o que aconteceu.')
    } finally {
      setRodando(false)
    }
  }

  const impacto = [plural(ficha.resumo.cartas, 'carta', 'cartas'), plural(ficha.tickets.length, 'conversa de suporte', 'conversas de suporte'), plural(ficha.resumo.anuncios_total, 'anúncio', 'anúncios'), plural(ficha.resumo.pastas, 'pasta', 'pastas')]

  if (fim) {
    return (
      <AdminFolha aberto titulo={fim === 'ok' ? 'Conta excluída' : 'Exclusão incompleta'} subtitulo={u.email} travado onFechar={fechar}
        acoes={<button className="adf-btn pri" onClick={sair}>Voltar para Usuários</button>}>
        {fim === 'ok' ? <p style={{ marginTop: 12 }}>O perfil, a coleção e o login foram apagados.</p> : <Erro texto={erro} />}
      </AdminFolha>
    )
  }

  const podeDigitar = !!bloqueios && !bloqueios.length
  return (
    <AdminFolha aberto travado={rodando} onFechar={fechar} subtitulo={u.email}
      titulo={bloqueios?.length ? 'Esta conta não pode ser excluída agora' : `Excluir ${quem(ficha)} para sempre`}
      acoes={podeDigitar
        ? <Rodape rodando={rodando} fechar={fechar} onFazer={excluir} desligado={!bate} rotulo="Excluir conta" tom="perigo" />
        : <><button className="adf-btn" onClick={fechar}>Fechar</button>{!!bloqueios?.length && !u.is_suspended && <button className="adf-btn pri" onClick={suspender}>Suspender em vez disso</button>}</>}>
      {!bloqueios && !falhou && <p style={{ marginTop: 12 }}>Conferindo os vínculos da conta...</p>}
      {falhou && <><div className="adf-erro" role="alert">{falhou} Nada foi apagado.</div><button className="adf-btn" style={{ marginTop: 10 }} onClick={() => setTentativa(t => t + 1)}>Tentar de novo</button></>}
      {bloqueios && (
        <>
          <ul className="adf-lista"><li>{impacto.join(' · ')}</li></ul>
          {bloqueios.length > 0 ? (
            <>
              <span className="adf-rotulo">Vínculos que impedem a exclusão</span>
              <ul className="adf-lista" style={{ marginTop: 0 }}>{bloqueios.map(b => <li key={b}>{b}</li>)}</ul>
              <p style={{ marginTop: 12 }}>Nada foi apagado. A coleção e as conversas continuam inteiras.</p>
            </>
          ) : (
            <>
              <p style={{ marginTop: 12 }}>Sem vínculos que impeçam. Não há como desfazer.</p>
              <label className="adf-rotulo" htmlFor="uf-email">Para confirmar, digite o e-mail da conta</label>
              <p style={{ margin: '0 0 8px', wordBreak: 'break-all' }}><b>{u.email}</b></p>
              <input id="uf-email" className="adf-campo" value={digitado} onChange={e => setDigitado(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
              <p style={{ marginTop: 8 }}>O botão libera quando o e-mail bater.</p>
            </>
          )}
        </>
      )}
      <Erro texto={erro} />
    </AdminFolha>
  )
}

export function Folhas({ qual, ficha, abrir, fechar, feito, sair }: Base & { qual: QualFolha | null; abrir: (f: QualFolha) => void; sair: () => void }) {
  const base = { ficha, fechar, feito }
  if (!qual) return null
  if (qual === 'acoes') {
    return (
      <AdminFolha aberto titulo="Ações na conta" subtitulo={`${quem(ficha)} · ${nomePlano(ficha.user)}`} onFechar={fechar} acoes={<button className="adf-btn" onClick={fechar}>Fechar</button>}>
        <div className="uf-aside"><ListaAcoes ficha={ficha} abrir={abrir} /></div>
      </AdminFolha>
    )
  }
  if (qual === 'conceder') return <FolhaConceder {...base} />
  if (qual === 'revogar') return <FolhaRevogar {...base} />
  if (qual === 'creditos') return <FolhaCreditos {...base} />
  if (qual === 'trial') return <FolhaTrial {...base} />
  if (qual === 'suspender') return <FolhaSuspender {...base} />
  if (qual === 'excluir') return <FolhaExcluir {...base} suspender={() => abrir('suspender')} sair={sair} />
  return <FolhaSimples key={qual} {...base} qual={qual} />
}
