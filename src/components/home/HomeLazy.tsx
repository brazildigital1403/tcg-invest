'use client'

/**
 * src/components/home/HomeLazy.tsx
 *
 * Blocos da Home que so buscam dado quando chegam perto da tela (useNaTela): a abertura da Home fica em ~5
 * leituras pequenas e o resto entra conforme a pessoa rola. Falha ou vazio ESCONDE o bloco; nunca afirma "nao
 * ha X" por causa de uma leitura que falhou. Camada VIVA aprovada em 29/11/2026 (mockup "Inicio Viva").
 */

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import dynamic from 'next/dynamic'
import { supabase } from '@/lib/supabaseClient'
import { listarMetas, carregarMeta, type Meta } from '@/lib/metas'
import { tituloMeta } from '@/lib/metasTexto'
import { useMetasVisivel } from '@/components/metas/useMetasVisivel'
import { hojeBrasilia } from '@/lib/pcc/datas'
import { isoDia, type ListaAgenda } from '@/lib/pcc/agenda'
import { ehNovo, ultimaVisita, type ListaAvisos } from '@/lib/pcc/avisos'
import { CLUB, AGENDA, AVISOS, FEED, agendaEvento } from '@/lib/pcc/rotas'
import { TORNEIO, RESULTADO_TORNEIO, estadoTorneio } from '@/lib/pcc/torneio'
import type { CadastroClub } from '@/lib/pcc/membro'
import CardItem from '@/components/ui/CardItem'
import {
  diaMes, pctTexto, percentual, metaMaisProxima, escolherMovers, limparNomeCarta, proximoEvento, eventosNoPeriodo, ATIVOS,
  type Mover, type PontoSerie, type Variacao,
} from '@/lib/home'
import Leque, { type CartaLeque } from './Leque'
import { useNaTela, useVistoBloco, useCliqueHome, Bola, GraficoSerie } from './HomeBlocos'
import {
  IconTrendingUp, IconTarget, IconChevronRight, IconChevronDown, IconArticle,
} from '@/components/ui/Icons'

const HistoricoLegado = dynamic(() => import('./HistoricoLegado'), {
  ssr: false,
  loading: () => <div className="hm-sk" style={{ height: 120 }} />,
})

// ─── Em movimento no Mercado Brasileiro ─────────────────────────────────────

