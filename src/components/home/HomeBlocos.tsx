'use client'

/**
 * src/components/home/HomeBlocos.tsx
 *
 * Blocos da Home interna que carregam NA ABERTURA (Home = rota /dashboard-financeiro, aba "Inicio").
 * Mockup aprovado pelo Du em 29/11/2026 (direcao A, Cockpit). Os blocos de baixo da tela, que so
 * buscam dado quando chegam perto da tela, ficam em HomeLazy.tsx.
 *
 * Regras que valem aqui: zero emoji, icones de Icons.tsx, so tokens (CSS em homeCss.ts), preco BR
 * se chama "Mercado Brasileiro", copy sem pra/pro/num, alvo de toque de 44 px.
 */

import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react'
import Link from 'next/link'
import { track } from '@/lib/analytics'
import { PRECOS, rotuloPreco } from '@/lib/servicos'
import {
  brl, numeroBrl, diaMes, pctTexto, nomeDoSet, percentual,
  type PontoSerie, type Variacao, type ItemFila, type SetTicar,
} from '@/lib/home'
import {
  IconPlus, IconScan, IconChevronRight, IconChevronDown, IconCheck, IconClose, IconSearch, IconCollection,
  IconCentralizacao, IconShield, IconRestauro, IconBox, IconChat, IconTrendingUp, IconStar, IconBell, IconLeilao, IconTag,
} from '@/components/ui/Icons'

// ─── Contexto de medicao ────────────────────────────────────────────────────

export type HomeContexto = { plano: string; faixaCartas: 'zero' | 'ate_10' | 'mais_de_10' }
export const HomeCtx = createContext<HomeContexto>({ plano: 'free', faixaCartas: 'zero' })
export const useHome = () => useContext(HomeCtx)

/** Clique em bloco da Home, para o PostHog (so bloco e destino; nunca dado da coleção). */
export function useCliqueHome() {
  const ctx = useHome()
  return (bloco: string, destino?: string) =>
    track({ name: 'home_bloco_clique', properties: { bloco, destino, plano: ctx.plano, cartas: ctx.faixaCartas } })
}

/** Dispara `home_bloco_visto` uma vez, quando 40% do bloco aparece. */
export function useVistoBloco<T extends HTMLElement>(bloco: string): RefObject<T | null> {
  const ref = useRef<T | null>(null)
  const ctx = useHome()
  const jaDisparou = useRef(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(es => {
      if (!jaDisparou.current && es.some(e => e.isIntersecting)) {
        jaDisparou.current = true
        track({ name: 'home_bloco_visto', properties: { bloco, plano: ctx.plano, cartas: ctx.faixaCartas } })
        io.disconnect()
      }
    }, { threshold: 0.4 })
    io.observe(el)
    return () => io.disconnect()
  }, [bloco, ctx.plano, ctx.faixaCartas])
  return ref
}

/** Verdadeiro (e fica verdadeiro) quando o elemento chega perto da tela: gatilho dos blocos lazy. */
export function useNaTela<T extends HTMLElement>(margem = '320px'): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null)
  const [visto, setVisto] = useState(false)
  useEffect(() => {
    if (visto) return
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') { setVisto(true); return }
    const io = new IntersectionObserver(es => {
      if (es.some(e => e.isIntersecting)) { setVisto(true); io.disconnect() }
    }, { rootMargin: margem })
    io.observe(el)
    return () => io.disconnect()
  }, [visto, margem])
  return [ref, visto]
}

// ─── Saudacao e acoes ───────────────────────────────────────────────────────

export function Saudacao({ nome, novo, onAdicionar }: { nome: string; novo: boolean; onAdicionar: () => void }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLDivElement>('saudacao')
  return (
    <div className="hm-gr hm-full o1" ref={ref}>
      <div>
        <h1>{novo ? 'Bem-vindo' : 'Olá'}{nome ? `, ${nome}` : ''}</h1>
        <p className={novo ? '' : 'hm-gr-p'}>{novo ? 'Vamos montar a sua coleção.' : 'O que mudou na sua coleção e o que espera por você.'}</p>
      </div>
      {!novo && (
        <div className="hm-gr-actions hm-only-d">
          <button type="button" className="hm-b p lg" onClick={() => { clique('acoes', 'adicionar_carta'); onAdicionar() }}>
            <IconPlus size={18} />Adicionar carta
          </button>
          <Link href="/scan-ia" className="hm-b lg" onClick={() => clique('acoes', '/scan-ia')}>
            <IconScan size={18} />Escanear
          </Link>
        </div>
      )}
    </div>
  )
}

