'use client'

// Calendario da trend no Feed (03/12/2026, pedido da Mika; mockup aprovado pelo Du). Etapas 1 e 2.
// Um cartao no topo de "Recentes" (na coluna lateral, no computador) que muda com a fase:
//   inscricoes: "Quero participar" (o unico laranja do cartao) e os rostos de quem ja entrou;
//   montando: a organizacao esta montando;
//   publicado: "Sua vez" para quem tem vez; "Trend em andamento" para todo mundo, com ou sem conta.
// Etapa 2: no cartao "Sua vez", "Enviar meu post" (link e imagem) e "Nao vou conseguir postar".
// O calendario abre em folha no celular e em painel a direita no computador. O dia de hoje vira cartas.
// A hora e o eixo da lista; a linha da pessoa ganha fundo e a palavra "Você", sem cor de marca.

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { lerLinkColado, motivoLinkRecusado } from '@/lib/pcc/feed'
import { FEED } from '@/lib/pcc/rotas'
import {
  BUCKET_TREND, diaExtenso, diaTitulo, dispararEmailsTrend, erroTrend, horaBrasilia, horaCurta, nomeDaVez, porDia, quandoAtualizou,
  type TrendAtual, type VezPublica,
} from '@/lib/pcc/trend'
import { Folha } from '../_comum/calendario'
import { Ico } from '../amigo-secreto/estilo'
import { inicial } from './comum'

export const urlCapaTrend = (path: string) => supabase.storage.from(BUCKET_TREND).getPublicUrl(path).data.publicUrl

type Modo = 'visitante' | 'conta' | 'membro'
type VezLista = Pick<VezPublica, 'dia' | 'hora' | 'arroba' | 'nome'> & { vaga?: boolean; eu?: boolean; situacao?: VezPublica['situacao']; post?: string | null; imagem?: string | null }

/** A vez que o cartao mostra: a proxima sem post; senao a de hoje em diante; senao uma que passou sem post. */
export function minhaVez(t: TrendAtual): VezPublica | undefined {
  const minhas = t.vezes.filter(v => v.eu)
  return minhas.find(v => v.dia >= t.hoje && v.situacao !== 'postou')
    ?? minhas.find(v => v.dia >= t.hoje)
    ?? [...minhas].reverse().find(v => v.situacao !== 'postou')
}

export function Rosto({ v }: { v: { arroba: string | null; nome: string | null } }) {
  const quem = v.arroba || v.nome
  return <span className={`fd-cal-av${quem ? '' : ' v'}`} aria-hidden="true">{quem ? inicial(quem) : ''}</span>
}

/** A lista por dia. Hoje pode virar cartas (so na leitura); os outros dias sao linhas com a hora como eixo. */
export function ListaCalendario({ vezes, hoje, cartasHoje = false, fundo = false }: { vezes: VezLista[]; hoje: string; cartasHoje?: boolean; fundo?: boolean }) {
  return (
    <>
      {porDia(vezes).map(d => {
        const ehHoje = d.dia === hoje
        return (
          <section key={d.dia} aria-label={diaTitulo(d.dia)}>
            <h3 className={`fd-cal-dia${ehHoje ? ' hoje' : ''}${fundo ? ' pg-bg' : ''}`}>{ehHoje ? 'Hoje · ' : ''}{diaTitulo(d.dia)}</h3>
            {ehHoje && cartasHoje
              ? (
                <div className="fd-cal-hj">
                  {d.vezes.map(v => {
                    const miolo = (
                      <>
                        <span className={`jan${v.imagem ? ' img' : ''}`} style={v.imagem ? { backgroundImage: `url(${urlCapaTrend(v.imagem)})` } : undefined}>
                          <span className="hr">{horaCurta(v.hora)}</span>{!v.imagem && (v.arroba || v.nome) ? inicial(v.arroba || v.nome || '') : ''}
                        </span>
                        <b>{nomeDaVez(v)}</b>
                        <small>{v.post ? 'Ver o post' : v.situacao === 'postou' ? 'Postou' : v.eu ? 'Você' : v.arroba || v.nome ? 'Posta hoje' : 'Sem ninguém ainda'}</small>
                      </>
                    )
                    return v.post
                      ? <a key={v.hora} className={`fd-cal-po${v.eu ? ' eu' : ''}`} href={v.post} target="_blank" rel="noopener noreferrer">{miolo}</a>
                      : <div key={v.hora} className={`fd-cal-po${v.eu ? ' eu' : ''}`}>{miolo}</div>
                  })}
                </div>
              )
              : (
                <ul className="fd-cal-l">
                  {d.vezes.map(v => (
                    <li key={v.hora} className={`fd-cal-vez${v.eu ? ' eu' : ''}${!v.arroba && !v.nome ? ' vaga' : ''}${d.dia < hoje ? ' passada' : ''}`}>
                      <span className="h">{horaCurta(v.hora)}</span>
                      <Rosto v={v} />
                      <span className="n">{nomeDaVez(v)}</span>
                      {v.post
                        ? <a className="fd-cal-ver" href={v.post} target="_blank" rel="noopener noreferrer">Ver o post</a>
                        : v.situacao === 'postou' ? <span className="voce">Postou</span> : v.eu ? <span className="voce">Você</span> : <span />}
                    </li>
                  ))}
                </ul>
              )}
          </section>
        )
      })}
    </>
  )
}

