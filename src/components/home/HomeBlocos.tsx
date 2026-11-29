'use client'

/**
 * src/components/home/HomeBlocos.tsx
 *
 * Blocos da Home interna que carregam NA ABERTURA (Home = rota /dashboard-financeiro, aba "Inicio").
 * Camada VIVA aprovada pelo Du em 29/11/2026 (mockup "Inicio Viva"): arte de carta, logos de set, adesivos,
 * lavagens do acento e a estrutura de painel da casa do Club. Os blocos de baixo da tela, que so buscam dado
 * quando chegam perto da tela, ficam em HomeLazy.tsx. CSS em homeCss.ts (tudo hm-).
 *
 * Regras que valem aqui: zero emoji, icones de Icons.tsx, so tokens, preco BR se chama "Mercado Brasileiro",
 * copy sem pra/pro/num, alvo de toque de 44 px, nada de cor ou fonte nova.
 */

import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { track } from '@/lib/analytics'
import { PRECOS, rotuloPreco } from '@/lib/servicos'
import {
  brl, numeroBrl, diaMes, pctTexto, nomeDoSet, percentual, ATIVOS,
  type PontoSerie, type Variacao, type ItemFila, type SetTicar,
} from '@/lib/home'
import Leque, { useDesktop, type CartaLeque } from './Leque'
import {
  IconPlus, IconScan, IconChevronRight, IconChevronDown, IconCheck, IconClose, IconSearch, IconCollection,
  IconCentralizacao, IconRestauro, IconBox, IconChat, IconTrendingUp, IconStar, IconBell, IconLeilao, IconTag,
  IconPokeball,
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

/** Pokebola translucida de marca d'agua (so em tres lugares da tela: faixa, Em movimento e Club). */
export function Bola({ className = '' }: { className?: string }) {
  return (
    <span className={`hm-bola ${className}`} aria-hidden="true">
      <IconPokeball size={300} color="currentColor" strokeWidth={0.55} />
    </span>
  )
}

// ─── Saudacao e acoes ───────────────────────────────────────────────────────

export function Saudacao({ nome, novo, cartas, onAdicionar }: { nome: string; novo: boolean; cartas: number; onAdicionar: () => void }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLDivElement>('saudacao')
  return (
    <div className="hm-gr hm-full hm-o1" ref={ref}>
      <div>
        <h1>{novo ? 'Bem-vindo' : 'Olá'}{nome ? <>, <em>{nome}</em></> : null}</h1>
        {novo
          ? <p>Vamos montar a sua coleção.</p>
          : <>
              <p className="hm-only-m"><b>{cartas} {cartas === 1 ? 'carta' : 'cartas'}</b> na coleção</p>
              <p className="hm-gr-d">O que mudou na sua coleção e o que espera por você.</p>
            </>}
      </div>
      {!novo && (
        <div className="hm-gr-actions hm-only-d">
          <button type="button" className="hm-b hm-b-p hm-b-lg" onClick={() => { clique('acoes', 'adicionar_carta'); onAdicionar() }}>
            <IconPlus size={18} />Adicionar carta
          </button>
          <Link href="/scan-ia" className="hm-b hm-b-lg" onClick={() => clique('acoes', '/scan-ia')}>
            <IconScan size={18} color="var(--ac-1)" />Escanear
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
    <div className="hm-qa hm-only-m hm-o4">
      <button type="button" className="hm-b hm-b-p hm-b-lg" onClick={() => { clique('acoes', 'adicionar_carta'); onAdicionar() }}>
        <IconPlus size={18} />Adicionar carta
      </button>
      <Link href="/scan-ia" className="hm-b hm-b-lg" onClick={() => clique('acoes', '/scan-ia')}>
        <IconScan size={18} color="var(--ac-1)" />Escanear
      </Link>
    </div>
  )
}

// ─── Faixa de patrimonio ────────────────────────────────────────────────────

/** Caminho SVG (linha e area) de uma serie em ordem cronologica, em um viewBox `w` x `h`. */
function caminho(vals: number[], w: number, h: number, pad: number) {
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const faixa = max - min || 1
  const xy = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - pad - ((v - min) / faixa) * (h - pad * 2)] as const)
  const linha = xy.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  return { linha, area: `${linha} L${w},${h} L0,${h} Z`, yFim: xy[xy.length - 1][1] }
}

/** Sparkline que sangra nas bordas do painel, sempre visivel (depois do primeiro dia de snapshot). */
function Spark2({ serie }: { serie: PontoSerie[] }) {
  const vals = serie.slice(0, 30).reverse().map(p => Number(p.valor))
  if (vals.length < 2) return <div className="hm-spk2" style={{ height: 14 }} aria-hidden="true" />
  const c = caminho(vals, 300, 38, 6)
  return (
    <div className="hm-spk2" aria-hidden="true">
      <svg viewBox="0 0 300 38" preserveAspectRatio="none">
        <path className="hm-ar" d={c.area} />
        <path className="hm-ln" d={c.linha} />
      </svg>
    </div>
  )
}

/** Grafico de 30 ou 90 dias que abre sob demanda na faixa. Mostra o patrimonio, que inclui cartas que entraram ou sairam. */
export function GraficoSerie({ serie, dias }: { serie: PontoSerie[]; dias: 30 | 90 }) {
  const asc = serie.slice().reverse()
  const fim = Date.parse(asc[asc.length - 1].recorded_at.slice(0, 10) + 'T00:00:00Z')
  const pts = asc.filter(p => Date.parse(p.recorded_at.slice(0, 10) + 'T00:00:00Z') >= fim - dias * 86_400_000)
  if (pts.length < 2) return <p className="hm-sub">Ainda não há pontos suficientes neste período.</p>
  const vals = pts.map(p => Number(p.valor))
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const abs = vals[vals.length - 1] - vals[0]
  const pct = vals[0] > 0 ? (abs / vals[0]) * 100 : 0
  const c = caminho(vals, 300, 100, 8)
  const meio = pts[Math.floor(pts.length / 2)]
  return (
    <>
      <div className="hm-hsum">
        <span>Variação do patrimônio</span>
        <b style={{ color: abs >= 0 ? 'var(--bx-green)' : 'var(--bx-red)' }}>{abs >= 0 ? '+' : '−'}{brl(Math.abs(abs))} · {pctTexto(pct)}</b>
      </div>
      <div className="hm-chart">
        <svg viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label={`Patrimônio nos últimos ${dias} dias`}>
          <line className="hm-gl" x1="0" x2="300" y1="25" y2="25" />
          <line className="hm-gl" x1="0" x2="300" y1="55" y2="55" />
          <line className="hm-gl" x1="0" x2="300" y1="85" y2="85" />
          <path className="hm-ar" d={c.area} />
          <path className="hm-ln" d={c.linha} />
        </svg>
      </div>
      <div className="hm-axis"><span>{diaMes(pts[0].recorded_at)}</span><span>{diaMes(meio.recorded_at)}</span><span>{diaMes(pts[pts.length - 1].recorded_at)}</span></div>
      <p className="hm-src">Mínimo {brl(min)} · Máximo {brl(max)}. Inclui as cartas que entraram ou saíram no período.</p>
    </>
  )
}

export function Faixa({ cartas, serie, variacao, leque }: { cartas: number; serie: PontoSerie[]; variacao: Variacao | null; leque: CartaLeque[] }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('faixa')
  const desktop = useDesktop()
  const [aberto, setAberto] = useState(false)
  const [dias, setDias] = useState<30 | 90>(30)
  const ultimo = serie[0] || null
  const tem90 = serie.length > 35
  const cartasLeque = leque.slice(0, desktop ? 5 : 3)

  if (!ultimo) {
    return (
      <section className="hm-pal hm-hero2 hm-full hm-o2" ref={ref}>
        <Bola />
        <div className="hm-hmain">
          <div className="hm-hl">
            <span className="hm-lab">Sua coleção</span>
            <div className="hm-num">{cartas}<span className="hm-cur" style={{ marginLeft: 8 }}>{cartas === 1 ? 'carta' : 'cartas'}</span></div>
            <p className="hm-src">O valor da coleção aparece depois da primeira atualização diária.</p>
          </div>
          {cartasLeque.length > 0 && <Leque receita={desktop ? 'faixaD' : 'faixaM'} cartas={cartasLeque} prioridade={3} rotulo="Suas cartas" />}
        </div>
        <div style={{ height: 16 }} />
      </section>
    )
  }

  const inteiros = Math.floor(Number(ultimo.valor)).toString().length
  const classeNum = inteiros >= 7 ? 'hm-num-n7' : inteiros === 6 ? 'hm-num-n6' : ''
  return (
    <section className="hm-pal hm-hero2 hm-full hm-o2" ref={ref}>
      <Bola />
      <div className="hm-hrow">
        <span className="hm-hlab"><span className="hm-lab">Patrimônio</span><span className="hm-mut">{cartas} {cartas === 1 ? 'carta' : 'cartas'}</span></span>
        {serie.length >= 2 && (
          <button type="button" className="hm-lnk" aria-expanded={aberto} onClick={() => { setAberto(v => !v); if (!aberto) clique('faixa', 'ver_30_dias') }}>
            Ver 30 dias <IconChevronDown size={14} />
          </button>
        )}
      </div>
      <div className="hm-hmain">
        <div className="hm-hl">
          <div className={`hm-num ${classeNum}`}><span className="hm-cur">R$</span> <span>{numeroBrl(ultimo.valor)}</span></div>
          {variacao && (
            <div className="hm-srow">
              <span className={`hm-chg ${variacao.pct < 0 ? 'hm-chg-neg' : ''}`}>
                <IconTrendingUp size={14} style={variacao.pct < 0 ? { transform: 'scaleY(-1)' } : undefined} />
                {pctTexto(variacao.pct)} em 7 dias
              </span>
            </div>
          )}
          <p className="hm-src">Menor preço no Mercado Brasileiro, atualizado em {diaMes(ultimo.recorded_at)}</p>
        </div>
        {desktop && (
          variacao ? (
            <div className="hm-fx">
              <span className="hm-lab">Variação em 7 dias</span>
              <span className={`hm-v ${variacao.abs < 0 ? 'hm-neg' : 'hm-pos'}`}>{variacao.abs >= 0 ? '+' : '−'}{brl(Math.abs(variacao.abs))}</span>
              <span className="hm-src">sobre {brl(variacao.base)} em {diaMes(variacao.desde)}</span>
            </div>
          ) : (
            <div className="hm-fx">
              <span className="hm-lab">Cartas</span>
              <span className="hm-v">{cartas}</span>
              <Link href="/minha-colecao" className="hm-src" style={{ fontWeight: 600 }} onClick={() => clique('faixa', '/minha-colecao')}>Ver a coleção</Link>
            </div>
          )
        )}
        {cartasLeque.length > 0 && <Leque receita={desktop ? 'faixaD' : 'faixaM'} cartas={cartasLeque} prioridade={3} rotulo="Suas cartas" />}
      </div>
      {aberto && (
        <div className="hm-hx">
          {tem90 && (
            <div className="hm-seg" role="group" aria-label="Período">
              <button type="button" aria-pressed={dias === 30} onClick={() => setDias(30)}>30 dias</button>
              <button type="button" aria-pressed={dias === 90} onClick={() => setDias(90)}>90 dias</button>
            </div>
          )}
          <GraficoSerie serie={serie} dias={dias} />
        </div>
      )}
      <Spark2 serie={serie} />
    </section>
  )
}

// ─── Slot do topo: Proximo passo OU Precisa de voce OU Tudo em dia ──────────

const ICONE_AVISO: Record<string, typeof IconBell> = {
  venda: IconBox, interesse: IconChat, mensagem: IconChat, watch_listada: IconTag,
  avaliacao: IconStar, aviso: IconBell, leilao: IconLeilao,
}

/** Item com prazo ou vencimento: a moldura da fila ganha o gradiente cheio. Sem prazo, 1 px do acento. */
const TEM_PRAZO = /expirar|concluir o pagamento|prazo|vence/i

export function Fila({ itens, onAbrir, arte }: { itens: ItemFila[]; onAbrir: (i: ItemFila) => void; arte?: string | null }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('fila')
  if (itens.length === 0) {
    return (
      <div className="hm-okp hm-o3">
        <span className="hm-bk">
          <IconPokeball size={36} color="currentColor" strokeWidth={1} />
          <span className="hm-ok2"><IconCheck size={10} /></span>
        </span>
        <span><b>Tudo em dia.</b> Nada esperando por você.</span>
      </div>
    )
  }
  const total = itens.reduce((n, i) => n + i.contagem, 0)
  const [primeiro, ...resto] = itens
  const segundos = resto.slice(0, 1)
  const fora = itens.length - 1 - segundos.length
  const prazo = itens.some(i => TEM_PRAZO.test(`${i.titulo} ${i.texto || ''}`))
  const Ico1 = ICONE_AVISO[primeiro.tipo] || IconBell
  return (
    <section className={`hm-mis hm-o3 ${prazo ? 'hm-mis-prazo' : ''}`} ref={ref}>
      <div className="hm-mhd">
        <span className="hm-kk"><IconStar size={14} /> Precisa de você</span>
        <span className="hm-cnt">{total > 20 ? '20+' : total}</span>
      </div>
      <Link href={primeiro.href} className="hm-mi" onClick={() => { clique('fila', primeiro.tipo); onAbrir(primeiro) }}>
        {arte
          ? <span className="hm-art" role="img" aria-label="Carta"><Image src={arte} alt="" fill sizes="64px" /></span>
          : <span className="hm-chip hm-chip-ac"><Ico1 size={18} /></span>}
        <span className="hm-tx"><b>{primeiro.titulo}</b>{primeiro.texto && <small>{primeiro.texto}</small>}</span>
        <span className="hm-b hm-b-soft hm-b-sm">Ver</span>
      </Link>
      {segundos.length > 0 && (
        <div className="hm-rows">
          {segundos.map(i => {
            const Ico = ICONE_AVISO[i.tipo] || IconBell
            return (
              <Link key={i.chave} href={i.href} className="hm-rw" onClick={() => { clique('fila', i.tipo); onAbrir(i) }}>
                <span className="hm-chip hm-chip-ac"><Ico size={18} /></span>
                <span className="hm-rt"><b>{i.titulo}</b>{i.texto && <small>{i.texto}</small>}</span>
                <IconChevronRight size={16} style={{ color: 'var(--bx-text-3)' }} />
              </Link>
            )
          })}
        </div>
      )}
      {fora > 0 && <p className="hm-src" style={{ paddingBottom: 8 }}>Mais {fora} {fora === 1 ? 'aviso' : 'avisos'} no sino, no alto da tela.</p>}
    </section>
  )
}

/** Usuario novo: boas-vindas com um leque de cartas, no lugar do formulario seco. */
export function BoasVindas({ cartas, onAdicionar, onDispensar }: { cartas: CartaLeque[]; onAdicionar: () => void; onDispensar: () => void }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('proximo_passo')
  const leque: CartaLeque[] = cartas.length >= 3
    ? cartas.slice(0, 5)
    : [1, 2, 3, 4, 5].map(() => ({ verso: 'bola' as const }))
  return (
    <section className="hm-pal hm-welc hm-o3" ref={ref}>
      <Bola />
      <div className="hm-nx-t">
        <button type="button" className="hm-ps-x" aria-label="Dispensar este cartão" onClick={onDispensar}><IconClose size={16} /></button>
      </div>
      <span className="hm-kk" style={{ justifyContent: 'center' }}>Próximo passo</span>
      <div className="hm-lqc"><Leque receita="novo" cartas={leque} prioridade={3} rotulo="Cartas do Mercado Brasileiro" /></div>
      <h2>Adicione a sua primeira carta</h2>
      <p className="hm-sub">Leva menos de um minuto. Depois disso, esta tela mostra o valor da sua coleção.</p>
      <button type="button" className="hm-b hm-b-p hm-b-lg hm-blk" onClick={() => { clique('proximo_passo', 'buscar'); onAdicionar() }}>
        <IconSearch size={18} />Buscar uma carta
      </button>
      <div className="hm-tw2">
        <Link href="/minha-colecao?adicionar=por-set" className="hm-b" onClick={() => clique('proximo_passo', 'ticar_set')}>
          <Image src={ATIVOS.adesivos.colecao} alt="" width={40} height={40} />Ticar um set
        </Link>
        <Link href="/scan-ia" className="hm-b" onClick={() => clique('proximo_passo', '/scan-ia')}>
          <Image src={ATIVOS.adesivos.scan} alt="" width={40} height={40} />Escanear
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
    <div className="hm-lim hm-o3">
      <div className="hm-lim-t"><span><b>{total} de {limite} cartas</b> no plano Grátis</span></div>
      <div className="hm-bar" role="progressbar" aria-valuenow={total} aria-valuemin={0} aria-valuemax={limite}><i style={{ width: `${percentual(total, limite)}%` }} /></div>
      <p>
        {falta > 0 ? `Faltam ${falta} para o limite. ` : 'Você chegou ao limite. '}
        <Link href="/planos" onClick={() => clique('limite_free', '/planos')}>Ver planos</Link>
      </p>
    </div>
  )
}

// ─── Continuar ticando ──────────────────────────────────────────────────────

/** Logo do set quando existe; senao a sigla em gradiente. `tam` escolhe a caixa grande ou a mini. */
function LogoSet({ s }: { s: SetTicar }) {
  return s.logo_url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className="hm-tklogo" src={s.logo_url} alt={`Logo do set ${nomeDoSet(s)}`} loading="lazy" />
    : <span className="hm-tkcode" aria-label={`Set ${nomeDoSet(s)}`}>{String(s.set_id).toUpperCase().slice(0, 5)}</span>
}

export function ContinuarTicando({ sets }: { sets: SetTicar[] }) {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('continuar_ticando')
  if (sets.length === 0) return null
  const [primeiro, ...outros] = sets
  const destino = (s: SetTicar) => `/minha-colecao/por-set/${encodeURIComponent(s.set_id)}`
  const pct = percentual(primeiro.tenho, Number(primeiro.total))
  const cheios = Math.floor(pct / 10)
  const meio = pct % 10 >= 5
  return (
    <section className="hm-pal hm-a1 hm-o5" ref={ref}>
      <div className="hm-kk"><IconCollection size={14} /> Continuar ticando</div>
      <div className="hm-tkm">
        <LogoSet s={primeiro} />
        <div className="hm-tki">
          <span className="hm-pct">{pct}<small>%</small></span>
          <b className="hm-nm">{nomeDoSet(primeiro)}</b>
          <span className="hm-sub">{primeiro.tenho} de {primeiro.total} cartas</span>
        </div>
      </div>
      <div className="hm-sg10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        {Array.from({ length: 10 }, (_, i) => <i key={i} className={i < cheios ? 'hm-on' : i === cheios && meio ? 'hm-half' : ''} />)}
      </div>
      <div className="hm-tkf">
        <Link href={destino(primeiro)} className="hm-b hm-b-soft hm-b-sm" onClick={() => clique('continuar_ticando', 'set')}>Continuar</Link>
        {outros.length > 0 && (
          <div className="hm-minis">
            {outros.slice(0, 2).map(s => (
              <Link key={s.set_id} href={destino(s)} className="hm-mini" aria-label={`${nomeDoSet(s)}, ${percentual(s.tenho, Number(s.total))}%`} onClick={() => clique('continuar_ticando', 'outro_set')}>
                {s.logo_url
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={s.logo_url} alt="" loading="lazy" />
                  : <span className="hm-sigla">{String(s.set_id).toUpperCase().slice(0, 4)}</span>}
                <b>{percentual(s.tenho, Number(s.total))}%</b>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

// ─── Ferramentas, servicos e rodape ─────────────────────────────────────────

export function Ferramentas() {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('ferramentas')
  const itens = [
    { href: '/minha-colecao?adicionar=por-set', nome: 'Ticar por set', sub: 'Marque o que você tem', img: ATIVOS.adesivos.colecao, cls: 'hm-t1' },
    { href: '/centralizacao', nome: 'Medir centralização', sub: 'Confira antes de graduar', img: ATIVOS.adesivos.scan, cls: 'hm-t2' },
    { href: '/pre-grading', nome: 'Pré-grading', sub: 'Nota estimada pelas fotos', img: ATIVOS.adesivos.dashboard, cls: 'hm-t3' },
    { href: '/master-sets', nome: 'Master Sets', sub: 'Monte o set completo', img: ATIVOS.adesivos.sets, cls: 'hm-t4' },
  ]
  return (
    <section className="hm-o8 hm-sec" ref={ref}>
      <div className="hm-sh"><span className="hm-kk"><IconCentralizacao size={14} /> Para a sua coleção</span></div>
      <div className="hm-tls">
        {itens.map(({ href, nome, sub, img, cls }) => (
          <Link key={href} href={href} className={`hm-tl ${cls}`} onClick={() => clique('ferramentas', href)}>
            <span className="hm-go"><IconChevronRight size={16} /></span>
            <Image className="hm-stk" src={img} alt="" width={76} height={76} />
            <span><b>{nome}</b><small>{sub}</small></span>
          </Link>
        ))}
      </div>
    </section>
  )
}

export function Servicos() {
  const clique = useCliqueHome()
  const ref = useVistoBloco<HTMLElement>('servicos')
  // O preco vem de lib/servicos (nunca cravado na tela). Sem tabela de precos, a linha vai sem o valor.
  const linhas = [
    { href: '/restauracao-de-cartas', nome: 'Restauração de cartas', sub: 'Orçamento grátis pelas fotos', preco: PRECOS ? rotuloPreco('restauracao', PRECOS.restauracao) : null, pagina: ATIVOS.relatorioRestauracao },
    { href: '/pre-grading', nome: 'Pré-grading', sub: 'Nota estimada antes de graduar', preco: PRECOS ? `${rotuloPreco('pre_grading', PRECOS.preGrading)} por carta` : null, pagina: ATIVOS.relatorioPreGrading },
  ]
  return (
    <section className="hm-pal hm-q hm-o10" ref={ref}>
      <div className="hm-kk hm-kk-m"><IconRestauro size={14} /> Serviços de bancada</div>
      <div className="hm-rows" style={{ marginBlock: '-2px 0' }}>
        {linhas.map(l => (
          <Link key={l.href} href={l.href} className="hm-svr" onClick={() => clique('servicos', l.href)}>
            <Image className="hm-pg" src={l.pagina} alt="" width={46} height={65} />
            <span className="hm-tx">
              <b>{l.nome}</b>
              <span className="hm-sub">{l.sub}</span>
              {l.preco && <span><span className="hm-pillp">{l.preco}</span></span>}
            </span>
            <IconChevronRight size={16} style={{ color: 'var(--bx-text-3)', flex: 'none' }} />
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
    <div className="hm-links hm-only-m hm-o13">
      {itens.map(i => <Link key={i.href} href={i.href} onClick={() => clique('rodape', i.href)}>{i.nome}</Link>)}
    </div>
  )
}
