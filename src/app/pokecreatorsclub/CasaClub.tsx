'use client'

// Casa do Club (wireframe aprovado em 05/11/2026, quadros C01 a C10 e D1/D2).
// Uma tarefa por vez no topo e as frentes logo abaixo. A casa nunca mostra o par
// do sorteio, porque criador grava a tela: o @ so existe dentro da sala.
//
// Nova frente entra como mais um cartao, sem "em breve".

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { useAuthModal } from '@/components/auth/AuthModalProvider'
import {
  AMIGO_SECRETO_SLUG, dataCurta, dataHora, type EdicaoPublica, type MinhaSala,
} from '@/lib/amigoSecreto'
import { instagramUrl, ordenarProximos, quandoTexto, type ListaAniversarios } from '@/lib/pcc/aniversarios'
import { AGENDA, ALBUM, AMIGO_SECRETO, AMIGO_SECRETO_SALA, ANIVERSARIANTES, AVISOS, CLUB, FEED, agendaEvento, avisoUrl } from '@/lib/pcc/rotas'
import { diaMes, diasAtePrazo, ehNovo, pedeResposta, prazoPassou, ultimaVisita, type Aviso, type ListaAvisos } from '@/lib/pcc/avisos'
import { TIPOS, horaCurta, momento, type Evento, type ListaAgenda } from '@/lib/pcc/agenda'
import { hojeBrasilia } from '@/lib/pcc/datas'
import type { CadastroClub } from '@/lib/pcc/membro'
import { proximos as proximosEventos } from './agenda/comum'
import { AS_CSS, Ico, LOGO_PCC, SELOS } from './amigo-secreto/estilo'
import { Rosto } from './aniversariantes/AniversariantesClient'
import EntrarClub from './EntrarClub'
import TrendsClub from './TrendsClub'
import BatalhaClub from './BatalhaClub'
import TorneioClub from './TorneioClub'
import { TrilhoVenda, useVitrine } from './_comum/vendas'
import { escolher, novosUsados, ofertasTorneio, type ItemVenda } from '@/lib/pcc/ofertas'
import { TORNEIO } from '@/lib/pcc/torneio'
import VideosClub from './VideosClub'
import type { Trend } from '@/lib/pcc/trends'
import type { VideoClub } from '@/lib/pcc/videos'
import { carregarAlbum, carregarEstante, missaoDe, nn, type AlbumMinha, type CartaAlbum, type Estante } from '@/lib/pcc/album'
import FaixaAlbum, { FAIXA_CSS } from './album/FaixaAlbum'
import { CARTA_CSS, CartaVerso } from './album/CartaClub'
import { FOLHAS_CSS, FolhaVirar } from './album/FolhasAlbum'

// Tarefa leva a um endereço (href) ou abre algo na própria casa (acao). Com `carta`, a tarefa
// mostra o verso da carta nova que está esperando para ser virada.
type Tarefa = { titulo: string; texto: string; botao: string; href?: string; acao?: () => void; carta?: CartaAlbum }

/** Carta nova esperando: "Você ganhou uma carta" (ou várias). O botão abre a folha de virar na própria casa. */
function tarefaDaCarta(novas: CartaAlbum[], abrir: () => void): Tarefa {
  const c = novas[0]
  const m = missaoDe(c)
  if (novas.length === 1) {
    return { titulo: 'Você ganhou uma carta', texto: `Carta ${nn(c.numero)}${m ? `, ${m.titulo}` : ''}, está esperando para ser virada.`, botao: 'Virar a carta', acao: abrir, carta: c }
  }
  return { titulo: `Você ganhou ${novas.length} cartas`, texto: 'Elas chegaram fechadas. Toque para virar.', botao: 'Virar as cartas', acao: abrir, carta: c }
}

/** Tarefas da pessoa no Amigo Secreto, da mais urgente para a menos urgente. */
function tarefasDe(sala: MinhaSala | null): Tarefa[] {
  if (!sala || !sala.inscrito) return []
  const { eu, tirou, recebo, estado } = sala
  if (estado === 'inscricoes') {
    if (eu.perfil_completo) return []
    const temEndereco = !!(eu.cep && eu.numero)
    const temDica = eu.me_surpreenda || !!(eu.desejo && eu.desejo.trim())
    const faltam = [temEndereco, temDica].filter(ok => !ok).length
    return [{ titulo: 'Falta completar seu perfil', texto: `Amigo Secreto: ${faltam === 1 ? 'falta 1' : `faltam ${faltam}`} de 3 itens.`, botao: 'Completar', href: AMIGO_SECRETO_SALA }]
  }
  if (estado === 'encerrado') return []
  const lista: Tarefa[] = []
  if (tirou && !eu.postado_em) lista.push({ titulo: 'Você tem um presente para enviar', texto: `Entrega até ${dataCurta(sala.postar_ate)}.`, botao: 'Ver', href: AMIGO_SECRETO_SALA })
  if (recebo?.postado_em && !eu.recebido_em) lista.push({ titulo: 'Seu presente chegou?', texto: 'Confirme só com o presente na mão.', botao: 'Confirmar', href: AMIGO_SECRETO_SALA })
  return lista
}