function EmMovimentoConteudo({ itens }: { itens: Mover[] }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('em_movimento')
  const car = useRef<HTMLDivElement | null>(null)
  const [ativo, setAtivo] = useState(0)
  const aoRolar = () => {
    const el = car.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    setAtivo(Math.round((el.scrollLeft / (el.scrollWidth - el.clientWidth)) * (itens.length - 1)))
  }
  return (
    <section className="hm-mov" ref={ref}>
      <Bola />
      <div className="hm-sh">
        <div>
          <span className="hm-kk"><IconTrendingUp size={14} /> Maiores altas e quedas</span>
          <h2>Em movimento no Mercado Brasileiro</h2>
        </div>
        <span className="hm-pillp hm-pillp-n">7 dias</span>
      </div>
      <div className="hm-mcar" ref={car} onScroll={aoRolar}>
        {itens.map((m, i) => (
          <div
            className={`hm-mci hm-holo ${i === 0 ? 'hm-mci-top' : ''}`}
            key={m.card_id}
            onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`) }}
          >
            {i === 0 && m.direction === 'up' && <span className="hm-tab">Em alta</span>}
            <Link href={`/carta/${m.slug || m.card_id}`} onClick={() => clique('em_movimento', 'carta')}>
              <CardItem
                mode="readonly"
                hidePriceTable
                ocultarIdioma
                card={{
                  id: m.card_id,
                  name: limparNomeCarta(m.name),
                  set_name: m.set_name || undefined,
                  image_small: m.image_small || undefined,
                  price: { preco_min: m.preco_atual },
                } as any}
                footerSlot={<span className={`hm-dl ${m.direction === 'down' ? 'hm-dl-dn' : ''}`}>{pctTexto(Number(m.pct), 0)}</span>}
              />
            </Link>
          </div>
        ))}
      </div>
      <div className="hm-segp" aria-hidden="true">{itens.map((_, i) => <i key={i} className={i === ativo ? 'hm-on' : ''} />)}</div>
      <p className="hm-src">Menor preço no Mercado Brasileiro, variação em 7 dias</p>
    </section>
  )
}

/** `inicial`: cartas que a pagina ja leu (usuario novo usa as mesmas no leque); evita ler a RPC duas vezes. */
export function EmMovimento({ inicial }: { inicial?: Mover[] | null }) {
  const [ref, visto] = useNaTela<HTMLDivElement>()
  const [itens, setItens] = useState<Mover[] | null>(inicial ? escolherMovers(inicial) : null)
  useEffect(() => {
    if (!visto || inicial) return
    let ativo = true
    supabase.rpc('get_price_movers', { p_limit: 8 }).then(({ data, error }) => {
      if (!ativo) return
      setItens(error ? [] : escolherMovers((data as Mover[]) || []))
    })
    return () => { ativo = false }
  }, [visto, inicial])
  return (
    <div ref={ref} className="hm-lz hm-o6">
      {visto && itens === null && <div className="hm-sk" style={{ height: 320 }} />}
      {itens && itens.length > 0 && <EmMovimentoConteudo itens={itens} />}
    </div>
  )
}

// ─── Meta mais proxima ──────────────────────────────────────────────────────

type MetaTela = { meta: Meta; titulo: string }

function MetaConteudo({ m }: { m: MetaTela }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLAnchorElement>('meta')
  const total = Number(m.meta.total) || 0
  const tenho = Number(m.meta.tenho) || 0
  const pct = percentual(tenho, total)
  const falta = Math.max(0, total - tenho)
  const pctValor = Number(m.meta.valor_total) > 0 ? percentual(Number(m.meta.valor_tenho) || 0, Number(m.meta.valor_total)) : null
  const leque: CartaLeque[] = (m.meta.capa || []).slice(0, 5).map(c => ({ src: c.image, nome: c.nome, estado: c.tem ? 'tem' : 'falta' }))
  return (
    <Link href={`/metas/${m.meta.id}`} className="hm-pal hm-a2" ref={ref} onClick={() => clique('meta', 'meta')}>
      <div className="hm-mtop">
        <span className="hm-kk"><IconTarget size={14} /> Meta mais próxima</span>
        <span className="hm-lnk2">Ver metas <IconChevronRight size={14} /></span>
      </div>
      {leque.length > 0 && <div className="hm-mlq"><Leque receita="meta" cartas={leque} rotulo="Cartas da meta" /></div>}
      <div className="hm-mrow">
        <div className="hm-mt">
          <b>{m.titulo}</b>
          <span>
            {falta === 0 ? 'Meta completa. ' : <>Faltam <em>{falta} {falta === 1 ? 'carta' : 'cartas'}</em>. </>}
            {pctValor !== null ? `Você tem ${pct}% das cartas e ${pctValor}% do valor. ` : `Você tem ${pct}% das cartas. `}
            {m.meta.calculado_em ? `Calculada em ${diaMes(m.meta.calculado_em)}.` : ''}
          </span>
        </div>
        <span className="hm-ring2">
          <svg viewBox="0 0 60 60" aria-hidden="true">
            <defs>
              <linearGradient id="hm-rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--ac-1)" /><stop offset="1" stopColor="var(--ac-2)" /></linearGradient>
            </defs>
            <circle className="hm-bgc" cx="30" cy="30" r="24" />
            <circle className="hm-fg" cx="30" cy="30" r="24" stroke="url(#hm-rg)" strokeDasharray={`${(pct / 100) * 150.8} 150.8`} />
          </svg>
          <b>{pct}%</b>
        </span>
      </div>
      <span className="hm-b hm-b-soft2 hm-blk">Ver o que falta</span>
    </Link>
  )
}

export function MetaProxima({ cartas }: { cartas: number }) {
  const visivel = useMetasVisivel()
  const clique = useCliqueHome()
  const [ref, visto] = useNaTela<HTMLDivElement>()
  const [estado, setEstado] = useState<MetaTela | 'vazio' | null>(null)

  useEffect(() => {
    if (!visto || !visivel) return
    let ativo = true
    ;(async () => {
      try {
        const m = metaMaisProxima(await listarMetas())
        if (!m) { if (ativo) setEstado('vazio'); return }
        let nomeSet: string | null = null
        if (m.tipo === 'set') {
          const { data } = await supabase.from('pokemon_sets').select('name, name_pt').eq('id', m.alvo).maybeSingle()
          nomeSet = (data as any)?.name_pt || (data as any)?.name || null
        }
        const titulo = tituloMeta(m.tipo, m.alvo, nomeSet)
        if (!ativo) return
        setEstado({ meta: m, titulo })
        // O retrato da meta e gravado so quando ela e aberta: ticar nao atualiza. Recalcula so a que
        // esta em destaque, depois do primeiro desenho, e troca os numeros se a RPC responder.
        const r = await carregarMeta(m.id).catch(() => null)
        if (ativo && r?.meta) setEstado({ meta: { ...m, ...r.meta }, titulo })
      } catch {
        // Sem a meta, o bloco some: falha de leitura nao vira "voce nao tem meta".
      }
    })()
    return () => { ativo = false }
  }, [visto, visivel])

  if (!visivel) return null
  return (
    <div ref={ref} className="hm-lz hm-o7">
      {estado && estado !== 'vazio' && <MetaConteudo m={estado} />}
      {estado === 'vazio' && cartas > 0 && (
        <Link href="/metas" className="hm-pal hm-a2" onClick={() => clique('meta', 'criar')}>
          <div className="hm-mtop">
            <span className="hm-kk"><IconTarget size={14} /> Defina uma meta</span>
            <span className="hm-lnk2">Ver metas <IconChevronRight size={14} /></span>
          </div>
          <div className="hm-mlq"><Leque receita="meta" cartas={[1, 2, 3, 4, 5].map(() => ({ verso: 'bola' as const }))} rotulo="Cartas da meta" /></div>
          <p className="hm-sub">Escolha um Pokémon ou um set e acompanhe o que falta para completar.</p>
        </Link>
      )}
    </div>
  )
}

// ─── Poke Creators Club ─────────────────────────────────────────────────────

type ClubEstado = {
  membro: boolean
  proximo: { titulo: string; quando: string; href: string } | null
  eventosMes: number
  avisosNovos: number
  postNovo: boolean
}

function ClubConteudo({ c }: { c: ClubEstado }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('club')
  const torneio = estadoTorneio(Date.now(), RESULTADO_TORNEIO !== null)
  const pilulaTorneio = torneio.tipo === 'antes' ? `Faltam ${torneio.dias} dias` : torneio.tipo === 'amanha' ? 'Amanhã' : torneio.tipo === 'hoje' ? 'Hoje' : torneio.tipo === 'agora' ? 'Ao vivo' : null
  const leque: CartaLeque[] = [
    { src: ATIVOS.cartaAmigoSecreto, nome: 'Amigo Secreto' },
    { verso: 'club' },
    { src: ATIVOS.cartaAniversariantes, nome: 'Aniversariantes' },
  ]
  return (
    <section className="hm-pal hm-clubp hm-o9" ref={ref}>
      <Bola />
      <div className="hm-chead">
        <Link href={CLUB} onClick={() => clique('club', 'logo')} aria-label="Poke Creators Club">
          <Image className="hm-cllogo" src={ATIVOS.logoClub} alt="Poke Creators Club" width={438} height={218} sizes="150px" />
        </Link>
        <Leque receita="club" cartas={leque} rotulo="Cartas do Club" />
      </div>
      <div className="hm-ctxt">
        <h3>O que rola no Club</h3>
        <p>{c.membro ? 'Próximo encontro e novidades do grupo.' : 'Agenda, feed, álbum e avisos da comunidade de criadores.'}</p>
      </div>
      {pilulaTorneio ? (
        <Link href={CLUB} className="hm-ev" onClick={() => clique('club', 'torneio')}>
          <Image className="hm-esc" src={ATIVOS.torneio} alt="" width={44} height={44} />
          <span className="hm-et"><b>Torneio Online de TCG</b><span>{diaMes(TORNEIO.dia)}, {TORNEIO.inicio.slice(11, 13)}h (Brasília)</span></span>
          <span className="hm-pillp hm-pillp-f">{pilulaTorneio}</span>
        </Link>
      ) : c.proximo ? (
        <Link href={c.proximo.href} className="hm-ev" onClick={() => clique('club', 'evento')}>
          <Image className="hm-esc" src={ATIVOS.selos.agenda} alt="" width={44} height={44} />
          <span className="hm-et"><b>{c.proximo.titulo}</b><span>{c.proximo.quando}</span></span>
        </Link>
      ) : null}
      {c.membro ? (
        <div className="hm-selos">
          <Link href={AGENDA} className="hm-selo" onClick={() => clique('club', 'agenda')}>
            <Image src={ATIVOS.selos.agenda} alt="" width={84} height={84} />
            <span>{c.eventosMes > 0 ? <><b>{c.eventosMes}</b> {c.eventosMes === 1 ? 'evento' : 'eventos'} no mês</> : 'Agenda'}</span>
          </Link>
          <Link href={AVISOS} className="hm-selo" onClick={() => clique('club', 'avisos')}>
            {c.avisosNovos > 0 && <i className="hm-nb">{c.avisosNovos > 9 ? '9+' : c.avisosNovos}</i>}
            <Image src={ATIVOS.selos.avisos} alt="" width={84} height={84} />
            <span>{c.avisosNovos > 0 ? <><b>{c.avisosNovos}</b> {c.avisosNovos === 1 ? 'aviso novo' : 'avisos novos'}</> : 'Avisos'}</span>
          </Link>
          <Link href={FEED} className="hm-selo" onClick={() => clique('club', 'feed')}>
            <Image src={ATIVOS.selos.feed} alt="" width={84} height={84} />
            <span>{c.postNovo ? <b>Post novo</b> : 'Feed'}</span>
          </Link>
        </div>
      ) : (
        <Link href={CLUB} className="hm-b hm-b-soft2 hm-blk" onClick={() => clique('club', 'convite')}>Conhecer o Club</Link>
      )}
    </section>
  )
}

export function ClubCard() {
  const [ref, visto] = useNaTela<HTMLDivElement>()
  const [estado, setEstado] = useState<ClubEstado | null>(null)
  useEffect(() => {
    if (!visto) return
    let ativo = true
    ;(async () => {
      const hoje = hojeBrasilia()
      const de = isoDia(hoje)
      const ate = new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia + 60)).toISOString().slice(0, 10)
      const [cad, ag] = await Promise.all([
        supabase.rpc('club_meu_cadastro'),
        supabase.rpc('club_agenda_lista', { p_de: de, p_ate: ate }),
      ])
      if (!ativo) return
      // Sem resposta do cadastro, o cartao some: nao e tarefa de ninguem acusar falha aqui.
      if (cad.error || !cad.data) return
      const membro = !!(cad.data as CadastroClub).membro
      const eventos = ag.error ? [] : ((ag.data as ListaAgenda | null)?.eventos || [])
      const e = proximoEvento(eventos, de)
      let avisosNovos = 0
      let postNovo = false
      if (membro) {
        const [av, fd] = await Promise.all([
          supabase.rpc('club_avisos_lista'),
          supabase.rpc('club_feed_lista', { p_aba: 'para_ver', p_limite: 1 }),
        ])
        const ultima = ultimaVisita()
        avisosNovos = av.error ? 0 : (((av.data as ListaAvisos | null)?.avisos) || []).filter(a => ehNovo(a, ultima)).length
        postNovo = fd.error ? false : ((((fd.data as { itens?: unknown[] } | null)?.itens) || []).length > 0)
      }
      if (!ativo) return
      setEstado({
        membro,
        proximo: e && membro ? { titulo: e.titulo, quando: diaMes(e.inicio_data), href: agendaEvento(e.slug) } : null,
        eventosMes: eventosNoPeriodo(eventos, de, 30),
        avisosNovos,
        postNovo,
      })
    })()
    return () => { ativo = false }
  }, [visto])
  return <div ref={ref} className="hm-lz hm-o9">{estado && <ClubConteudo c={estado} />}</div>
}

// ─── Ultimo post do blog ────────────────────────────────────────────────────

type Post = { slug: string; title: string; cover_image_url: string | null; reading_minutes: number | null; published_at: string }
const QUARENTA_E_CINCO_DIAS = 45 * 86_400_000

function BlogConteudo({ p }: { p: Post }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('blog')
  const [semCapa, setSemCapa] = useState(!p.cover_image_url)
  return (
    <section className="hm-sec" ref={ref}>
      <div className="hm-sh">
        <span className="hm-kk"><IconArticle size={14} /> Último post do blog</span>
        <Link href="/blog" className="hm-lnk2" onClick={() => clique('blog', '/blog')}>Ver o blog <IconChevronRight size={14} /></Link>
      </div>
      <Link href={`/blog/${p.slug}`} className="hm-blog" onClick={() => clique('blog', p.slug)}>
        <div className={`hm-bi ${semCapa ? 'hm-bi-vazia' : ''}`}>
          {semCapa
            ? <Bola />
            : <Image src={p.cover_image_url as string} alt="" fill sizes="(max-width: 768px) 100vw, 640px" onError={() => setSemCapa(true)} />}
        </div>
        <div className="hm-bb">
          {p.reading_minutes ? <div className="hm-bmeta"><span className="hm-chipg">{p.reading_minutes} min de leitura</span></div> : null}
          <h3>{p.title}</h3>
          <p>{diaMes(p.published_at)}/{new Date(p.published_at).getFullYear()}</p>
        </div>
      </Link>
    </section>
  )
}

export function BlogCard() {
  const [ref, visto] = useNaTela<HTMLDivElement>()
  const [post, setPost] = useState<Post | null>(null)
  useEffect(() => {
    if (!visto) return
    let ativo = true
    supabase
      .from('blog_posts')
      .select('slug, title, cover_image_url, reading_minutes, published_at')
      .eq('status', 'published')
      .lte('published_at', new Date().toISOString())
      .order('published_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!ativo || error || !data) return
        const p = data as Post
        // Post velho demais deixa de ser "o ultimo": o cartao some em vez de parecer abandono.
        if (Date.now() - new Date(p.published_at).getTime() > QUARENTA_E_CINCO_DIAS) return
        setPost(p)
      })
    return () => { ativo = false }
  }, [visto])
  return <div ref={ref} className="hm-lz hm-o11">{post && <BlogConteudo p={post} />}</div>
}

// ─── Historico da colecao (carrega so ao abrir) ─────────────────────────────

function MiniSpark({ serie }: { serie: PontoSerie[] }) {
  const vals = serie.slice(0, 30).reverse().map(p => Number(p.valor))
  if (vals.length < 2) return null
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const f = max - min || 1
  const d = vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (vals.length - 1)) * 40).toFixed(1)},${(26 - ((v - min) / f) * 24).toFixed(1)}`).join(' ')
  return <span className="hm-spkm" aria-hidden="true"><svg viewBox="0 0 40 28" preserveAspectRatio="none"><path className="hm-ln" d={d} /></svg></span>
}

function HistoricoFree({ serie }: { serie: PontoSerie[] }) {
  const clique = useCliqueHome()
  return (
    <>
      {serie.length >= 2
        ? <GraficoSerie serie={serie} dias={30} />
        : <p className="hm-sub">O gráfico aparece depois de alguns dias com cartas na coleção.</p>}
      <p className="hm-sub">
        No plano Grátis você vê os últimos 30 dias. O histórico completo, com o gráfico de cada carta, as mais valiosas e as maiores altas e baixas, está no plano Plus.
      </p>
      <Link href="/planos" className="hm-b hm-b-sm" style={{ alignSelf: 'flex-start' }} onClick={() => clique('historico', '/planos')}>Ver planos</Link>
    </>
  )
}

/** `completo` = quem tem plano pago ou trial: ganha o dashboard antigo inteiro, montado so na primeira abertura. */
export function HistoricoBloco({ completo, serie, variacao }: { completo: boolean; serie: PontoSerie[]; variacao: Variacao | null }) {
  const clique = useCliqueHome()
  const [aberto, setAberto] = useState(false)
  return (
    <details
      className="hm-t hm-hist2 hm-o12"
      onToggle={e => {
        if ((e.currentTarget as HTMLDetailsElement).open && !aberto) { setAberto(true); clique('historico', 'abrir') }
      }}
    >
      <summary>
        <IconTrendingUp size={18} /><h3>Histórico da coleção</h3>
        <span className="hm-mini-s">
          <MiniSpark serie={serie} />
          {variacao && (
            <span className={`hm-chg ${variacao.pct < 0 ? 'hm-chg-neg' : ''}`} style={{ height: 22, fontSize: 11 }}>{pctTexto(variacao.pct)}</span>
          )}
        </span>
        <span className="hm-chev"><IconChevronDown size={16} /></span>
      </summary>
      {aberto && (
        <div className="hm-hbody">
          {completo ? <HistoricoLegado /> : <HistoricoFree serie={serie} />}
        </div>
      )}
    </details>
  )
}
