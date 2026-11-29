'use client'

/**
 * src/components/home/HomeLazy.tsx
 *
 * Blocos da Home que so buscam dado quando chegam perto da tela (useNaTela): a abertura da Home
 * fica em ~5 leituras pequenas e o resto entra conforme a pessoa rola. Falha ou vazio ESCONDE o
 * bloco; nunca afirma "nao ha X" por causa de uma leitura que falhou.
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { supabase } from '@/lib/supabaseClient'
import { listarMetas, carregarMeta, type Meta } from '@/lib/metas'
import { tituloMeta } from '@/lib/metasTexto'
import { useMetasVisivel } from '@/components/metas/useMetasVisivel'
import { hojeBrasilia } from '@/lib/pcc/datas'
import { isoDia, type ListaAgenda } from '@/lib/pcc/agenda'
import { CLUB } from '@/lib/pcc/rotas'
import type { CadastroClub } from '@/lib/pcc/membro'
import CardItem from '@/components/ui/CardItem'
import {
  diaMes, pctTexto, percentual, metaMaisProxima, escolherMovers, limparNomeCarta, proximoEvento,
  type Mover, type PontoSerie,
} from '@/lib/home'
import { useNaTela, useVistoBloco, useCliqueHome, Sparkline } from './HomeBlocos'
import {
  IconTrendingUp, IconTarget, IconChevronRight, IconChevronDown, IconStar, IconCalendar, IconChat, IconArticle,
} from '@/components/ui/Icons'

const HistoricoLegado = dynamic(() => import('./HistoricoLegado'), {
  ssr: false,
  loading: () => <div className="hm-skel" style={{ height: 120 }} />,
})

// ─── Em movimento no Mercado Brasileiro ─────────────────────────────────────

function EmMovimentoConteudo({ itens }: { itens: Mover[] }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('em_movimento')
  return (
    <section className="hm-shelf" ref={ref}>
      <div className="hm-th"><IconTrendingUp size={18} /><h3>Em movimento no Mercado Brasileiro</h3></div>
      <div className="hm-car">
        {itens.map(m => (
          <div className="hm-ci" key={m.card_id}>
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
                footerSlot={<span className={`dl ${m.direction === 'down' ? 'dn' : ''}`}>{pctTexto(Number(m.pct))} em 7 dias</span>}
              />
            </Link>
          </div>
        ))}
      </div>
      <p className="hm-src">Menor preço no Mercado Brasileiro, variação em 7 dias</p>
    </section>
  )
}

export function EmMovimento() {
  const [ref, visto] = useNaTela<HTMLDivElement>()
  const [itens, setItens] = useState<Mover[] | null>(null)
  useEffect(() => {
    if (!visto) return
    let ativo = true
    supabase.rpc('get_price_movers', { p_limit: 8 }).then(({ data, error }) => {
      if (!ativo) return
      setItens(error ? [] : escolherMovers((data as Mover[]) || []))
    })
    return () => { ativo = false }
  }, [visto])
  return (
    <div ref={ref} className="hm-lz o6">
      {visto && itens === null && <div className="hm-skel" style={{ height: 250 }} />}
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
  return (
    <Link href={`/metas/${m.meta.id}`} className="hm-t o7" ref={ref} onClick={() => clique('meta', 'meta')}>
      <div className="hm-th"><IconTarget size={18} /><h3>Meta mais próxima</h3><span className="go"><IconChevronRight size={16} /></span></div>
      <div className="hm-set">
        <span className="hm-ring">
          <svg viewBox="0 0 56 56" aria-hidden="true">
            <circle className="bgc" cx="28" cy="28" r="22" />
            <circle className="fg" cx="28" cy="28" r="22" strokeDasharray={`${(pct / 100) * 138.2} 138.2`} />
          </svg>
          <b>{pct}%</b>
        </span>
        <div className="hm-si">
          <b>{m.titulo}</b>
          <span className="hm-sub" style={{ marginBottom: 0 }}>
            {falta === 0 ? 'Meta completa.' : `Faltam ${falta} ${falta === 1 ? 'carta' : 'cartas'}.`}
            {m.meta.calculado_em ? ` Calculada em ${diaMes(m.meta.calculado_em)}.` : ''}
          </span>
        </div>
      </div>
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
    <div ref={ref} className="hm-lz o7">
      {estado && estado !== 'vazio' && <MetaConteudo m={estado} />}
      {estado === 'vazio' && cartas > 0 && (
        <Link href="/metas" className="hm-t o7" onClick={() => clique('meta', 'criar')}>
          <div className="hm-th"><IconTarget size={18} /><h3>Defina uma meta</h3><span className="go"><IconChevronRight size={16} /></span></div>
          <p className="hm-sub">Escolha um Pokémon ou um set e acompanhe o que falta para completar.</p>
        </Link>
      )}
    </div>
  )
}

// ─── Poke Creators Club ─────────────────────────────────────────────────────

type ClubEstado = { membro: boolean; proximo: { titulo: string; quando: string } | null }

function ClubConteudo({ c }: { c: ClubEstado }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLAnchorElement>('club')
  return (
    <Link href={CLUB} className="hm-t o9" ref={ref} onClick={() => clique('club', c.membro ? 'membro' : 'convite')}>
      <div className="hm-th"><IconStar size={18} /><h3>Poke Creators Club</h3><span className="go"><IconChevronRight size={16} /></span></div>
      {c.membro ? (
        <div>
          {c.proximo && (
            <div className="hm-line"><IconCalendar size={18} /><span><b>{c.proximo.titulo}</b> <span className="hm-mut">{c.proximo.quando}</span></span></div>
          )}
          <div className="hm-line"><IconChat size={18} /><span>Avisos, feed, agenda e álbum do Club</span></div>
        </div>
      ) : (
        <>
          <p className="hm-sub">Agenda, feed, álbum e avisos da comunidade. Confirme o seu @ do Instagram para entrar.</p>
          <span className="hm-b sm" style={{ alignSelf: 'flex-start' }}>Conhecer o Club</span>
        </>
      )}
    </Link>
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
      const e = membro ? proximoEvento(eventos, de) : null
      setEstado({ membro, proximo: e ? { titulo: e.titulo, quando: diaMes(e.inicio_data) } : null })
    })()
    return () => { ativo = false }
  }, [visto])
  return <div ref={ref} className="hm-lz o9">{estado && <ClubConteudo c={estado} />}</div>
}

// ─── Ultimo post do blog ────────────────────────────────────────────────────

type Post = { slug: string; title: string; cover_image_url: string | null; reading_minutes: number | null; published_at: string }
const QUARENTA_E_CINCO_DIAS = 45 * 86_400_000

function BlogConteudo({ p }: { p: Post }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLAnchorElement>('blog')
  return (
    <Link href={`/blog/${p.slug}`} className="hm-t o11" ref={ref} onClick={() => clique('blog', p.slug)}>
      <div className="hm-th"><IconArticle size={18} /><h3>Último post do blog</h3><span className="go"><IconChevronRight size={16} /></span></div>
      <div className="hm-set">
        <div className="hm-pth">{p.cover_image_url ? <img src={p.cover_image_url} alt="" loading="lazy" /> : <IconArticle size={22} />}</div>
        <div className="hm-si">
          <p className="hm-ptitle">{p.title}</p>
          <span className="hm-mut">{p.reading_minutes ? `${p.reading_minutes} min de leitura, ` : ''}{diaMes(p.published_at)}</span>
        </div>
      </div>
    </Link>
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
  return <div ref={ref} className="hm-lz o11">{post && <BlogConteudo p={post} />}</div>
}

// ─── Historico da colecao (carrega so ao abrir) ─────────────────────────────

function HistoricoFree({ serie }: { serie: PontoSerie[] }) {
  const clique = useCliqueHome()
  return (
    <>
      {serie.length >= 2
        ? <Sparkline serie={serie} />
        : <p className="hm-sub">O gráfico aparece depois de alguns dias com cartas na coleção.</p>}
      <p className="hm-sub">
        No plano Grátis você vê os últimos 30 dias. O histórico completo, com o gráfico de cada carta, as mais valiosas e as maiores altas e baixas, está no plano Plus.
      </p>
      <Link href="/planos" className="hm-b sm" style={{ alignSelf: 'flex-start' }} onClick={() => clique('historico', '/planos')}>Ver planos</Link>
    </>
  )
}

/** `completo` = quem tem plano pago ou trial: ganha o dashboard antigo inteiro, montado so na primeira abertura. */
export function HistoricoBloco({ completo, serie }: { completo: boolean; serie: PontoSerie[] }) {
  const clique = useCliqueHome()
  const [aberto, setAberto] = useState(false)
  return (
    <details
      className="hm-t hm-hist o12"
      onToggle={e => {
        if ((e.currentTarget as HTMLDetailsElement).open && !aberto) { setAberto(true); clique('historico', 'abrir') }
      }}
    >
      <summary>
        <IconTrendingUp size={18} /><h3>Histórico da coleção</h3><span className="chev"><IconChevronDown size={18} /></span>
      </summary>
      {aberto && (
        <div className="hm-hbody">
          {completo ? <HistoricoLegado /> : <HistoricoFree serie={serie} />}
        </div>
      )}
    </details>
  )
}