export default function CasaClub() {
  const { openLogin } = useAuthModal()
  // Blocos de venda da casa (29/11, pedido do Du): uma leitura e um sorteio por visita, e o "A venda no
  // Marketplace" nunca repete carta que o carrossel do Torneio ja mostra. O teto por vendedor e de cada bloco.
  const vitrine = useVitrine()
  const vendasCasa = useMemo(() => {
    if (!vitrine) return { torneio: [] as ItemVenda[], chegou: [] as ItemVenda[] }
    const usados = novosUsados()
    const torneio = ofertasTorneio(vitrine, usados, TORNEIO.sets)
    const setsTorneio = TORNEIO.sets as readonly string[]
    const chegou = escolher(vitrine, { filtro: i => !(i.set_id && setsTorneio.includes(i.set_id)), max: 8, min: 3, alternar: true },
      { ids: new Set(usados.ids), porVendedor: new Map() })
    return { torneio, chegou }
  }, [vitrine])
  const [logado, setLogado] = useState<boolean | undefined>(undefined)
  const [nome, setNome] = useState('')
  // Cadastro no Club: undefined = ainda lendo, null = sem resposta (segue o que a casa ja sabia).
  const [cadastro, setCadastro] = useState<CadastroClub | null | undefined>(undefined)
  const [folhaEntrar, setFolhaEntrar] = useState(false)
  const [edicao, setEdicao] = useState<EdicaoPublica | null | undefined>(undefined)
  const [sala, setSala] = useState<MinhaSala | null>(null)
  const [aniv, setAniv] = useState<ListaAniversarios | null>(null)
  const [agenda, setAgenda] = useState<ListaAgenda | null>(null)
  const [avisos, setAvisos] = useState<ListaAvisos | null>(null)
  // Ultima vez que a pessoa abriu a lista de Avisos (no navegador): o que veio depois e novo.
  const [vistoAvisos, setVistoAvisos] = useState<number | null>(null)
  const [falhou, setFalhou] = useState(false)
  // Trends sao publicas (a home e aberta): carregam para todo mundo, sem depender do login.
  const [trends, setTrends] = useState<Trend[] | null>(null)
  const [videos, setVideos] = useState<VideoClub[] | null>(null)
  // Album do Club (19/11/2026): so existe para membro e so quando ha edicao aberta. Se a leitura
  // falhar (ou a funcao ainda nao existir), a casa segue sem a faixa e sem a tarefa.
  const [album, setAlbum] = useState<AlbumMinha | null>(null)
  // A estante (Fase 2): os capitulos abertos alem da Base. Sem resposta, a casa fica como na Fase 1.
  const [estante, setEstante] = useState<Estante | null>(null)
  const [folhaVirar, setFolhaVirar] = useState(false)
  const fecharVirar = useCallback(() => setFolhaVirar(false), [])
  // Estável de propósito: o modal de entrada agora faz a casa renderizar de novo enquanto está aberto
  // (o álbum chega, a carta vira), e um onFechar novo a cada render faz a folha puxar o foco de volta.
  const fecharEntrar = useCallback(() => setFolhaEntrar(false), [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setLogado(!!data.session); setNome(String(data.session?.user.user_metadata?.name || '')) })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setLogado(!!s); setNome(String(s?.user.user_metadata?.name || '')) })
    return () => sub.subscription.unsubscribe()
  }, [])

  const carregar = useCallback(async () => {
    if (logado === undefined) return
    setFalhou(false)
    // Cada leitura recomeça do zero: o cadastro de antes do login (ou de outra conta) não vale para esta sessão,
    // e sem isso um membro veria por um instante o cartão de entrar depois de logar.
    setCadastro(undefined)
    // Agenda: de hoje ate 400 dias (o teto do banco). Se falhar, o cartao fica
    // sem a linha "Proximo" e a casa nao acusa falha: nao e tarefa da pessoa.
    const hoje = hojeBrasilia()
    const ate = new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia + 398)).toISOString().slice(0, 10)
    const [e, m, a, g, av, c, al, est] = await Promise.all([
      supabase.rpc('amigo_secreto_edicao_publica', { p_slug: AMIGO_SECRETO_SLUG }),
      logado ? supabase.rpc('amigo_secreto_meu', { p_slug: AMIGO_SECRETO_SLUG }) : Promise.resolve({ data: null, error: null }),
      logado ? supabase.rpc('club_aniversarios_lista') : Promise.resolve({ data: null, error: null }),
      // Comeca ontem: a live que vira o dia ainda esta "agora" depois da meia-noite.
      logado ? supabase.rpc('club_agenda_lista', { p_de: new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia - 1)).toISOString().slice(0, 10), p_ate: ate }) : Promise.resolve({ data: null, error: null }),
      logado ? supabase.rpc('club_avisos_lista') : Promise.resolve({ data: null, error: null }),
      logado ? supabase.rpc('club_meu_cadastro') : Promise.resolve({ data: null, error: null }),
      // A leitura do album tambem confere as missoes automaticas (grava as cartas que a pessoa ja merece).
      logado ? carregarAlbum() : Promise.resolve({ album: null, erro: null }),
      logado ? carregarEstante() : Promise.resolve(null),
    ])
    // Cadastro no Club: como a Agenda, falha nao acusa erro na casa; sem resposta, vale o que a casa ja sabia.
    setCadastro(c.error ? null : (c.data as CadastroClub | null) ?? null)
    // Album: nao e tarefa de ninguem se falhar (membro sem edicao aberta, funcao ausente, rede): so some a faixa.
    setAlbum(al.album)
    setEstante(est)
    setAgenda(g.error ? null : (g.data as ListaAgenda | null) ?? null)
    // Avisos: como a Agenda, falha nao acusa erro na casa; o cartao fica sem a linha.
    setAvisos(av.error ? null : (av.data as ListaAvisos | null) ?? null)
    setVistoAvisos(ultimaVisita())
    if (e.error) { setFalhou(true); setEdicao(null) } else setEdicao((e.data as EdicaoPublica | null) ?? null)
    if (m.error) { setFalhou(true); setSala(null) } else setSala((m.data as MinhaSala | null) ?? null)
    if (a.error) { setFalhou(true); setAniv(null) } else setAniv((a.data as ListaAniversarios | null) ?? null)
  }, [logado])

  useEffect(() => { carregar() }, [carregar])

  useEffect(() => {
    // Se a leitura falhar, a home segue sem a secao (nao e tarefa de ninguem).
    supabase.rpc('club_trends_lista').then(({ data, error }) => { if (!error && Array.isArray(data)) setTrends(data as Trend[]) })
    supabase.rpc('club_videos_lista').then(({ data, error }) => { if (!error && Array.isArray(data)) setVideos(data as VideoClub[]) })
  }, [])

  const inscrito = !!sala?.inscrito
  const proximos = ordenarProximos(aniv?.lista || [])
  const naLista = !!aniv?.lista.some(p => p.eu)
  // Membro: o que o banco diz (club_membros); sem resposta, quem ja esta no Amigo Secreto ou nos Aniversariantes.
  const membro = cadastro ? cadastro.membro : inscrito || naLista
  const faltaArroba = !!cadastro?.faltam.includes('instagram')
  // Quem nao esta logado, quem ainda nao e membro e quem e membro mas esta sem @ ve a missao de entrar.
  const precisaEntrar = logado === false || (logado === true && cadastro !== undefined && (!membro || faltaArroba))
  const abrirEntrar = useCallback(() => { if (precisaEntrar) setFolhaEntrar(true) }, [precisaEntrar])
  const tarefas = tarefasDe(sala)
  // Enquete de aviso sem o voto da pessoa, com 3 dias ou menos de prazo, vira tarefa (wireframe C15).
  for (const a of avisos?.avisos || []) {
    if (pedeResposta(a) && a.prazo_em && !prazoPassou(a) && diasAtePrazo(a.prazo_em) <= 3) {
      tarefas.push({ titulo: a.enquete!.pergunta, texto: `Avisos · ${a.titulo} · até ${diaMes(a.prazo_em)}.`, botao: 'Responder', href: avisoUrl(a.slug) })
    }
  }
  if (aniv && !naLista) tarefas.push({ titulo: 'Coloque sua data', texto: 'Aniversariantes: só dia e mês.', botao: 'Entrar na lista', href: ANIVERSARIANTES })
  // Entrar no Club vem antes das outras tarefas: e o primeiro passo (mockup aprovado em 18/11).
  if (precisaEntrar) {
    tarefas.unshift(logado === false
      ? { titulo: 'Entre no Club', texto: 'Entre na sua conta e confirme o seu @ do Instagram.', botao: 'Entrar no Club', acao: () => openLogin({ next: `${CLUB}?entrar=1`, cta: 'Entrar no Club' }) }
      : membro
        ? { titulo: 'Falta o seu @ do Instagram', texto: 'Complete o cadastro do Club.', botao: 'Completar', acao: () => setFolhaEntrar(true) }
        : { titulo: 'Entre no Club', texto: 'Confirme o seu @ do Instagram. Leva um minuto.', botao: 'Entrar no Club', acao: () => setFolhaEntrar(true) })
  }
  // Carta nova esperando para ser virada: logo depois da missao de entrar, antes das demais tarefas.
  const cartasNovas = (album?.cartas || []).filter(c => c.estado === 'nova')
  if (cartasNovas.length) tarefas.splice(precisaEntrar ? 1 : 0, 0, tarefaDaCarta(cartasNovas, () => setFolhaVirar(true)))
  // Carta nova em capitulo: a folha de virar da casa e a da Base, entao aqui a tarefa leva ao capitulo.
  else {
    const cap = (estante?.edicoes ?? []).find(x => x.papel !== 'base' && !x.previa && x.novas > 0)
    if (cap) tarefas.splice(precisaEntrar ? 1 : 0, 0, {
      titulo: cap.novas === 1 ? 'Você ganhou uma carta' : `Você ganhou ${cap.novas} cartas`,
      texto: `${cap.titulo}: ${cap.novas === 1 ? 'ela chegou fechada' : 'elas chegaram fechadas'}. Toque para virar.`,
      botao: 'Abrir o capítulo', href: `${ALBUM}?c=${cap.slug}`,
    })
  }
  const tarefa = tarefas[0]
  const aniversarioHoje = proximos.filter(p => p.emDias === 0 && !p.eu)
  const proximoAniv = proximos.find(p => p.emDias > 0 && !p.eu)
  const encerrada = edicao?.estado === 'encerrado'
  const aberta = !!edicao && edicao.estado === 'inscricoes' && Date.parse(edicao.inscricoes_ate) > Date.now()
  const destino = inscrito ? AMIGO_SECRETO_SALA : AMIGO_SECRETO
  const hojeBr = hojeBrasilia()
  const eventos = proximosEventos(agenda?.eventos || [], hojeBr).filter(e => e.status === 'publicado')
  // Cartas "Hoje": evento antes do aniversario, no maximo duas no total (wireframe C12).
  const eventosHoje = eventos.filter(e => ['hoje', 'agora'].includes(momento(e, hojeBr))).slice(0, 2)
  const anivHojeVisiveis = aniversarioHoje.slice(0, Math.max(0, 2 - eventosHoje.length))
  const proximoEvento = eventos.find(e => !eventosHoje.includes(e)) || null

  return (
    <div className="as cl">
      <header className="as-top bx-gutter">
        <div className="as-wrap">
          <Link href={CLUB} className="as-logo-a" aria-label="Poké Creators Club"><Image src={LOGO_PCC} alt="" width={438} height={218} className="as-logo cl-logo" priority /></Link>
          {logado
            ? <Link href="/minha-conta" className="as-ib" aria-label="Minha conta"><Ico n="user" s={22} /></Link>
            : <button type="button" className="as-btn lnk sm cl-entrar" disabled={logado === undefined} onClick={() => openLogin({ next: CLUB, cta: 'Entrar no Club' })}>Entrar</button>}
        </div>
      </header>

      <main className="bx-gutter as-main-hero">
        <div className="as-wrap as-bd">
          {falhou && (
            <div className="as-note strong cl-falha" role="alert">
              <span>Não conseguimos carregar suas tarefas.</span>
              <button type="button" className="as-btn lnk sm" onClick={carregar}>Tentar de novo</button>
            </div>
          )}

          {tarefa && (
            <section className="as-mis" aria-label="Sua missão agora">
              <div className="as-eye"><Ico n="star" s={14} />Sua missão agora</div>
              {tarefa.carta
                ? (
                  <div className="cl-tcarta">
                    <div className="cl-vmini" aria-hidden="true"><CartaVerso carta={tarefa.carta} total={album?.total} tam="md" nova tilt /></div>
                    <div className="cl-tcarta-tx"><h2 className="as-h3">{tarefa.titulo}</h2><p className="as-meta">{tarefa.texto}</p></div>
                  </div>
                )
                : <><h2 className="as-h3">{tarefa.titulo}</h2><p className="as-meta">{tarefa.texto}</p></>}
              {tarefa.acao
                ? <button type="button" className="as-btn pri" onClick={tarefa.acao}>{tarefa.botao}</button>
                : <Link href={tarefa.href || CLUB} className="as-btn pri">{tarefa.botao}</Link>}
              {tarefas.length > 1 && <Link href={tarefas[1].href || CLUB} className="as-btn lnk">{tarefas.length === 2 ? 'Ver mais 1 tarefa' : `Ver mais ${tarefas.length - 1} tarefas`}</Link>}
            </section>
          )}

          {eventosHoje.map(e => (
            <section key={e.id} className="as-frente cl-hoje">
              <span className="as-chip fill">{momento(e, hojeBr) === 'agora' ? 'Acontecendo agora' : 'Hoje'}</span>
              <div className="as-meta">{TIPOS[e.tipo].rotulo}{e.hora_inicio ? ` · ${horaCurta(e.hora_inicio)}` : ''}{e.formato === 'online' ? ' · Online' : e.cidade ? ` · ${e.cidade}` : ''}</div>
              <div className="at cl-hoje-ev">{e.titulo}</div>
              <Link href={agendaEvento(e.slug)} className="as-btn pri">Ver evento</Link>
            </section>
          ))}

          {anivHojeVisiveis.map(p => (
            <section key={p.instagram} className="as-frente cl-hoje">
              <Rosto p={p} tam={64} />
              <div className="as-meta">Hoje é dia de</div>
              <div className="at">@{p.instagram}</div>
              <a className="as-btn pri" href={instagramUrl(p.instagram)} target="_blank" rel="noopener noreferrer">Dar parabéns</a>
              <div className="as-meta">Abre o Instagram</div>
            </section>
          ))}

          {/* Hero para todo mundo, membro tambem (pedido do Du, 05/11). */}
          <section className="cl-hero">
            <div className="cl-hero-tx">
              <Image src={LOGO_PCC} alt="Poké Creators Club" width={438} height={218} className="cl-marca" priority />
              <h1 className="as-h1">A casa do <em>Club</em></h1>
              <p className="as-p">O que o grupo faz junto, em um lugar só.</p>
            </div>
            <div className="cl-leque" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={CARTA_AMIGO_SECRETO} alt="" width={400} height={600} className="cl-carta" />
              <div className="as-verso"><Image src={LOGO_PCC} alt="" width={438} height={218} className="cl-verso-logo" /></div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={CARTA_ANIVERSARIANTES} alt="" width={400} height={600} className="cl-carta" />
            </div>
          </section>

          {edicao === undefined && <div className="as-card" aria-busy="true"><div className="as-k">Carregando o Club...</div></div>}

          {/* Frentes: uma linha so. No celular rola para o lado; no computador dividem a largura. */}
          {edicao !== undefined && !encerrada && (
            <div className="cl-frentes">
              <CartaoAmigoSecreto edicao={edicao} inscrito={inscrito} aberta={aberta} destaque={!tarefa} destino={destino} sala={sala} logado={!!logado} />
              <CartaoAvisos logado={!!logado} lista={avisos?.avisos || null} visto={vistoAvisos} />
              <CartaoFeed logado={!!logado} membro={!!cadastro?.membro && !!cadastro.instagram} />
              <CartaoAgenda logado={!!logado} carregou={!!agenda} hoje={eventosHoje[0] || null} proximo={proximoEvento} />
              <CartaoAniversariantes logado={!!logado} proximo={proximoAniv ? `Próximo: @${proximoAniv.instagram}, ${quandoTexto(proximoAniv.emDias)}.` : null} />
            </div>
          )}

          {encerrada && edicao && (
            <>
              <div className="cl-frentes">
                <CartaoAvisos logado={!!logado} lista={avisos?.avisos || null} visto={vistoAvisos} />
                <CartaoFeed logado={!!logado} membro={!!cadastro?.membro && !!cadastro.instagram} />
                <CartaoAgenda logado={!!logado} carregou={!!agenda} hoje={eventosHoje[0] || null} proximo={proximoEvento} />
                <CartaoAniversariantes logado={!!logado} proximo={proximoAniv ? `Próximo: @${proximoAniv.instagram}, ${quandoTexto(proximoAniv.emDias)}.` : null} />
              </div>
              <div className="as-k">Edições passadas</div>
              <div className="as-card cl-passadas">
                <Link href={destino} className="as-row">
                  <span className="l"><span className="as-verso cl-verso-mini" aria-hidden="true" /><span>Amigo Secreto<small>Edição encerrada · {dataCurta(edicao.revelacao_em)}</small></span></span>
                  <Ico n="chev" className="arr" />
                </Link>
              </div>
            </>
          )}

          {/* Faixa do Album (19/11/2026): entre as frentes e as Trends. So membro com edicao aberta. */}
          {album && <FaixaAlbum album={album} estante={estante} />}

          {/* 1o Torneio Online de TCG (27/11/2026): entre o Album e a Batalha; some sozinho depois do evento. */}
          <TorneioClub vendas={vendasCasa.torneio} />

          <BatalhaClub />

          <TrendsClub trends={trends} />

          {/* Marketplace (28/11/2026, automatico): o que chegou a venda, entre as Trends e os Videos. */}
          <ChegouClub itens={vendasCasa.chegou} />

          <VideosClub videos={videos} />

          <footer className="as-foot">
            <span>Poké Creators Club</span>
            <span><Link href="/termos">Termos</Link>·<Link href="/privacidade">Privacidade</Link></span>
          </footer>
        </div>
      </main>
      <Suspense fallback={null}><AbrirEntrarPelaUrl pronto={logado === true && cadastro !== undefined} abrir={abrirEntrar} /></Suspense>
      {folhaEntrar && <EntrarClub cadastro={cadastro ?? null} nome={nome} albumAntes={album} onFechar={fecharEntrar} onEntrou={setCadastro} onAlbum={setAlbum} />}
      {folhaVirar && album && <FolhaVirar album={album} onAlbum={setAlbum} onFechar={fecharVirar} />}
      <style>{AS_CSS + CL_CSS + (album ? CARTA_CSS + FOLHAS_CSS + FAIXA_CSS : '')}</style>
    </div>
  )
}