function Pilha({ rostos, total }: { rostos: string[]; total: number }) {
  if (total === 0) return <div className="fd-cal-pilha">Ninguém na lista ainda.</div>
  return (
    <div className="fd-cal-pilha">
      <span className="p">{rostos.slice(0, 5).map(a => <span key={a} className="fd-cal-av" aria-hidden="true">{inicial(a)}</span>)}</span>
      {total === 1 ? '1 pessoa quer participar' : `${total} pessoas querem participar`}
    </div>
  )
}

function Capa({ t, rotulo }: { t: TrendAtual; rotulo: string }) {
  if (!t.capa) return null
  return <div className="fd-cal-capa" style={{ backgroundImage: `url(${urlCapaTrend(t.capa)})` }}><span>{rotulo}</span></div>
}

function CartaoTrend({ t, modo, ocupado, onParticipar, onEntrar, onVer, onEnviar, onAusencia, onDesfazer }: {
  t: TrendAtual; modo: Modo; ocupado: boolean
  onParticipar: (quero: boolean) => void; onEntrar: () => void; onVer: () => void
  onEnviar: () => void; onAusencia: () => void; onDesfazer: () => void
}) {
  // Horario e compromisso: "Enviar meu post" so aparece a partir da hora da vez (o banco tambem recusa antes).
  const [relogio, setRelogio] = useState('')
  useEffect(() => {
    const tic = () => setRelogio(horaBrasilia())
    tic()
    const i = setInterval(tic, 30000)
    return () => clearInterval(i)
  }, [])
  if (t.fase !== 'publicado') {
    const aberta = t.fase === 'inscricoes'
    const prazo = t.inscricoes_ate ?? t.inicio
    return (
      <section className="fd-cal-card" aria-label={`Trend ${t.titulo}`}>
        <Capa t={t} rotulo="Nova trend" />
        {!t.capa && <span className="fd-cal-ey">Nova trend</span>}
        <span className="fd-cal-nome">{t.titulo}</span>
        {t.minha === 'inscrito'
          ? (
            <>
              <span className="fd-cal-in"><Ico n="check" s={16} />Você está na lista</span>
              <p className="fd-cal-viz">
                {aberta ? `A organização monta o calendário depois de ${diaExtenso(prazo)}.` : 'A organização está montando o calendário.'} Você recebe um aviso com o seu dia e horário.
              </p>
              <Pilha rostos={t.rostos} total={t.inscritos} />
              <button type="button" className="as-btn lnk" disabled={ocupado} onClick={() => onParticipar(false)}>Sair da lista</button>
            </>
          )
          : aberta
            ? (
              <>
                <p className="fd-cal-viz">Começa em {diaExtenso(t.inicio)}.{t.inscricoes_ate ? ` Inscrições até ${diaExtenso(t.inscricoes_ate)}.` : ''}</p>
                <Pilha rostos={t.rostos} total={t.inscritos} />
                {modo === 'membro'
                  ? <button type="button" className="as-btn pri cta" disabled={ocupado} onClick={() => onParticipar(true)}>Quero participar</button>
                  : <button type="button" className="as-btn pri cta" onClick={onEntrar}>Entrar no Club para participar</button>}
              </>
            )
            : (
              <>
                <p className="fd-cal-viz">As inscrições fecharam. A organização está montando o calendário, que começa em {diaExtenso(t.inicio)}.</p>
                {t.minha === 'espera'
                  ? (
                    <>
                      <span className="fd-cal-in"><Ico n="check" s={16} />Você está na lista de espera</span>
                      <button type="button" className="as-btn lnk" disabled={ocupado} onClick={() => onParticipar(false)}>Sair da lista de espera</button>
                    </>
                  )
                  : modo === 'membro' && <button type="button" className="as-btn" disabled={ocupado} onClick={() => onParticipar(true)}>Quero entrar na lista de espera</button>}
              </>
            )}
      </section>
    )
  }

  const minha = minhaVez(t)
  if (minha) {
    const k = t.vezes.indexOf(minha)
    const antes = t.vezes.slice(0, k).reverse().find(v => v.arroba || v.nome)
    const depois = t.vezes.slice(k + 1).find(v => v.arroba || v.nome)
    const mesmoDia = (v: VezPublica) => (v.dia === minha.dia ? '' : `${diaExtenso(v.dia).split(',')[0]}, `)
    return (
      <section className="fd-cal-card" aria-label="Sua vez na trend">
        <Capa t={t} rotulo={`Trend: ${t.titulo}`} />
        <span className="fd-cal-ey porvir">{minha.dia < t.hoje ? 'Sua vez passou' : 'Sua vez'}</span>
        <div className="fd-cal-quando"><span className="h">{horaCurta(minha.hora)}</span><span className="d">{minha.dia === t.hoje ? 'hoje, ' : ''}{diaExtenso(minha.dia)}</span></div>
        {(antes || depois) && (
          <p className="fd-cal-viz">
            {antes && <>Antes de você: <b>{nomeDaVez(antes)}</b>, {mesmoDia(antes)}às {horaCurta(antes.hora)}.{depois ? <br /> : null}</>}
            {depois && <>Depois de você: <b>{nomeDaVez(depois)}</b>, {mesmoDia(depois)}às {horaCurta(depois.hora)}.</>}
          </p>
        )}
        <span className="fd-cal-nota">{t.capa ? '' : `Trend: ${t.titulo} · `}Horários de Brasília</span>
        {minha.situacao === 'postou'
          ? (
            <>
              <span className="fd-cal-in"><Ico n="check" s={16} />Post enviado</span>
              {minha.post && <a className="as-btn" href={minha.post} target="_blank" rel="noopener noreferrer">Ver o meu post</a>}
              <button type="button" className="as-btn lnk" onClick={onEnviar}>Trocar o link ou a imagem</button>
            </>
          )
          : minha.situacao === 'ausente'
            ? (
              <>
                <p className="fd-cal-viz"><b>Você avisou que não consegue postar.</b> A organização decide o que fazer com a vez e você recebe um aviso.</p>
                <button type="button" className="as-btn" disabled={ocupado} onClick={onDesfazer}>Desfazer o aviso</button>
              </>
            )
            : (
              <>
                {minha.dia < t.hoje || (minha.dia === t.hoje && minha.hora.slice(0, 5) <= relogio)
                  ? <button type="button" className="as-btn pri cta" onClick={onEnviar}>Enviar meu post</button>
                  : <p className="fd-cal-viz">{minha.dia === t.hoje ? `Às ${horaCurta(minha.hora)} você posta e envia o link por aqui.` : 'Na hora da sua vez, você posta e envia o link por aqui.'}</p>}
                {minha.dia >= t.hoje && <button type="button" className="as-btn lnk" onClick={onAusencia}>Não vou conseguir postar</button>}
              </>
            )}
        <button type="button" className="as-btn" onClick={onVer}>Ver o calendário da trend</button>
      </section>
    )
  }

  const deHoje = t.vezes.filter(v => v.dia === t.hoje)
  const proximoDia = t.vezes.find(v => v.dia > t.hoje)?.dia
  const mostra = deHoje.length ? deHoje : t.vezes.filter(v => v.dia === proximoDia)
  return (
    <section className="fd-cal-card" aria-label={`Trend ${t.titulo}`}>
      <Capa t={t} rotulo="Trend em andamento" />
      {!t.capa && <span className="fd-cal-ey">Trend em andamento</span>}
      <span className="fd-cal-nome">{t.titulo}</span>
      {mostra.length > 0 && (
        <>
          <p className="fd-cal-viz">{deHoje.length ? `Hoje, ${diaExtenso(t.hoje)}:` : `Começa em ${diaExtenso(mostra[0].dia)}:`}</p>
          <div className="fd-cal-hoje">
            {mostra.map((v, i) => <span key={v.hora}>{i > 0 && <span className="sep">· </span>}<b>{horaCurta(v.hora)}</b> {nomeDaVez(v)}</span>)}
          </div>
        </>
      )}
      <button type="button" className="as-btn" onClick={onVer}>Ver o calendário da trend</button>
      {t.minha === 'espera'
        ? (
          <>
            <span className="fd-cal-in"><Ico n="check" s={16} />Você está na lista de espera</span>
            <p className="fd-cal-viz">Se abrir uma vez, a organização chama você e chega um aviso.</p>
            <button type="button" className="as-btn lnk" disabled={ocupado} onClick={() => onParticipar(false)}>Sair da lista de espera</button>
          </>
        )
        : modo === 'membro' && <button type="button" className="as-btn lnk" disabled={ocupado} onClick={() => onParticipar(true)}>Quero entrar na lista de espera</button>}
    </section>
  )
}

