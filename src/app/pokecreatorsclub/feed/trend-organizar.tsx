'use client'

// Calendario da trend, lado da organizacao (papel 'feed'), etapas 1 e 2 (03/12/2026).
// Etapa 2: quem avisou que nao consegue postar aparece no resumo; a organizacao chama alguem da lista
// de espera, deixa a vez vaga ou mantem.
// Etapa 3: historico de participacao por pessoa, somando todas as trends de calendario.
// Um bloco dentro de "Organizar": abrir as inscricoes, ver quem quer participar, montar e publicar.
// Montar e mexer na ORDEM da fila: os horarios do dia se repetem, um dia depois do outro, a partir
// do comeco. Tocar em uma linha abre as acoes no lugar (sem folha sobre folha).
// No celular e um passo de cada vez (montar, depois a previa); no computador, formulario e previa lado a lado.
// A tela gera o texto para o grupo: o convite das inscricoes e o calendario publicado.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import {
  BUCKET_TREND, HORARIOS_PADRAO, diaExtenso, diaTitulo, dispararEmailsTrend, erroTrend, gerarVezes, horaCurta, nomeDaVez, porDia, quandoAtualizou,
  textoCalendario, textoConvite, type HistoricoTrend, type Ocupante, type TrendOrg,
} from '@/lib/pcc/trend'
import { Ico } from '../amigo-secreto/estilo'
import { ListaCalendario, Rosto, urlCapaTrend } from './trend'

type Trend = NonNullable<TrendOrg['trend']>