// Quem volta do login com ?entrar=1 cai direto no modal. useSearchParams fica num
// componente a parte, em Suspense, para a casa continuar estatica no build.
function AbrirEntrarPelaUrl({ pronto, abrir }: { pronto: boolean; abrir: () => void }) {
  const qp = useSearchParams()
  const router = useRouter()
  const quer = qp.get('entrar') === '1'
  const feito = useRef(false)
  useEffect(() => {
    if (!quer) { feito.current = false; return }
    if (!pronto || feito.current) return
    feito.current = true
    router.replace(CLUB, { scroll: false })
    abrir()
  }, [quer, pronto, abrir, router])
  return null
}

// Selos ilustrados das frentes (06/11, pedido do Du: "cara de Pokemon").
// Decorativos: o titulo do cartao ja diz o que e, por isso alt vazio.
const SELO_AMIGO_SECRETO = SELOS['amigo-secreto']
const SELO_ANIVERSARIANTES = SELOS.aniversariantes
const SELO_AGENDA = SELOS.agenda
const SELO_AVISOS = SELOS.avisos
const SELO_FEED = SELOS.feed
// Cartas ilustradas do leque do hero (06/11), proporcao 2:3.
const CARTA_AMIGO_SECRETO = '/pokecreatorsclub/carta-amigo-secreto.webp'
const CARTA_ANIVERSARIANTES = '/pokecreatorsclub/carta-aniversariantes.webp'