function FolhaCalendario({ t, onFechar }: { t: TrendAtual; onFechar: () => void }) {
  return (
    <Folha titulo="Calendário da trend" onFechar={onFechar} classe="fd-cal-folha">
      <p className="fd-cal-meta">
        {t.titulo} · Horários de Brasília
        {t.atualizado_em && <><br />Atualizado em {quandoAtualizou(t.atualizado_em)}</>}
      </p>
      <ListaCalendario vezes={t.vezes} hoje={t.hoje} cartasHoje />
      <p className="as-note" style={{ marginTop: 16 }}>Se algo mudar, vale o que está nesta página.</p>
    </Folha>
  )
}

function FolhaEnviar({ vez, onFechar, onFeito }: { vez: VezPublica; onFechar: () => void; onFeito: (t: TrendAtual) => void }) {
  const [url, setUrl] = useState(vez.post ?? '')
  const [imagem, setImagem] = useState<string | null>(vez.imagem)
  const [subindo, setSubindo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [confirma, setConfirma] = useState(false)
  const [erro, setErro] = useState('')
  const ref = useRef<HTMLInputElement | null>(null)

  async function subir(f: File | undefined) {
    if (!f) return
    setErro('')
    const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : f.type === 'image/jpeg' ? 'jpg' : null
    if (!ext) { setErro('Envie uma imagem JPG, PNG ou WebP.'); return }
    if (f.size > 3 * 1024 * 1024) { setErro('A imagem passa de 3 MB. Envie uma menor.'); return }
    const { data: s } = await supabase.auth.getSession()
    const uid = s.session?.user.id
    if (!uid) { setErro('Entre na sua conta para continuar.'); return }
    setSubindo(true)
    const caminho = `${uid}/trend-${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from(BUCKET_TREND).upload(caminho, f, { contentType: f.type, cacheControl: '31536000' })
    setSubindo(false)
    if (error) { setErro('Não deu para enviar a imagem agora.'); return }
    setImagem(caminho)
  }

  async function enviar() {
    const lido = lerLinkColado(url)
    if (!lido) { setErro(motivoLinkRecusado(url)); return }
    setOcupado(true); setErro('')
    const { data, error } = await supabase.rpc('club_trend_enviar_post', {
      p_vez: vez.id, p: { url: url.trim(), formato: lido.formato, imagem, confirmo_arroba: confirma },
    })
    setOcupado(false)
    if (error) {
      if (error.message.includes('arroba_diferente')) { setConfirma(true); setErro('O @ do vídeo é diferente do seu @ no Club. Se o vídeo é seu, toque em "Confirmar e enviar".'); return }
      setErro(erroTrend(error.message)); return
    }
    onFeito((data as { trend: TrendAtual }).trend)
  }

  return (
    <Folha titulo="Enviar meu post" onFechar={onFechar}>
      <p className="fd-cal-meta">Sua vez: {diaExtenso(vez.dia)}, às {horaCurta(vez.hora)}. O post aparece no calendário e no Feed do Club.</p>
      <div className="fd-cal-campo">
        <label className="fd-cal-rot" htmlFor="fd-cal-link">Link do post</label>
        <input id="fd-cal-link" className="as-in" inputMode="url" autoComplete="off" placeholder="https://www.instagram.com/reel/..."
          value={url} onChange={e => { setUrl(e.target.value); setErro(''); setConfirma(false) }} />
      </div>
      <div className="fd-cal-campo">
        <span className="fd-cal-rot">Imagem do post (opcional)</span>
        <div className="fd-cal-up">
          {imagem ? <i className="pe" style={{ backgroundImage: `url(${urlCapaTrend(imagem)})` }} /> : <i className="pe" />}
          <span><b>{imagem ? 'Imagem enviada' : 'Sem imagem'}</b>A capa do vídeo ou um print. Aparece na carta do dia.</span>
        </div>
        <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { subir(e.target.files?.[0]); e.target.value = '' }} />
        <div className="fd-cal-linha">
          <button type="button" className="as-btn" disabled={subindo} onClick={() => ref.current?.click()}>{subindo ? 'Enviando...' : imagem ? 'Trocar a imagem' : 'Enviar uma imagem'}</button>
          {imagem && <button type="button" className="as-btn lnk" onClick={() => setImagem(null)}>Tirar a imagem</button>}
        </div>
      </div>
      {erro && <p className="as-hint err" role="alert">{erro}</p>}
      <button type="button" className="as-btn pri cta" style={{ marginTop: 12 }} disabled={ocupado || subindo || !url.trim()} onClick={enviar}>
        {ocupado ? 'Enviando...' : confirma ? 'Confirmar e enviar' : 'Enviar meu post'}
      </button>
    </Folha>
  )
}

function FolhaAusencia({ vez, onFechar, onFeito }: { vez: VezPublica; onFechar: () => void; onFeito: (t: TrendAtual) => void }) {
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  async function avisar() {
    setOcupado(true); setErro('')
    const { data, error } = await supabase.rpc('club_trend_ausencia', { p_vez: vez.id, p_ausente: true, p_motivo: motivo.trim() || null })
    setOcupado(false)
    if (error) { setErro(erroTrend(error.message)); return }
    supabase.auth.getSession().then(({ data: s }) => dispararEmailsTrend(s.session?.access_token))
    onFeito(data as TrendAtual)
  }
  return (
    <Folha titulo="Não vou conseguir postar" onFechar={onFechar}>
      <p className="fd-cal-meta">Sua vez: {diaExtenso(vez.dia)}, às {horaCurta(vez.hora)}.</p>
      <p className="fd-cal-viz">A organização recebe o aviso e decide o que fazer com a vez: chamar alguém da lista de espera ou deixar aberta. Enquanto ela não decidir, você pode desfazer.</p>
      <div className="fd-cal-campo">
        <label className="fd-cal-rot" htmlFor="fd-cal-motivo">Motivo (opcional)</label>
        <input id="fd-cal-motivo" className="as-in" maxLength={200} autoComplete="off" value={motivo} onChange={e => setMotivo(e.target.value)} />
        <p className="as-hint">Só a organização lê.</p>
      </div>
      {erro && <p className="as-hint err" role="alert">{erro}</p>}
      <button type="button" className="as-btn pri" style={{ marginTop: 12 }} disabled={ocupado} onClick={avisar}>{ocupado ? 'Avisando...' : 'Avisar a organização'}</button>
      <button type="button" className="as-btn lnk" onClick={onFechar}>Cancelar</button>
    </Folha>
  )
}

/** A trend do momento no Feed: o cartao (o mesmo no topo do celular e na lateral do computador) e a folha do calendario. */
export function useTrend({ logado, modo, entrar, avisar }: {
  logado: boolean | undefined; modo: Modo; entrar: () => void; avisar: (texto: string, erro?: boolean) => void
}) {
  const [t, setT] = useState<TrendAtual | null>(null)
  const [folha, setFolha] = useState<null | 'cal' | 'enviar' | 'ausencia'>(null)
  const [ocupado, setOcupado] = useState(false)
  const querAbrir = useRef(false)

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('club_trend_atual')
    // Falha de leitura nao apaga o cartao que ja esta na tela.
    if (!error) setT((data as TrendAtual | null) ?? null)
  }, [])

  // Le de novo quando a sessao muda: "minha" e "eu" dependem de quem esta olhando.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (logado !== undefined) carregar() }, [logado, carregar])

  // O aviso do sino traz ?trend=1: abre o calendario assim que a trend chegar.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('trend') !== '1') return
    querAbrir.current = true
    q.delete('trend')
    window.history.replaceState(null, '', FEED + (q.toString() ? `?${q}` : ''))
  }, [])
  useEffect(() => {
    if (!querAbrir.current || !t) return
    querAbrir.current = false
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t.fase === 'publicado') setFolha('cal')
  }, [t])

  async function participar(quero: boolean) {
    if (!t || ocupado) return
    setOcupado(true)
    const { data, error } = await supabase.rpc('club_trend_participar', { p_trend: t.id, p_quero: quero })
    setOcupado(false)
    if (error) { avisar(erroTrend(error.message), true); carregar(); return }
    const novo = data as TrendAtual | null
    setT(novo)
    avisar(!quero ? 'Você saiu da lista.' : novo?.minha === 'espera' ? 'Você está na lista de espera.' : 'Você está na lista.')
  }

  const minha = t ? minhaVez(t) : undefined

  async function desfazer() {
    if (!minha?.id || ocupado) return
    setOcupado(true)
    const { data, error } = await supabase.rpc('club_trend_ausencia', { p_vez: minha.id, p_ausente: false, p_motivo: null })
    setOcupado(false)
    if (error) { avisar(erroTrend(error.message), true); carregar(); return }
    setT(data as TrendAtual)
    avisar('Aviso desfeito. A vez continua sua.')
  }

  const fechar = () => setFolha(null)
  const cartao = t
    ? <CartaoTrend t={t} modo={modo} ocupado={ocupado} onParticipar={participar} onEntrar={entrar} onVer={() => setFolha('cal')}
        onEnviar={() => setFolha('enviar')} onAusencia={() => setFolha('ausencia')} onDesfazer={desfazer} />
    : null
  const folhas = !t || !folha ? null
    : folha === 'cal' ? <FolhaCalendario t={t} onFechar={fechar} />
      : !minha?.id ? null
        : folha === 'enviar'
          ? <FolhaEnviar vez={minha} onFechar={fechar} onFeito={novo => { setT(novo); fechar(); avisar('Post enviado. Ele já aparece no calendário.') }} />
          : <FolhaAusencia vez={minha} onFechar={fechar} onFeito={novo => { setT(novo); fechar(); avisar('A organização foi avisada.') }} />
  return { cartao, folhas, recarregar: carregar }
}

export const TREND_CSS = `
.fd-cal-card{background:var(--bx-surface);border:1px solid var(--bx-border-2);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:6px}
.fd-cal-ey{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--bx-text-2)}
.fd-cal-ey.porvir{color:var(--ac-1)}
.fd-cal-quando{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.fd-cal-quando .h{font-size:24px;font-weight:800;line-height:30px;font-variant-numeric:tabular-nums}
.fd-cal-quando .d{font-size:15px;font-weight:700}
.fd-cal-viz{font-size:13.5px;line-height:19px;color:var(--bx-text-2);margin:0}
.fd-cal-viz b{color:var(--bx-text);font-weight:700}
.fd-cal-nome{font-size:16px;font-weight:800}
.fd-cal-hoje{display:flex;flex-wrap:wrap;gap:2px 8px;font-size:14px;line-height:22px}
.fd-cal-hoje b{font-weight:800;font-variant-numeric:tabular-nums}
.fd-cal-hoje .sep{color:var(--bx-text-2)}
.fd-cal-nota{font-size:12.5px;color:var(--bx-text-2)}
.fd-cal-card > .as-btn{margin-top:6px}
.fd-cal-card > .as-btn.lnk{margin-top:0}
.fd-cal-capa{height:104px;border-radius:10px;position:relative;overflow:hidden;display:flex;align-items:flex-end;padding:10px;background-color:var(--bx-surface-3);background-size:cover;background-position:center;margin-bottom:4px}
.fd-cal-capa span{font-size:11.5px;font-weight:700;color:var(--bx-text);background:rgba(8,10,15,.7);border-radius:999px;padding:3px 9px}
.fd-cal-pilha{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--bx-text-2);min-height:28px}
.fd-cal-pilha .p{display:flex}
.fd-cal-pilha .fd-cal-av{width:28px;height:28px;font-size:11px;margin-left:-8px;background:var(--bx-bg-elev)}
.fd-cal-pilha .fd-cal-av:first-child{margin-left:0}
.fd-cal-in{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:700}
.fd-cal-in svg{color:var(--bx-green);flex:none}
.fd-cal-av{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:800;color:var(--bx-text);background:var(--bx-surface-3);border:1px solid var(--bx-border-2);flex:none}
.fd-cal-av.v{background:transparent;border-style:dashed}
.fd-cal-meta{font-size:12.5px;line-height:18px;color:var(--bx-text-2);margin:0}
.fd-cal-dia{position:sticky;top:-8px;z-index:1;margin:8px 0 0;height:32px;display:flex;align-items:center;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--bx-text-2);background:var(--bx-bg-elev);border-bottom:1px solid var(--bx-border)}
.fd-cal-dia.hoje{color:var(--bx-text)}
.fd-cal-dia.pg-bg{background:var(--bx-surface);position:static}
ul.fd-cal-l{list-style:none;margin:0;padding:0}
.fd-cal-vez{display:grid;grid-template-columns:44px 36px minmax(0,1fr) auto;column-gap:12px;align-items:center;min-height:56px;border-bottom:1px solid var(--bx-border);padding-right:4px}
.fd-cal-vez .h{text-align:right;font-size:15px;font-weight:800;font-variant-numeric:tabular-nums}
.fd-cal-vez .n{font-size:14.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fd-cal-vez.eu{background:var(--bx-surface-2)}
.fd-cal-vez .voce{font-size:12px;font-weight:800;padding-right:8px}
.fd-cal-vez.vaga .n{font-weight:500;color:var(--bx-text-2)}
.fd-cal-vez.passada .h{font-weight:700;color:var(--bx-text-2)}
.fd-cal-vez.passada .n{font-weight:500;color:var(--bx-text-2)}
.fd-cal-hj{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px}
.fd-cal-po{border:1px solid var(--bx-border-2);border-radius:10px;padding:4px;background:linear-gradient(160deg,var(--bx-bg-elev),var(--bx-bg));display:flex;flex-direction:column;min-width:0}
.fd-cal-po.eu{border-color:var(--bx-text)}
.fd-cal-po .jan{position:relative;aspect-ratio:3/4;border-radius:7px;display:grid;place-items:center;font-size:38px;font-weight:800;color:rgba(255,255,255,.4);background:radial-gradient(120% 90% at 20% 10%,rgba(var(--ac-1-rgb),.28),transparent 60%),radial-gradient(120% 90% at 90% 100%,rgba(239,68,68,.22),transparent 60%),var(--bx-surface-2);overflow:hidden}
.fd-cal-po .hr{position:absolute;top:5px;left:5px;height:22px;padding:0 8px;border-radius:999px;background:rgba(8,10,15,.78);border:1px solid var(--bx-border-2);font-size:12px;font-weight:800;color:var(--bx-text);display:inline-flex;align-items:center;font-variant-numeric:tabular-nums}
.fd-cal-po b{font-size:12.5px;font-weight:700;padding:6px 3px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fd-cal-po small{font-size:11.5px;color:var(--bx-text-2);padding:0 3px 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fd-cal-po .jan.img{background-size:cover;background-position:center}
a.fd-cal-po{color:inherit;text-decoration:none;transition:border-color .15s ease,transform .15s ease}
a.fd-cal-po:hover{border-color:var(--bx-text-2);transform:translateY(-2px)}
a.fd-cal-po small{color:var(--bx-text);font-weight:700}
.fd-cal-ver{display:inline-flex;align-items:center;min-height:44px;padding:0 8px;font-size:12.5px;font-weight:800;color:var(--bx-text);text-decoration:underline;text-underline-offset:3px;white-space:nowrap}
.fd-cal-up i.pe{width:54px;height:72px}
.fd-cal-folha .as-handle{display:none}
.fd-cal-folha{gap:6px}
@media (min-width:1024px){
  .as-sheet-bg:has(.fd-cal-folha){justify-content:flex-end;align-items:stretch}
  .as-sheet.fd-cal-folha{max-width:440px;height:100dvh;max-height:100dvh;border-radius:0;border-width:0 0 0 1px;padding:12px 24px 24px}
  .fd-cal-folha .fd-cal-vez{min-height:44px}
  .fd-cal-folha .fd-cal-av{width:32px;height:32px;font-size:12px}
  .fd-cal-dia{top:-12px}
  .fd-aside .fd-cal-quando .h{font-size:20px;line-height:26px}
  .fd-aside .fd-cal-capa{height:88px}
}
`