/** Os dois botoes diarios, no fluxo do celular (no desktop eles vivem no cabecalho). */
export function Acoes({ onAdicionar }: { onAdicionar: () => void }) {
  const clique = useCliqueHome()
  return (
    <div className="hm-qa hm-only-m o4">
      <button type="button" className="hm-b p lg" onClick={() => { clique('acoes', 'adicionar_carta'); onAdicionar() }}>
        <IconPlus size={18} />Adicionar carta
      </button>
      <Link href="/scan-ia" className="hm-b lg" onClick={() => clique('acoes', '/scan-ia')}>
        <IconScan size={18} />Escanear
      </Link>
    </div>
  )
}

// ─── Faixa de patrimonio ────────────────────────────────────────────────────

export function Sparkline({ serie }: { serie: PontoSerie[] }) {
  const pts = serie.slice(0, 30).reverse().map(p => Number(p.valor))
  if (pts.length < 2) return null
  const min = Math.min(...pts)
  const max = Math.max(...pts)
  const faixa = max - min || 1
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * 300, 54 - ((v - min) / faixa) * 48] as const)
  const linha = xy.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const de = diaMes(serie[Math.min(29, serie.length - 1)].recorded_at)
  const ate = diaMes(serie[0].recorded_at)
  return (
    <div className="hm-spk">
      <svg viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label={`Patrimônio de ${de} a ${ate}`}>
        <path className="ar" d={`${linha} L300,60 L0,60 Z`} />
        <path className="ln" d={linha} />
      </svg>
      <div className="hm-rowt" style={{ marginTop: 4 }}>
        <span className="hm-src">{de}</span><span className="hm-src">{ate}</span>
      </div>
    </div>
  )
}

export function Faixa({ cartas, serie, variacao }: { cartas: number; serie: PontoSerie[]; variacao: Variacao | null }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('faixa')
  const [aberto, setAberto] = useState(false)
  const ultimo = serie[0] || null

  if (!ultimo) {
    return (
      <section className="hm-t hero hm-faixa hm-full o2" ref={ref}>
        <div className="hm-faixa-main">
          <span className="hm-lab">Sua coleção</span>
          <div className="hm-num">{cartas}<span className="cur" style={{ marginLeft: 8 }}>{cartas === 1 ? 'carta' : 'cartas'}</span></div>
          <p className="hm-src">O valor da coleção aparece depois da primeira atualização diária.</p>
        </div>
        <Link href="/minha-colecao" className="hm-b hm-only-d" onClick={() => clique('faixa', '/minha-colecao')}>Ver a coleção</Link>
      </section>
    )
  }

  return (
    <section className="hm-t hero hm-faixa hm-full o2" ref={ref}>
      <div className="hm-faixa-main">
        <div className="hm-rowt">
          <span className="hm-lab">Patrimônio</span>
          {serie.length >= 2 && (
            <button type="button" className="hm-lnk" aria-expanded={aberto} onClick={() => { setAberto(v => !v); if (!aberto) clique('faixa', 'ver_30_dias') }}>
              Ver 30 dias <IconChevronDown size={14} />
            </button>
          )}
        </div>
        <div className="hm-num"><span className="cur">R$</span> {numeroBrl(ultimo.valor)}</div>
        <div className="hm-srow">
          {variacao && (
            <span className={`hm-chg ${variacao.pct < 0 ? 'neg' : ''}`}>
              <IconTrendingUp size={14} style={variacao.pct < 0 ? { transform: 'scaleY(-1)' } : undefined} />
              {pctTexto(variacao.pct)} em 7 dias
            </span>
          )}
          <span className="hm-mut">{cartas} {cartas === 1 ? 'carta' : 'cartas'}</span>
        </div>
        <p className="hm-src">Menor preço no Mercado Brasileiro, atualizado em {diaMes(ultimo.recorded_at)}</p>
        {aberto && <Sparkline serie={serie} />}
      </div>
      {variacao && (
        <div className="hm-fx">
          <span className="hm-lab">Variação em 7 dias</span>
          <span className={`v ${variacao.abs < 0 ? 'neg' : 'pos'}`}>{variacao.abs >= 0 ? '+' : '−'}{brl(Math.abs(variacao.abs))}</span>
          <span className="hm-src">sobre {brl(variacao.base)} em {diaMes(variacao.desde)}</span>
        </div>
      )}
      <div className="hm-fx">
        <span className="hm-lab">Cartas</span>
        <span className="v">{cartas}</span>
        <Link href="/minha-colecao" className="hm-src" style={{ color: 'var(--bx-text-2)', fontWeight: 600 }} onClick={() => clique('faixa', '/minha-colecao')}>Ver a coleção</Link>
      </div>
    </section>
  )
}

// ─── Slot do topo: Proximo passo OU Precisa de voce OU Tudo em dia ──────────