function Selo({ src, grande = false }: { src: string; grande?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={256} height={256} className={`cl-selo${grande ? ' g' : ''}`} />
}

// Agenda do Club (08/11/2026, wireframe C11 a C13). Selos das tres frentes
// trocados pelo Du em 08/11 (so os de baixo; as cartas do topo ficaram).
function CartaoAgenda({ logado, carregou, hoje, proximo }: { logado: boolean; carregou: boolean; hoje: Evento | null; proximo: Evento | null }) {
  const quando = (e: Evento) => {
    const [, mm, dd] = e.inicio_data.split('-')
    const fim = e.fim_data !== e.inicio_data ? ` a ${e.fim_data.slice(8, 10)}/${e.fim_data.slice(5, 7)}` : ''
    return `${dd}/${mm}${fim}${e.hora_inicio ? `, às ${horaCurta(e.hora_inicio)}` : ''}`
  }
  const linha = !logado || !carregou
    ? 'Lives, collabs, feiras e as datas do grupo.'
    : hoje ? `Hoje: ${hoje.titulo}${hoje.hora_inicio ? `, às ${horaCurta(hoje.hora_inicio)}` : ''}.`
    : proximo ? `Próximo: ${proximo.titulo}, ${quando(proximo)}.`
    : 'Nenhum evento marcado.'
  return (
    <section className="as-card cl-frente">
      <div className="cl-frente-g">
        <Selo src={SELO_AGENDA} />
        <div className="cl-frente-tx">
          <h2 className="as-h3">Agenda</h2>
          <p className="as-meta">{linha}</p>
        </div>
      </div>
      <Link href={AGENDA} className="as-btn">Ver agenda</Link>
    </section>
  )
}

// Avisos do Club (08/11/2026, wireframe C14). Selo ilustrado do Du (11/11).
// Fixado nunca ocupa a casa: a linha fala do
// mais recente que nao e fixado, ou de quantos chegaram desde a ultima visita.
function CartaoAvisos({ logado, lista, visto }: { logado: boolean; lista: Aviso[] | null; visto: number | null }) {
  const soltos = (lista || []).filter(a => !a.fixado)
  const novos = (lista || []).filter(a => ehNovo(a, visto)).length
  const linha = !logado || !lista
    ? 'Recados da organização do Club.'
    : novos > 0 ? (novos === 1 ? '1 aviso novo.' : `${novos} avisos novos.`)
    : soltos[0] ? `Último: ${soltos[0].titulo}.`
    : lista.length ? `Fixado: ${lista[0].titulo}.` : 'Nenhum aviso por enquanto.'
  return (
    <section className="as-card cl-frente">
      <div className="cl-frente-g">
        <Selo src={SELO_AVISOS} />
        <div className="cl-frente-tx">
          <h2 className="as-h3">Avisos</h2>
          <p className="as-meta">{linha}</p>
        </div>
      </div>
      <Link href={AVISOS} className="as-btn">Ver avisos</Link>
    </section>
  )
}

// "A venda no Marketplace" (28/11/2026, automatico, sem curadoria): itens compraveis sorteados a cada visita,
// alternando carta e produto, de 3 a 8, no maximo 2 por vendedor. Sem janela de dias: em 28/11 quase tudo dos
// ultimos 30 dias era de um vendedor so, e o teto por vendedor deixava o bloco abaixo do minimo. Nao repete as cartas
// do set do Torneio, que tem bloco proprio. Sem itens suficientes, some.
function ChegouClub({ itens }: { itens: ItemVenda[] }) {
  return <TrilhoVenda titulo="À venda no Marketplace" frase="Cartas e produtos à venda na Bynx, uma seleção nova a cada visita." itens={itens} bloco="casa_chegou" />
}

// Feed do Club (26/11/2026, wireframe v3 quadro 01; selo ilustrado do Du em 27/11). A linha nunca vira numero de pendencia: so diz se tem post novo para a pessoa.
function CartaoFeed({ logado, membro }: { logado: boolean; membro: boolean }) {
  const [novo, setNovo] = useState<boolean | null>(null)
  useEffect(() => {
    if (!logado || !membro) return
    let vivo = true
    supabase.rpc('club_feed_lista', { p_aba: 'para_ver', p_limite: 1 }).then(({ data, error }) => {
      if (vivo && !error) setNovo(((data as { itens?: unknown[] } | null)?.itens ?? []).length > 0)
    })
    return () => { vivo = false }
  }, [logado, membro])
  const linha = !logado || !membro || novo === null
    ? 'Os posts dos creators do Club, para descobrir e apoiar.'
    : novo ? 'Tem post novo no feed.' : 'Você passou por tudo o que está no feed.'
  return (
    <section className="as-card cl-frente">
      <div className="cl-frente-g">
        <Selo src={SELO_FEED} />
        <div className="cl-frente-tx">
          <h2 className="as-h3">Feed do Club</h2>
          <p className="as-meta">{linha}</p>
        </div>
      </div>
      <Link href={FEED} className="as-btn">Abrir o feed</Link>
    </section>
  )
}

function CartaoAniversariantes({ logado, proximo }: { logado: boolean; proximo: string | null }) {
  return (
    <section className="as-card cl-frente">
      <div className="cl-frente-g">
        <Selo src={SELO_ANIVERSARIANTES} />
        <div className="cl-frente-tx">
          <h2 className="as-h3">Aniversariantes</h2>
          <p className="as-meta">{logado && proximo ? proximo : 'Quem faz aniversário no Club.'}</p>
        </div>
      </div>
      <Link href={ANIVERSARIANTES} className="as-btn">Ver calendário</Link>
    </section>
  )
}

function CartaoAmigoSecreto({ edicao, inscrito, aberta, destaque, destino, sala, logado }: {
  edicao: EdicaoPublica | null; inscrito: boolean; aberta: boolean; destaque: boolean; destino: string; sala: MinhaSala | null; logado: boolean
}) {
  // Sem edicao (falha ao ler o banco): o cartao continua, so sem o estado.
  if (!edicao) {
    return (
      <section className="as-card cl-frente">
        <div className="cl-frente-g">
          <Selo src={SELO_AMIGO_SECRETO} />
          <div className="cl-frente-tx"><h2 className="as-h3">Amigo Secreto</h2><p className="as-meta">Troca de presentes em segredo.</p></div>
        </div>
        <Link href={destino} className="as-btn">Abrir</Link>
      </section>
    )
  }
  const completo = sala?.inscrito ? sala.eu.perfil_completo : false
  const chip = edicao.estado === 'inscricoes'
    ? (inscrito && completo ? 'Perfil pronto' : aberta ? 'Inscrições abertas' : 'Inscrições encerradas')
    : edicao.estado === 'sorteado' ? 'Sorteio feito' : 'Entregas'
  const linhaData = edicao.estado === 'inscricoes' ? `Sorteio em ${dataHora(edicao.sorteio_em)}.` : `Entrega até ${dataCurta(edicao.postar_ate)}.`
  const linha = inscrito ? linhaData : `Troca de presentes em segredo. ${linhaData}`
  const botao = inscrito ? 'Abrir a sala' : aberta ? (logado ? 'Abrir' : 'Participar') : 'Ver'
  const principal = destaque && !inscrito && aberta
  return (
    <section className={principal ? 'as-mis cl-frente' : 'as-card cl-frente'}>
      <div className="cl-frente-g">
        <Selo src={SELO_AMIGO_SECRETO} grande={principal} />
        <div className="cl-frente-tx">
          <span className={`as-chip${principal ? ' fill' : completo ? ' ok' : ''}`}>{chip}</span>
          <h2 className="as-h3">Amigo Secreto</h2>
          <p className="as-meta">{linha}</p>
        </div>
      </div>
      {inscrito ? (
        // Quem ja participa tambem volta para a landing (regras e datas), pedido do Du em 05/11.
        <div className="cl-acoes">
          <Link href={destino} className="as-btn pri">{botao}</Link>
          <Link href={AMIGO_SECRETO} className="as-btn">Regras e datas</Link>
        </div>
      ) : <Link href={destino} className={`as-btn${principal ? ' pri' : ''}`}>{botao}</Link>}
    </section>
  )
}

const CL_CSS = `
.cl-selo{width:88px;height:88px;flex:none;object-fit:contain;display:block}
.cl-selo.g{width:104px;height:104px}
.cl .as-logo.cl-logo{height:36px}
.cl-entrar{min-height:44px;padding:0 8px;margin-right:-4px}
.cl-falha{display:flex;align-items:center;justify-content:space-between;gap:8px}
.cl-falha .as-btn{flex:none}
.cl-hero{display:flex;flex-direction:column;gap:10px;padding:8px 0 4px}
.cl-hero-tx{display:flex;flex-direction:column;gap:10px;min-width:0}
.cl-marca{width:176px;height:auto;display:block;margin-left:-6px}
.cl-leque{display:none}
.cl-frente .as-verso{cursor:default}
.cl-frente .as-verso:hover{transform:none}
.cl-frente-g{display:flex;gap:14px;align-items:flex-start}
.cl-frente-tx{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.cl-frente .as-verso{width:84px}
.cl-frente .as-verso.sm{width:56px}
.cl-hoje{gap:8px;padding:18px 16px}
.cl-frentes{display:grid;grid-auto-flow:column;grid-auto-columns:min(284px,82vw);gap:12px;min-width:0;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;scroll-padding-inline:16px;margin-inline:-16px;padding:2px 16px 8px;scrollbar-width:none}
.cl-frentes::-webkit-scrollbar{display:none}
.cl-frentes>*{scroll-snap-align:start;min-width:0}
.cl-frente{display:flex;flex-direction:column;gap:12px}
.cl-frente-g{flex-direction:column;gap:10px}
.cl-frente .as-btn{margin-top:auto}
.cl-acoes .as-btn{padding:0 8px;font-size:13.5px;white-space:nowrap}
.cl-hoje-ev{font-size:20px;word-break:normal}
.cl-acoes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.cl-hoje .at{margin-top:0}
.cl-hoje .as-btn{width:100%}
.cl-passadas{padding:0 12px}
.cl-passadas .as-row{text-decoration:none;min-height:64px}
.cl-passadas .as-verso.cl-verso-mini{width:28px;border-radius:6px}
.cl-passadas .cl-verso-mini:before,.cl-passadas .cl-verso-mini:after{display:none}
.cl-verso-logo{position:relative;width:76%;height:auto;display:block}
@media (min-width:1024px){
  .cl .as-logo.cl-logo{height:40px}
  .cl-hero{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);column-gap:24px;align-items:center;padding:24px 0}
  .cl-marca{display:none}
  .cl-leque{display:flex;justify-content:center;align-items:center;padding:12px 0}
  .cl-leque > *{width:clamp(128px,13.4vw,172px);margin:0 -6px;flex:none}
  .cl-leque .as-verso{aspect-ratio:2/3}
  .cl-leque .cl-carta{height:auto;display:block}
  .cl-leque > :nth-child(1){transform:rotate(-10deg)}
  .cl-leque > :nth-child(2){position:relative;z-index:1}
  .cl-leque > :nth-child(3){transform:rotate(10deg)}
  .cl-frente{padding:20px}
  /* Uma linha so: as frentes dividem a largura (3 ou 4 colunas, conforme quantas houver). */
  .cl-frentes{grid-auto-columns:minmax(0,1fr);gap:16px;margin-inline:0;padding:0;overflow:visible;align-items:stretch}
  .cl-acoes{grid-template-columns:minmax(0,1fr);margin-top:auto}
  .cl-hoje{max-width:520px;width:100%;margin:0 auto}
}
`
