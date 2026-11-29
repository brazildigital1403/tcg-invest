'use client'

/**
 * Home interna da Bynx: rota /dashboard-financeiro, aba "Inicio" (a rota NAO muda: link de e-mail e SEO).
 *
 * ★ 29/11/2026: o dashboard financeiro virou HOME de portal (cockpit do colecionador). Mockup aprovado
 * pelo Du (direcao A, Cockpit; https://claude.ai/artifact/UzYgyVyTw7VzMosUVaGMkW) e abre para TODOS os
 * planos: o corte por plano da tela inteira acabou. Gate so DENTRO de modulo, como convite (o Historico).
 * O dashboard antigo (grafico por carta, mais valiosas, altas e baixas, transacoes) ficou em
 * components/home/HistoricoLegado.tsx, montado so quando a pessoa abre o Historico e tem plano pago.
 *
 * ABERTURA = 5 leituras pequenas em paralelo (usuario, contagem de cartas, ultimos snapshots de
 * patrimonio, avisos nao lidos, sets em andamento). Tudo o que fica mais abaixo (mercado, meta, Club,
 * blog, historico) so busca quando chega perto da tela (HomeLazy). Falha de bloco opcional esconde o
 * bloco; nunca vira "voce nao tem X".
 *
 * O patrimonio da faixa vem do ULTIMO SNAPSHOT diario (portfolio_history, 1 linha por dia, so do dono pela
 * RLS), com a data escrita: ele ignora a cotacao USD/EUR e tem ate 24 h de atraso, ao contrario da Minha
 * Colecao, que calcula ao vivo. A variacao de 7 dias so aparece se nenhuma carta entrou depois do ponto
 * de comparacao (o snapshot guarda so o valor, nao a contagem).
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import AppLayout from '@/components/ui/AppLayout'
import AddCardModal from '@/components/dashboard/AddCardModal'
import AvisoRecebimentoPessoa from '@/components/marketplace/AvisoRecebimentoPessoa'
import { resolvePlan } from '@/lib/plan'
import { ENFORCEMENT_ATIVO } from '@/lib/checkCardLimit'
import {
  primeiroNome, pontoBase, variacaoSete, montarFila, setsEmAndamento, faixaDeCartas,
  type PontoSerie, type AvisoCru, type ItemFila, type SetTicar,
} from '@/lib/home'
import { HOME_CSS } from '@/components/home/homeCss'
import {
  HomeCtx, Saudacao, Acoes, Faixa, Fila, ProximoPasso, LimiteFree, ContinuarTicando, Ferramentas, Servicos, Rodape,
} from '@/components/home/HomeBlocos'
import { EmMovimento, MetaProxima, ClubCard, BlogCard, HistoricoBloco } from '@/components/home/HomeLazy'

const CHAVE_PASSO_DISPENSADO = 'bx_home_proximo_passo_dispensado'

type Dados = {
  nome: string
  tier: string
  completo: boolean
  limite: number
  cartas: number
  serie: PontoSerie[]
  avisos: AvisoCru[]
  sets: SetTicar[]
  cartasNovasNaJanela: number
}

export default function InicioPage() {
  const [userId, setUserId] = useState<string | null>(null)
  const [dados, setDados] = useState<Dados | null>(null)
  const [erro, setErro] = useState(false)
  const [modalAdicionar, setModalAdicionar] = useState(false)
  const [passoDispensado, setPassoDispensado] = useState(false)

  useEffect(() => {
    try { setPassoDispensado(localStorage.getItem(CHAVE_PASSO_DISPENSADO) === '1') } catch { /* sem storage, o cartao so volta a cada visita */ }
  }, [])

  const carregar = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser()
    const uid = auth.user?.id
    if (!uid) { window.location.href = '/login'; return }
    setUserId(uid)

    const [u, c, h, n, s] = await Promise.all([
      supabase.from('users').select('name, is_pro, plano, pro_expira_em, trial_expires_at').eq('id', uid).maybeSingle(),
      supabase.from('user_cards').select('id', { count: 'exact', head: true }).eq('user_id', uid),
      supabase.from('portfolio_history').select('valor, recorded_at').eq('user_id', uid).order('recorded_at', { ascending: false }).limit(35),
      supabase.from('notifications').select('id, type, title, message, created_at, data').eq('user_id', uid).eq('read', false).order('created_at', { ascending: false }).limit(20),
      supabase.rpc('colecao_meus_sets', { p_limite: 8 }),
    ])

    // Sem o cadastro ou sem a contagem, a Home nao consegue decidir nem o estado inicial: acusa erro com saida.
    if (c.error) { setErro(true); return }

    const plano = resolvePlan((u.data as any) || null)
    const serie: PontoSerie[] = ((h.data as any[]) || []).map(p => ({ valor: Number(p.valor), recorded_at: String(p.recorded_at) }))

    // Carta que entrou depois do ponto de comparacao: sem isso a "alta" de 7 dias seria so compra.
    let cartasNovas = 0
    const base = pontoBase(serie)
    if (base) {
      const { count } = await supabase.from('user_cards').select('id', { count: 'exact', head: true }).eq('user_id', uid).gte('created_at', `${base.recorded_at}T00:00:00Z`)
      cartasNovas = count || 0
    }

    const limiteBruto = plano.caps.limiteCartas
    setDados({
      nome: primeiroNome((u.data as any)?.name),
      tier: plano.isTrial ? 'trial' : plano.tier,
      completo: plano.isPaid || plano.isPro,
      limite: !plano.isTrial && plano.tier === 'free' && Number.isFinite(limiteBruto) ? limiteBruto : Infinity,
      cartas: c.count || 0,
      serie,
      avisos: ((n.data as any[]) || []) as AvisoCru[],
      sets: s.error ? [] : (Array.isArray(s.data) ? (s.data as SetTicar[]) : []),
      cartasNovasNaJanela: cartasNovas,
    })
  }, [])

  useEffect(() => { carregar() }, [carregar])

  const fila = useMemo(() => (dados ? montarFila(dados.avisos) : []), [dados])
  const setsAndamento = useMemo(() => (dados ? setsEmAndamento(dados.sets, 3) : []), [dados])
  const variacao = useMemo(() => (dados ? variacaoSete(dados.serie, dados.cartasNovasNaJanela) : null), [dados])
  const ctx = useMemo(() => ({ plano: dados?.tier || 'free', faixaCartas: faixaDeCartas(dados?.cartas || 0) }), [dados])

  const abrirAviso = useCallback((item: ItemFila) => {
    // Marca como lido ao tocar (igual ao sino) e tira da fila na hora; se a gravacao falhar, o aviso volta no proximo carregamento.
    supabase.from('notifications').update({ read: true }).in('id', item.ids).then(() => {})
    setDados(d => (d ? { ...d, avisos: d.avisos.filter(a => !item.ids.includes(a.id)) } : d))
  }, [])

  const dispensarPasso = useCallback(() => {
    setPassoDispensado(true)
    try { localStorage.setItem(CHAVE_PASSO_DISPENSADO, '1') } catch { /* sem storage, volta na proxima visita */ }
  }, [])

  const abrirModal = useCallback(() => setModalAdicionar(true), [])

  // ── Estados da pagina ────────────────────────────────────────────────────
  if (erro) {
    return (
      <AppLayout>
        <style>{HOME_CSS}</style>
        <div className="hm">
          <div className="hm-t" style={{ alignItems: 'flex-start' }}>
            <h3 style={{ fontSize: 16, fontWeight: 800 }}>Não conseguimos abrir o seu início agora</h3>
            <p className="hm-sub">Os seus dados estão guardados. Tente de novo em instantes.</p>
            <button type="button" className="hm-b p" onClick={() => { setErro(false); carregar() }}>Tentar de novo</button>
          </div>
        </div>
      </AppLayout>
    )
  }

  if (!dados) {
    return (
      <AppLayout>
        <style>{HOME_CSS}</style>
        <div className="hm">
          <div className="hm-grid" aria-busy="true" aria-label="Carregando o início">
            <div className="hm-skel hm-full" style={{ height: 34, width: 180 }} />
            <div className="hm-skel hm-full" style={{ height: 150 }} />
            <div className="hm-main">
              <div className="hm-skel" style={{ height: 120 }} />
              <div className="hm-skel" style={{ height: 120 }} />
            </div>
            <div className="hm-rail">
              <div className="hm-skel" style={{ height: 120 }} />
              <div className="hm-skel" style={{ height: 120 }} />
            </div>
          </div>
        </div>
      </AppLayout>
    )
  }

  const novo = dados.cartas === 0
  const mostrarLimite = ENFORCEMENT_ATIVO && Number.isFinite(dados.limite) && dados.cartas >= Math.ceil(dados.limite * 0.7)

  return (
    <AppLayout>
      <style>{HOME_CSS}</style>
      <HomeCtx.Provider value={ctx}>
        <div className="hm">
          {/* ★ Acima de tudo de proposito (era assim no dashboard antigo): quem tem carta no ar sem poder vender precisa
              ler isso antes do resto. Esconde-se sozinha para quem tem loja, quem ja recebe e quem nao anuncia. */}
          <AvisoRecebimentoPessoa userId={userId} />

          <div className="hm-grid">
            <Saudacao nome={dados.nome} novo={novo} onAdicionar={abrirModal} />
            {!novo && <Faixa cartas={dados.cartas} serie={dados.serie} variacao={variacao} />}

            <div className="hm-main">
              {!novo && <Acoes onAdicionar={abrirModal} />}
              <div className="hm-duo">
                {!novo && <ContinuarTicando sets={setsAndamento} />}
                <MetaProxima cartas={dados.cartas} />
              </div>
              <EmMovimento />
              <HistoricoBloco completo={dados.completo} serie={dados.serie} />
              <BlogCard />
            </div>

            <div className="hm-rail">
              {novo
                ? (!passoDispensado && <ProximoPasso onAdicionar={abrirModal} onDispensar={dispensarPasso} />)
                : <Fila itens={fila} onAbrir={abrirAviso} />}
              {mostrarLimite && <LimiteFree total={dados.cartas} limite={dados.limite} />}
              <Ferramentas />
              <ClubCard />
              <Servicos />
            </div>

            <Rodape />
          </div>
        </div>
      </HomeCtx.Provider>

      {modalAdicionar && userId && (
        <AddCardModal userId={userId} onClose={() => setModalAdicionar(false)} onAdded={() => window.location.reload()} />
      )}
    </AppLayout>
  )
}