const ICONE_AVISO: Record<string, typeof IconBell> = {
  venda: IconBox, interesse: IconChat, mensagem: IconChat, watch_listada: IconTag,
  avaliacao: IconStar, aviso: IconBell, leilao: IconLeilao,
}

export function Fila({ itens, onAbrir }: { itens: ItemFila[]; onAbrir: (i: ItemFila) => void }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('fila')
  if (itens.length === 0) {
    return (
      <div className="hm-ok o3">
        <IconCheck size={18} /><span><b>Tudo em dia.</b> Nada esperando por você.</span>
      </div>
    )
  }
  const total = itens.reduce((n, i) => n + i.contagem, 0)
  const visiveis = itens.slice(0, 3)
  const resto = itens.length - visiveis.length
  return (
    <section className="hm-t o3" ref={ref}>
      <div className="hm-th">
        <IconCheck size={18} /><h3>Precisa de você</h3><span className="hm-pl">{total > 20 ? '20+' : total}</span>
      </div>
      <div className="hm-rows">
        {visiveis.map(i => {
          const Ico = ICONE_AVISO[i.tipo] || IconBell
          return (
            <Link key={i.chave} href={i.href} className="hm-rw" onClick={() => { clique('fila', i.tipo); onAbrir(i) }}>
              <span className="hm-chip"><Ico size={18} /></span>
              <span className="hm-rt"><b>{i.titulo}</b>{i.texto && <small>{i.texto}</small>}</span>
              <IconChevronRight size={16} style={{ color: 'var(--bx-text-3)' }} />
            </Link>
          )
        })}
      </div>
      {resto > 0 && <p className="hm-src">Mais {resto} {resto === 1 ? 'tipo de aviso' : 'tipos de aviso'} no sino, no alto da tela.</p>}
    </section>
  )
}

export function ProximoPasso({ onAdicionar, onDispensar }: { onAdicionar: () => void; onDispensar: () => void }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('proximo_passo')
  return (
    <section className="hm-t o3" ref={ref}>
      <div className="hm-th">
        <span className="hm-kick">Próximo passo</span>
        <button type="button" className="hm-ps-x" aria-label="Dispensar" onClick={onDispensar}><IconClose size={16} /></button>
      </div>
      <div>
        <h2 style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>Adicione a sua primeira carta</h2>
        <p className="hm-sub" style={{ marginTop: 6, fontSize: 13 }}>Leva menos de um minuto. Depois disso, esta tela mostra o valor da sua coleção.</p>
      </div>
      <div className="hm-qa3">
        <button type="button" className="hm-b p lg" onClick={() => { clique('proximo_passo', 'buscar'); onAdicionar() }}>
          <IconSearch size={18} />Buscar uma carta
        </button>
        <Link href="/minha-colecao?adicionar=por-set" className="hm-b" onClick={() => clique('proximo_passo', 'ticar_set')}>
          <IconCollection size={18} />Ticar um set
        </Link>
        <Link href="/scan-ia" className="hm-b" onClick={() => clique('proximo_passo', '/scan-ia')}>
          <IconScan size={18} />Escanear
        </Link>
      </div>
    </section>
  )
}

/** Free perto do limite: convite honesto, nunca parede. Some se o limite nao esta valendo. */
export function LimiteFree({ total, limite }: { total: number; limite: number }) {
  const clique = useCliqueHome()
  const falta = Math.max(0, limite - total)
  return (
    <div className="hm-lim o3" style={{ order: 4 }}>
      <div className="hm-lim-t"><span><b>{total} de {limite} cartas</b> no plano Grátis</span></div>
      <div className="hm-bar" role="progressbar" aria-valuenow={total} aria-valuemin={0} aria-valuemax={limite}><i style={{ width: `${percentual(total, limite)}%` }} /></div>
      <p>
        {falta > 0 ? `Faltam ${falta} para o limite. ` : 'Você chegou ao limite. '}
        <Link href="/planos" className="pl" onClick={() => clique('limite_free', '/planos')}>Ver planos</Link>
      </p>
    </div>
  )
}

// ─── Continuar ticando ──────────────────────────────────────────────────────