function CampoCapa({ capa, onMudou }: { capa: string | null; onMudou: (c: string | null) => void }) {
  const ref = useRef<HTMLInputElement | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  async function subir(f: File | undefined) {
    if (!f) return
    setErro('')
    const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : f.type === 'image/jpeg' ? 'jpg' : null
    if (!ext) { setErro('Envie uma imagem JPG, PNG ou WebP.'); return }
    if (f.size > 3 * 1024 * 1024) { setErro('A imagem passa de 3 MB. Envie uma menor.'); return }
    setOcupado(true)
    const caminho = `trendcal/${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from(BUCKET_TREND).upload(caminho, f, { contentType: f.type, cacheControl: '31536000' })
    setOcupado(false)
    if (error) { setErro('Não deu para enviar a imagem agora.'); return }
    onMudou(caminho)
  }
  return (
    <div className="fd-cal-campo">
      <span className="fd-cal-rot">Capa da trend (opcional)</span>
      <div className="fd-cal-up">
        {capa ? <i style={{ backgroundImage: `url(${urlCapaTrend(capa)})` }} /> : <i />}
        <span><b>{capa ? 'Capa enviada' : 'Sem capa'}</b>Aparece no cartão do Feed e nas inscrições.</span>
      </div>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { subir(e.target.files?.[0]); e.target.value = '' }} />
      <div className="fd-cal-linha">
        <button type="button" className="as-btn" disabled={ocupado} onClick={() => ref.current?.click()}>{ocupado ? 'Enviando...' : capa ? 'Trocar a imagem' : 'Enviar uma imagem'}</button>
        {capa && <button type="button" className="as-btn lnk" onClick={() => onMudou(null)}>Tirar a capa</button>}
      </div>
      {erro && <p className="as-hint err" role="alert">{erro}</p>}
    </div>
  )
}

function Copiar({ texto, rotulo, pri = false }: { texto: string; rotulo: string; pri?: boolean }) {
  const [estado, setEstado] = useState<'' | 'ok' | 'erro'>('')
  async function copiar() {
    try { await navigator.clipboard.writeText(texto); setEstado('ok') } catch { setEstado('erro') }
    setTimeout(() => setEstado(''), 2500)
  }
  return (
    <button type="button" className={`as-btn${pri ? ' pri' : ''}`} onClick={copiar}>
      <Ico n="copy" s={16} />{estado === 'ok' ? 'Copiado' : estado === 'erro' ? 'Não deu para copiar' : rotulo}
    </button>
  )
}

// ── Abrir as inscricoes ─────────────────────────────────────────────────────

function AbrirTrend({ hoje, onAbriu }: { hoje: string; onAbriu: (d: TrendOrg) => void }) {
  const [titulo, setTitulo] = useState('')
  const [inicio, setInicio] = useState('')
  const [ate, setAte] = useState('')
  const [capa, setCapa] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  async function abrir() {
    setOcupado(true); setErro('')
    const { data, error } = await supabase.rpc('club_trend_abrir', { p: { titulo: titulo.trim(), inicio, inscricoes_ate: ate || null, capa } })
    setOcupado(false)
    if (error) { setErro(erroTrend(error.message)); return }
    onAbriu(data as TrendOrg)
  }
  return (
    <section className="as-card" aria-label="Calendário da trend">
      <div className="as-k">Calendário da trend</div>
      <p className="as-hint" style={{ margin: 0 }}>Abra as inscrições de uma trend. Quem quer participar toca em um botão no Feed, e você monta o calendário com a lista pronta.</p>
      <div className="fd-cal-campo">
        <label className="fd-cal-rot" htmlFor="fd-cal-titulo">Nome da trend</label>
        <input id="fd-cal-titulo" className="as-in" maxLength={60} value={titulo} onChange={e => setTitulo(e.target.value)} placeholder="Ex.: Cartas de Treinadores" />
      </div>
      <CampoCapa capa={capa} onMudou={setCapa} />
      <div className="fd-cal-campo">
        <label className="fd-cal-rot" htmlFor="fd-cal-inicio">Começa em</label>
        <input id="fd-cal-inicio" className="as-in" type="date" min={hoje} value={inicio} onChange={e => setInicio(e.target.value)} />
      </div>
      <div className="fd-cal-campo">
        <label className="fd-cal-rot" htmlFor="fd-cal-ate">Inscrições até (opcional)</label>
        <input id="fd-cal-ate" className="as-in" type="date" min={hoje} max={inicio || undefined} value={ate} onChange={e => setAte(e.target.value)} />
        <p className="as-hint">Sem data, as inscrições ficam abertas até o dia em que a trend começa.</p>
      </div>
      {erro && <div className="fd-falha vermelho" role="alert"><Ico n="alert" s={16} />{erro}</div>}
      <button type="button" className="as-btn pri" disabled={ocupado || titulo.trim().length < 3 || !inicio} onClick={abrir}>{ocupado ? 'Abrindo...' : 'Abrir inscrições'}</button>
    </section>
  )
}

// ── Montar e publicar ───────────────────────────────────────────────────────

const chave = (o: Ocupante, i: number) => (o.t === 'membro' ? o.user_id : `${o.t}-${i}`)

function EditorTrend({ trend, hoje, onSalvou, onFechar }: { trend: Trend; hoje: string; onSalvou: (d: TrendOrg, publicou: boolean) => void; onFechar: () => void }) {
  const publicado = trend.cal_status === 'publicado'
  const [titulo, setTitulo] = useState(trend.titulo)
  const [capa, setCapa] = useState<string | null>(trend.capa)
  const [inicio, setInicio] = useState(trend.vezes[0]?.dia ?? trend.inicio)
  const [horarios, setHorarios] = useState<string[]>(trend.horarios.length ? trend.horarios : HORARIOS_PADRAO)
  const [fila, setFila] = useState<Ocupante[]>(() => (trend.vezes.length
    ? trend.vezes.map((v): Ocupante => (v.user_id ? { t: 'membro', user_id: v.user_id, arroba: v.arroba ?? '?' } : { t: 'vaga' }))
    : trend.inscritos.map((p): Ocupante => ({ t: 'membro', user_id: p.user_id, arroba: p.arroba }))))
  const [aberta, setAberta] = useState<number | null>(null)
  const [passo, setPasso] = useState<'montar' | 'previa'>('montar')
  const [novoHorario, setNovoHorario] = useState('')
  const [ocupado, setOcupado] = useState<'' | 'rascunho' | 'publicar'>('')
  const [erro, setErro] = useState('')
  const [publicou, setPublicou] = useState(false)

  const vezes = useMemo(() => gerarVezes(fila, inicio, horarios), [fila, inicio, horarios])
  const naFila = useMemo(() => new Set(fila.flatMap(o => (o.t === 'membro' ? [o.user_id] : []))), [fila])
  const semVez = useMemo(() => [...trend.inscritos, ...trend.espera].filter(p => !naFila.has(p.user_id)), [trend, naFila])
  const texto = textoCalendario(titulo.trim() || trend.titulo, vezes)

  const mexer = (f: (a: Ocupante[]) => Ocupante[]) => { setFila(a => f([...a])); setAberta(null); setPublicou(false) }
  const mover = (i: number, d: -1 | 1) => mexer(a => { const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a })
  const sortear = () => mexer(a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a })
  function porHorario() {
    if (!/^\d{2}:\d{2}$/.test(novoHorario) || horarios.includes(novoHorario)) return
    setHorarios(h => [...h, novoHorario].sort()); setNovoHorario(''); setPublicou(false)
  }

  async function salvar(publicar: boolean) {
    setOcupado(publicar ? 'publicar' : 'rascunho'); setErro('')
    const { data, error } = await supabase.rpc('club_trend_salvar', {
      p_trend: trend.id,
      p: {
        titulo: titulo.trim(), capa, inicio, inscricoes_ate: trend.inscricoes_ate, horarios,
        vezes: vezes.map(v => ({ dia: v.dia, hora: v.hora, user_id: v.user_id })),
      },
      p_publicar: publicar,
    })
    setOcupado('')
    if (error) { setErro(erroTrend(error.message)); return }
    setPublicou(publicar)
    if (publicar) supabase.auth.getSession().then(({ data: s }) => dispararEmailsTrend(s.session?.access_token))
    onSalvou(data as TrendOrg, publicar)
  }

  // Cada vez leva o seu indice na fila, para as acoes da linha.
  const dias = porDia(vezes.map((v, i) => ({ ...v, i })))
  return (
    <section className="as-card" aria-label="Montar calendário">
      <div className="fd-cal-topo">
        <div className="as-k">{publicado ? 'Editar calendário' : 'Montar calendário'}</div>
        <button type="button" className="as-btn sm lnk" onClick={onFechar}>Fechar</button>
      </div>
      <div className="fd-cal-ed" data-passo={passo}>
        <div className="fd-cal-ed-form">
          <div className="fd-cal-campo">
            <label className="fd-cal-rot" htmlFor="fd-cal-ed-titulo">Nome da trend</label>
            <input id="fd-cal-ed-titulo" className="as-in" maxLength={60} value={titulo} onChange={e => { setTitulo(e.target.value); setPublicou(false) }} />
          </div>
          <CampoCapa capa={capa} onMudou={c => { setCapa(c); setPublicou(false) }} />
          <div className="fd-cal-campo">
            <label className="fd-cal-rot" htmlFor="fd-cal-ed-inicio">Começa em</label>
            <input id="fd-cal-ed-inicio" className="as-in" type="date" value={inicio} onChange={e => { setInicio(e.target.value); setPublicou(false) }} />
          </div>
          <div className="fd-cal-campo">
            <span className="fd-cal-rot">Horários do dia (Brasília)</span>
            <div className="fd-cal-chips">
              {horarios.map(h => (
                <span key={h} className="fd-cal-chip">{horaCurta(h)}
                  <button type="button" className="rm" aria-label={`Tirar o horário das ${horaCurta(h)}`} disabled={horarios.length === 1}
                    onClick={() => { setHorarios(x => x.filter(y => y !== h)); setPublicou(false) }}><Ico n="x" s={16} /></button>
                </span>
              ))}
            </div>
            <div className="fd-cal-linha">
              <input className="as-in" type="time" value={novoHorario} onChange={e => setNovoHorario(e.target.value)} aria-label="Novo horário" />
              <button type="button" className="as-btn" disabled={!novoHorario || horarios.includes(novoHorario) || horarios.length >= 12} onClick={porHorario}>Adicionar horário</button>
            </div>
          </div>

          <h3 className="fd-cal-sub">Ordem de quem posta</h3>
          {fila.length === 0 && <p className="as-hint" style={{ margin: '8px 0 0' }}>Ninguém no calendário ainda. Adicione quem quer participar aqui embaixo.</p>}
          {dias.map(d => (
            <section key={d.dia} aria-label={diaTitulo(d.dia)}>
              <h4 className="fd-cal-dia pg-bg">{diaTitulo(d.dia)}</h4>
              <ul className="fd-cal-l">
                {d.vezes.map(v => {
                  const i = v.i
                  const on = aberta === i
                  return (
                    <li key={chave(v.ocupante, i)}>
                      <button type="button" className={`fd-cal-vez${on ? ' aberta' : ''}${v.ocupante.t === 'vaga' ? ' vaga' : ''}`} aria-expanded={on} onClick={() => setAberta(on ? null : i)}>
                        <span className="h">{horaCurta(v.hora)}</span>
                        <Rosto v={v} />
                        <span className="n">{nomeDaVez(v)}</span>
                        <Ico n="chev" s={20} className="seta" />
                      </button>
                      {on && (
                        <div className="fd-cal-acoes">
                          <button type="button" className="fd-ck" disabled={i === 0} onClick={() => mover(i, -1)}><span className="tx">Subir uma vez</span></button>
                          <button type="button" className="fd-ck" disabled={i === fila.length - 1} onClick={() => mover(i, 1)}><span className="tx">Descer uma vez</span></button>
                          {v.ocupante.t !== 'vaga' && <button type="button" className="fd-ck" onClick={() => mexer(a => { a[i] = { t: 'vaga' }; return a })}><span className="tx">Deixar a vez vaga</span></button>}
                          <button type="button" className="fd-ck" onClick={() => mexer(a => a.filter((_, j) => j !== i))}><span className="tx">Tirar do calendário</span></button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          <div className="fd-cal-linha" style={{ marginTop: 12 }}>
            <button type="button" className="as-btn" disabled={fila.length < 2} onClick={sortear}>Sortear a ordem</button>
            <button type="button" className="as-btn" onClick={() => mexer(a => [...a, { t: 'vaga' }])}>Adicionar vez vaga</button>
          </div>
          <p className="as-hint">Só entra no calendário quem está no Club. Quem pediu por fora entra no Club e toca em &quot;Quero participar&quot;.</p>

          {semVez.length > 0 && (
            <>
              <h3 className="fd-cal-sub">Querem participar e estão sem vez</h3>
              <ul className="fd-cal-l">
                {semVez.map(p => (
                  <li key={p.user_id}>
                    <button type="button" className="fd-cal-vez" onClick={() => mexer(a => [...a, { t: 'membro', user_id: p.user_id, arroba: p.arroba }])}>
                      <span className="h"><Ico n="plus" s={18} /></span>
                      <Rosto v={{ arroba: p.arroba, nome: null }} />
                      <span className="n">@{p.arroba}</span>
                      <span className="voce">Colocar</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="as-hint">Quem ficar sem vez ao publicar vai para a lista de espera.</p>
            </>
          )}
          <button type="button" className="as-btn pri fd-cal-so-cel" style={{ marginTop: 16 }} disabled={vezes.length === 0} onClick={() => { setPasso('previa'); window.scrollTo({ top: 0 }) }}>Ver a prévia</button>
        </div>

        <div className="fd-cal-ed-prev">
          <span className="fd-cal-rot" style={{ marginTop: 16 }}>Prévia: como todo mundo vai ver</span>
          <div className="fd-cal-previa">
            <p className="fd-cal-meta">{titulo.trim() || trend.titulo} · Horários de Brasília</p>
            {vezes.length === 0 ? <p className="as-hint">O calendário aparece aqui quando houver alguém na ordem.</p> : <ListaCalendario vezes={vezes} hoje={hoje} fundo />}
          </div>
          {erro && <div className="fd-falha vermelho" role="alert"><Ico n="alert" s={16} />{erro}</div>}
          {publicou && <div className="as-note" role="status"><strong>Calendário publicado.</strong> Quem tem vez nova ou trocada recebeu o aviso no sino. Copie a lista para o grupo.</div>}
          <button type="button" className="as-btn pri cta" disabled={!!ocupado || vezes.length === 0 || titulo.trim().length < 3 || !inicio} onClick={() => salvar(true)}>
            {ocupado === 'publicar' ? 'Publicando...' : publicado ? 'Publicar alterações' : 'Publicar'}
          </button>
          {!publicado && <button type="button" className="as-btn" disabled={!!ocupado || titulo.trim().length < 3 || !inicio} onClick={() => salvar(false)}>{ocupado === 'rascunho' ? 'Salvando...' : 'Salvar rascunho'}</button>}
          <button type="button" className="as-btn fd-cal-so-cel" onClick={() => setPasso('montar')}>Voltar e editar</button>
          {vezes.length > 0 && (
            <>
              <span className="fd-cal-rot" style={{ marginTop: 16 }}>Texto para o grupo</span>
              <div className="fd-wa"><div className="fd-bub">{texto}</div></div>
              <Copiar texto={texto} rotulo="Copiar para o WhatsApp" pri={publicou} />
            </>
          )}
        </div>
      </div>
    </section>
  )
}

// ── Resumo ──────────────────────────────────────────────────────────────────

function ResumoTrend({ trend, hoje, onMontar, onEncerrou, onResolveu }: {
  trend: Trend; hoje: string; onMontar: () => void; onEncerrou: (d: TrendOrg) => void; onResolveu: (d: TrendOrg) => void
}) {
  const [confirmar, setConfirmar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const ausentes = trend.vezes.filter(v => v.situacao === 'ausente' && v.id)
  const postaram = trend.vezes.filter(v => v.situacao === 'postou').length
  async function resolver(vez: string, acao: 'chamar' | 'vaga' | 'manter', user: string | null) {
    setOcupado(true); setErro('')
    const { data, error } = await supabase.rpc('club_trend_resolver_ausencia', { p_vez: vez, p_acao: acao, p_user: user })
    setOcupado(false)
    if (error) { setErro(erroTrend(error.message)); return }
    supabase.auth.getSession().then(({ data: s }) => dispararEmailsTrend(s.session?.access_token))
    onResolveu(data as TrendOrg)
  }
  const publicado = trend.cal_status === 'publicado'
  const prazo = trend.inscricoes_ate ?? trend.inicio
  async function encerrar() {
    setOcupado(true); setErro('')
    const { data, error } = await supabase.rpc('club_trend_encerrar', { p_trend: trend.id })
    setOcupado(false)
    if (error) { setErro(erroTrend(error.message)); return }
    onEncerrou(data as TrendOrg)
  }
  return (
    <section className="as-card" aria-label="Calendário da trend">
      <div className="as-k">Calendário da trend</div>
      <span className="fd-cal-nome">{trend.titulo}</span>
      <p className="fd-cal-viz">
        {publicado
          ? `Publicado${trend.atualizado_em ? `. Atualizado em ${quandoAtualizou(trend.atualizado_em)}` : ''}. ${trend.vezes.length} ${trend.vezes.length === 1 ? 'vez' : 'vezes'} no calendário${postaram ? `, ${postaram} com post enviado` : ''}.`
          : hoje <= prazo
            ? `Inscrições abertas até ${diaExtenso(prazo)}. Começa em ${diaExtenso(trend.inicio)}.`
            : `Inscrições fechadas. Começa em ${diaExtenso(trend.inicio)}.${trend.vezes.length ? ' Há um rascunho salvo.' : ''}`}
      </p>
      {publicado && ausentes.length > 0 && (
        <>
          <h3 className="fd-cal-sub">{ausentes.length === 1 ? '1 pessoa avisou que não consegue postar' : `${ausentes.length} pessoas avisaram que não conseguem postar`}</h3>
          {ausentes.map(v => (
            <div key={v.id} className="fd-cal-aus">
              <b>{nomeDaVez(v)}</b>
              <span>{diaTitulo(v.dia)}, às {horaCurta(v.hora)}{v.motivo ? ` · Motivo: ${v.motivo}` : ''}</span>
              <div className="fd-cal-linha">
                {trend.espera.map(p => (
                  <button key={p.user_id} type="button" className="as-btn" disabled={ocupado} onClick={() => resolver(v.id!, 'chamar', p.user_id)}>Chamar @{p.arroba}</button>
                ))}
                <button type="button" className="as-btn" disabled={ocupado} onClick={() => resolver(v.id!, 'vaga', null)}>Deixar a vez vaga</button>
                <button type="button" className="as-btn lnk" disabled={ocupado} onClick={() => resolver(v.id!, 'manter', null)}>Manter a pessoa</button>
              </div>
              <small>{trend.espera.length ? 'Quem for chamado recebe um aviso com o dia e o horário. ' : 'Não há ninguém na lista de espera. '}Manter: a pessoa vai postar e o aviso some.</small>
            </div>
          ))}
        </>
      )}
      {!publicado && (
        <>
          <h3 className="fd-cal-sub">{trend.inscritos.length === 0 ? 'Ninguém na lista ainda' : trend.inscritos.length === 1 ? '1 pessoa quer participar' : `${trend.inscritos.length} pessoas querem participar`}</h3>
          <ul className="fd-cal-l">
            {trend.inscritos.map((p, i) => (
              <li key={p.user_id} className="fd-cal-vez"><span className="h">{i + 1}</span><Rosto v={{ arroba: p.arroba, nome: null }} /><span className="n">@{p.arroba}</span><span /></li>
            ))}
          </ul>
        </>
      )}
      {trend.espera.length > 0 && (
        <>
          <h3 className="fd-cal-sub">Lista de espera</h3>
          <ul className="fd-cal-l">
            {trend.espera.map((p, i) => (
              <li key={p.user_id} className="fd-cal-vez"><span className="h">{i + 1}</span><Rosto v={{ arroba: p.arroba, nome: null }} /><span className="n">@{p.arroba}</span><span /></li>
            ))}
          </ul>
        </>
      )}
      {erro && <div className="fd-falha vermelho" role="alert"><Ico n="alert" s={16} />{erro}</div>}
      <button type="button" className="as-btn pri" style={{ marginTop: 8 }} onClick={onMontar}>{publicado ? 'Editar calendário' : trend.vezes.length ? 'Continuar o rascunho' : 'Montar calendário'}</button>
      {publicado
        ? <Copiar texto={textoCalendario(trend.titulo, trend.vezes)} rotulo="Copiar calendário para o grupo" />
        : <Copiar texto={textoConvite(trend.titulo, trend.inicio, trend.inscricoes_ate)} rotulo="Copiar convite para o grupo" />}
      {confirmar
        ? (
          <div className="as-note">
            <strong>Encerrar a trend?</strong> Ela some do Feed para todo mundo. Nada é apagado, mas não dá para reabrir.
            <div className="fd-cal-linha" style={{ marginTop: 8 }}>
              <button type="button" className="as-btn" disabled={ocupado} onClick={encerrar}>{ocupado ? 'Encerrando...' : 'Encerrar'}</button>
              <button type="button" className="as-btn lnk" onClick={() => setConfirmar(false)}>Cancelar</button>
            </div>
          </div>
        )
        : <button type="button" className="as-btn lnk" onClick={() => setConfirmar(true)}>Encerrar a trend</button>}
    </section>
  )
}

// ── Historico de participacao ───────────────────────────────────────────────

function Historico({ versao }: { versao: number }) {
  const [h, setH] = useState<HistoricoTrend | null>(null)
  const [aberto, setAberto] = useState(false)
  const [volta, setVolta] = useState(0)
  const [ocupada, setOcupada] = useState('')
  const [erro, setErro] = useState('')
  useEffect(() => {
    let vivo = true
    supabase.rpc('club_trend_historico').then(({ data, error }) => { if (vivo && !error) setH(data as HistoricoTrend) })
    return () => { vivo = false }
  }, [versao, volta])
  // Tira da casa do Club (ou devolve) uma trend encerrada. So muda o carrossel de Trends da casa.
  async function casa(id: string, mostrar: boolean) {
    setOcupada(id); setErro('')
    const { error } = await supabase.rpc('club_trend_na_casa', { p_trend: id, p_mostrar: mostrar })
    setOcupada('')
    if (error) { setErro(erroTrend(error.message)); return }
    setVolta(v => v + 1)
  }
  if (!h || h.trends.length === 0) return null
  const n = (q: number, um: string, mais: string) => `${q} ${q === 1 ? um : mais}`
  return (
    <section className="as-card" aria-label="Histórico das trends">
      <div className="as-k">Histórico das trends</div>
      <p className="fd-cal-viz">{n(h.trends.length, 'trend com calendário', 'trends com calendário')}, {n(h.pessoas.length, 'pessoa', 'pessoas')}. Só a organização vê.</p>
      {aberto && (
        <>
          <h3 className="fd-cal-sub">Por pessoa</h3>
          <ul className="fd-cal-l">
            {h.pessoas.map(p => (
              <li key={p.arroba} className="fd-cal-hist">
                <Rosto v={{ arroba: p.arroba, nome: null }} />
                <span className="q">
                  <b>@{p.arroba}</b>
                  <small>
                    {n(p.trends, 'trend', 'trends')} · postou {p.postou}
                    {(p.atrasou ?? 0) > 0 ? ` · ${p.atrasou} com atraso` : ''}
                    {p.avisou > 0 ? ` · avisou que não conseguia ${p.avisou}` : ''}
                    {p.nao_postou > 0 ? ` · deixou passar ${p.nao_postou}` : ''}
                    {p.a_postar > 0 ? ` · ${p.a_postar} por vir` : ''}
                  </small>
                </span>
              </li>
            ))}
          </ul>
          <h3 className="fd-cal-sub">Por trend</h3>
          <ul className="fd-cal-l">
            {h.trends.map(t => (
              <li key={t.id} className="fd-cal-hist">
                <span className="q">
                  <b>{t.titulo}</b>
                  <small>Começou em {diaExtenso(t.inicio)} · {t.postaram} de {n(t.vezes, 'vez', 'vezes')} com post{t.cal_status === 'encerrado' ? ' · encerrada' : ''}{t.cal_status === 'encerrado' && t.na_casa === false ? ' · fora da casa do Club' : ''}</small>
                </span>
                {t.cal_status === 'encerrado' && t.postaram > 0 && t.na_casa !== undefined && (
                  <button type="button" className="as-btn lnk sm fd-cal-casa" disabled={ocupada === t.id} onClick={() => casa(t.id, !t.na_casa)}>
                    {ocupada === t.id ? 'Salvando...' : t.na_casa ? 'Tirar da casa' : 'Voltar para a casa'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {erro && <div className="as-erro" role="alert">{erro}</div>}
        </>
      )}
      <button type="button" className="as-btn" style={{ marginTop: 8 }} aria-expanded={aberto} onClick={() => setAberto(a => !a)}>{aberto ? 'Fechar o histórico' : 'Ver o histórico'}</button>
    </section>
  )
}

export default function OrganizarTrend({ onMudou }: { onMudou: () => void }) {
  const [dados, setDados] = useState<TrendOrg | null>(null)
  const [falhou, setFalhou] = useState('')
  const [editando, setEditando] = useState(false)
  const [versao, setVersao] = useState(0)
  const mudou = (d: TrendOrg) => { setDados(d); setVersao(v => v + 1); onMudou() }

  const carregar = useCallback(async () => {
    setFalhou('')
    const { data, error } = await supabase.rpc('club_trend_org')
    if (error) { setFalhou(erroTrend(error.message)); return }
    setDados(data as TrendOrg)
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { carregar() }, [carregar])

  if (falhou) return <div className="fd-falha vermelho" role="alert"><Ico n="alert" s={16} />{falhou}<button type="button" className="as-btn sm" onClick={carregar}>Tentar de novo</button></div>
  if (!dados) return null
  if (!dados.trend) return <><AbrirTrend hoje={dados.hoje} onAbriu={mudou} /><Historico versao={versao} /></>
  if (editando) {
    return <EditorTrend trend={dados.trend} hoje={dados.hoje} onFechar={() => setEditando(false)}
      onSalvou={mudou} />
  }
  return (
    <>
      <ResumoTrend trend={dados.trend} hoje={dados.hoje} onMontar={() => setEditando(true)} onEncerrou={mudou} onResolveu={mudou} />
      <Historico versao={versao} />
    </>
  )
}

export const TREND_ORG_CSS = `
.fd-cal-topo{display:flex;align-items:center;justify-content:space-between;gap:8px}
.fd-cal-rot{display:block;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--bx-text-2);margin:0 0 6px}
.fd-cal-campo{margin-top:12px}
.fd-cal-linha{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}
.fd-cal-linha .as-in{flex:1 1 140px;min-width:0;width:auto}
.fd-cal-linha > .as-btn{width:auto;flex:1 1 auto}
.fd-cal-linha > .as-btn.lnk{flex:none}
.fd-cal-sub{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--bx-text-2);margin:16px 0 0;min-height:32px;display:flex;align-items:center;border-bottom:1px solid var(--bx-border)}
.fd-cal-aus{display:flex;flex-direction:column;gap:2px;padding:12px 0;border-bottom:1px solid var(--bx-border)}
.fd-cal-aus b{font-size:14.5px}
.fd-cal-aus span,.fd-cal-aus small{font-size:13px;line-height:19px;color:var(--bx-text-2)}
.fd-cal-aus small{margin-top:6px}
.fd-cal-aus .as-btn.lnk{white-space:nowrap}
.fd-cal-hist{display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 0;border-bottom:1px solid var(--bx-border)}
.fd-cal-hist .q{display:flex;flex-direction:column;min-width:0;flex:1 1 auto}
.fd-cal-hist .fd-cal-casa{flex:none;width:auto;min-height:44px;white-space:nowrap}
.fd-cal-hist b{font-size:14.5px}
.fd-cal-hist small{font-size:13px;line-height:19px;color:var(--bx-text-2)}
.fd-cal-up{border:1px dashed var(--bx-border-2);border-radius:10px;min-height:76px;display:flex;align-items:center;gap:12px;padding:10px 12px;font-size:13px;color:var(--bx-text-2)}
.fd-cal-up i{width:96px;height:54px;border-radius:7px;flex:none;background-color:var(--bx-surface-3);background-size:cover;background-position:center}
.fd-cal-up b{display:block;color:var(--bx-text);font-size:14px}
.fd-cal-chips{display:flex;flex-wrap:wrap;gap:8px}
.fd-cal-chip{display:inline-flex;align-items:center;min-height:44px;border:1px solid var(--bx-border-2);border-radius:999px;background:var(--bx-surface-2);font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;padding-left:16px}
.fd-cal-chip .rm{width:44px;height:44px;display:grid;place-items:center;color:var(--bx-text-2);background:none;border:0;cursor:pointer;border-radius:999px}
.fd-cal-chip .rm:disabled{opacity:.35;cursor:default}
button.fd-cal-vez{width:100%;border-width:0 0 1px;border-style:solid;border-color:var(--bx-border);background:none;font:inherit;color:inherit;text-align:left;cursor:pointer;transition:background .15s ease}
button.fd-cal-vez:hover,button.fd-cal-vez.aberta{background:var(--bx-surface-2)}
button.fd-cal-vez:focus-visible{outline:2px solid var(--bx-text);outline-offset:-2px}
button.fd-cal-vez .h{display:grid;justify-items:end}
.fd-cal-vez .seta{color:var(--bx-text-3);transition:transform .15s ease}
.fd-cal-vez.aberta .seta{transform:rotate(90deg)}
.fd-cal-acoes{padding-left:56px;border-bottom:1px solid var(--bx-border)}
.fd-cal-acoes .fd-ck:disabled{opacity:.4;cursor:default}
.fd-cal-ed{display:flex;flex-direction:column}
.fd-cal-ed-form,.fd-cal-ed-prev{display:flex;flex-direction:column;min-width:0}
.fd-cal-ed-prev{gap:8px}
.fd-cal-ed[data-passo=montar] .fd-cal-ed-prev{display:none}
.fd-cal-ed[data-passo=previa] .fd-cal-ed-form{display:none}
.fd-cal-previa{border:1px solid var(--bx-border);border-radius:12px;padding:12px;background:var(--bx-surface)}
@media (min-width:1024px){
  .fd-cal-ed{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start}
  .fd-cal-ed[data-passo] .fd-cal-ed-form,.fd-cal-ed[data-passo] .fd-cal-ed-prev{display:flex}
  .fd-cal-ed-prev{position:sticky;top:72px}
  .fd-cal-ed .as-btn.fd-cal-so-cel{display:none}
  .fd-cal-ed .fd-cal-vez{min-height:44px}
  .fd-cal-chip{min-height:36px}
  .fd-cal-chip .rm{width:36px;height:36px}
}
`