export function ContinuarTicando({ sets }: { sets: SetTicar[] }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('continuar_ticando')
  if (sets.length === 0) return null
  const [primeiro, ...outros] = sets
  const destino = (s: SetTicar) => `/minha-colecao/por-set/${encodeURIComponent(s.set_id)}`
  return (
    <section className="hm-t o5" ref={ref}>
      <div className="hm-th"><IconCollection size={18} /><h3>Continuar ticando</h3></div>
      <div className="hm-set">
        <div className="hm-slogo">
          {primeiro.logo_url
            ? <img src={primeiro.logo_url} alt="" loading="lazy" />
            : String(primeiro.set_id).toUpperCase().slice(0, 5)}
        </div>
        <div className="hm-si">
          <b>{nomeDoSet(primeiro)}</b>
          <span className="hm-sub">{primeiro.tenho} de {primeiro.total} cartas</span>
          <div className="hm-bar"><i style={{ width: `${percentual(primeiro.tenho, Number(primeiro.total))}%` }} /></div>
        </div>
        <Link href={destino(primeiro)} className="hm-b sm" onClick={() => clique('continuar_ticando', 'set')}>Continuar</Link>
      </div>
      {outros.length > 0 && (
        <div className="hm-rows">
          {outros.map(s => (
            <Link key={s.set_id} href={destino(s)} className="hm-rw" onClick={() => clique('continuar_ticando', 'outro_set')}>
              <span className="hm-rt"><b>{nomeDoSet(s)}</b><small>{s.tenho} de {s.total} cartas</small></span>
              <IconChevronRight size={16} style={{ color: 'var(--bx-text-3)' }} />
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

// ─── Ferramentas, servicos e rodape ─────────────────────────────────────────

/** Master Sets nao esta em Icons.tsx (o AppLayout guarda o proprio): SVG no mesmo estilo, traco 1.4. */
function IconMasterSetsHome({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <rect x="11.5" y="2.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <rect x="2.5" y="11.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <rect x="11.5" y="11.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}

export function Ferramentas() {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('ferramentas')
  const itens = [
    { href: '/minha-colecao?adicionar=por-set', nome: 'Ticar por set', Ico: IconCollection },
    { href: '/centralizacao', nome: 'Medir centralização', Ico: IconCentralizacao },
    { href: '/pre-grading', nome: 'Pré-grading', Ico: IconShield },
    { href: '/master-sets', nome: 'Master Sets', Ico: IconMasterSetsHome },
  ]
  return (
    <section className="hm-t o8" ref={ref}>
      <div className="hm-th"><IconCentralizacao size={18} /><h3>Ferramentas</h3></div>
      <div className="hm-tools">
        {itens.map(({ href, nome, Ico }) => (
          <Link key={href} href={href} className="hm-tool" onClick={() => clique('ferramentas', href)}>
            <Ico size={20} />{nome}
          </Link>
        ))}
      </div>
    </section>
  )
}

export function Servicos() {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('servicos')
  // O preco vem de lib/servicos (nunca cravado na tela). Sem tabela de precos, a linha vai sem valor.
  const restauracao = PRECOS ? `${rotuloPreco('restauracao', PRECOS.restauracao)}. Orçamento grátis pelas fotos.` : 'Orçamento grátis pelas fotos.'
  const preGrading = PRECOS ? `${rotuloPreco('pre_grading', PRECOS.preGrading)} por carta. Nota provável antes de graduar.` : 'Nota provável antes de graduar.'
  const linhas = [
    { href: '/restauracao-de-cartas', nome: 'Restauração de cartas', sub: restauracao, Ico: IconRestauro },
    { href: '/pre-grading', nome: 'Pré-grading', sub: preGrading, Ico: IconShield },
  ]
  return (
    <section className="hm-t o10" ref={ref}>
      <div className="hm-th"><IconRestauro size={18} /><h3>Serviços de bancada</h3></div>
      <div className="hm-rows">
        {linhas.map(({ href, nome, sub, Ico }) => (
          <Link key={href} href={href} className="hm-svc" onClick={() => clique('servicos', href)}>
            <span className="hm-chip"><Ico size={18} /></span>
            <span style={{ flex: 1, minWidth: 0 }}><b>{nome}</b><span className="hm-sub">{sub.charAt(0).toUpperCase() + sub.slice(1)}</span></span>
            <IconChevronRight size={16} style={{ color: 'var(--bx-text-3)' }} />
          </Link>
        ))}
      </div>
    </section>
  )
}

/** No celular o menu completo vive no Mais da barra de baixo; aqui ficam os atalhos de conta. No desktop a sidebar ja cobre. */
export function Rodape() {
  const clique = useCliqueHome()
  const itens = [
    { href: '/compras', nome: 'Minhas compras' },
    { href: '/suporte', nome: 'Suporte' },
    { href: '/minha-conta', nome: 'Minha conta' },
    { href: '/indique-e-ganhe', nome: 'Indique e ganhe' },
  ]
  return (
    <div className="hm-links hm-only-m o13">
      {itens.map(i => <Link key={i.href} href={i.href} onClick={() => clique('rodape', i.href)}>{i.nome}</Link>)}
    </div>
  )
}
