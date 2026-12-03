import { Resend } from 'resend'
import { enviarIsolando, type EmailLoteItem, type ResultadoEmail } from './email-lote'
import { createClient } from '@supabase/supabase-js'
import { formatarBRL } from './leilao'
import { prazoCurtoBrasilia } from './leilao-avisos'
import { urlHome as caminhoLeiloes, urlLote as caminhoLote, urlPagar as caminhoPagar } from './leilao-urls'
import { DIAS_AVISO_RECEBIMENTO, DIAS_RECLAMAR, DIAS_UTEIS_ENVIO } from './leilao-reclamacao'

const resend = new Resend(process.env.RESEND_API_KEY)
/** Remetente do transacional e da colecao (o motor da regua le daqui). */
export const FROM_PRODUTO = 'Bynx <noreply@bynx.gg>'
const FROM = FROM_PRODUTO

// ─── Padrao de ASSUNTO (nao fugir disso) ────────────────────────────────────
//
// 1) Email pro USUARIO  ->  `Assunto — Bynx.gg`
//    O sufixo fixa o dominio na cabeca de quem le, sem depender do remetente
//    (que muitos clientes de email escondem ou truncam).
//    Nao repetir "Bynx" no meio do texto: "Bem-vindo a Bynx — Bynx.gg" fica bobo.
//
// 2) Email INTERNO / operacional  ->  `[Bynx Setor] Assunto`
//    Prefixo por setor pra filtrar/buscar na caixa: Suporte, Contato, Sync,
//    Alerta. Esses NAO levam o sufixo — sao pra dentro de casa.

/**
 * Assunto e CABECALHO, nao HTML — nao leva escape de HTML (senao o usuario
 * veria "&amp;" no titulo). O que ele nao pode ter e quebra de linha: o
 * assunto do ticket vem de campo livre com `slice(0, 200)` e nada impede um
 * \n. A API do Resend codifica, mas normalizar aqui e barato e fecha a porta.
 */
function limparAssunto(texto: string): string {
  return String(texto ?? '').replace(/[\r\n]+/g, ' ').trim()
}

/** Assunto pro usuario final: `Assunto — Bynx.gg` */
/**
 * O primeiro nome, apresentavel.
 *
 * ★ POR QUE (08/09/2026): o cadastro guarda o nome como a pessoa digitou, e
 * muita gente digita TUDO EM MAIUSCULA. O padrao antigo era so
 * `nome.split(' ')[0]`, entao saia "Ola, GABRIELA." em email transacional --
 * visto no painel de entrega, num email real. Estava nos 30 templates, nao
 * so num.
 *
 * ★ So normaliza quando a palavra INTEIRA esta em uma caixa so. Nome com
 * maiuscula no meio ("McCarthy", "DiCaprio") foi digitado assim de proposito
 * e passa intacto -- capitalizar tudo cegamente estragaria esses.
 */
function primeiroNome(nome: string | null | undefined, fallback: string): string {
  const bruto = String(nome || '').trim().split(/\s+/)[0] || ''
  if (!bruto) return fallback
  const so1caixa = bruto === bruto.toUpperCase() || bruto === bruto.toLowerCase()
  if (!so1caixa) return bruto
  return bruto.charAt(0).toLocaleUpperCase('pt-BR') + bruto.slice(1).toLocaleLowerCase('pt-BR')
}

function subjUser(texto: string): string {
  return `${limparAssunto(texto)} — Bynx.gg`
}

/** Assunto interno: `[Bynx Setor] Assunto` */
function subjInterno(setor: 'Suporte' | 'Contato' | 'Sync' | 'Alerta' | 'Serviços', texto: string): string {
  return `[Bynx ${setor}] ${limparAssunto(texto)}`
}
const LOGO = 'https://bynx.gg/logo_BYNX.png'
import { textoComLinksHtml } from './textoComLinks'
import { ofertaEvento, precoComDesconto, brlOferta, PRECO_CHEIO, NOME_PLANO, type OfertaEventoId, type PlanoOferta } from './ofertasEvento'
import { APRESENTACAO_PARCERIA } from './parceriaMaterial'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://bynx.gg'
const FONT = "font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"

// ── Helper: adiciona UTM params em links de email ────────────────────────────
// Padrao: ?utm_source=email&utm_medium=<nurture|transactional>&utm_campaign=<X>&utm_content=<Y>
// Uso: addUtm(`${APP_URL}/minha-conta`, 'trial-2d', 'cta-button')

const UTM_NURTURE_CAMPAIGNS = new Set([
  'welcome', 'trial-2d', 'trial-1d', 'referral-activated', 'referral-engaged',
])

function addUtm(href: string, campaign: string, content?: string): string {
  try {
    const url = new URL(href)
    const medium = UTM_NURTURE_CAMPAIGNS.has(campaign) ? 'nurture' : 'transactional'
    url.searchParams.set('utm_source', 'email')
    url.searchParams.set('utm_medium', medium)
    url.searchParams.set('utm_campaign', campaign)
    if (content) url.searchParams.set('utm_content', content)
    return url.toString()
  } catch {
    return href  // fallback se URL invalida
  }
}


// ── Paletas ──────────────────────────────────────────────────────────────────
//
// Cores oficiais por contexto:
// - B2C (app principal — usuário Pro, Scan, Separadores, Trials, Tickets):
//     gradient laranja-vermelho '#f59e0b → #ef4444'
// - B2B (Loja — aprovação, suspensão, mudança de plano, ativação assinatura):
//     gradient base azul-roxo '#60a5fa → #a855f7' (Pro)
//     gradient premium '#a855f7 → #ec4899'
//
// Cores de link em emails B2B usam azul `#60a5fa` em vez de laranja.

const B2B_GRADIENT_PRO     = 'linear-gradient(135deg,#60a5fa,#a855f7)'
const B2B_GRADIENT_PREMIUM = 'linear-gradient(135deg,#a855f7,#ec4899)'
const B2B_LINK_COLOR       = '#60a5fa'

// ── Envio ─────────────────────────────────────────────────────────────────────
//
// ★ O SDK do Resend NAO LANCA em erro de API — ele devolve `{ data, error }`.
// Por isso todo `try/catch` e `.catch(console.error)` espalhado pelas rotas
// pegava so falha de REDE. E-mail rejeitado (endereco invalido, dominio nao
// verificado, rate limit, supressao) voltava em `error` e ninguem olhava:
// a Bynx nao tinha como saber que um e-mail nao chegou. Num negocio onde o
// e-mail entrega o Master Set, a confirmacao de pedido e a aprovacao de loja,
// falha silenciosa e o pior modo de falhar.
//
// Este helper existe pra isso: nenhum envio deve chamar `resend.emails.send`
// direto. Ele mantem a mesma forma de retorno, entao nenhum chamador quebra.
// ── Descadastro (so e-mail de RELACIONAMENTO) ───────────────────────────────
//
// Gmail e Yahoo exigem List-Unsubscribe + List-Unsubscribe-Post de quem manda
// volume (RFC 8058). Sem isso a entrega degrada sozinha com o tempo.
//
// ATENCAO: `{{{RESEND_UNSUBSCRIBE_URL}}}` NAO serve aqui. Aquela variavel e
// substituida so em BROADCAST (envio pra Audience). Neste arquivo tudo sai por
// `emails.send`, onde ela chegaria LITERAL na tela do usuario. Por isso a URL
// e nossa, com token proprio.
//
// Escopo e proposital: SO os 5 e-mails de relacionamento. Recibo, pedido,
// ticket, master set e loja NAO levam descadastro — ninguem pode optar por nao
// receber a confirmacao de uma compra que fez, e oferecer isso so cria o risco
// de a pessoa desligar o que ela precisa receber.

/**
 * ★ Host canonico, SEM www — obrigatorio no link de descadastro.
 *
 * `www.bynx.gg` responde 308 pra `bynx.gg`, e o um-clique do Gmail e um POST.
 * POST em cima de redirect e exatamente a armadilha que ja mordeu o webhook da
 * Stripe nesta casa: o cliente pode simplesmente nao seguir, e o descadastro
 * falha CALADO. Pior que nao ter: o provedor passa a ver um unsubscribe
 * quebrado, que e o que ele estava tentando garantir.
 *
 * Por isso nao uso APP_URL direto — ele pode vir com www do ambiente.
 * Medido em 27/07/2026: GET e POST em www devolvem 308.
 */
export const URL_CANONICA = APP_URL.replace('://www.', '://')

function supabaseEmail() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )
}

// ── Categorias e remetente de marketing (regua F0, cards #294 e #297) ───────
//
// Toda chamada de envio diz a CATEGORIA. Ela decide tres coisas:
//   - se o e-mail respeita preferencia (transacional nunca respeita: recibo,
//     pedido e suporte sempre chegam);
//   - se exige `marketing_aceito` (so mercado, novidades e radar -- o
//     checkbox do cadastro e o consentimento de mala direta);
//   - de qual dominio sai: marketing sai por news.bynx.gg, para a reputacao
//     de bynx.gg ficar so com o transacional (#297).
//
// `colecao` e relacionamento sobre a propria conta (boas-vindas, fim do
// teste, indicacao, regua da loja). Os 14 envios de relacionamento que ja
// existiam caem aqui por padrao, entao NADA muda para eles: continuam
// respeitando so o descadastro, mais o toggle de colecao (que nasce ligado).

export type CategoriaEmail = 'transacional' | 'colecao' | 'mercado' | 'novidades' | 'radar'
export type CategoriaMarketing = 'mercado' | 'novidades' | 'radar'

const CATEGORIAS_MARKETING: ReadonlySet<CategoriaEmail> = new Set<CategoriaEmail>(['mercado', 'novidades', 'radar'])

export function ehCategoriaMarketing(c: CategoriaEmail): c is CategoriaMarketing {
  return CATEGORIAS_MARKETING.has(c)
}

/**
 * Remetente das categorias de marketing. news.bynx.gg ja esta verificado no
 * Resend. ★ A regua inteira fala como A BYNX (regra de 08/10): remetente
 * "Bynx", resposta no suporte. So ticket/suporte segue pessoal.
 * ★ Ainda nao existe nenhum envio de marketing ligado -- isto e so a fundacao.
 */
export const FROM_MARKETING = 'Bynx <novidades@news.bynx.gg>'
export const REPLY_TO_MARKETING = 'suporte@bynx.gg'

/** Coluna de preferencia de cada categoria (transacional nao tem). */
const COLUNA_PREF: Record<Exclude<CategoriaEmail, 'transacional'>, string> = {
  colecao: 'email_pref_colecao',
  mercado: 'email_pref_mercado',
  novidades: 'email_pref_novidades',
  radar: 'email_pref_radar',
}

type EstadoEmail = {
  /** null quando o e-mail nao bate com nenhuma conta. */
  userId: string | null
  optOut: boolean
  url: string | null
  /** Pagina de preferencias sem login (mesmo token do descadastro). */
  prefsUrl: string | null
  marketingAceito: boolean
  /** null quando as colunas ainda nao existem (migration nao aplicada). */
  prefs: Record<Exclude<CategoriaEmail, 'transacional'>, boolean> | null
}

/**
 * Busca o estado de e-mail de um endereco: descadastro, consentimento e
 * preferencias.
 *
 * Em caso de erro devolve `optOut: false` e sem URL: preferimos mandar sem o
 * rodape a segurar um e-mail de COLECAO por causa de uma consulta que falhou.
 * Marketing e o contrario -- sem confirmar o consentimento, nao manda (ver
 * `enviarNurture`).
 *
 * ★ Tolerante a migration nao aplicada: se as colunas `email_pref_*` nao
 * existirem, cai na consulta antiga e devolve `prefs: null`. O codigo pode
 * subir antes da migration sem mudar nada.
 */
/** `ilike` sem curinga: `_` e `%` num e-mail casariam OUTRA conta. */
function semCuringa(email: string): string {
  return email.replace(/[\\%_]/g, (c) => `\\${c}`)
}

async function estadoEmail(email: string): Promise<EstadoEmail> {
  const vazio: EstadoEmail = { userId: null, optOut: false, url: null, prefsUrl: null, marketingAceito: false, prefs: null }
  try {
    const sb = supabaseEmail()
    const completo = await sb
      .from('users')
      .select('id, email_optout_nurture, unsubscribe_token, marketing_aceito, email_pref_colecao, email_pref_mercado, email_pref_novidades, email_pref_radar')
      .ilike('email', semCuringa(email))
      .limit(1)

    let u: any = completo.data?.[0]
    let temPrefs = !completo.error
    if (completo.error) {
      const legado = await sb
        .from('users')
        .select('id, email_optout_nurture, unsubscribe_token, marketing_aceito')
        .ilike('email', semCuringa(email))
        .limit(1)
      u = legado.data?.[0]
      temPrefs = false
    }
    if (!u) return vazio
    return {
      userId: u.id ?? null,
      optOut: !!u.email_optout_nurture,
      url: u.unsubscribe_token ? `${URL_CANONICA}/api/email/descadastrar?t=${u.unsubscribe_token}` : null,
      prefsUrl: u.unsubscribe_token ? `${URL_CANONICA}/email/preferencias?t=${u.unsubscribe_token}` : null,
      marketingAceito: u.marketing_aceito === true,
      prefs: temPrefs
        ? {
            colecao: u.email_pref_colecao !== false,
            mercado: u.email_pref_mercado !== false,
            novidades: u.email_pref_novidades !== false,
            radar: u.email_pref_radar !== false,
          }
        : null,
    }
  } catch (e: any) {
    console.warn('[email] nao consegui checar descadastro de', email, '-', e?.message)
    return vazio
  }
}

/** Rodape com o link, so pros e-mails de relacionamento. */
function rodapeDescadastro(url: string): string {
  return `<br/><br/>
      <span style="font-size:11px;line-height:1.6;color:#4b5563;">
        Você recebe este e-mail porque tem conta na Bynx.
        <a href="${url}" rel="noopener noreferrer nofollow" target="_blank" style="color:#8a8a8a;text-decoration:underline;">Descadastrar ou escolher o que recebo</a>.
      </span>`
}

/** Por que um e-mail de relacionamento nao saiu (vai para o log e o retorno). */
function motivoParaNaoEnviar(categoria: Exclude<CategoriaEmail, 'transacional'>, est: EstadoEmail): string | null {
  if (est.optOut) return 'optout'
  if (ehCategoriaMarketing(categoria)) {
    // Marketing exige consentimento CONFIRMADO. Conta nao achada ou consulta
    // que falhou = sem consentimento = nao manda.
    if (!est.userId) return 'sem_conta'
    if (!est.marketingAceito) return 'sem_marketing_aceito'
    // Sem as colunas ainda, nao ha como saber a escolha: nao manda.
    if (!est.prefs) return 'preferencia_indisponivel'
  }
  if (est.prefs && est.prefs[categoria] === false) return `pref_${categoria}_desligada`
  return null
}

/**
 * Envia e-mail de RELACIONAMENTO: respeita o opt-out, a preferencia da
 * categoria e (marketing) o consentimento; poe o rodape e os dois headers
 * que o Gmail/Yahoo pedem. Quem nao deve receber NAO recebe -- e o retorno
 * diz isso, em vez de fingir que enviou.
 */
async function enviarNurture(params: {
  from: string; to: string; subject: string
  /**
   * Recebe o rodape pra encaixar ANTES do fechamento do card. O segundo
   * argumento traz os links crus, para quem monta com `layoutRegua` (que tem
   * rodape proprio com Preferencias e Descadastrar).
   */
  montarHtml: (rodape: string, links: LinksRelacionamento | null) => string
  template: string
  /** Padrao `colecao`: nao muda nada para os envios que ja existiam. */
  categoria?: Exclude<CategoriaEmail, 'transacional'>
  trilha?: string
  campanha?: string
}) {
  const categoria = params.categoria ?? 'colecao'
  const est = await estadoEmail(params.to)
  const motivo = motivoParaNaoEnviar(categoria, est)
  if (motivo) {
    console.log(`[email] ${params.to} nao recebe "${params.subject}" (${categoria}): ${motivo}`)
    await registrarEnvio({
      userId: est.userId, email: params.to, template: params.template, categoria,
      trilha: params.trilha, campanha: params.campanha, resendId: null,
      status: 'pulado', meta: { motivo, assunto: params.subject },
    })
    return { data: null, error: null, puloPorOptOut: motivo === 'optout', puloMotivo: motivo } as any
  }

  const marketing = ehCategoriaMarketing(categoria)
  const url = est.url
  const links: LinksRelacionamento | null = url
    ? { descadastrar: url, preferencias: est.prefsUrl ?? `${URL_CANONICA}/minha-conta` }
    : null
  const html = params.montarHtml(url ? rodapeDescadastro(url) : '', links)
  return enviar({
    from: marketing ? FROM_MARKETING : params.from,
    replyTo: marketing ? REPLY_TO_MARKETING : undefined,
    to: params.to, subject: params.subject, html,
    headers: url
      ? {
          'List-Unsubscribe': `<${url}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        }
      : undefined,
    template: params.template, categoria, trilha: params.trilha, campanha: params.campanha,
    userId: est.userId,
  })
}

// ── Log de envio (email_envios, card #295) ──────────────────────────────────
//
// ★ BEST EFFORT, sempre. O log nunca derruba nem atrasa o envio por erro: o
// e-mail ja saiu (ou ja falhou) quando chegamos aqui. Sem a tabela (migration
// nao aplicada) o insert devolve erro, a gente avisa no log e segue.
//
// O Supabase JS nao lanca em erro de API -- devolve `{ error }`, igual o
// Resend. Por isso o `if (error)` alem do try/catch.

async function registrarEnvio(r: {
  userId?: string | null; email: string; template: string; categoria: CategoriaEmail
  trilha?: string; campanha?: string; resendId: string | null
  status: 'enviado' | 'falhou' | 'pulado'; meta?: Record<string, unknown>
}) {
  try {
    const { error } = await supabaseEmail().from('email_envios').insert({
      user_id: r.userId ?? null,
      email: r.email,
      template: r.template,
      trilha: r.trilha ?? null,
      categoria: r.categoria,
      campanha: r.campanha ?? null,
      resend_id: r.resendId,
      status: r.status,
      meta: r.meta ?? null,
    })
    if (error) console.warn(`[email] log de envio nao gravado (${r.template}): ${error.message}`)
  } catch (e: any) {
    console.warn(`[email] log de envio nao gravado (${r.template}): ${e?.message}`)
  }
}

async function enviar(params: {
  from: string; to: string | string[]; subject: string; html: string
  headers?: Record<string, string>
  replyTo?: string
  /** Nome estavel do template, para o log. */
  template: string
  /** Padrao `transacional`. */
  categoria?: CategoriaEmail
  trilha?: string
  campanha?: string
  userId?: string | null
}) {
  const { template, categoria = 'transacional', trilha, campanha, userId, replyTo, ...envio } = params
  const res = await resend.emails.send(replyTo ? { ...envio, replyTo } : envio)
  const para = Array.isArray(params.to) ? params.to.join(', ') : params.to
  if (res.error) {
    console.error(
      `[email] FALHA no envio para ${para} — "${params.subject}": ` +
      `${res.error.name ?? 'erro'}: ${res.error.message ?? JSON.stringify(res.error)}`
    )
  }
  await registrarEnvio({
    userId: userId ?? null,
    email: para,
    template, categoria, trilha, campanha,
    resendId: res.data?.id ?? null,
    status: res.error ? 'falhou' : 'enviado',
    meta: res.error
      ? { assunto: params.subject, erro: `${res.error.name ?? 'erro'}: ${res.error.message ?? ''}` }
      : { assunto: params.subject },
  })
  return res
}

// ── Layout base ───────────────────────────────────────────────────────────────

function baseLayout(content: string, preheader = '', rodapeExtra = '') {
  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <meta http-equiv="X-UA-Compatible" content="IE=edge"/>
  <meta name="x-apple-disable-message-reformatting"/>
  <title>Bynx</title>
  <!--[if mso]>
  <noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
  <style>td,th{font-family:Arial,sans-serif!important}v\:* {behavior:url(#default#VML)}o\:* {behavior:url(#default#VML)}</style>
  <![endif]-->
  <style>
    @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700;800&display=swap');
    body,table,td,a,h1,p{${FONT}}
    body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
    img{-ms-interpolation-mode:bicubic}
    body{margin:0!important;padding:0!important;background-color:#080a0f!important}
    @media only screen and (max-width:600px){.container{width:100%!important;padding:20px 12px!important}}
  </style>
</head>
<body style="margin:0;padding:0;background-color:#080a0f;" bgcolor="#080a0f">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>` : ''}

  <!-- Outer wrapper -->
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#080a0f" style="background-color:#080a0f;">
    <tr>
      <td align="center" style="padding:40px 16px;background-color:#080a0f;" bgcolor="#080a0f">

        <!-- Inner container -->
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;">

          <!-- Logo -->
          <tr>
            <td align="center" style="padding-bottom:32px;background-color:#080a0f;" bgcolor="#080a0f">
              <img src="${LOGO}" alt="Bynx" height="36" width="auto" style="height:36px;width:auto;display:block;border:0;"/>
            </td>
          </tr>

          <!-- Card -->
          <!--[if mso]>
          <tr><td>
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" bgcolor="#0d0f14" style="background-color:#0d0f14;">
          <tr><td style="padding:40px 36px;${FONT}background-color:#0d0f14;" bgcolor="#0d0f14">
          <![endif]-->
          <!--[if !mso]><!-->
          <tr>
            <td style="background-color:#0d0f14;border-radius:20px;padding:40px 36px;border:1px solid #1f2937;${FONT}" bgcolor="#0d0f14">
          <!--<![endif]-->
              ${content}
          <!--[if mso]></td></tr></table></td></tr><![endif]-->
          <!--[if !mso]><!-->
            </td>
          </tr>
          <!--<![endif]-->

          <!-- Footer -->
          <tr>
            <td align="center" style="padding-top:28px;color:#4b5563;font-size:12px;line-height:1.6;${FONT}background-color:#080a0f;" bgcolor="#080a0f">
              © 2026 Bynx · Feito para colecionadores brasileiros de Pokémon TCG<br/>
              <a href="${APP_URL}" style="color:#6b7280;text-decoration:none;">bynx.gg</a>
              ${rodapeExtra}
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

// ── Botão B2C (laranja-vermelho) — app principal ─────────────────────────────

function btn(label: string, href: string, color = '#f59e0b') {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px auto 0;">
    <tr>
      <td align="center" bgcolor="#f59e0b" style="background-color:#f59e0b;border-radius:12px;mso-padding-alt:0;">
        <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:48px;v-text-anchor:middle;width:240px;" arcsize="25%" stroke="f" fillcolor="#f59e0b"><w:anchorlock/><center style="color:#000000;${FONT}font-size:15px;font-weight:bold;">${label}</center></v:roundrect><![endif]-->
        <!--[if !mso]><!-->
        <a href="${href}" style="display:inline-block;background:linear-gradient(135deg,#f59e0b,#ef4444);border-radius:12px;color:#000;font-weight:800;font-size:15px;text-decoration:none;white-space:nowrap;padding:14px 32px;${FONT}">${label}</a>
        <!--<![endif]-->
      </td>
    </tr>
  </table>`
}

// ── Botão B2B (gradiente customizável) — emails de Loja ──────────────────────
//
// Uso:
//   btnB2B('Acessar minha loja', '...')                          → gradiente Pro azul→roxo (default)
//   btnB2B('Acessar minha loja', '...', B2B_GRADIENT_PREMIUM)    → gradiente Premium roxo→pink
//   btnB2B('Acessar minha loja', '...', 'linear-gradient(...)')  → custom gradient
//
// MSO fallback: cor sólida do meio do gradient (#a855f7 default, #c027b9 premium).

function btnB2B(label: string, href: string, gradient: string = B2B_GRADIENT_PRO, msoSolidColor: string = '#8b5cf6') {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px auto 0;">
    <tr>
      <td align="center" bgcolor="${msoSolidColor}" style="background-color:${msoSolidColor};border-radius:12px;mso-padding-alt:0;">
        <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:48px;v-text-anchor:middle;width:240px;" arcsize="25%" stroke="f" fillcolor="${msoSolidColor}"><w:anchorlock/><center style="color:#ffffff;${FONT}font-size:15px;font-weight:bold;">${label}</center></v:roundrect><![endif]-->
        <!--[if !mso]><!-->
        <a href="${href}" style="display:inline-block;background:${gradient};border-radius:12px;color:#fff;font-weight:800;font-size:15px;text-decoration:none;white-space:nowrap;padding:14px 32px;${FONT}">${label}</a>
        <!--<![endif]-->
      </td>
    </tr>
  </table>`
}

function h1(text: string) {
  return `<h1 style="margin:0 0 8px;font-size:26px;font-weight:800;color:#f0f0f0;letter-spacing:-0.03em;line-height:1.2;${FONT}">${text}</h1>`
}

function p(text: string, style = '') {
  return `<p style="margin:12px 0;font-size:14px;color:rgba(255,255,255,0.6);line-height:1.7;${FONT}${style}">${text}</p>`
}

/**
 * Bloco da mensagem de ticket (o que a pessoa escreveu ou o que a equipe
 * respondeu). Era `white-space:pre-wrap` + escapeHtml: texto cru, URL morta.
 * Agora paragrafos com respiro e link clicavel (`textoComLinksHtml`).
 * Padding 12px na variante compacta (resumo pro admin), 16px na normal.
 */
function blocoMensagem(texto: string, compacto = false) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;margin-top:${compacto ? 12 : 16}px;">
      <tr><td style="padding:${compacto ? '12px 16px' : '16px 18px'};">${textoComLinksHtml(texto, { fonte: FONT, cor: 'rgba(255,255,255,0.85)' })}</td></tr>
    </table>`
}

function divider() {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;"><tr><td height="1" bgcolor="#1f2937" style="background-color:#1f2937;height:1px;font-size:1px;line-height:1px;">&nbsp;</td></tr></table>`
}

// ── Layout da regua (F1, mockups aprovados em 08/10) ────────────────────────
//
// Esqueleto de TODO e-mail da regua: cabecalho com o logo, cartao do corpo com
// o filete da marca, bloco "Selecao Bynx" (opcional, cartao proprio depois do
// corpo) e rodape de relacionamento (motivo, Preferencias, Descadastrar, logo).
// Fonte: _Regua/direcao/base.html e bloco-promocao.html.
//
// HTML de e-mail: tabelas, CSS inline, hex (cliente de e-mail nao le var()).
// O <style> so faz fonte, reset e o ajuste do celular; sem ele o e-mail
// continua legivel. Zero emoji, nem no assunto.

export type LinksRelacionamento = { descadastrar: string; preferencias: string }

/** Logo OPACO (fundo escuro chapado): PNG transparente some no claro do Outlook. */
const LOGO_REGUA = `${URL_CANONICA}/emails/regua/logo-bynx.png`
const FONT_REGUA = "font-family:'DM Sans',Helvetica,Arial,sans-serif;"

/** Links internos da regua: utm_medium=regua. Link de afiliado NAO passa aqui. */
export function utmRegua(href: string, campanha: string, conteudo?: string): string {
  try {
    const url = new URL(href)
    url.searchParams.set('utm_source', 'email')
    url.searchParams.set('utm_medium', 'regua')
    url.searchParams.set('utm_campaign', campanha)
    if (conteudo) url.searchParams.set('utm_content', conteudo)
    return url.toString()
  } catch {
    return href
  }
}

/** `&` cru dentro de atributo href vira `&amp;`. */
function attr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

/** Logo no lugar de "Bynx" quando o nome fica sozinho numa linha (assinatura). */
function assinaturaLogo(altura = 32, respiro = 20): string {
  const largura = Math.round((altura * 424) / 160)
  return `<p style="margin:${respiro}px 0 0;"><a href="${URL_CANONICA}" target="_blank" style="text-decoration:none;display:inline-block;"><img src="${LOGO_REGUA}" width="${largura}" height="${altura}" alt="Bynx" style="display:block;width:${largura}px;height:${altura}px;border:0;color:#f0f0f0;${FONT_REGUA}font-size:16px;font-weight:800;"/></a></p>`
}

/**
 * Motivo do recebimento, por categoria (rodape da regua). Transacional (aviso
 * de leilao, pedido) e o padrao generico: quem manda o aviso de verdade passa
 * o motivo proprio em `layoutRegua({ motivo })`.
 */
export function motivoRecebimento(categoria: CategoriaEmail): string {
  if (categoria === 'transacional') return 'Você recebe este aviso porque tem conta na Bynx.'
  return ehCategoriaMarketing(categoria)
    ? 'Você recebe porque tem conta na Bynx e aceitou novidades.'
    : 'Você recebe porque tem conta na Bynx.'
}

/** Botao principal (um por e-mail): bulletproof, gradiente da marca, texto escuro. */
export function btnRegua(label: string, href: string): string {
  const h = attr(href)
  return `<!--[if mso]>
        <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${h}" style="height:52px;v-text-anchor:middle;width:280px;" arcsize="23%" stroke="f" fillcolor="#f59e0b">
        <w:anchorlock/><center style="color:#0a0a0a;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${label}</center>
        </v:roundrect>
        <![endif]-->
        <!--[if !mso]><!-->
        <a href="${h}" target="_blank" class="btn tinta" style="display:inline-block;padding:0 36px;height:52px;line-height:52px;min-width:208px;text-align:center;border-radius:12px;background-color:#f59e0b;background-image:linear-gradient(135deg,#f59e0b,#ef4444);color:#0a0a0a;${FONT_REGUA}font-size:16px;font-weight:800;text-decoration:none;mso-hide:all;">${label}</a>
        <!--<![endif]-->`
}

function documentoRegua(linhas: string, preheader: string, css = ''): string {
  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>Bynx</title>
<!--[if mso]>
<noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
<style>td,th,a,p,span,div{font-family:Arial,sans-serif!important}</style>
<![endif]-->
<style>
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700;800&display=swap');
:root{color-scheme:dark;supported-color-schemes:dark}
body{margin:0!important;padding:0!important;background-color:#080a0f!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table{mso-table-lspace:0;mso-table-rspace:0}
img{-ms-interpolation-mode:bicubic;border:0;outline:none;text-decoration:none}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
u+#body a{color:inherit;text-decoration:none}
@media only screen and (max-width:480px){
  .casca{padding:0!important}
  .cartao{border-radius:0!important;border-left:0!important;border-right:0!important}
  .px{padding-left:16px!important;padding-right:16px!important}
  .topo{padding:16px 16px 12px!important}
  .h1{font-size:26px!important;line-height:32px!important}
  .btn{display:block!important;padding-left:0!important;padding-right:0!important}
  .promo-gap{width:8px!important}
  .promo-px{padding-left:12px!important;padding-right:12px!important}
  .promo-item{padding:8px!important}
  .promo-foto{height:116px!important}
  .promo-foto img{width:104px!important;height:104px!important}
  .promo-preco{font-size:19px!important;line-height:24px!important}
  .promo-btn{display:block!important;padding:0 4px!important;font-size:14px!important}
  .promo-d-foto{width:112px!important}
  .promo-d-foto-box{height:112px!important;padding:6px!important}
  .promo-d-foto-box img{width:100px!important;height:100px!important}
  .promo-d-txt{padding-left:14px!important;padding-right:4px!important}
  .promo-d-tit{font-size:16px!important;line-height:22px!important;max-height:44px!important}
  .promo-d-preco{font-size:22px!important;line-height:28px!important}
}
[data-ogsc] .tinta{color:#0a0a0a!important}
${css ? `${css}\n` : ''}</style>
</head>
<body id="body" style="margin:0;padding:0;background-color:#080a0f;" bgcolor="#080a0f">
${preheader ? `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#080a0f;">${escapeHtml(preheader)}${'&nbsp;&zwnj;'.repeat(12)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#080a0f" style="background-color:#080a0f;">
<tr><td align="center" class="casca" style="padding:24px 12px;background-color:#080a0f;" bgcolor="#080a0f">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;">
${linhas}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`
}

/**
 * Layout da regua. `conteudo` e o miolo do cartao (ja com `.px` nas celulas);
 * `promocao` e a saida de `blocoPromocao` (vazio = sem bloco).
 *
 * Categoria `transacional` (aviso de leilao, pedido): o rodape traz o motivo
 * e as Preferencias, mas NUNCA o Descadastrar -- ninguem sai de um aviso
 * sobre algo que a pessoa mesma fez (mesma regra do recibo e do pedido).
 */
export function layoutRegua(args: {
  conteudo: string
  campanha: string
  categoria: CategoriaEmail
  links: LinksRelacionamento | null
  preheader?: string
  /** Texto do cabecalho, ex.: "Radar Bynx · #1". Fica no canto direito. */
  rotulo?: string
  /**
   * Rotulo colado no logo, a esquerda, com um filete entre os dois
   * ("BYNX | LEILOES", como no E14). Padrao: canto direito.
   */
  rotuloEsquerda?: boolean
  /** Fecha o cartao com o logo no lugar da assinatura "Bynx". */
  assinatura?: boolean
  /** Espaco (px) entre o fim do conteudo e o logo da assinatura. Padrao 20. */
  respiroAssinatura?: number
  /**
   * P.S. que vem DEPOIS do logo da assinatura (so com `assinatura: true`).
   * HTML pronto: quem chama ja escapou os dados e traz o proprio espacamento.
   */
  psDepoisDoLogo?: string
  /** Motivo do recebimento no rodape. Padrao: o da categoria (`motivoRecebimento`). Texto puro. */
  motivo?: string
  /** Linhas extras do rodape, antes e depois do motivo, no mesmo estilo. Texto puro. */
  notasRodape?: { antes?: string[]; depois?: string[] }
  /** Regras extras no <style> do <head> (ajustes de celular do template). */
  css?: string
  promocao?: string
}): string {
  const logoHref = attr(utmRegua(URL_CANONICA, args.campanha, 'logo'))
  const prefs = args.links?.preferencias ?? `${URL_CANONICA}/minha-conta`
  const transacional = args.categoria === 'transacional'
  const estiloRotulo = `${FONT_REGUA}font-size:14px;line-height:20px;font-weight:700;letter-spacing:0.08em;color:#6b6c6f;text-transform:uppercase;`

  let rotulo = ''
  if (args.rotulo && args.rotuloEsquerda) {
    rotulo = `<td align="left" valign="middle" width="100%" style="padding-left:12px;${estiloRotulo}"><span style="display:inline-block;border-left:1px solid #46484d;padding-left:12px;">${escapeHtml(args.rotulo)}</span></td>`
  } else if (args.rotulo) {
    rotulo = `<td align="right" valign="middle" style="${estiloRotulo}">${escapeHtml(args.rotulo)}</td>`
  }

  const cabecalho = `
  <tr><td class="topo" style="padding:0 4px 16px;background-color:#080a0f;" bgcolor="#080a0f">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left" valign="middle"${args.rotulo && args.rotuloEsquerda ? ' width="85"' : ''}>
        <a href="${logoHref}" target="_blank" style="text-decoration:none;">
          <img src="${LOGO_REGUA}" width="85" height="32" alt="Bynx" style="display:block;width:85px;height:32px;border:0;color:#f0f0f0;${FONT_REGUA}font-size:20px;font-weight:800;"/>
        </a>
      </td>
      ${rotulo}
    </tr></table>
  </td></tr>`

  const assinatura = args.assinatura
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="px" style="padding:0 32px 28px;${args.psDepoisDoLogo ? FONT_REGUA : ''}">${assinaturaLogo(32, args.respiroAssinatura ?? 20)}${args.psDepoisDoLogo ? `\n        ${args.psDepoisDoLogo}` : ''}</td></tr></table>`
    : ''

  const cartao = `
  <tr><td class="cartao" bgcolor="#0d0f14" style="background-color:#0d0f14;border:1px solid #202227;border-radius:18px;overflow:hidden;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td height="4" bgcolor="#f59e0b" style="height:4px;font-size:1px;line-height:4px;background-color:#f59e0b;background-image:linear-gradient(90deg,#f59e0b,#ef4444);">&nbsp;</td>
    </tr></table>
    ${args.conteudo}
    ${assinatura}
  </td></tr>`

  const estiloNota = 'margin:0 0 12px;font-size:14px;line-height:22px;color:#6b6c6f;'
  const linhasRodape = [
    ...(args.notasRodape?.antes || []),
    args.motivo || motivoRecebimento(args.categoria),
    ...(args.notasRodape?.depois || []),
  ].map((t) => `<p style="${estiloNota}">${escapeHtml(t)}</p>`).join('\n    ')
  // Transacional nao tem Descadastrar; o resto (sem `links`) tambem nao, como sempre.
  const descadastrar = !transacional && args.links
    ? `<span style="color:#6b6c6f;">&nbsp;&middot;&nbsp;</span>
      <a href="${attr(args.links.descadastrar)}" target="_blank" rel="noopener noreferrer nofollow" style="color:#a1a2a4;text-decoration:underline;">Descadastrar</a>`
    : ''

  const rodape = `
  <tr><td class="px" align="center" style="padding:28px 24px 8px;${FONT_REGUA}background-color:#080a0f;" bgcolor="#080a0f">
    ${linhasRodape}
    <p style="margin:0 0 16px;font-size:14px;line-height:22px;">
      <a href="${attr(prefs)}" target="_blank" rel="noopener noreferrer nofollow" style="color:#a1a2a4;text-decoration:underline;">Preferências de e-mail</a>
      ${descadastrar}
    </p>
    <p style="margin:0;"><a href="${URL_CANONICA}" target="_blank" style="text-decoration:none;display:inline-block;"><img src="${LOGO_REGUA}" width="74" height="28" alt="Bynx" style="display:block;margin:0 auto;width:74px;height:28px;border:0;color:#a1a2a4;${FONT_REGUA}font-size:14px;font-weight:800;"/></a></p>
  </td></tr>`

  return documentoRegua(cabecalho + cartao + (args.promocao || '') + rodape, args.preheader || '', args.css || '')
}

// ── Bloco "Selecao Bynx" (afiliado do Mercado Livre) ────────────────────────
//
// Cartao PROPRIO depois do corpo e antes do rodape. Botao de contorno, nunca
// cheio: o unico botao cheio do e-mail e o CTA principal. Sem selo
// "Publicidade" e sem aviso de comissao (ajuste do Du em 08/10).
// Link de afiliado SEM utm (nao mexer no meli.la) e com rel sponsored.

export type PromocaoEmail = { titulo: string; preco: string; imagem: string; url: string }

const REL_AFILIADO = 'sponsored nofollow noopener noreferrer'

/** "62,29" -> "R$ 62,29"; ja com R$, so padroniza o espaco. */
function precoPromocao(preco: string): string {
  const p = (preco || '').trim()
  return /^R\$/i.test(p) ? p.replace(/^R\$\s*/i, 'R$ ') : `R$ ${p}`
}

/** O ML serve .jpg no mesmo caminho do .webp; Outlook do Windows nao le webp. */
function imagemPromocao(src: string): string {
  try {
    const u = new URL(src)
    if (u.hostname.endsWith('mlstatic.com')) u.pathname = u.pathname.replace(/\.webp$/i, '.jpg')
    return u.toString()
  } catch {
    return src
  }
}

function botaoOferta(href: string, inline: boolean): string {
  const h = attr(href)
  const estilo = inline
    ? 'display:inline-block;padding:0 22px;'
    : 'display:block;'
  return `<!--[if mso]>
              <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${h}" style="height:44px;v-text-anchor:middle;width:${inline ? 220 : 240}px;" arcsize="23%" strokecolor="#6e6f72" fillcolor="#191b20">
              <w:anchorlock/><center style="color:#f0f0f0;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;">Ver Oferta</center>
              </v:roundrect>
              <![endif]-->
              <!--[if !mso]><!-->
              <a href="${h}" target="_blank" rel="${REL_AFILIADO}" class="promo-btn" style="${estilo}height:42px;line-height:42px;text-align:center;border:1px solid #6e6f72;border-radius:12px;background-color:#191b20;color:#f0f0f0;${FONT_REGUA}font-size:14px;font-weight:700;text-decoration:none;white-space:nowrap;mso-hide:all;">Ver Oferta</a>
              <!--<![endif]-->`
}

function itemDupla(p: PromocaoEmail): string {
  const h = attr(p.url)
  const t = escapeHtml(p.titulo)
  return `<td width="49%" valign="top" class="promo-item" bgcolor="#191b20" style="width:49%;background-color:#191b20;border:1px solid #202227;border-radius:16px;padding:12px;${FONT_REGUA}">
            <a href="${h}" target="_blank" rel="${REL_AFILIADO}" style="text-decoration:none;display:block;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                <td class="promo-foto" align="center" valign="middle" height="152" bgcolor="#ffffff" style="height:152px;background-color:#ffffff;border-radius:12px;padding:0;">
                  <img src="${attr(imagemPromocao(p.imagem))}" width="136" height="136" alt="${t}" style="display:block;margin:0 auto;width:136px;height:136px;object-fit:contain;border:0;color:#0a0a0a;${FONT_REGUA}font-size:14px;line-height:18px;"/>
                </td>
              </tr></table>
            </a>
            <a href="${h}" target="_blank" rel="${REL_AFILIADO}" style="text-decoration:none;display:block;">
              <div style="margin:12px 0 0;height:40px;max-height:40px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:14px;line-height:20px;font-weight:700;color:#f0f0f0;">${t}</div>
              <div class="promo-preco" style="margin:8px 0 0;font-size:22px;line-height:28px;font-weight:800;color:#f0f0f0;white-space:nowrap;">${escapeHtml(precoPromocao(p.preco))}</div>
            </a>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;"><tr><td align="left">
              ${botaoOferta(p.url, false)}
            </td></tr></table>
          </td>`
}

function itemDestaque(p: PromocaoEmail): string {
  const h = attr(p.url)
  const t = escapeHtml(p.titulo)
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#191b20" style="background-color:#191b20;border:1px solid #202227;border-radius:16px;"><tr>
          <td class="promo-item" style="padding:14px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
              <td class="promo-d-foto" width="168" valign="top" style="width:168px;">
                <a href="${h}" target="_blank" rel="${REL_AFILIADO}" style="text-decoration:none;display:block;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                    <td class="promo-d-foto-box" align="center" valign="middle" height="168" bgcolor="#ffffff" style="height:168px;background-color:#ffffff;border-radius:12px;padding:10px;">
                      <img src="${attr(imagemPromocao(p.imagem))}" width="148" height="148" alt="${t}" style="display:block;margin:0 auto;width:148px;height:148px;object-fit:contain;border:0;color:#0a0a0a;${FONT_REGUA}font-size:14px;line-height:18px;"/>
                    </td>
                  </tr></table>
                </a>
              </td>
              <td class="promo-d-txt" valign="middle" style="padding-left:22px;${FONT_REGUA}">
                <a href="${h}" target="_blank" rel="${REL_AFILIADO}" style="text-decoration:none;display:block;">
                  <div class="promo-d-tit" style="max-height:52px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:19px;line-height:26px;font-weight:800;color:#f0f0f0;">${t}</div>
                  <div class="promo-d-preco" style="margin:10px 0 0;font-size:30px;line-height:36px;font-weight:800;color:#f0f0f0;white-space:nowrap;">${escapeHtml(precoPromocao(p.preco))}</div>
                </a>
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:16px;"><tr><td align="left">
                  ${botaoOferta(p.url, true)}
                </td></tr></table>
              </td>
            </tr></table>
          </td>
        </tr></table>`
}

/**
 * Bloco "Selecao Bynx". `dupla` (padrao) mostra 2 lado a lado; `destaque`
 * mostra 1 grande. Com 1 produto so, a dupla vira destaque. Sem produto, o
 * bloco nao sai (string vazia).
 */
export function blocoPromocao(variante: 'dupla' | 'destaque', produtos: PromocaoEmail[]): string {
  const lista = produtos.filter((p) => p && p.url && p.titulo)
  if (lista.length === 0) return ''
  const usarDupla = variante === 'dupla' && lista.length >= 2

  const miolo = usarDupla
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          ${itemDupla(lista[0])}
          <td width="2%" class="promo-gap" style="width:10px;font-size:1px;line-height:1px;">&nbsp;</td>
          ${itemDupla(lista[1])}
        </tr></table>`
    : itemDestaque(lista[0])

  return `
  <tr><td height="16" style="height:16px;font-size:1px;line-height:16px;background-color:#080a0f;" bgcolor="#080a0f">&nbsp;</td></tr>
  <tr><td class="cartao" bgcolor="#0d0f14" style="background-color:#0d0f14;border:1px solid #202227;border-radius:18px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td class="px" style="padding:20px 24px 14px;${FONT_REGUA}font-size:16px;line-height:22px;font-weight:800;color:#f0f0f0;">Seleção Bynx</td></tr>
      <tr><td class="px promo-px" style="padding:0 24px 24px;">
        ${miolo}
      </td></tr>
    </table>
  </td></tr>`
}

/**
 * Produtos da vitrine `email` (ativos, por ordem), lidos NA HORA do disparo --
 * sem o cache das paginas. Fora de cache, entao falha vira [] (o e-mail sai
 * sem o bloco, nunca deixa de sair por causa dele).
 */
export async function getPromocoesEmail(limite = 2, chave = 'email'): Promise<PromocaoEmail[]> {
  try {
    const { data, error } = await supabaseEmail()
      .from('ml_afiliado_produtos')
      .select('titulo, preco, imagem_url, url')
      .eq('chave', chave)
      .eq('ativo', true)
      .order('ordem', { ascending: true })
      .order('id', { ascending: true })
      .limit(limite)
    if (error) {
      console.warn(`[email] promocoes (${chave}) indisponiveis: ${error.message}`)
      return []
    }
    return (data || []).map((r) => ({ titulo: r.titulo, preco: r.preco, imagem: r.imagem_url, url: r.url }))
  } catch (e) {
    console.warn(`[email] promocoes (${chave}) indisponiveis: ${(e as Error)?.message}`)
    return []
  }
}

/** Documento so com o bloco: a previa ao vivo do /admin/promocoes. */
export function previaBlocoPromocao(variante: 'dupla' | 'destaque', produtos: PromocaoEmail[]): string {
  return documentoRegua(blocoPromocao(variante, produtos), '')
}

/**
 * E-mail de EXEMPLO com o layout + bloco, para conferir no navegador
 * (/api/admin/email-preview?tpl=base). Texto neutro: nao e envio de verdade.
 */
export function previaReguaBase(produtos: PromocaoEmail[], variante: 'dupla' | 'destaque' = 'dupla'): string {
  const cta = utmRegua(`${URL_CANONICA}/minha-colecao`, 'previa-base', 'cta')
  const conteudo = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td class="px" style="padding:28px 32px 0;${FONT_REGUA}">
        <p style="margin:0 0 8px;font-size:14px;line-height:20px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#f59e0b;">Pré-visualização</p>
        <h1 class="h1" style="margin:0 0 10px;font-size:30px;line-height:36px;font-weight:800;letter-spacing:-0.02em;color:#f0f0f0;">Este é o esqueleto da régua.</h1>
        <p style="margin:0;font-size:16px;line-height:25px;color:#a3a4a6;">Cabeçalho com o logo, este cartão com o filete da marca, um botão principal, a Seleção Bynx logo abaixo e o rodapé com o motivo do recebimento.</p>
      </td></tr>
      <tr><td class="px" align="left" style="padding:24px 32px 28px;">
        ${btnRegua('Ver minha coleção', cta)}
      </td></tr>
    </table>`
  return layoutRegua({
    conteudo,
    campanha: 'previa-base',
    categoria: 'novidades',
    links: {
      descadastrar: `${URL_CANONICA}/api/email/descadastrar?t=00000000-0000-0000-0000-000000000000`,
      preferencias: `${URL_CANONICA}/email/preferencias?t=00000000-0000-0000-0000-000000000000`,
    },
    preheader: 'Pré-visualização do layout da régua com a Seleção Bynx.',
    rotulo: 'Novidades',
    assinatura: true,
    promocao: blocoPromocao(variante, produtos),
  })
}

/* ────────────────────────────────────────────────────────────────────────────
 * BLOCOS ILUSTRATIVOS  (12/09/2026)
 *
 * ★ Pedido do Du: "quero emails bem ilustrativos, nao apenas texto, porque
 * quase ninguem para para ler". Entao o email tem que DIZER pelo desenho o que
 * o texto diria pelo paragrafo -- quem so bate o olho precisa entender.
 *
 * ★ TUDO EM TABELA E ESTILO INLINE. Nao existe flex nem grid confiavel em
 * email: o Outlook renderiza com o motor do Word e o Gmail arranca o <style>.
 * Cor sempre em `bgcolor` ALEM do CSS, pela mesma razao.
 *
 * ★ SEM IMAGEM EXTERNA nova. Metade dos clientes bloqueia imagem por padrao --
 * um desenho feito de imagem some justamente pra quem nao le. Tudo aqui e
 * desenhado com celula, borda e cor, entao aparece sempre. A unica imagem
 * usada e a que a propria loja ja subiu.
 * ────────────────────────────────────────────────────────────────────────── */

/** Lista de passos com estado: o que ja foi e o que falta, de bater o olho. */
function checklist(itens: Array<{ feito: boolean; texto: string }>): string {
  const linha = (it: { feito: boolean; texto: string }) => {
    const cor = it.feito ? '#22c55e' : '#f59e0b'
    const marca = it.feito ? '&#10003;' : '&#9675;'
    const texto = it.feito
      ? `<span style="color:rgba(255,255,255,0.35);text-decoration:line-through;">${it.texto}</span>`
      : `<span style="color:#f0f0f0;font-weight:700;">${it.texto}</span>`
    return `<tr>
      <td width="30" valign="top" style="padding:9px 0;font-size:15px;color:${cor};${FONT}">${marca}</td>
      <td style="padding:9px 0;font-size:14px;line-height:1.5;${FONT}">${texto}</td>
    </tr>`
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
    bgcolor="#12151c" style="background-color:#12151c;border:1px solid #1f2937;border-radius:12px;margin:18px 0;">
    <tr><td style="padding:8px 18px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${itens.map(linha).join('')}</table>
    </td></tr></table>`
}

/**
 * Vagas de foto: quantas o plano da e quantas estao usadas.
 * Quadrado tracejado e vazio le como "falta alguma coisa aqui" sem legenda.
 */
function vagasDeFoto(usadas: number, total: number): string {
  const cel = (i: number) => {
    const cheia = i < usadas
    return `<td width="${Math.floor(100 / total)}%" style="padding:0 4px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
        bgcolor="${cheia ? '#1f2937' : '#0d0f14'}"
        style="background-color:${cheia ? '#1f2937' : '#0d0f14'};border:${cheia ? '1px solid #2b3543' : '1px dashed #3a4454'};border-radius:8px;">
        <tr><td align="center" height="52" style="height:52px;font-size:19px;color:${cheia ? '#60a5fa' : '#3a4454'};${FONT}">${cheia ? '&#9632;' : '+'}</td></tr>
      </table></td>`
  }
  const celulas = Array.from({ length: total }, (_, i) => cel(i)).join('')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 6px;">
      <tr>${celulas}</tr>
    </table>
    <p style="margin:0 0 4px;font-size:11.5px;color:rgba(255,255,255,0.4);text-align:center;${FONT}">
      ${usadas} de ${total} fotos usadas</p>`
}

/**
 * O card como o comprador ve HOJE, e como ficaria. E a ilustracao mais direta
 * que existe pro Connect desligado: o botao muda, e a diferenca e a venda.
 */
function comparativoBotao(nomeItem: string, preco: string): string {
  const card = (rotulo: string, corRot: string, botao: string, corBtn: string, corTexto: string, opaco: boolean) => `
    <td width="50%" valign="top" style="padding:0 5px;">
      <p style="margin:0 0 7px;font-size:10px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${corRot};${FONT}">${rotulo}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#12151c"
        style="background-color:#12151c;border:1px solid ${opaco ? '#1f2937' : '#2b3543'};border-radius:12px;">
        <tr><td style="padding:13px 13px 11px;">
          <p style="margin:0 0 2px;font-size:12.5px;font-weight:700;color:${opaco ? 'rgba(255,255,255,0.45)' : '#f0f0f0'};${FONT}">${escapeHtml(nomeItem)}</p>
          <p style="margin:0 0 11px;font-size:14px;font-weight:800;color:${opaco ? 'rgba(255,255,255,0.35)' : '#22c55e'};${FONT}">${escapeHtml(preco)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${corBtn}" style="background-color:${corBtn};border-radius:8px;">
            <tr><td align="center" height="34" style="height:34px;font-size:12px;font-weight:800;color:${corTexto};${FONT}">${botao}</td></tr>
          </table>
        </td></tr>
      </table>
    </td>`
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 8px;"><tr>
      ${card('Hoje', 'rgba(255,255,255,0.35)', 'Tenho interesse', '#2b3543', 'rgba(255,255,255,0.6)', true)}
      ${card('Com recebimentos', '#22c55e', 'Comprar agora', '#22c55e', '#0d0f14', false)}
    </tr></table>`
}

/** Prateleira vazia: tres vagas tracejadas. Diz "nao tem nada aqui" sozinho. */
function prateleiraVazia(): string {
  const vaga = `<td width="33%" style="padding:0 4px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0d0f14"
        style="background-color:#0d0f14;border:1px dashed #3a4454;border-radius:10px;">
        <tr><td align="center" height="78" style="height:78px;font-size:22px;color:#3a4454;${FONT}">+</td></tr>
      </table></td>`
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 6px;">
      <tr>${vaga}${vaga}${vaga}</tr></table>
    <p style="margin:0;font-size:11.5px;color:rgba(255,255,255,0.4);text-align:center;${FONT}">
      é isso que o cliente encontra na sua página hoje</p>`
}

/**
 * A pagina da loja vista de longe: cabecalho com logo (ou o quadrado cinza) e
 * duas linhas de descricao. Mostra o "sem cara" em vez de descrever.
 */
function mockCabecalhoLoja(nome: string, logoUrl: string | null, temDescricao: boolean): string {
  const inicial = escapeHtml((nome || '?').trim().charAt(0).toUpperCase())
  const avatar = logoUrl
    ? `<img src="${logoUrl}" width="46" height="46" alt="" style="width:46px;height:46px;border-radius:10px;display:block;border:0;object-fit:cover;"/>`
    : `<table role="presentation" width="46" cellpadding="0" cellspacing="0" border="0" bgcolor="#2b3543" style="background-color:#2b3543;border-radius:10px;">
         <tr><td align="center" height="46" style="height:46px;width:46px;font-size:19px;font-weight:800;color:#5b6676;${FONT}">${inicial}</td></tr>
       </table>`
  const linhaFalsa = (largura: string, forte: boolean) =>
    `<table role="presentation" width="${largura}" cellpadding="0" cellspacing="0" border="0" bgcolor="${forte ? '#2b3543' : '#1c222c'}" style="background-color:${forte ? '#2b3543' : '#1c222c'};border-radius:3px;margin-bottom:6px;">
       <tr><td height="7" style="height:7px;font-size:1px;line-height:7px;">&nbsp;</td></tr></table>`
  const corpo = temDescricao
    ? linhaFalsa('100%', false) + linhaFalsa('72%', false)
    : `<p style="margin:6px 0 0;font-size:11.5px;color:#5b6676;font-style:italic;${FONT}">sem descrição</p>`
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#12151c"
      style="background-color:#12151c;border:1px solid #1f2937;border-radius:12px;margin:18px 0 6px;">
      <tr><td style="padding:16px 18px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
          <td valign="top" width="46">${avatar}</td>
          <td width="14">&nbsp;</td>
          <td valign="middle">
            <p style="margin:0 0 3px;font-size:14px;font-weight:800;color:#f0f0f0;${FONT}">${escapeHtml(nome)}</p>
            ${corpo}
          </td>
        </tr></table>
      </td></tr></table>
    <p style="margin:0;font-size:11.5px;color:rgba(255,255,255,0.4);text-align:center;${FONT}">
      a sua página, como ela aparece agora</p>`
}

/** Numero grande com barra proporcional. Pro resumo do mes. */
function barraNumero(rotulo: string, valor: number, maximo: number, cor = '#60a5fa'): string {
  const pct = maximo > 0 ? Math.max(4, Math.round((valor / maximo) * 100)) : 4
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;">
      <tr>
        <td style="padding:0 0 5px;font-size:12px;color:rgba(255,255,255,0.55);${FONT}">${rotulo}</td>
        <td align="right" style="padding:0 0 5px;font-size:22px;font-weight:800;color:#f0f0f0;${FONT}">${valor}</td>
      </tr>
      <tr><td colspan="2" style="padding:0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1c222c" style="background-color:#1c222c;border-radius:4px;">
          <tr><td width="${pct}%" bgcolor="${cor}" style="background-color:${cor};border-radius:4px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="6" style="height:6px;font-size:1px;line-height:6px;">&nbsp;</td></tr></table>
          </td><td>&nbsp;</td></tr>
        </table>
      </td></tr>
    </table>`
}

function badge(text: string, color: string, bg: string) {
  return `<p style="margin:0 0 8px;font-size:10px;font-weight:800;color:${color};letter-spacing:0.08em;text-transform:uppercase;${FONT}">${text}</p>`
}

// ── 1. Email de boas-vindas ────────────────────────────────────────────────────

// ── Master Set desbloqueado (compra a-la-carte) ──────────────────────────────

export async function sendMasterSetUnlockedEmail(to: string, name: string, setName: string, setId: string) {
  const firstName = primeiroNome(name, 'Colecionador')
  const printUrl = addUtm(`${APP_URL}/master-sets/${setId}`, 'master-set-unlocked', 'cta-button')
  const html = baseLayout(`
    ${badge('Master Set liberado', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1(`Seu Master Set chegou, ${escapeHtml(firstName)}! 🗂️`)}
    ${p(`O <strong style="color:#f59e0b;">${escapeHtml(setName)}</strong> foi desbloqueado na sua conta. Agora é só abrir as folhas de fichário, marcar o que você já tem e imprimir pra completar o set.`)}
    ${divider()}
    <table width="100%" cellpadding="0" cellspacing="0">
      ${['🗂️ Folhas de 9 bolsos no tamanho exato da carta', '✅ Cartas que você já tem aparecem marcadas', '🖨️ Modo imagem ou econômico (número + nome)', '🔎 Filtro "só o que falta" pra focar nos buracos'].map(f => `
        <tr><td style="padding:6px 0;">
          <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);">${f}</p>
        </td></tr>`).join('')}
    </table>
    ${btn('Abrir e imprimir →', printUrl)}
    ${divider()}
    <p style="margin:16px 0 0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Acesso vitalício — esse Master Set fica liberado na sua conta pra sempre. Dúvidas? Fala com a gente em <a href="mailto:suporte@bynx.gg" style="color:#f59e0b;text-decoration:none;">suporte@bynx.gg</a></p>
  `, `Seu Master Set ${setName} foi desbloqueado — imprima as folhas de fichário.`)

  return enviar({ template: 'master-set-unlocked', from: FROM, to, subject: subjUser(`🗂️ Master Set liberado: ${setName}`), html })
}

export async function sendWelcomeEmail(to: string, name: string) {
  const firstName = primeiroNome(name, 'Colecionador')
  const montarHtml = (rodape: string) => baseLayout(`
    ${h1(`Bem-vindo à Bynx, ${escapeHtml(firstName)}! 🎉`)}
    ${p('Sua conta foi criada com sucesso. Você ganhou <strong style="color:#f59e0b;">7 dias de Pro grátis</strong> para explorar tudo que a Bynx tem a oferecer.')}
    ${divider()}
    <table width="100%" cellpadding="0" cellspacing="0">
      ${['📚 Catalogue suas cartas — busca por nome ou número', '📷 Scan IA — adicione cartas direto pela foto', '📐 Centralização — meça a frente da carta pela foto', '📊 Dashboard em BRL — menor preço, médio e máx em tempo real', '📈 Histórico de preços — veja a evolução do mercado', '🛒 Marketplace brasileiro — compre e venda com segurança', '🎁 Indique e Ganhe — recompensas mensais indicando amigos'].map(f => `
        <tr><td style="padding:6px 0;">
          <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);">${f}</p>
        </td></tr>`).join('')}
    </table>
    ${btn('Acessar minha conta', addUtm(`${APP_URL}/minha-colecao`, 'welcome', 'cta-button'))}
    ${divider()}
    <p style="margin:16px 0 0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Tem alguma dúvida? Dá uma olhada no nosso <a href="${addUtm(`${APP_URL}/faq`, 'welcome', 'link-faq')}" style="color:#f59e0b;text-decoration:none;">FAQ</a> ou fala com a gente em <a href="mailto:suporte@bynx.gg" style="color:#f59e0b;text-decoration:none;">suporte@bynx.gg</a></p>
  `, `Bem-vindo à Bynx, ${firstName}! Seus 7 dias de Pro grátis começaram.`, rodape)

  return enviarNurture({ template: 'welcome', from: FROM, to, subject: subjUser(`Bem-vindo, ${firstName}! 🎉`), montarHtml })
}

// ── 2. Trial expirando — 5º dia ───────────────────────────────────────────────

export async function sendTrialExpiring5Email(to: string, name: string) {
  const firstName = primeiroNome(name, 'Colecionador')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge('Pro Trial', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Seu trial Pro expira em 2 dias ⏰')}
    ${p(`${escapeHtml(firstName)}, você ainda tem 2 dias para curtir tudo do Pro: importação ilimitada, scan com IA, medição de centralização sem limite, marketplace, separadores e muito mais.`)}
    ${p('Depois de 7 dias, sua conta volta para o plano Free, mas tudo que você adicionou continua salvo.')}
    ${btn('Ver planos →', addUtm(`${APP_URL}/minha-conta`, 'trial-2d', 'cta-button'))}
    ${divider()}
    <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.3);">Quer continuar no Pro? <a href="${addUtm(`${APP_URL}/minha-conta`, 'trial-2d', 'link-veja-planos')}" style="color:#f59e0b;text-decoration:none;">Veja os planos aqui</a>.</p>
  `, `Seu trial Pro expira em 2 dias`, rodape)

  return enviarNurture({ template: 'trial-expiring5', from: FROM, to, subject: subjUser(`⏰ Seu teste Pro expira em 2 dias`), montarHtml })
}

// ── 3. Trial expirando — último dia ──────────────────────────────────────────

export async function sendTrialExpiring1Email(to: string, name: string) {
  const firstName = primeiroNome(name, 'Colecionador')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge('Último dia', '#ef4444', 'rgba(239,68,68,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Hoje é o último dia do seu Pro trial 🚨')}
    ${p(`${escapeHtml(firstName)}, amanhã sua conta volta automaticamente para o plano Free. Você não perde nada que já adicionou — só os recursos Pro ficam bloqueados.`)}
    ${p('O Plus (R$ 14,90/mês) mantém o scan com IA, com 100 scans por mês. O Pro tira todos os limites.')}
    ${btn('Continuar no Pro →', addUtm(`${APP_URL}/minha-conta`, 'trial-1d', 'cta-button'))}
  `, `Hoje é o último dia do seu Pro trial`, rodape)

  return enviarNurture({ template: 'trial-expiring1', from: FROM, to, subject: subjUser(`🚨 Último dia de Pro grátis`), montarHtml })
}

// ── 4. SUPORTE — novo ticket criado (para admin) ──────────────────────────────

export async function sendNewTicketAdminEmail(args: {
  to: string
  userEmail: string
  userName?: string
  ticketId: string
  subject: string
  category: string
  priority: string
  message: string
}) {
  const html = baseLayout(`
    ${badge('Novo Ticket', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Um novo ticket foi aberto')}
    ${p(`<strong style="color:#f0f0f0;">${escapeHtml(args.userName || 'Colecionador')}</strong> (${escapeHtml(args.userEmail)}) abriu o ticket "<em style="color:#f59e0b;">${escapeHtml(args.subject)}</em>".`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;margin-top:16px;">
      <tr><td style="padding:12px 16px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">Categoria · Prioridade</td></tr>
      <tr><td style="padding:0 16px 12px;font-size:13px;color:rgba(255,255,255,0.8);${FONT}">${args.category} · <strong style="color:#f59e0b;">${args.priority}</strong></td></tr>
      <tr><td colspan="2" bgcolor="#2d3748" style="background-color:#2d3748;height:1px;font-size:1px;line-height:1px;padding:0;">&nbsp;</td></tr>
      <tr><td style="padding:12px 16px;">${textoComLinksHtml(args.message, { fonte: FONT, cor: 'rgba(255,255,255,0.85)' })}</td></tr>
    </table>
    ${btn('Ver no painel admin →', addUtm(`${APP_URL}/admin/tickets/${args.ticketId}`, 'ticket-new-admin', 'cta-button'))}
  `, `Novo ticket: ${args.subject}`)

  return enviar({ template: 'new-ticket-admin', from: FROM, to: args.to, subject: subjInterno('Suporte', `Novo ticket: ${args.subject}`), html })
}

// ── SERVIÇOS — pedido de orçamento completo (para o admin) ───────────────────
// Dispara uma vez por solicitacao, quando frente e verso de todas as cartas
// chegaram no bucket. Sem ele o pedido ficaria calado ate existir o painel.

export async function sendNovaSolicitacaoServicoAdminEmail(args: {
  to: string
  numero: string
  servico: string
  userEmail: string
  userName?: string
  whatsapp?: string | null
  cartas: { nome: string; valor: number; queixas: string[] }[]
  valorTotal: number
}) {
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const linhas = args.cartas.map(c => `
      <tr><td style="padding:10px 16px;font-size:14px;color:#f0f0f0;${FONT}">${escapeHtml(c.nome)}${c.queixas.length ? `<br><span style="font-size:12px;color:#9ca3af;">${escapeHtml(c.queixas.join(', '))}</span>` : ''}</td>
      <td align="right" style="padding:10px 16px;font-size:14px;color:rgba(255,255,255,0.8);${FONT}white-space:nowrap;">${brl(c.valor)}</td></tr>`).join('')
  const html = baseLayout(`
    ${badge('Novo orçamento', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1(`Pedido ${escapeHtml(args.numero)}: ${escapeHtml(args.servico)}`)}
    ${p(`<strong style="color:#f0f0f0;">${escapeHtml(args.userName || 'Colecionador')}</strong> (${escapeHtml(args.userEmail)}) mandou ${args.cartas.length} ${args.cartas.length === 1 ? 'carta' : 'cartas'} para orçamento, com as fotos completas.${args.whatsapp ? ` WhatsApp: ${escapeHtml(args.whatsapp)}.` : ''}`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;margin-top:16px;">
      ${linhas}
      <tr><td style="padding:12px 16px;font-size:13px;color:#9ca3af;${FONT}border-top:1px solid #2d3748;">Valor declarado total</td>
      <td align="right" style="padding:12px 16px;font-size:14px;color:#f59e0b;${FONT}border-top:1px solid #2d3748;"><strong>${brl(args.valorTotal)}</strong></td></tr>
    </table>
  `, `Novo orçamento ${args.numero}`)

  return enviar({ template: 'nova-solicitacao-servico-admin', from: FROM, to: args.to, subject: subjInterno('Serviços', `Novo orçamento ${args.numero}: ${args.servico}`), html })
}

// ── SERVIÇOS — e-mails ao cliente do serviço de bancada ──────────────────────
// Um modelo so para as 6 etapas (recebido, orcado/recusado, aceito com
// endereco, carta chegou, pronta, enviada). O texto de cada etapa vive em
// src/lib/servicosServer.ts. Sem emoji, nem no assunto.

export async function sendServicoClienteEmail(args: {
  to: string
  nome?: string | null
  assunto: string
  selo: string
  titulo: string
  paragrafos: string[]
  linhas?: { rotulo: string; valor: string }[]
  destaque?: string
  cta?: { rotulo: string; href: string }
}) {
  const primeiro = primeiroNome(args.nome, 'colecionador')
  const tabela = args.linhas?.length ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;margin-top:16px;">
      ${args.linhas.map(l => `<tr><td style="padding:10px 16px;font-size:13px;color:#9ca3af;${FONT}">${escapeHtml(l.rotulo)}</td><td align="right" style="padding:10px 16px;font-size:14px;color:#f0f0f0;${FONT}">${escapeHtml(l.valor)}</td></tr>`).join('')}
    </table>` : ''
  const destaque = args.destaque ? `
    <div style="margin-top:16px;padding:14px 16px;border-radius:8px;background-color:#1a1c24;border:1px solid rgba(245,158,11,0.35);font-size:14px;line-height:1.6;color:#f0f0f0;${FONT}white-space:pre-wrap;">${escapeHtml(args.destaque)}</div>` : ''
  const html = baseLayout(`
    ${badge(args.selo, '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1(escapeHtml(args.titulo))}
    ${p(`Oi, ${escapeHtml(primeiro)}.`)}
    ${args.paragrafos.map(t => p(escapeHtml(t))).join('')}
    ${destaque}
    ${tabela}
    ${args.cta ? btn(args.cta.rotulo, addUtm(args.cta.href, 'servico-bancada', 'cta-button')) : ''}
  `, args.titulo)

  return enviar({ template: 'servico-cliente', from: FROM, to: args.to, subject: subjUser(args.assunto), html })
}

// ── CONTA — completar o endereco (campanha de 04/10/2026) ────────────────────
// Relacionamento (respeita o descadastro). Sem emoji, nem no assunto. Vai para
// quem esta sem CEP: o frete das compras e a volta dos servicos cotam por ele.

export async function sendCompletarEnderecoEmail(args: { to: string; nome?: string | null }) {
  const primeiro = primeiroNome(args.nome, 'colecionador')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge('Minha Conta', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Falta só o seu CEP')}
    ${p(`Oi, ${escapeHtml(primeiro)}.`)}
    ${p('O seu cadastro na Bynx está sem endereço. Agora dá para completar em Minha Conta: você digita o CEP e a rua, o bairro e a cidade se preenchem sozinhos. Falta só o número.')}
    ${p('<strong style="color:#f0f0f0;">Para que serve:</strong>')}
    ${p('O frete das cartas que você compra no Mercado sai calculado na hora, sem esperar o vendedor.')}
    ${p('Se mandar uma carta para restauração ou pré-grading, o frete de volta já vem no orçamento.')}
    ${p('O endereço não aparece no seu perfil público. Só é usado para calcular e enviar o que é seu.')}
    ${btn('Completar meu endereço', addUtm(`${APP_URL}/minha-conta#endereco`, 'endereco-out26', 'cta-button'))}
  `, 'Digite o CEP e o resto se preenche sozinho. Leva menos de um minuto.', rodape)
  return enviarNurture({ template: 'completar-endereco', from: FROM, to: args.to, subject: subjUser('Falta só o seu CEP'), montarHtml })
}

// ── SERVIÇOS — "Carta pronta" (o momento do resultado) ───────────────────────
//
// ★ O e-mail mais importante do servico: a pessoa confiou a carta e agora ve o
// resultado. Por isso ele foge do modelo generico acima: hero com a carta do
// catalogo, antes e depois na mesma luz, galeria de saida, condicao pilar a
// pilar (escala textual, NUNCA numero: numero parece nota de graduadora),
// procedimentos feitos, laudo resumido e custodia.
//
// ★ As fotos vem do bucket PRIVADO por link assinado de longa duracao (quem
// monta e o servicosServer). Quando o link expira, a imagem some e sobra o
// `alt`, por isso todo `alt` e todo rodape lembram que as fotos tambem ficam
// na pagina do pedido.
//
// ★ Gmail corta o e-mail acima de ~102 KB de HTML. Detalhe completo so nas
// primeiras SERVICO_PRONTA_DETALHE cartas; as demais viram lista curta.

export const SERVICO_PRONTA_DETALHE = 3

export interface ServicoProntaItem {
  nome: string
  custodia?: string | null
  /** Imagem publica do catalogo (pokemontcg.io ou equivalente). */
  imagemCatalogo?: string | null
  /** Entrada difusa, frente. */
  fotoAntes?: string | null
  /** Saida difusa, frente (mesma luz da entrada). */
  fotoDepois?: string | null
  /** Ate 4 fotos finais, sem repetir a frente de saida. */
  galeria?: { url: string; legenda: string }[]
  /** Condicao pilar a pilar. Rotulos ja na escala textual. */
  condicao?: { lado: string; pilar: string; chegada?: string | null; saida?: string | null; melhorou?: boolean }[]
  /** Procedimentos aprovados, ou seja, o que foi feito. */
  procedimentos?: { feito: string; motivo?: string | null }[]
  /** Laudo resumido (rotulo e valor). */
  laudo?: { rotulo: string; valor: string }[]
}

export interface ServicoProntaArgs {
  to: string
  nome?: string | null
  /** #S-0001 */
  numero: string
  /** Nome do servico (Restauração, Pré-grading...). */
  servico: string
  /** `${APP}/servico/{id}` */
  pedidoUrl: string
  /** Quando vier (> 0), o CTA vira "Pagar R$ X e liberar o envio". */
  valorAPagarCents?: number | null
  /** Validade dos links assinados das fotos, so para o texto do rodape. */
  validadeFotosDias?: number
  itens: ServicoProntaItem[]
}

/** Nome curto da carta: "Umbreon VMAX · Evolving Skies" vira "Umbreon VMAX". */
function nomeCurtoCarta(nome: string): string {
  return (nome || '').split(' · ')[0].trim() || 'sua carta'
}

function imgServico(src: string, alt: string, width: number, radius = 10): string {
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${width}" style="display:block;max-width:100%;height:auto;border:0;border-radius:${radius}px;margin:0 auto;font-size:12px;line-height:1.4;color:#9ca3af;${FONT}"/>`
}

function rotuloSecao(texto: string): string {
  return `<p style="margin:28px 0 10px;font-size:11px;font-weight:800;color:#f59e0b;letter-spacing:0.08em;text-transform:uppercase;${FONT}">${escapeHtml(texto)}</p>`
}

/** Moldura dourada da carta no hero. Sem imagem, desenha uma carta em HTML. */
function cartaHero(item: ServicoProntaItem, width: number, fluido = false): string {
  const nome = nomeCurtoCarta(item.nome)
  const src = item.imagemCatalogo || item.fotoDepois || null
  const miolo = src
    ? imgServico(src, `${nome}${item.imagemCatalogo ? '' : ', foto de saída'}`, width, 10)
    : `<table role="presentation" width="${fluido ? '100%' : width}" cellpadding="0" cellspacing="0" border="0" bgcolor="#0d0f14" style="background-color:#0d0f14;border-radius:10px;">
        <tr><td height="${Math.round(width * 1.39)}" align="center" valign="middle" style="padding:${fluido ? 10 : 16}px;${FONT}">
          <p style="margin:0 0 10px;font-size:10px;font-weight:800;letter-spacing:0.12em;color:#f59e0b;text-transform:uppercase;${FONT}">Bancada Bynx</p>
          <p style="margin:0;font-size:${fluido ? 13 : 16}px;font-weight:800;line-height:1.3;color:#f0f0f0;${FONT}">${escapeHtml(nome)}</p>
          ${item.custodia ? `<p style="margin:10px 0 0;font-size:11px;color:#9ca3af;${FONT}">${escapeHtml(item.custodia)}</p>` : ''}
        </td></tr>
      </table>`
  return `<table role="presentation"${fluido ? ' width="100%"' : ''} cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
    <tr><td bgcolor="#f59e0b" style="background-color:#f59e0b;background-image:linear-gradient(135deg,#f59e0b,#ef4444);padding:4px;border-radius:14px;">${miolo}</td></tr>
  </table>`
}

function duasColunas(esq: string, dir: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td width="50%" valign="top" style="padding-right:6px;">${esq}</td>
      <td width="50%" valign="top" style="padding-left:6px;">${dir}</td>
    </tr>
  </table>`
}

function legendaFoto(texto: string, cor = '#9ca3af'): string {
  return `<p style="margin:0 0 8px;font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:${cor};${FONT}">${escapeHtml(texto)}</p>`
}

function blocoItemPronto(item: ServicoProntaItem, varias: boolean): string {
  const nome = nomeCurtoCarta(item.nome)
  const partes: string[] = []

  if (varias) {
    partes.push(`<p style="margin:0 0 4px;font-size:18px;font-weight:800;color:#f0f0f0;letter-spacing:-0.02em;${FONT}">${escapeHtml(item.nome)}</p>`)
    if (item.custodia) partes.push(`<p style="margin:0;font-size:12px;color:#9ca3af;${FONT}">Custódia ${escapeHtml(item.custodia)}</p>`)
  }

  // Antes e depois
  if (item.fotoAntes && item.fotoDepois) {
    partes.push(rotuloSecao('Antes e depois, na mesma luz'))
    partes.push(duasColunas(
      `${legendaFoto('Na chegada')}${imgServico(item.fotoAntes, `${nome} na chegada, frente. A foto também fica na página do pedido.`, 238)}`,
      `${legendaFoto('Na saída', '#22c55e')}${imgServico(item.fotoDepois, `${nome} na saída, frente. A foto também fica na página do pedido.`, 238)}`,
    ))
  } else if (item.fotoDepois || item.fotoAntes) {
    const unica = (item.fotoDepois || item.fotoAntes) as string
    partes.push(rotuloSecao(item.fotoDepois ? 'Como ela saiu da bancada' : 'Registro da bancada'))
    partes.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center">${imgServico(unica, `${nome}, frente. A foto também fica na página do pedido.`, 280)}</td></tr></table>`)
  }

  // Galeria das fotos finais (ate 4, em grade 2x2)
  const galeria = (item.galeria || []).slice(0, 4)
  if (galeria.length) {
    partes.push(rotuloSecao('Mais fotos da saída'))
    const cel = (g?: { url: string; legenda: string }) => g
      ? `${imgServico(g.url, `${nome}: ${g.legenda}. A foto também fica na página do pedido.`, 238, 8)}<p style="margin:6px 0 12px;font-size:11px;color:#9ca3af;text-align:center;${FONT}">${escapeHtml(g.legenda)}</p>`
      : '&nbsp;'
    for (let i = 0; i < galeria.length; i += 2) partes.push(duasColunas(cel(galeria[i]), cel(galeria[i + 1])))
  }

  // Condicao chegada -> saida, pilar a pilar
  const cond = item.condicao || []
  if (cond.length) {
    const temSaida = cond.some(c => c.saida)
    partes.push(rotuloSecao(temSaida ? 'Condição: chegada e saída' : 'Condição registrada'))
    let ladoAtual = ''
    const linhas = cond.map(c => {
      const cab = c.lado !== ladoAtual
        ? `<tr><td colspan="2" bgcolor="#141620" style="background-color:#141620;padding:8px 14px;font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#6b7280;${FONT}">${escapeHtml(c.lado)}</td></tr>`
        : ''
      ladoAtual = c.lado
      const valor = c.chegada && c.saida
        ? `<span style="color:#9ca3af;white-space:nowrap;">${escapeHtml(c.chegada)} <span style="color:#6b7280;">&rarr;</span></span> <strong style="color:${c.melhorou ? '#22c55e' : '#f0f0f0'};white-space:nowrap;">${escapeHtml(c.saida)}</strong>`
        : `<strong style="color:#f0f0f0;white-space:nowrap;">${escapeHtml(c.saida || c.chegada || '')}</strong>`
      return `${cab}<tr>
        <td style="padding:9px 14px;font-size:13px;color:#9ca3af;border-top:1px solid #2d3748;${FONT}">${escapeHtml(c.pilar)}</td>
        <td align="right" style="padding:9px 14px;font-size:13px;border-top:1px solid #2d3748;${FONT}">${valor}</td>
      </tr>`
    }).join('')
    partes.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;">${linhas}</table>`)
    if (cond.some(c => c.melhorou)) {
      partes.push(`<p style="margin:8px 0 0;font-size:12px;color:#6b7280;${FONT}">Em verde, os pontos que melhoraram. A escala é da bancada: excelente, muito bom, bom, regular e ruim.</p>`)
    }
  }

  // O que foi feito
  const procs = item.procedimentos || []
  if (procs.length) {
    partes.push(rotuloSecao('O que o Edu fez na bancada'))
    partes.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${procs.map(pr => `
      <tr>
        <td width="18" valign="top" style="padding:12px 0 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="8" height="8" bgcolor="#f59e0b" style="background-color:#f59e0b;width:8px;height:8px;border-radius:2px;font-size:1px;line-height:1px;">&nbsp;</td></tr></table></td>
        <td valign="top" style="padding:6px 0;${FONT}">
          <p style="margin:0;font-size:14px;line-height:1.5;color:#f0f0f0;${FONT}">${escapeHtml(pr.feito)}</p>
          ${pr.motivo ? `<p style="margin:2px 0 0;font-size:12px;line-height:1.5;color:#9ca3af;${FONT}">Motivo: ${escapeHtml(pr.motivo)}</p>` : ''}
        </td>
      </tr>`).join('')}</table>`)
  }

  // Laudo resumido
  const laudo = item.laudo || []
  if (laudo.length) {
    partes.push(rotuloSecao('Laudo resumido'))
    partes.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid rgba(245,158,11,0.35);">
      ${laudo.map((l, i) => `<tr>
        <td style="padding:9px 14px;font-size:13px;color:#9ca3af;${i ? 'border-top:1px solid #2d3748;' : ''}${FONT}">${escapeHtml(l.rotulo)}</td>
        <td align="right" style="padding:9px 14px;font-size:13px;font-weight:700;color:#f0f0f0;${i ? 'border-top:1px solid #2d3748;' : ''}${FONT}">${escapeHtml(l.valor)}</td>
      </tr>`).join('')}
    </table>`)
    if (laudo.some(l => /faixa/i.test(l.rotulo))) {
      partes.push(`<p style="margin:8px 0 0;font-size:12px;color:#6b7280;${FONT}">A faixa é uma estimativa da bancada. A nota final é sempre da graduadora.</p>`)
    }
  }

  return partes.join('')
}

/** Monta assunto e HTML sem enviar. Usado pelo envio e pela pre-visualizacao. */
export function renderServicoProntaEmail(args: ServicoProntaArgs): { subject: string; html: string; preheader: string } {
  const primeiro = primeiroNome(args.nome, 'colecionador')
  const itens = args.itens.length ? args.itens : [{ nome: 'sua carta' }]
  const varias = itens.length > 1
  const detalhe = itens.slice(0, SERVICO_PRONTA_DETALHE)
  const resto = itens.slice(SERVICO_PRONTA_DETALHE)
  const nome1 = nomeCurtoCarta(itens[0].nome)
  const dias = args.validadeFotosDias ?? 30
  const pagar = args.valorAPagarCents && args.valorAPagarCents > 0 ? args.valorAPagarCents : null
  const valorFmt = pagar ? (pagar / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : ''
  const urlCta = addUtm(args.pedidoUrl, 'servico-pronta', 'cta-button')
  const temAntesDepois = detalhe.some(i => i.fotoAntes && i.fotoDepois)

  const subject = varias
    ? `Suas ${itens.length} cartas estão prontas${temAntesDepois ? ': veja o antes e depois' : ''} (${args.numero})`
    : `${nome1} está pronta${temAntesDepois ? ': veja o antes e depois' : ''} (${args.numero})`
  const preheader = temAntesDepois
    ? `O antes e depois ${varias ? 'das suas cartas' : `da ${nome1}`}, na mesma luz, e tudo o que foi feito na bancada.`
    : `${varias ? 'Suas cartas saíram' : 'Sua carta saiu'} da bancada. Veja o resultado e o laudo.`

  // Hero: 1 carta grande, ou ate 3 lado a lado
  // Varias cartas: celulas em porcentagem, senao 3 x 130px estoura um
  // celular de 375px (medido: 460px de largura).
  // So entram cartas COM imagem: misturar com o desenho em HTML (altura fixa)
  // deixava a coluna da imagem espremida no celular. Nenhuma com imagem: uma
  // carta desenhada so, representando o pedido.
  const comImagem = detalhe.filter(i => i.imagemCatalogo || i.fotoDepois)
  const heroCartas = !varias
    ? cartaHero(itens[0], 220)
    : comImagem.length >= 2
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;max-width:${comImagem.length * 150}px;table-layout:fixed;"><tr>
          ${comImagem.map(i => `<td width="${Math.floor(100 / comImagem.length)}%" valign="top" style="padding:0 4px;">${cartaHero(i, 130, true)}</td>`).join('')}
        </tr></table>`
      : cartaHero(comImagem[0] || itens[0], comImagem.length ? 220 : 180)
  const pontos = ['#f59e0b', '#ef4444', '#f59e0b', '#22c55e', '#f59e0b', '#ef4444', '#f59e0b']
    .map(c => `<td width="6" height="6" bgcolor="${c}" style="background-color:${c};width:6px;height:6px;border-radius:3px;font-size:1px;line-height:1px;">&nbsp;</td><td width="8" style="font-size:1px;line-height:1px;">&nbsp;</td>`).join('')
  const hero = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1a1c24" style="background-color:#1a1c24;background-image:radial-gradient(circle at 50% 0%,rgba(245,158,11,0.30),rgba(26,28,36,0) 70%);border-radius:16px;border:1px solid rgba(245,158,11,0.35);">
      <tr><td align="center" style="padding:24px 16px 22px;${FONT}">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 18px;"><tr>${pontos}</tr></table>
        ${heroCartas}
        <p style="margin:18px 0 0;font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#f59e0b;${FONT}">Saiu da bancada</p>
        <p style="margin:4px 0 0;font-size:15px;font-weight:700;color:#f0f0f0;${FONT}">${escapeHtml(varias ? `${itens.length} cartas · pedido ${args.numero}` : itens[0].nome)}</p>
        ${!varias && itens[0].custodia ? `<p style="margin:4px 0 0;font-size:12px;color:#9ca3af;${FONT}">Custódia ${escapeHtml(itens[0].custodia)} · pedido ${escapeHtml(args.numero)}</p>` : ''}
      </td></tr>
    </table>`

  const titulo = varias ? 'Missão cumprida: suas cartas estão prontas' : 'Missão cumprida: sua carta está pronta'
  const intro = varias
    ? `Terminamos. As suas ${itens.length} cartas saíram da bancada do Edu e estão prontas para voltar para a sua coleção. Separamos abaixo o antes e depois de cada uma, na mesma luz da chegada, e tudo o que foi feito.`
    : `Terminamos. A <strong style="color:#f0f0f0;">${escapeHtml(nome1)}</strong> saiu da bancada do Edu e está pronta para voltar para a sua coleção. Separamos abaixo o antes e depois, na mesma luz da chegada, e tudo o que foi feito.`

  const blocos = detalhe.map((it, i) => `${varias && i > 0 ? divider() : varias ? '<div style="height:24px;"></div>' : ''}${blocoItemPronto(it, varias)}`).join('')

  const listaResto = resto.length ? `
    ${divider()}
    ${rotuloSecao(`E mais ${resto.length} ${resto.length === 1 ? 'carta' : 'cartas'}`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;">
      ${resto.map((it, i) => `<tr>
        <td style="padding:10px 14px;font-size:13px;color:#f0f0f0;${i ? 'border-top:1px solid #2d3748;' : ''}${FONT}">${escapeHtml(it.nome)}</td>
        <td align="right" style="padding:10px 14px;font-size:12px;color:#9ca3af;white-space:nowrap;${i ? 'border-top:1px solid #2d3748;' : ''}${FONT}">${escapeHtml(it.custodia || '')}</td>
      </tr>`).join('')}
    </table>
    ${p('As fotos, a condição e o laudo de cada uma estão na página do pedido.', 'font-size:13px;')}` : ''

  // Proximo passo. O VML do btn() tem 240px: o rotulo com valor nao cabe no
  // Outlook desktop, entao alarga so aqui (sem mexer no helper compartilhado).
  // E o `nowrap` do btn() empurrava o e-mail para 411px num celular de 375px:
  // aqui o rotulo pode quebrar em duas linhas.
  const passo = pagar
    ? `Falta só o pagamento de <strong style="color:#f0f0f0;">${valorFmt}</strong>. Assim que ele for confirmado, ${varias ? 'as cartas seguem' : 'a carta segue'} para a embalagem lacrada e você recebe o código de rastreio.`
    : `Agora ${varias ? 'as cartas seguem' : 'a carta segue'} para a embalagem lacrada, com valor declarado. Você recebe o código de rastreio assim que ${varias ? 'forem postadas' : 'ela for postada'}.`
  const cta = btn(pagar ? `Pagar ${valorFmt} e liberar o envio` : 'Ver o resultado completo', urlCta)
    .replace('width:240px', 'width:340px')
    .replace('white-space:nowrap;padding:14px 32px;', 'white-space:normal;line-height:1.35;text-align:center;padding:14px 24px;')
  const linkSecundario = pagar
    ? `<p style="margin:14px 0 0;text-align:center;font-size:13px;${FONT}"><a href="${urlCta}" style="color:#f59e0b;text-decoration:underline;">Ver o resultado completo</a></p>`
    : ''

  const proximo = `
    ${divider()}
    ${rotuloSecao('Próximo passo')}
    ${p(passo, 'margin-top:0;')}
    ${cta}
    ${linkSecundario}
    ${divider()}
    ${p(varias ? 'Obrigado por confiar as suas cartas à Bynx. Foi um prazer cuidar delas.' : 'Obrigado por confiar a sua carta à Bynx. Foi um prazer cuidar dela.', 'margin:0;color:#f0f0f0;')}
    ${p('Edu, da bancada da Bynx', 'margin:4px 0 0;font-size:13px;color:#9ca3af;')}`

  const html = baseLayout(`
    ${badge(args.servico, '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:12px;"></div>
    ${hero}
    <div style="height:28px;"></div>
    ${h1(escapeHtml(titulo))}
    ${p(`Oi, ${escapeHtml(primeiro)}.`)}
    ${p(intro)}
    ${blocos}
    ${listaResto}
    ${proximo}
  `, preheader, `<p style="margin:10px 16px 0;font-size:12px;line-height:1.6;color:#4b5563;${FONT}">Os links das fotos deste e-mail valem por ${dias} dias. Depois disso, todas as fotos continuam na página do pedido ${escapeHtml(args.numero)}.</p>`)

  return { subject: subjUser(subject), html, preheader }
}

export async function sendServicoProntaEmail(args: ServicoProntaArgs) {
  const { subject, html } = renderServicoProntaEmail(args)
  return enviar({ template: 'servico-pronta', from: FROM, to: args.to, subject, html })
}

// ── 5. SUPORTE — confirmação de ticket criado (para usuário) ─────────────────

export async function sendTicketCreatedUserEmail(args: {
  to: string
  userName?: string
  ticketId: string
  subject: string
}) {
  const firstName = primeiroNome(args.userName, 'Colecionador')
  const html = baseLayout(`
    ${badge('Ticket recebido', '#22c55e', 'rgba(34,197,94,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Recebemos sua mensagem ✅')}
    ${p(`${escapeHtml(firstName)}, seu ticket "<strong style="color:#f59e0b;">${escapeHtml(args.subject)}</strong>" foi criado e nossa equipe vai responder em breve.`)}
    ${p('Costumamos responder em até 24 horas úteis.')}
    ${btn('Ver meu ticket →', addUtm(`${APP_URL}/suporte/${args.ticketId}`, 'ticket-created-user', 'cta-button'))}
  `, `Recebemos seu ticket: ${args.subject}`)

  return enviar({ template: 'ticket-created-user', from: FROM, to: args.to, subject: subjInterno('Suporte', `Ticket recebido: ${args.subject}`), html })
}

// ── 6. SUPORTE — resposta do usuário (para admin) ────────────────────────────

export async function sendUserReplyAdminEmail(args: {
  to: string
  userEmail: string
  userName?: string
  ticketId: string
  subject: string
  message: string
}) {
  const html = baseLayout(`
    ${badge('Nova Resposta', '#60a5fa', 'rgba(96,165,250,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Nova resposta em ticket')}
    ${p(`<strong style="color:#f0f0f0;">${escapeHtml(args.userName || 'Colecionador')}</strong> (${escapeHtml(args.userEmail)}) respondeu em "<em style="color:#f59e0b;">${escapeHtml(args.subject)}</em>":`)}
    ${blocoMensagem(args.message)}
    ${btn('Responder no painel →', addUtm(`${APP_URL}/admin/tickets/${args.ticketId}`, 'ticket-user-reply', 'cta-button'))}
  `, `Nova resposta: ${args.subject}`)

  return enviar({ template: 'user-reply-admin', from: FROM, to: args.to, subject: subjInterno('Suporte', `Resposta: ${args.subject}`), html })
}

// ── 7. SUPORTE — resposta do admin (para o usuário) ──────────────────────────

export async function sendAdminReplyUserEmail(args: {
  to: string
  userName?: string
  ticketId: string
  subject: string
  message: string
}) {
  const firstName = primeiroNome(args.userName, 'Colecionador')
  const html = baseLayout(`
    ${badge('Resposta da Equipe', '#22c55e', 'rgba(34,197,94,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Você tem uma nova resposta')}
    ${p(`${escapeHtml(firstName)}, nossa equipe respondeu seu ticket "<strong style="color:#f59e0b;">${escapeHtml(args.subject)}</strong>":`)}
    ${blocoMensagem(args.message)}
    ${btn('Ver conversa completa →', addUtm(`${APP_URL}/suporte/${args.ticketId}`, 'ticket-admin-reply', 'cta-button'))}
    ${divider()}
    <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Para responder, basta abrir a conversa no botão acima. Você também pode responder este email, mas o caminho mais rápido é pelo app. 📬</p>
  `, `Resposta para seu ticket: ${args.subject}`)

  return enviar({ template: 'admin-reply-user', from: FROM, to: args.to, subject: subjInterno('Suporte', args.subject), html })
}

// ── 7-bis. SUPORTE — conversa ABERTA pela equipe (para o usuário) ────────────
//
// Diferente do sendAdminReplyUserEmail: la a equipe RESPONDE algo que o
// usuario abriu. Aqui a equipe COMECA a conversa — caso tipico e pedir
// documento ou informacao pra validar uma loja. O texto precisa dizer por que
// a Bynx esta falando com a pessoa do nada, senao parece phishing.
//
// Usa subjInterno como o resto do fluxo de ticket, de proposito: assunto
// diferente parte a thread na caixa de quem responde.

export async function sendAdminNovaConversaEmail(args: {
  to: string
  userName?: string
  ticketId: string
  subject: string
  message: string
}) {
  const firstName = primeiroNome(args.userName, 'Colecionador')
  const html = baseLayout(`
    ${badge('Mensagem da Equipe', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1('A equipe da Bynx te enviou uma mensagem')}
    ${p(`${escapeHtml(firstName)}, abrimos uma conversa com você sobre "<strong style="color:#f59e0b;">${escapeHtml(args.subject)}</strong>":`)}
    ${blocoMensagem(args.message)}
    ${btn('Responder →', addUtm(`${APP_URL}/suporte/${args.ticketId}`, 'ticket-admin-nova', 'cta-button'))}
    ${divider()}
    <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Você está recebendo isso porque tem conta na Bynx e nossa equipe precisou falar com você. Responda pelo botão acima — a conversa fica registrada na sua conta. 📬</p>
  `, `A equipe da Bynx te enviou uma mensagem sobre ${args.subject}`)

  return enviar({ template: 'admin-nova-conversa', from: FROM, to: args.to, subject: subjInterno('Suporte', args.subject), html })
}

// ── 7-ter. LOJAS — pedido de documentos pro Selo de Loja Validada ───────────
//
// Disparado quando o admin APROVA a loja. Aprovar poe a loja no ar; o SELO e
// outra coisa, e depende de conferir documento.
//
// ★ O texto original dizia "e so responder este e-mail com os arquivos". Nao
// da: o remetente e noreply@bynx.gg e a resposta — com o documento junto — se
// perde. Por isso a conversa vive num TICKET e o botao leva pra la, onde ha
// upload de arquivo em bucket privado.
//
// ★ Voz da Bynx (regra de 08/10): saiu o "Aqui e o Eduardo, fundador". O
// e-mail nao e ticket -- ele LEVA ao ticket, e o ticket continua pessoal. Para
// o pedido de documento nao parecer golpe, o texto diz onde o envio acontece
// (dentro da conta, conversa privada) e o que acontece com os arquivos.

/**
 * ★ O VOCABULARIO INTEIRO MUDA QUANDO QUEM VENDE NAO E LOJA (06/11/2026).
 *
 * Uma linha de `lojas` com `natureza = 'colecionador'` e uma PESSOA vendendo
 * da propria colecao -- ela nao tem loja, nao tem balcao e nao tem prateleira.
 * Os doze e-mails desta familia chamavam todo mundo de loja e de lojista, e o
 * primeiro que o Joao recebeu em 06/11 dizia "Que bom ter A joao guilherme
 * kindel na Bynx": o artigo pressupoe nome de estabelecimento.
 *
 * Centralizado de proposito. Com doze ternarios soltos, o proximo ajuste de
 * texto acerta um e-mail e deixa os outros onze dizendo outra coisa -- foi
 * exatamente o que aconteceu com a lista de documentos, que ficou certa
 * enquanto a moldura em volta continuava falando de loja.
 *
 * ★ "Guia de Lojas" continua sendo o nome da pagina, e o colecionador aparece
 * nela na ABA de Colecionadores (`?quem=colecionadores`, ver lib/naturezaLoja).
 * O e-mail diz a aba em vez de inventar um "Guia de Colecionadores" que nao
 * existe. As URLs (`/lojas/[slug]`, `/minha-loja`) NAO mudam.
 */
interface VocVendedor {
  /** Eyebrow dos e-mails da regua. */
  badge: string
  /** Com artigo, para meio de frase: "o plano da sua loja". */
  possessivo: string
  /** Sem artigo: "a sua <b>loja</b> continua no ar". */
  substantivo: string
  /** Fallback do primeiro nome quando `users.name` esta vazio. */
  tratamento: string
  /** Fallback de `args.loja` vazio. */
  semNome: string
  /** Onde a pagina publica aparece. */
  ondeAparece: string
}

const VOC_LOJA: VocVendedor = {
  badge: 'Sua loja',
  possessivo: 'sua loja',
  substantivo: 'loja',
  tratamento: 'lojista',
  semNome: 'sua loja',
  ondeAparece: 'no Guia de Lojas',
}

const VOC_COLECIONADOR: VocVendedor = {
  badge: 'Sua página',
  possessivo: 'sua página',
  substantivo: 'página',
  tratamento: 'colecionador',
  semNome: 'sua página',
  ondeAparece: 'no Guia, na aba de Colecionadores',
}

function voc(colecionador?: boolean | null): VocVendedor {
  return colecionador ? VOC_COLECIONADOR : VOC_LOJA
}

/**
 * ★ DUAS LISTAS, PORQUE COLECIONADOR NAO TEM CNPJ (06/11/2026). Este e-mail
 * pedia Cartao CNPJ e fotos da LOJA FISICA de todo mundo -- inclusive de quem
 * cadastrou a pagina para vender da propria colecao. Cinco colecionadores ja
 * tinham recebido o pedido e NENHUM se verificou.
 *
 * O texto aqui espelha `mensagemInicial` em lib/verificacaoLoja: quem recebe
 * le os dois (o e-mail e a conversa), e divergir seria pedir duas listas
 * diferentes para a mesma pessoa.
 */
export async function sendEmailLojaVerificacao(args: {
  to: string
  nomeUser: string
  nomeLoja: string
  ticketId: string
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const primeiro = primeiroNome(args.nomeUser, 'tudo bem')
  const ehCol = !!args.colecionador
  const item = (t: string) => `<tr>
      <td valign="top" style="padding:0 10px 10px 0;font-size:14px;color:${B2B_LINK_COLOR};${FONT}">•</td>
      <td valign="top" style="padding:0 0 10px;font-size:14px;color:rgba(255,255,255,0.72);line-height:1.6;${FONT}">${t}</td>
    </tr>`

  const html = baseLayout(`
    ${badge(ehCol ? 'Verificação de perfil' : 'Verificação de loja', B2B_LINK_COLOR, 'rgba(96,165,250,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Falta pouco para o seu selo')}
    ${p(`Olá, ${escapeHtml(primeiro)}, tudo bem?`)}
    ${p(ehCol
      // Sem "a {nome}" aqui: o artigo pressupoe nome de estabelecimento, e
      // este e-mail vai para uma pessoa -- "ter a joao guilherme kindel".
      ? `Que bom ter você na Bynx. Para concluir a verificação e liberar o <strong style="color:#f0f0f0;">Selo de Colecionador Verificado</strong> na página <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> — o selo é o que sinaliza a quem compra que existe uma pessoa real, com coleção real, do outro lado — precisamos confirmar alguns itens:`
      : `Que bom ter a <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> na Bynx. Para concluir a verificação e liberar o <strong style="color:#f0f0f0;">Selo de Loja Validada</strong> no seu perfil — o selo é o que sinaliza aos colecionadores que a sua loja é uma empresa real e confiável — precisamos confirmar alguns itens:`)}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 4px;">
      ${ehCol
        ? item('CPF do responsável pela conta')
        : item('Cartão CNPJ da loja, com situação cadastral ativa (ou CCMEI, no caso de MEI)')}
      ${item('Documento do responsável pela conta (RG ou CNH)')}
      ${ehCol
        ? item('Um canal ativo de vendas (Instagram ou perfil em marketplace)')
        : item('Um canal ativo de vendas (site, Instagram ou perfil em marketplace)')}
      ${ehCol
        ? item('Uma ou duas fotos da sua coleção')
        : item('Uma ou duas fotos da loja física ou do estoque')}
    </table>

    ${p('Clique no botão abaixo e envie os arquivos por lá — é uma conversa privada entre você e a Bynx, dentro da sua conta. Usamos essas informações apenas para a validação e não compartilhamos com terceiros. Assim que conferirmos, o selo é ativado no mesmo dia e os arquivos são apagados.')}

    ${btnB2B('Enviar os documentos', addUtm(`${APP_URL}/suporte/${args.ticketId}`, 'loja-verificacao', 'cta-button'))}

    ${divider()}
    <p style="margin:0 0 12px;font-size:12.5px;color:rgba(255,255,255,0.45);line-height:1.65;${FONT}">
      <em>Um detalhe importante: dados bancários e fiscais para receber pagamentos não entram aqui. Isso é feito de forma segura no momento em que você ativar o recebimento pela plataforma.</em>
    </p>
    <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.55);line-height:1.7;${FONT}">
      Qualquer dúvida, é só responder por lá que ajudamos.
    </p>
    ${assinaturaLogo()}
  `, `${escapeHtml(args.nomeLoja)}: falta pouco para o ${ehCol ? 'Selo de Colecionador Verificado' : 'Selo de Loja Validada'}`)

  return enviar({
    template: 'email-loja-verificacao', from: FROM, to: args.to,
    // "Verificação da joao guilherme kindel" nao se le. Para pessoa o assunto
    // fala do perfil; o nome dela ja aparece no preheader e no corpo.
    subject: subjUser(ehCol ? 'Verificação do seu perfil' : `Verificação da ${args.nomeLoja}`),
    html,
  })
}

// ── 8. SUPORTE — mudança de status (para o usuário) ──────────────────────────

const STATUS_LABEL: Record<string, { label: string; color: string; emoji: string }> = {
  open:        { label: 'Aberto',       color: '#f59e0b', emoji: '📬' },
  in_progress: { label: 'Em andamento', color: '#60a5fa', emoji: '⚙️' },
  resolved:    { label: 'Resolvido',    color: '#22c55e', emoji: '✅' },
  closed:      { label: 'Fechado',      color: '#64748b', emoji: '📪' },
}

export async function sendTicketStatusChangedEmail(args: {
  to: string
  userName?: string
  ticketId: string
  subject: string
  status: 'open' | 'in_progress' | 'resolved' | 'closed'
}) {
  const info = STATUS_LABEL[args.status] || STATUS_LABEL.open
  const firstName = primeiroNome(args.userName, 'Colecionador')
  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;">
      <div style="font-size:48px;line-height:1;">${info.emoji}</div>
    </div>
    ${h1(`Ticket ${info.label.toLowerCase()}`)}
    ${p(`${escapeHtml(firstName)}, o status do seu ticket "<strong style="color:#f59e0b;">${escapeHtml(args.subject)}</strong>" foi atualizado para <strong style="color:${info.color};">${info.label}</strong>.`)}
    ${args.status === 'resolved' ? p('Se ainda tiver dúvidas ou o problema voltar, é só responder o ticket — ele reabre automaticamente.') : ''}
    ${btn('Ver ticket →', addUtm(`${APP_URL}/suporte/${args.ticketId}`, 'ticket-status-changed', 'cta-button'))}
  `, `Seu ticket agora está ${info.label.toLowerCase()}`)

  return enviar({ template: 'ticket-status-changed', from: FROM, to: args.to, subject: subjInterno('Suporte', `${info.label}: ${args.subject}`), html })
}

// ─────────────────────────────────────────────────────────────────────────────
// EMAILS B2B — LOJAS
// Usam paleta azul-roxo: gradient `#60a5fa → #a855f7` (Pro) ou `#a855f7 → #ec4899` (Premium).
// Links de contato em azul `#60a5fa` em vez de laranja.
// ─────────────────────────────────────────────────────────────────────────────

// ── 9. LOJAS — loja aprovada (para o owner) ──────────────────────────────────

/**
 * ★ PASSO 1 DA REGUA DO LOJISTA (12/09/2026). Este email ja existia e ja era
 * bom -- o que faltava era dizer O QUE FAZER. A versao anterior fechava com
 * "aproveita pra colocar fotos e deixar tudo bonito", que e um convite vago
 * para uma tela que a pessoa nunca viu.
 *
 * Medido nas 10 lojas ativas: 9 sem nenhuma foto, 7 com a vitrine vazia, 7 que
 * nunca abriram os recebimentos. Ou seja, a loja media LE este email e nao faz
 * nenhuma das tres coisas. Agora sao tres passos numerados, na ordem em que
 * importam, e o trial vem com DATA em vez de "14 dias" -- a data e o unico
 * jeito de a pessoa saber quando, sem ter que contar.
 *
 * Nao virou um segundo email de boas-vindas de proposito: dois emails no mesmo
 * minuto e a regua fazendo spam de si mesma logo no primeiro passo.
 */
export async function sendEmailLojaAprovada(args: {
  to: string
  nomeUser: string
  nomeLoja: string
  slug: string
  /** ISO de `lojas.plano_expira_em`. Sem ela o texto cai em "14 dias". */
  trialAte?: string | null
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const ehCol = !!args.colecionador
  const V = voc(ehCol)
  const fimTrial = args.trialAte ? new Date(args.trialAte) : null
  const quandoTrial = fimTrial && Number.isFinite(fimTrial.getTime())
    ? fimTrial.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', timeZone: 'America/Sao_Paulo' })
    : null
  const urlPublica = `${APP_URL}/lojas/${args.slug}`
  const urlEdicao  = `${APP_URL}/minha-loja`

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;">
      <div style="font-size:48px;line-height:1;">🎉</div>
    </div>
    ${h1(ehCol ? 'Sua página foi aprovada!' : 'Sua loja foi aprovada!')}
    ${p(`${escapeHtml(firstName)}, boa notícia: <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> foi aprovada pela equipe da Bynx e já está no ar ${V.ondeAparece}.`)}
    ${divider()}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;">
      <tr><td style="padding:14px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">Página pública</td></tr>
      <tr><td style="padding:0 18px 12px;font-size:13px;${FONT}"><a href="${addUtm(urlPublica, 'loja-approved', 'link-publica')}" style="color:${B2B_LINK_COLOR};text-decoration:none;word-break:break-all;">${urlPublica}</a></td></tr>
      <tr><td colspan="2" bgcolor="#2d3748" style="background-color:#2d3748;height:1px;font-size:1px;line-height:1px;padding:0;">&nbsp;</td></tr>
      <tr><td style="padding:12px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">Painel de edição</td></tr>
      <tr><td style="padding:0 18px 14px;font-size:13px;${FONT}"><a href="${addUtm(urlEdicao, 'loja-approved', 'link-edicao')}" style="color:${B2B_LINK_COLOR};text-decoration:none;">${urlEdicao}</a></td></tr>
    </table>
    ${btnB2B(ehCol ? 'Abrir minha página →' : 'Abrir minha loja →', addUtm(urlEdicao, 'loja-approved', 'cta-button'))}
    ${divider()}
    ${p('<strong style="color:#60a5fa;">Faltam três coisas para ela vender:</strong>')}
    ${checklist([
      { feito: false, texto: ehCol ? 'Subir uma imagem e escrever a descrição' : 'Subir o logo e escrever a descrição' },
      { feito: false, texto: 'Colocar pelo menos um item à venda' },
      { feito: false, texto: 'Ativar os recebimentos, senão não há botão de comprar' },
    ])}
    ${divider()}
    ${p(`<strong style="color:#60a5fa;">⭐ O seu Pro começou agora</strong> e vai até <strong style="color:#f0f0f0;">${quandoTrial || 'daqui a 14 dias'}</strong>. Ele libera 5 fotos na ${V.substantivo}, redes sociais e descrição sem limite.`)}
    ${p(`Depois dessa data, você escolhe entre continuar no <strong style="color:#f0f0f0;">Pro (R$ 39/mês)</strong> ou seguir no <strong style="color:#f0f0f0;">Básico (grátis)</strong>. A ${V.substantivo} continua no ar nos dois casos.`)}
    <p style="margin:16px 0 0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Qualquer dúvida, é só responder este email. 📬 <a href="mailto:suporte@bynx.gg" style="color:${B2B_LINK_COLOR};text-decoration:none;">suporte@bynx.gg</a></p>
  `, ehCol
    ? `${args.nomeLoja} foi aprovada e já está no ar!`
    : `Sua loja ${args.nomeLoja} foi aprovada e já está no ar!`)

  return enviar({
    template: 'email-loja-aprovada', from: FROM, to: args.to,
    subject: subjUser(ehCol ? `🎉 Sua página foi aprovada!` : `🎉 Sua loja foi aprovada!`),
    html,
  })
}

// ── 10. LOJAS — loja suspensa (para o owner) ─────────────────────────────────
//
// Mantém vermelho como cor de alerta (universal). Só os links de contato
// usam azul B2B em vez de laranja, pra coerência com o restante dos emails de loja.

export async function sendEmailLojaSuspensa(args: {
  to: string
  nomeUser: string
  nomeLoja: string
  motivo: string
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const ehCol = !!args.colecionador
  const V = voc(ehCol)

  const html = baseLayout(`
    ${badge(ehCol ? 'Página suspensa' : 'Loja suspensa', '#ef4444', 'rgba(239,68,68,0.15)')}
    <div style="height:16px;"></div>
    ${h1(ehCol ? 'Sua página foi suspensa' : 'Sua loja foi suspensa')}
    ${p(`${escapeHtml(firstName)}, precisamos te avisar que <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> foi suspensa temporariamente no Guia da Bynx.`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid rgba(239,68,68,0.3);margin-top:16px;">
      <tr><td style="padding:14px 18px 6px;font-size:11px;color:#ef4444;${FONT}text-transform:uppercase;letter-spacing:0.08em;font-weight:700;">Motivo</td></tr>
      <tr><td style="padding:0 18px 16px;font-size:14px;color:rgba(255,255,255,0.8);line-height:1.6;${FONT}white-space:pre-wrap;">${escapeHtml(args.motivo)}</td></tr>
    </table>
    ${divider()}
    ${p(`Enquanto suspensa, a ${V.possessivo} <strong style="color:#ef4444;">não aparece</strong> no guia público. Para contestar ou pedir a reativação, é só responder este email explicando o que mudou.`)}
    ${p('Nossa equipe analisa todos os pedidos e responde em até 48 horas úteis.')}
    <p style="margin:16px 0 0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">📬 <a href="mailto:suporte@bynx.gg" style="color:${B2B_LINK_COLOR};text-decoration:none;">suporte@bynx.gg</a></p>
  `, ehCol
    ? `${args.nomeLoja} foi suspensa na Bynx`
    : `Sua loja ${args.nomeLoja} foi suspensa na Bynx`)

  return enviar({
    template: 'email-loja-suspensa', from: FROM, to: args.to,
    subject: subjUser(ehCol ? `Sua página foi suspensa` : `Sua loja foi suspensa`),
    html,
  })
}

// ── 11. LOJAS — plano alterado (para o owner) ────────────────────────────────
//
// Disparado por:
//   - Admin via /api/admin/lojas/[id]/plano (concessão manual)
//   - Webhook Stripe via checkout.session.completed (assinatura comprada)
//
// Cores agora são B2B-coerentes:
//   - Pro:     `#60a5fa` (azul) — gradient `#60a5fa → #a855f7`
//   - Premium: `#a855f7` (roxo) — gradient `#a855f7 → #ec4899`
//   - Básico:  cinza neutro

const PLANO_INFO: Record<string, {
  label: string
  color: string
  bgColor: string
  borderColor: string
  gradient: string
  msoSolid: string
  descricao: string
  emoji: string
}> = {
  basico: {
    label: 'Básico',
    color: 'rgba(255,255,255,0.7)',
    bgColor: 'rgba(255,255,255,0.04)',
    borderColor: 'rgba(255,255,255,0.12)',
    gradient: 'linear-gradient(135deg,#9ca3af,#6b7280)',
    msoSolid: '#6b7280',
    emoji: '📋',
    descricao: 'Listagem gratuita no Guia. Você pode fazer upgrade a qualquer momento para desbloquear fotos, redes sociais e mais visibilidade.',
  },
  pro: {
    label: 'Pro',
    color: '#60a5fa',
    bgColor: 'rgba(96,165,250,0.10)',
    borderColor: 'rgba(96,165,250,0.30)',
    gradient: B2B_GRADIENT_PRO,
    msoSolid: '#7c83f8',
    emoji: '⭐',
    descricao: 'Até 5 fotos, redes sociais, especialidades ilimitadas e destaque acima do Básico no Guia.',
  },
  premium: {
    label: 'Premium',
    color: '#a855f7',
    bgColor: 'rgba(168,85,247,0.10)',
    borderColor: 'rgba(168,85,247,0.30)',
    gradient: B2B_GRADIENT_PREMIUM,
    msoSolid: '#c47ce0',
    emoji: '👑',
    descricao: 'Até 10 fotos, eventos e torneios, analytics e rotação no topo da listagem.',
  },
}

function fmtDataExpiracao(iso: string | null | undefined): string {
  if (!iso) return 'sem expiração (permanente)'
  const d = new Date(iso)
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
}

export async function sendEmailLojaPlanoAlterado(args: {
  to: string
  nomeUser: string
  nomeLoja: string
  slug: string
  planoAnterior: 'basico' | 'pro' | 'premium'
  planoNovo: 'basico' | 'pro' | 'premium'
  expiraEm: string | null  // ISO date string ou null para permanente
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const ehCol = !!args.colecionador
  const V = voc(ehCol)
  const cfgNovo = PLANO_INFO[args.planoNovo]
  const cfgAnterior = PLANO_INFO[args.planoAnterior]
  const urlEdicao = `${APP_URL}/minha-loja`

  // Detectar se é upgrade ou downgrade pra ajustar o tom
  const ordemPlanos: Record<string, number> = { basico: 0, pro: 1, premium: 2 }
  const isUpgrade = ordemPlanos[args.planoNovo] > ordemPlanos[args.planoAnterior]

  const titulo = isUpgrade
    ? `${ehCol ? 'Sua página' : 'Sua loja'} foi promovida para ${cfgNovo.label}!`
    : `Plano da ${V.possessivo} foi atualizado`

  const introducao = isUpgrade
    ? `${escapeHtml(firstName)}, ótima notícia: <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> agora está no plano <strong style="color:${cfgNovo.color};">${cfgNovo.label}</strong>! 🎉`
    : `${escapeHtml(firstName)}, queremos te avisar que o plano da ${V.possessivo} <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> foi alterado de <strong style="color:${cfgAnterior.color};">${cfgAnterior.label}</strong> para <strong style="color:${cfgNovo.color};">${cfgNovo.label}</strong>.`

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;">
      <div style="font-size:48px;line-height:1;">${cfgNovo.emoji}</div>
    </div>
    ${h1(titulo)}
    ${p(introducao)}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid ${cfgNovo.borderColor};margin-top:16px;">
      <tr>
        <td style="padding:14px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">
          Plano atual
        </td>
      </tr>
      <tr>
        <td style="padding:0 18px 12px;font-size:18px;font-weight:800;color:${cfgNovo.color};${FONT}">
          ${cfgNovo.label}
        </td>
      </tr>
      <tr><td colspan="2" bgcolor="#2d3748" style="background-color:#2d3748;height:1px;font-size:1px;line-height:1px;padding:0;">&nbsp;</td></tr>
      <tr>
        <td style="padding:12px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">
          Validade
        </td>
      </tr>
      <tr>
        <td style="padding:0 18px 14px;font-size:14px;color:rgba(255,255,255,0.8);${FONT}">
          ${args.planoNovo === 'basico'
            ? 'Sem expiração'
            : `Válido até <strong style="color:#f0f0f0;">${fmtDataExpiracao(args.expiraEm)}</strong>`
          }
        </td>
      </tr>
    </table>

    ${p(`<strong style="color:#f0f0f0;">O que isso significa:</strong> ${cfgNovo.descricao}`)}

    ${btnB2B(ehCol ? 'Acessar minha página →' : 'Acessar minha loja →', addUtm(urlEdicao, 'loja-plano-changed', 'cta-button'), cfgNovo.gradient, cfgNovo.msoSolid)}

    ${divider()}
    <p style="margin:16px 0 0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Qualquer dúvida sobre essa mudança, é só responder este email. 📬 <a href="mailto:suporte@bynx.gg" style="color:${B2B_LINK_COLOR};text-decoration:none;">suporte@bynx.gg</a></p>
  `, isUpgrade
    ? `${ehCol ? '' : 'Sua loja '}${args.nomeLoja} foi promovida para ${cfgNovo.label}!`
    : `Plano da ${ehCol ? 'página' : 'loja'} ${args.nomeLoja} foi atualizado para ${cfgNovo.label}`)

  // subjUser poe o sufixo "— Bynx.gg". Por isso o "na Bynx" sai do meio: a
  // convencao no topo do arquivo pede exatamente isso ("Bem-vindo a Bynx —
  // Bynx.gg" fica bobo).
  const subject = subjUser(isUpgrade
    ? `${cfgNovo.emoji} ${ehCol ? 'Sua página' : 'Sua loja'} agora é ${cfgNovo.label}`
    : `Plano da ${V.possessivo} foi atualizado para ${cfgNovo.label}`)

  return enviar({ template: 'email-loja-plano-alterado', from: FROM, to: args.to, subject, html })
}

// ── 12. PURCHASE — confirmação de compra (após webhook Stripe) ───────────────
//
// Mantém paleta B2C (laranja-vermelho): cobre fluxos B2C apenas:
//   - 'pro_mensal'   → assinatura Pro mensal ativada
//   - 'pro_anual'    → assinatura Pro anual ativada
//   - 'separadores'  → pacote de separadores PDF desbloqueado
//   - 'scan_*'       → qualquer pacote de créditos de scan
//
// Fluxos B2B (Lojista) NÃO chamam essa função — usam sendEmailLojaPlanoAlterado.

/**
 * Email dedicado das Paginas Lendarias — mostra A PAGINA COMPRADA (arte em
 * destaque via URL publica), o tema da cena e o passo a passo de uso.
 * paginaId '*' = Colecao Lendaria (pacote completo).
 */
export async function sendPaginaLendariaEmail(
  to: string,
  name: string,
  paginaId: string
) {
  const { getPaginaLendaria, PAGINAS_LENDARIAS } = await import('./paginas-lendarias')
  const firstName = primeiroNome(name, 'Colecionador')
  const pacote = paginaId === '*'
  const pagina = pacote ? null : getPaginaLendaria(paginaId)

  const arteUrl = (id: string) => `${APP_URL}/paginas-lendarias/${id}-lp.webp`

  const heroImg = pacote
    ? `
      <table width="100%" cellpadding="0" cellspacing="0"><tr>
        ${['moonbreon', 'eeveelutions', 'mega-charizard-x'].map(id => `
          <td align="center" style="padding:0 4px;">
            <img src="${arteUrl(id)}" width="140" alt="Página Lendária" style="width:140px;border-radius:10px;border:1px solid rgba(245,158,11,0.35);display:block;" />
          </td>`).join('')}
      </tr></table>
      <p style="margin:10px 0 0;font-size:12px;color:rgba(255,255,255,0.4);text-align:center;">...e mais ${PAGINAS_LENDARIAS.length - 3} páginas te esperando no fichário 🔥</p>`
    : `
      <img src="${arteUrl(paginaId)}" width="280" alt="Página Lendária ${escapeHtml(pagina?.nome || paginaId)}" style="width:280px;max-width:100%;border-radius:14px;border:1px solid rgba(245,158,11,0.4);display:block;margin:0 auto;" />
      <p style="margin:12px 0 0;font-size:15px;font-weight:700;color:#ffffff;text-align:center;">${escapeHtml(pagina?.nome || paginaId)}</p>
      ${pagina?.sub ? `<p style="margin:2px 0 0;font-size:12px;color:rgba(255,255,255,0.45);text-align:center;">${escapeHtml(pagina.sub)}</p>` : ''}
`

  const titulo = pacote ? 'A Coleção Lendária é sua! 🌙' : `${escapeHtml(pagina?.nome || 'Sua página')} é sua! 🌙`
  const intro = pacote
    ? `${escapeHtml(firstName)}, todas as <strong style="color:#f59e0b;">${PAGINAS_LENDARIAS.length} Páginas Lendárias</strong> estão liberadas no seu fichário — incluindo as novas de cada trimestre, sem pagar mais nada.`
    : `${escapeHtml(firstName)}, sua página <strong style="color:#f59e0b;">${escapeHtml(pagina?.nome || paginaId)}</strong> está liberada no seu fichário. A arte da carta agora continua pela página inteira — olha ela aí embaixo. 👇`

  const passos = `
    <p style="margin:0 0 10px;font-size:13px;font-weight:700;color:rgba(255,255,255,0.85);">Seus próximos 3 minutos:</p>
    <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);line-height:1.7;">📖 <strong style="color:rgba(255,255,255,0.8);">Folheie</strong> — abra o fichário e veja sua carta no cenário completo</p>
    <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);line-height:1.7;">🖨️ <strong style="color:rgba(255,255,255,0.8);">Imprima</strong> — botão "Imprimir A4": escala 100%, sem margens, papel couché fosco 180-230g. Recorte nas linhas e monte no fichário físico (bolso 63x88mm)</p>
    <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);line-height:1.7;">📱 <strong style="color:rgba(255,255,255,0.8);">Compartilhe</strong> — botão "Compartilhar" gera a imagem da página pronta pro Instagram</p>`

  const upsell = pacote ? '' : `
    ${divider()}
    <p style="margin:0;font-size:12.5px;color:rgba(255,255,255,0.5);line-height:1.6;text-align:center;">Gostou? A <strong style="color:#f59e0b;">Coleção Lendária</strong> libera as ${PAGINAS_LENDARIAS.length} páginas de uma vez por R$ 79,90 — avulsas custariam R$ ${(PAGINAS_LENDARIAS.length * 12.9).toFixed(2).replace('.', ',')}.</p>`

  const html = baseLayout(`
    ${badge(pacote ? 'Coleção Lendária' : 'Página Lendária', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1(titulo)}
    ${p(intro)}
    <div style="height:18px;"></div>
    ${heroImg}
    <div style="height:6px;"></div>
    ${divider()}
    ${passos}
    ${btn('Abrir meu fichário', addUtm(`${APP_URL}/paginas-lendarias`, 'pagina-lendaria-unlocked', 'cta-button'))}
    ${upsell}
    ${divider()}
    <p style="margin:16px 0 0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Compra única, vitalícia, com impressão ilimitada. Qualquer dúvida, é só responder este email. 📬 <a href="mailto:suporte@bynx.gg" style="color:#f59e0b;text-decoration:none;">suporte@bynx.gg</a></p>
  `, pacote ? 'Todas as Páginas Lendárias estão liberadas no seu fichário.' : `${pagina?.nome || 'Sua Página Lendária'} está liberada no seu fichário.`)

  return enviar({ template: 'pagina-lendaria',
    from: FROM,
    to,
    subject: subjUser(pacote ? '🌙 A Coleção Lendária é sua — todas as páginas liberadas!' : `🌙 ${pagina?.nome || 'Sua Página Lendária'} é sua — vem ver no fichário!`),
    html,
  })
}

export async function sendPurchaseConfirmationEmail(
  to: string,
  name: string,
  tipo: string
) {
  const firstName = primeiroNome(name, 'Colecionador')

  let badgeLabel: string
  let badgeColor: string
  let badgeBg: string
  let titulo: string
  let intro: string
  let detalhes: string
  let ctaLabel: string
  let ctaHref: string
  let preheader: string
  let subject: string

  if (tipo === 'pro_mensal' || tipo === 'pro_anual') {
    const plano = tipo === 'pro_anual' ? 'anual' : 'mensal'
    badgeLabel = 'Pro Ativado'
    badgeColor = '#f59e0b'
    badgeBg = 'rgba(245,158,11,0.15)'
    titulo = `Bem-vindo à Bynx Pro ${plano === 'anual' ? 'Anual' : 'Mensal'}! ⭐`
    intro = `${escapeHtml(firstName)}, sua assinatura <strong style="color:#f59e0b;">Pro ${plano === 'anual' ? 'Anual' : 'Mensal'}</strong> foi ativada com sucesso. Obrigado por apoiar a Bynx!`
    detalhes = `
      <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);">📦 Cartas ilimitadas na sua coleção</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">📷 Scan de cartas com IA · ilimitado</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">🛒 Marketplace completo (compra e venda)</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">🗂️ Separadores de fichário em PDF</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">📊 Estatísticas e ranking exclusivos</p>
    `
    ctaLabel = 'Acessar minha conta'
    ctaHref = `${APP_URL}/minha-colecao`
    preheader = `Sua assinatura Pro ${plano === 'anual' ? 'Anual' : 'Mensal'} foi ativada.`
    subject = subjUser(`⭐ Bem-vindo ao Pro ${plano === 'anual' ? 'Anual' : 'Mensal'}!`)

  } else if (tipo === 'separadores') {
    badgeLabel = 'Separadores Desbloqueados'
    badgeColor = '#22c55e'
    badgeBg = 'rgba(34,197,94,0.15)'
    titulo = 'Separadores liberados! 🗂️'
    intro = `${escapeHtml(firstName)}, sua compra dos <strong style="color:#22c55e;">Separadores de Fichário</strong> foi confirmada e o recurso já está liberado na sua conta.`
    detalhes = `
      <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);">🎨 Layouts profissionais prontos pra imprimir</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">📄 Geração em PDF de alta qualidade</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">♾️ Quantos separadores quiser, pra sempre</p>
    `
    ctaLabel = 'Acessar separadores'
    ctaHref = `${APP_URL}/separadores`
    preheader = 'Seus separadores de fichário já estão liberados.'
    subject = subjUser('🗂️ Seus separadores foram liberados!')

  } else if (tipo.startsWith('scan_')) {
    badgeLabel = 'Créditos Adicionados'
    badgeColor = '#60a5fa'
    badgeBg = 'rgba(96,165,250,0.15)'
    titulo = 'Créditos de scan adicionados! 📷'
    intro = `${escapeHtml(firstName)}, sua compra de créditos de scan foi confirmada e os créditos já estão disponíveis na sua conta.`
    detalhes = `
      <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);">📷 Cada scan reconhece uma carta automaticamente via IA</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">⚡ Use pela câmera ou enviando uma foto</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">♾️ Os créditos não expiram</p>
    `
    ctaLabel = 'Começar a escanear'
    ctaHref = `${APP_URL}/minha-colecao`
    preheader = 'Seus créditos de scan já estão disponíveis.'
    subject = subjUser('📷 Seus créditos de scan estão disponíveis!')

  } else if (tipo === 'plus') {
    badgeLabel = 'Plus Ativado'
    badgeColor = '#f59e0b'
    badgeBg = 'rgba(245,158,11,0.15)'
    titulo = 'Bem-vindo à Bynx Plus! ✨'
    intro = `${escapeHtml(firstName)}, sua assinatura <strong style="color:#f59e0b;">Plus</strong> foi ativada com sucesso. Obrigado por apoiar a Bynx!`
    detalhes = `
      <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);">📷 Scan de cartas com IA · 100 scans por mês</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">📦 Até 500 cartas na sua coleção</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">📊 Dashboard completo</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">🛒 Marketplace ilimitado</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">🗂️ Pastas do fichário ilimitadas</p>
    `
    ctaLabel = 'Acessar minha conta'
    ctaHref = `${APP_URL}/minha-colecao`
    preheader = 'Sua assinatura Plus foi ativada.'
    subject = subjUser('✨ Bem-vindo ao Plus!')

  } else if (tipo === 'pagina_lendaria' || tipo === 'colecao_lendaria') {
    const pacote = tipo === 'colecao_lendaria'
    badgeLabel = pacote ? 'Coleção Lendária' : 'Página Lendária'
    badgeColor = '#f59e0b'
    badgeBg = 'rgba(245,158,11,0.15)'
    titulo = pacote ? 'Coleção Lendária desbloqueada! 🌙' : 'Página Lendária desbloqueada! 🌙'
    intro = pacote
      ? `${escapeHtml(firstName)}, sua compra da <strong style="color:#f59e0b;">Coleção Lendária</strong> foi confirmada. Todas as páginas com arte contínua — incluindo as novas de cada trimestre — já estão liberadas no seu fichário.`
      : `${escapeHtml(firstName)}, sua <strong style="color:#f59e0b;">Página Lendária</strong> foi confirmada e já está liberada no seu fichário.`
    detalhes = `
      <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.6);">🎨 A arte da carta se estende pela página inteira do fichário</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">📱 Compartilhe a página direto no seu Instagram</p>
      <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.6);">♾️ Acesso vitalício, com a sua coleção já marcada</p>
    `
    ctaLabel = 'Abrir meu fichário'
    ctaHref = `${APP_URL}/paginas-lendarias`
    preheader = pacote ? 'Sua Coleção Lendária já está liberada.' : 'Sua Página Lendária já está liberada.'
    subject = subjUser(pacote ? '🌙 Sua Coleção Lendária está liberada!' : '🌙 Sua Página Lendária está liberada!')

  } else {
    // Fallback genérico — não deveria acontecer em produção, mas é seguro
    badgeLabel = 'Compra Confirmada'
    badgeColor = '#22c55e'
    badgeBg = 'rgba(34,197,94,0.15)'
    titulo = 'Compra confirmada! ✅'
    intro = `${escapeHtml(firstName)}, sua compra foi confirmada com sucesso.`
    detalhes = ''
    ctaLabel = 'Acessar minha conta'
    ctaHref = `${APP_URL}/minha-colecao`
    preheader = 'Sua compra foi confirmada.'
    subject = subjUser('✅ Sua compra foi confirmada')
  }

  const html = baseLayout(`
    ${badge(badgeLabel, badgeColor, badgeBg)}
    <div style="height:16px;"></div>
    ${h1(titulo)}
    ${p(intro)}
    ${detalhes ? `${divider()}<table width="100%" cellpadding="0" cellspacing="0"><tr><td>${detalhes}</td></tr></table>` : ''}
    ${btn(ctaLabel, addUtm(ctaHref, `purchase-${tipo}`, 'cta-button'))}
    ${divider()}
    <p style="margin:16px 0 0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">Qualquer dúvida, é só responder este email. 📬 <a href="mailto:suporte@bynx.gg" style="color:#f59e0b;text-decoration:none;">suporte@bynx.gg</a></p>
  `, preheader)

  return enviar({ template: 'purchase-confirmation', from: FROM, to, subject, html })
}

// ── 13. TRIAL — alias de sendTrialExpiring1Email ─────────────────────────────

/**
 * Alias semântico. O cron-trial-emails chama esta função quando `daysLeft === 1`
 * (último dia do trial de 7 dias). É exatamente o mesmo email que o
 * `sendTrialExpiring1Email` envia ("1 dia restante" = "7º dia do trial" = último dia).
 *
 * Mantido como wrapper pra não duplicar HTML e garantir que ambos os nomes
 * usados no codebase funcionem.
 */
export async function sendTrialExpiring7Email(to: string, name: string) {
  return sendTrialExpiring1Email(to, name)
}

// ── Helper: escapa HTML em mensagens de usuário ──────────────────────────────
// Exportado: os templates da regua (src/lib/regua/templates) usam este mesmo.

export function escapeHtml(s: string | number | null | undefined): string {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// SNIPPET INDIQUE E GANHE — adicionar AO FINAL do email.ts existente.
// Mantém código existente intacto. Reusa baseLayout, btn, h1, p, divider, badge.
// ═══════════════════════════════════════════════════════════════════════════

// ── 14. INDIQUE E GANHE — referral ativada (pro indicador) ───────────────────

export async function sendReferralActivatedEmail(args: {
  to: string
  name: string
  pointsAwarded: number
  newBalance: number
}) {
  const firstName = primeiroNome(args.name, 'Colecionador')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge('Indicação Ativada', '#22c55e', 'rgba(34,197,94,0.15)')}
    <div style="height:16px;"></div>
    ${h1(`Você ganhou ${args.pointsAwarded} pontos! 🎉`)}
    ${p(`${escapeHtml(firstName)}, alguém que você indicou completou o cadastro, confirmou o email e começou a usar a Bynx de verdade. Você ganhou <strong style="color:#22c55e;">+${args.pointsAwarded} pontos</strong>!`)}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid rgba(34,197,94,0.25);margin-top:16px;">
      <tr>
        <td style="padding:14px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">
          Saldo de pontos
        </td>
      </tr>
      <tr>
        <td style="padding:0 18px 14px;font-size:24px;font-weight:800;color:#22c55e;${FONT}">
          ${args.newBalance.toLocaleString('pt-BR')} pts
        </td>
      </tr>
    </table>

    ${p('Use seus pontos pra desbloquear dias de Pro, créditos de scan, separadores em PDF e prêmios físicos no marketplace de recompensas.')}

    ${btn('Ver minhas recompensas →', addUtm(`${APP_URL}/recompensas`, 'referral-activated', 'cta-button'))}

    ${divider()}
    <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">
      Continue indicando: cada nova indicação ativada vale ainda mais pontos, até o cap de 100 pts. Se ela virar Pro, você ganha <strong style="color:#f59e0b;">+200 pts extras</strong>! 🔥
    </p>
  `, `Você ganhou ${args.pointsAwarded} pontos por indicar alguém!`, rodape)

  return enviarNurture({ template: 'referral-activated',
    from: FROM,
    to: args.to,
    subject: subjUser(`🎉 +${args.pointsAwarded} pts! Sua indicação ativou`),
    montarHtml,
  })
}

// ── 15. INDIQUE E GANHE — referral engajada (virou Pro) ──────────────────────

export async function sendReferralEngagedEmail(args: {
  to: string
  name: string
  newBalance: number
}) {
  const firstName = primeiroNome(args.name, 'Colecionador')
  const POINTS = 200

  const montarHtml = (rodape: string) => baseLayout(`
    <div style="text-align:center;margin-bottom:20px;">
      <div style="font-size:48px;line-height:1;">🚀</div>
    </div>
    ${h1('Sua indicação virou Pro!')}
    ${p(`${escapeHtml(firstName)}, BOA notícia em dose dupla: alguém que você indicou assinou a Bynx Pro. Você ganhou <strong style="color:#f59e0b;">+${POINTS} pontos</strong> de bônus!`)}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid rgba(245,158,11,0.3);margin-top:16px;">
      <tr>
        <td style="padding:14px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">
          Bônus por engajamento
        </td>
      </tr>
      <tr>
        <td style="padding:0 18px 12px;font-size:24px;font-weight:800;color:#f59e0b;${FONT}">
          +${POINTS} pts
        </td>
      </tr>
      <tr><td colspan="2" bgcolor="#2d3748" style="background-color:#2d3748;height:1px;font-size:1px;line-height:1px;padding:0;">&nbsp;</td></tr>
      <tr>
        <td style="padding:12px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">
          Saldo total
        </td>
      </tr>
      <tr>
        <td style="padding:0 18px 14px;font-size:18px;font-weight:800;color:#f0f0f0;${FONT}">
          ${args.newBalance.toLocaleString('pt-BR')} pts
        </td>
      </tr>
    </table>

    ${btn('Ver recompensas disponíveis →', addUtm(`${APP_URL}/recompensas`, 'referral-engaged', 'cta-button'))}

    ${divider()}
    <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">
      Top 3 do mês ganham <strong style="color:#f59e0b;">prêmios físicos exclusivos</strong>. Continua na sua jornada — quem sabe esse mês não é o seu? 🏆
    </p>
  `, `+${POINTS} pts! Sua indicação virou Pro na Bynx`, rodape)

  return enviarNurture({ template: 'referral-engaged',
    from: FROM,
    to: args.to,
    subject: subjUser(`🚀 +${POINTS} pts! Sua indicação virou Pro`),
    montarHtml,
  })
}

// ── 16. INDIQUE E GANHE — confirmação de resgate ─────────────────────────────

export async function sendRedemptionConfirmedEmail(args: {
  to: string
  name: string
  rewardTitle: string
  costPoints: number
  newBalance: number
  redemptionId: string
  fulfillmentInstructions?: string
}) {
  const firstName = primeiroNome(args.name, 'Colecionador')
  const html = baseLayout(`
    ${badge('Resgate Confirmado', '#22c55e', 'rgba(34,197,94,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Recompensa resgatada com sucesso! ✅')}
    ${p(`${escapeHtml(firstName)}, seu resgate de <strong style="color:#f0f0f0;">${escapeHtml(args.rewardTitle)}</strong> foi confirmado.`)}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;margin-top:16px;">
      <tr>
        <td style="padding:14px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">
          Pontos gastos
        </td>
      </tr>
      <tr>
        <td style="padding:0 18px 12px;font-size:18px;font-weight:800;color:#ef4444;${FONT}">
          -${args.costPoints.toLocaleString('pt-BR')} pts
        </td>
      </tr>
      <tr><td colspan="2" bgcolor="#2d3748" style="background-color:#2d3748;height:1px;font-size:1px;line-height:1px;padding:0;">&nbsp;</td></tr>
      <tr>
        <td style="padding:12px 18px 6px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">
          Saldo restante
        </td>
      </tr>
      <tr>
        <td style="padding:0 18px 14px;font-size:18px;font-weight:800;color:#22c55e;${FONT}">
          ${args.newBalance.toLocaleString('pt-BR')} pts
        </td>
      </tr>
    </table>

    ${args.fulfillmentInstructions ? p(args.fulfillmentInstructions) : p('Sua recompensa já está ativa na sua conta. Aproveite! 🎴')}

    ${btn('Acessar minha conta', addUtm(`${APP_URL}/minha-colecao`, 'redemption-confirmed', 'cta-button'))}

    ${divider()}
    <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">
      Código do resgate: <code style="color:#9ca3af;font-family:'SF Mono',Monaco,monospace;">${args.redemptionId.slice(0, 8)}</code> · Qualquer dúvida, é só responder este email. 📬
    </p>
  `, `Resgate confirmado: ${args.rewardTitle}`)

  return enviar({ template: 'redemption-confirmed',
    from: FROM,
    to: args.to,
    subject: subjUser(`✅ Resgate confirmado: ${args.rewardTitle}`),
    html,
  })
}

// ── PAGAMENTO — renovacao falhou (dunning, para usuario) ─────────────────────

export async function sendPaymentFailedEmail(to: string, name: string) {
  const firstName = primeiroNome(name, 'Colecionador')
  const html = baseLayout(`
    ${badge('Ação necessária', '#ef4444', 'rgba(239,68,68,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Não conseguimos renovar seu Pro 💳')}
    ${p(`${escapeHtml(firstName)}, a cobrança da sua assinatura Bynx Pro foi recusada — geralmente é cartão expirado, sem saldo ou bloqueio do banco.`)}
    ${p('Fique tranquilo: seu acesso Pro continua ativo enquanto tentamos cobrar de novo nos próximos dias. Para não perder o acesso, atualize sua forma de pagamento.')}
    ${btn('Atualizar pagamento →', addUtm(`${APP_URL}/minha-conta`, 'payment-failed', 'cta-button'))}
    ${divider()}
    <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.3);">Já atualizou? Pode ignorar este email — a próxima tentativa de cobrança resolve sozinha.</p>
  `, `Atualize seu pagamento para manter o Pro ativo`)

  return enviar({ template: 'payment-failed', from: FROM, to, subject: subjUser(`💳 Não conseguimos renovar seu Pro`), html })
}

// ── PAGAMENTO — chargeback aberto (alerta para admin) ────────────────────────

export async function sendDisputeAdminEmail(args: {
  to: string
  charge: string
  reason: string
  amount: number
  currency: string
  status: string
  customer?: string | null
}) {
  const valor = (args.amount / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: (args.currency || 'brl').toUpperCase(),
  })
  const html = baseLayout(`
    ${badge('Chargeback', '#ef4444', 'rgba(239,68,68,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Disputa aberta no Stripe ⚠️')}
    ${p('Um cliente abriu uma disputa (chargeback) junto ao banco. Responda o quanto antes no Stripe para não perder o valor mais a multa de disputa.')}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a1c24" style="background-color:#1a1c24;border-radius:8px;border:1px solid #2d3748;margin-top:16px;">
      <tr><td style="padding:12px 16px;font-size:11px;color:#9ca3af;${FONT}text-transform:uppercase;letter-spacing:0.08em;">Valor · Motivo · Status</td></tr>
      <tr><td style="padding:0 16px 12px;font-size:14px;color:rgba(255,255,255,0.85);${FONT}"><strong style="color:#f59e0b;">${valor}</strong> · ${escapeHtml(args.reason)} · ${escapeHtml(args.status)}</td></tr>
      <tr><td colspan="2" bgcolor="#2d3748" style="background-color:#2d3748;height:1px;font-size:1px;line-height:1px;padding:0;">&nbsp;</td></tr>
      <tr><td style="padding:12px 16px;font-size:12px;color:rgba(255,255,255,0.6);${FONT}">charge ${escapeHtml(args.charge)}${args.customer ? ` · customer ${escapeHtml(args.customer)}` : ''}</td></tr>
    </table>
    ${btn('Abrir disputas no Stripe →', 'https://dashboard.stripe.com/disputes')}
  `, `Chargeback aberto: ${valor}`)

  return enviar({ template: 'dispute-admin', from: FROM, to: args.to, subject: subjInterno('Alerta', `Chargeback aberto (${valor})`), html })
}


/** Carteira do Melhor Envio abaixo do minimo: as etiquetas de devolucao saem dela. */
export async function sendSaldoMelhorEnvioAdminEmail(args: { to: string; saldoCents: number; paradas: number }) {
  const saldo = (args.saldoCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const html = baseLayout(`
    ${badge('Melhor Envio', '#ef4444', 'rgba(239,68,68,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Carteira com saldo baixo')}
    ${p(`O saldo está em <strong>${saldo}</strong>, abaixo do mínimo de R$ 50,00. As etiquetas de devolução são pagas com esse saldo.`)}
    ${args.paradas > 0 ? p(`<strong>${args.paradas} ${args.paradas === 1 ? 'etiqueta está parada' : 'etiquetas estão paradas'}</strong> esperando a recarga. Elas saem sozinhas na hora seguinte à recarga.`) : ''}
    ${btn('Recarregar no Melhor Envio', 'https://melhorenvio.com.br')}
  `, `Carteira do Melhor Envio: ${saldo}`)

  return enviar({ template: 'saldo-melhor-envio-admin', from: FROM, to: args.to, subject: subjInterno('Alerta', `Melhor Envio com ${saldo} na carteira`), html })
}

// ── Marketplace: marcos da negociacao + nao lidas ────────────────────────────

function fmtBRLemail(v: number | null | undefined): string {
  const n = Number(v || 0)
  return 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function convoUrl(anuncioId: string, campaign: string): string {
  return addUtm(`${APP_URL}/marketplace?conversa=${anuncioId}`, campaign)
}

export async function sendNovaNegociacaoEmail(args: {
  to: string; sellerName: string; buyerName: string; cardName: string; price: number | null; anuncioId: string
}) {
  const url = convoUrl(args.anuncioId, 'mkt_nova_negociacao')
  const first = primeiroNome(args.sellerName, 'colecionador')
  const comprador = escapeHtml(args.buyerName || 'Um comprador')
  const carta = escapeHtml(args.cardName || 'sua carta')
  const html = baseLayout(`
    ${badge('Marketplace', '#f59e0b', '')}
    ${h1('Alguém quer sua carta! 🤝')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`<b style="color:#f0f0f0;">${comprador}</b> demonstrou interesse em <b style="color:#f0f0f0;">${carta}</b>${args.price ? ` (${fmtBRLemail(args.price)})` : ''} e abriu uma negociação com você.`)}
    ${p('Responda pelo chat da Bynx para combinar valor, condição e envio — tudo dentro da plataforma.')}
    ${btn('Abrir conversa →', url)}
  `, `${args.buyerName || 'Um comprador'} quer ${args.cardName}`)
  return enviar({ template: 'nova-negociacao', from: FROM, to: args.to, subject: subjUser(`🤝 Nova negociação: ${args.cardName}`), html })
}

export async function sendCartaEnviadaEmail(args: {
  to: string; buyerName: string; sellerName: string; cardName: string; anuncioId: string
}) {
  const url = convoUrl(args.anuncioId, 'mkt_carta_enviada')
  const first = primeiroNome(args.buyerName, 'colecionador')
  const vendedor = escapeHtml(args.sellerName || 'O vendedor')
  const carta = escapeHtml(args.cardName || 'a carta')
  const html = baseLayout(`
    ${badge('Marketplace', '#f59e0b', '')}
    ${h1('Sua carta foi enviada! 📦')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`<b style="color:#f0f0f0;">${vendedor}</b> confirmou o envio de <b style="color:#f0f0f0;">${carta}</b>.`)}
    ${p('Quando a carta chegar, confirme o recebimento pelo chat para concluir a negociação e adicioná-la à sua coleção.')}
    ${btn('Acompanhar negociação →', url)}
  `, `${args.sellerName || 'O vendedor'} enviou ${args.cardName}`)
  return enviar({ template: 'carta-enviada', from: FROM, to: args.to, subject: subjUser(`📦 Carta enviada: ${args.cardName}`), html })
}

export async function sendNegociacaoConcluidaEmail(args: {
  to: string; sellerName: string; buyerName: string; cardName: string; price: number | null; anuncioId: string
}) {
  const url = convoUrl(args.anuncioId, 'mkt_concluida')
  const first = primeiroNome(args.sellerName, 'colecionador')
  const comprador = escapeHtml(args.buyerName || 'O comprador')
  const carta = escapeHtml(args.cardName || 'a carta')
  const html = baseLayout(`
    ${badge('Marketplace', '#22c55e', '')}
    ${h1('Venda concluída! ✅')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`<b style="color:#f0f0f0;">${comprador}</b> confirmou o recebimento de <b style="color:#f0f0f0;">${carta}</b>${args.price ? ` (${fmtBRLemail(args.price)})` : ''}. Negociação concluída com sucesso!`)}
    ${p('Que tal avaliar o comprador? Avaliações ajudam toda a comunidade a negociar com mais confiança.')}
    ${btn('Avaliar comprador →', url)}
  `, `Venda concluída: ${args.cardName}`)
  return enviar({ template: 'negociacao-concluida', from: FROM, to: args.to, subject: subjUser(`✅ Venda concluída: ${args.cardName}`), html })
}

/**
 * Aviso: faltam ~24h pra negociacao expirar.
 *
 * Segue o padrao dos outros quatro do marketplace -- badge ambar (o azul e o
 * acento da LOJA, nao do app), emoji no h1 e no assunto (email e a excecao
 * unica da regra de zero emoji), `addUtm` em vez de query montada a mao.
 */
/**
 * Trial Pro da loja termina em poucos dias.
 *
 * ★ Este e o email que o #170 pedia e que nunca existiu. O webhook nao trata
 * `trial_will_end` -- e nem precisaria: o trial da Bynx nao vive na Stripe, e
 * a coluna `lojas.plano_expira_em`. Quem dispara e o cron-loja-trial.
 *
 * Padrao dos emails de loja: badge ambar, emoji no h1 e no assunto, addUtm.
 */
export async function sendTrialLojaExpirandoEmail(args: {
  to: string; nome: string; loja: string; lojaId: string; dias: number
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const V = voc(args.colecionador)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/plano`, 'loja_trial_expirando', 'cta-button')
  const quando = args.dias === 1 ? 'amanha' : `em ${args.dias} dias`
  const html = baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1('Seu Pro termina em breve ⏳')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`O período Pro da <b style="color:#f0f0f0;">${loja}</b> termina <b style="color:#f0f0f0;">${quando}</b>. Depois disso ela continua no ar, no plano Básico — mas a galeria de fotos e o selo Pro saem da sua página pública.`)}
    ${p('Se quiser manter tudo como está, é só assinar. Você não perde nada do que já cadastrou.')}
    ${btn('Ver os planos →', url)}
  `, `O Pro da ${args.loja} termina ${quando}`)
  return enviar({ template: 'trial-loja-expirando', from: FROM, to: args.to, subject: subjUser(`⏳ O Pro da ${args.loja} termina ${quando}`), html })
}

/**
 * O trial acabou e a loja caiu pro Basico. Mandado DEPOIS do rebaixamento, e
 * diz exatamente o que mudou na pagina -- some galeria e selo. Nao adianta
 * dizer "seu plano mudou" e deixar a pessoa descobrir na tela.
 */
export async function sendTrialLojaExpirouEmail(args: {
  to: string; nome: string; loja: string; lojaId: string
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const ehCol = !!args.colecionador
  const V = voc(ehCol)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/plano`, 'loja_trial_expirou', 'cta-button')
  const html = baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1(`${ehCol ? 'Sua página' : 'Sua loja'} está no plano Básico 🔓`)}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`O período Pro da <b style="color:#f0f0f0;">${loja}</b> terminou. Ela <b style="color:#f0f0f0;">continua no ar</b> e vendendo — nada do que você cadastrou foi apagado.`)}
    ${p('O que saiu da sua página pública: a galeria de fotos e o selo Pro. Assinando, tudo volta na hora, com as mesmas fotos.')}
    ${btn('Voltar para o Pro →', url)}
  `, `O Pro da ${args.loja} terminou — a ${V.substantivo} segue no ar, no Básico`)
  return enviar({
    template: 'trial-loja-expirou', from: FROM, to: args.to,
    subject: subjUser(`${ehCol ? 'Sua página' : 'Sua loja'} agora está no plano Básico`),
    html,
  })
}

/**
 * A loja tem coisa no ar e NAO consegue receber: o Connect nunca foi aberto.
 *
 * ★ Por que existe (12/09/2026, #279). Medido: 9 das 12 lojas em
 * `stripe_connect_status = 'nao_iniciado'`, e duas ATIVAS com anuncio no ar --
 * ghostcg com 15, sc-cartas-tcg com 1. Os anuncios aparecem normalmente no
 * marketplace, mas sem botao de comprar: a venda escorre pro contato e a Bynx
 * nao ve nada disso. A faixa no painel (AvisoRecebimentos) resolve pra quem
 * entra; este email e pra quem nao entra ha meses.
 *
 * ★ O texto responde o que trava, nao o que a Bynx quer. Quanto custa (nada),
 * o que precisa ter na mao, pra onde vai o dinheiro e quem ve os dados -- as
 * mesmas quatro coisas da faixa, pra pessoa nao ler uma promessa no email e
 * outra na tela.
 */
export async function sendRecebimentosParadosEmail(args: {
  /** Quantos itens, ja escrito ("15 anuncios", "1 produto", "8 itens"). */
  quantos: string
  /** O total em numero. Sem ele o texto sai "1 anuncio... Eles aparecem". */
  total: number
  /** Um item real da loja, pro comparativo de botao nao ser gerico. */
  exemplo?: string | null
  exemploPreco?: string | null
  /** Qual aviso e este (1 = primeiro). A regua repete a cada 30 dias. */
  vez?: number
  to: string; nome: string; loja: string; lojaId: string
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  // ★ O 13o e-mail da familia (25/11/2026). Ficou de fora da varredura de
  //   vocabulario de 06/11 porque o nome da funcao nao tem "Loja" -- e e
  //   justamente o que um colecionador com carta parada recebe.
  const ehCol = !!args.colecionador
  const V = voc(ehCol)
  const um = args.total === 1
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const quantos = escapeHtml(args.quantos)
  // Colecionador nao tem CNPJ: oferecer "CNPJ ou CPF" e a mesma porta errada
  // que o onboarding fechou em afd87dbe.
  const documento = ehCol ? 'o seu CPF' : 'CNPJ ou CPF'

  // ★ Do segundo aviso em diante o texto MUDA (decisao do Du, 12/09). O mesmo
  // email todo mes ensina a pessoa a ignorar -- e o caminho mais curto pro
  // descadastro. O lembrete nao repete o comparativo de botao, que ela ja viu:
  // mostra o que a loja JA tem pronto e que falta um item so.
  if ((args.vez ?? 1) >= 2) {
    const urlLembrete = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/pagamentos`, 'loja_connect_lembrete', 'cta-button')
    const montarLembrete = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1(`Falta um passo para a sua ${V.substantivo} vender 🔌`)}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`Voltamos a escrever porque a <b style="color:#f0f0f0;">${loja}</b> continua do mesmo jeito: <b style="color:#f0f0f0;">${quantos}</b> à venda e nenhuma forma de o cliente comprar pela Bynx.`)}
    ${checklist([
      { feito: true, texto: `${quantos} ${um ? 'publicado' : 'publicados'}` },
      { feito: true, texto: ehCol ? 'Página no Guia, na aba de Colecionadores' : 'Página no Guia de Lojas' },
      { feito: false, texto: 'Recebimentos ativados' },
    ])}
    ${p(`É o único item que falta. São uns 3 minutos: ${documento} e a conta bancária, preenchidos direto na Stripe. Não custa nada, e a Bynx nunca vê esses dados.`)}
    ${btn('Ativar recebimentos →', urlLembrete)}${rodape}
  `, `${args.loja}: falta só ativar os recebimentos`)
    return enviarNurture({ template: 'recebimentos-parados',
      from: FROM, to: args.to,
      subject: subjUser(`A ${args.loja} continua sem botão de comprar`),
      montarHtml: montarLembrete,
    })
  }

  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/pagamentos`, 'loja_connect_parado', 'cta-button')
  // ★ enviarNurture e NAO enviar (corrigido 12/09, depois de eu ja ter
  // disparado 2 assim). Este email nao e transacional: ninguem pediu por ele,
  // ele existe porque a Bynx quer que a loja ative o Connect. Isso e
  // relacionamento, e relacionamento respeita o opt-out, leva o rodape de
  // descadastro e os dois cabecalhos do RFC 8058. Sem isso o Gmail passa a ver
  // um remetente que insiste sem saida -- o oposto do que a infra de
  // descadastro desta casa foi construida pra garantir.
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1('Ninguém consegue comprar de você 🔌')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`A <b style="color:#f0f0f0;">${loja}</b> tem <b style="color:#f0f0f0;">${quantos}</b> à venda na Bynx. ${um ? 'Ele aparece' : 'Eles aparecem'} normalmente para quem visita — mas é este o botão que o cliente encontra:`)}
    ${comparativoBotao(args.exemplo || 'Carta à venda', args.exemploPreco || 'R$ 00,00')}
    ${p(`Ativar não custa nada: você preenche ${documento} e a conta bancária direto na Stripe, em uns 3 minutos. O dinheiro de cada venda cai nessa conta, e a Bynx nunca vê esses dados.`)}
    ${btn('Ativar recebimentos →', url)}${rodape}
  `, `${args.loja}: ${args.quantos} à venda sem botão de comprar`)
  return enviarNurture({ template: 'recebimentos-parados',
    from: FROM, to: args.to,
    subject: subjUser(`🔌 ${args.quantos} da ${args.loja} sem botão de comprar`),
    montarHtml,
  })
}

/**
 * ── REGUA DO LOJISTA, passos 2 a 4 e 7, 9 e 10 ──────────────────────────────
 *
 * Todos NURTURE: ninguem pediu por eles, existem porque a Bynx quer que a loja
 * ande. Relacionamento respeita `email_optout_nurture`, leva o rodape de
 * descadastro e os cabecalhos do RFC 8058 -- por isso `enviarNurture` e nunca
 * `enviar`. Errei exatamente isso no primeiro email da regua e dois sairam sem
 * saida; nao repetir.
 *
 * Todos tem GATILHO DE ESTADO, nao de calendario: quem dispara (o
 * cron-regua-lojista) reconfere o buraco no momento do envio. Se a pessoa
 * tapou o buraco ontem, o email nao sai.
 */

/** PASSO 2 · a loja nao tem cara: sem logo, sem descricao ou sem rede. */
export async function sendLojaSemCaraEmail(args: {
  to: string; nome: string; loja: string; lojaId: string; falta: string[]
  /** Pro mock: se tiver logo, ele aparece; se nao, o quadrado cinza real. */
  logoUrl?: string | null
  temDescricao: boolean
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const V = voc(args.colecionador)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/vitrine`, 'regua_loja_sem_cara', 'cta-button')
  // Concordancia e junção natural ("o logo e as redes sociais"). O assunto era
  // fixo em "sem foto e sem descricao" qualquer que fosse o caso -- e foto nem
  // entra nessa checagem, que olha logo, descricao e redes.
  const juntar = (xs: string[]) => xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`
  const verbo = args.falta.length > 1 ? 'Faltam' : 'Falta'
  const lista = juntar(args.falta.map(f => `<strong style="color:#f0f0f0;">${escapeHtml(f)}</strong>`))
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1('A sua página ainda está sem cara')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`${verbo} ${lista} na <b style="color:#f0f0f0;">${loja}</b>. É assim que ela aparece para quem chega:`)}
    ${mockCabecalhoLoja(args.loja, args.logoUrl || null, args.temDescricao)}
    ${p('É o passo mais rápido de todos e muda a página pública na hora — não precisa esperar aprovação de nada.')}
    ${btn('Editar minha vitrine →', url)}${rodape}
  `, `${verbo} ${juntar(args.falta)} na ${args.loja}`)
  return enviarNurture({ template: 'loja-sem-cara', from: FROM, to: args.to, subject: subjUser(`${verbo} ${juntar(args.falta)} na página da ${args.loja}`), montarHtml })
}

/**
 * PASSO 3 · plano Pro ou Premium com ZERO foto.
 *
 * ★ O angulo e "voce ja tem, e nao esta usando", nao "assine". Medido: 9 das
 * 10 lojas ativas tem zero foto, e a galeria e justamente o que separa a
 * pagina delas da de uma loja no plano Basico. Elas estao testando exatamente
 * o que nao usam -- e quando o trial acabar nao vao sentir falta de nada.
 */
export async function sendLojaSemFotoEmail(args: {
  to: string; nome: string; loja: string; lojaId: string; limite: number
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const ehCol = !!args.colecionador
  const V = voc(ehCol)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/vitrine`, 'regua_loja_sem_foto', 'cta-button')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1(`Você tem ${args.limite} fotos sobrando 📷`)}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`O seu plano libera <b style="color:#f0f0f0;">${args.limite} fotos</b> da <b style="color:#f0f0f0;">${loja}</b> na página pública:`)}
    ${vagasDeFoto(0, args.limite)}
    ${p(ehCol
        // Colecionador nao tem balcao nem prateleira -- o exemplo tem que ser
        // uma coisa que ele realmente consegue fotografar hoje.
        ? 'A galeria é o que separa a sua página de uma no plano Básico. Uma foto da estante, das pastas ou de algumas cartas na mão já resolve — não precisa de produção.'
        : 'A galeria é o que separa a sua página da de uma loja no plano Básico. Uma foto do balcão, da prateleira ou da vitrine já resolve — não precisa de produção.')}
    ${btn('Subir as fotos →', url)}${rodape}
  `, `${args.loja}: ${args.limite} fotos disponíveis e nenhuma no ar`)
  return enviarNurture({ template: 'loja-sem-foto', from: FROM, to: args.to, subject: subjUser(`📷 ${args.limite} fotos sobrando no plano da ${args.loja}`), montarHtml })
}

/** PASSO 4 · vitrine vazia: nada a venda, nem carta nem produto. */
export async function sendLojaVitrineVaziaEmail(args: {
  to: string; nome: string; loja: string; lojaId: string
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const V = voc(args.colecionador)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/produtos`, 'regua_loja_vitrine_vazia', 'cta-button')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1('A sua vitrine ainda está vazia')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`A <b style="color:#f0f0f0;">${loja}</b> está no ar e aparece ${V.ondeAparece}, mas não tem nada à venda:`)}
    ${prateleiraVazia()}
    ${p(`Uma carta pelo Marketplace ou um selado pelo painel de produtos já colocam a ${V.substantivo} em funcionamento. Um item só já muda a página.`)}
    ${btn('Colocar o primeiro item →', url)}${rodape}
  `, `A vitrine da ${args.loja} está vazia`)
  return enviarNurture({ template: 'loja-vitrine-vazia', from: FROM, to: args.to, subject: subjUser(`A vitrine da ${args.loja} não tem nada à venda`), montarHtml })
}

/**
 * PASSO 7 · uma semana depois de cair pro Basico.
 *
 * ★ So sai pra quem TINHA o que perder. Mandar "voce perdeu a galeria" pra
 * loja que nunca subiu foto e confessar que o Pro nao fazia falta nenhuma.
 */
export async function sendLojaPerdeuProEmail(args: {
  to: string; nome: string; loja: string; lojaId: string; fotos: number
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const V = voc(args.colecionador)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/plano`, 'regua_loja_perdeu_pro', 'cta-button')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1('As suas fotos saíram da página')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`Faz uma semana que a <b style="color:#f0f0f0;">${loja}</b> voltou para o plano Básico, e desde então ${args.fotos === 1 ? 'a sua foto saiu' : `as suas <b style="color:#f0f0f0;">${args.fotos} fotos</b> saíram`} da página pública.`)}
    ${vagasDeFoto(0, Math.max(args.fotos, 3))}
    ${p(`Elas não foram apagadas: continuam guardadas e voltam no mesmo lugar no instante em que você assinar. A ${V.substantivo} segue no ar e vendendo do mesmo jeito.`)}
    ${btn('Voltar para o Pro →', url)}${rodape}
  `, `As fotos da ${args.loja} saíram da página pública`)
  return enviarNurture({ template: 'loja-perdeu-pro', from: FROM, to: args.to, subject: subjUser(`As fotos da ${args.loja} saíram da página`), montarHtml })
}

/**
 * PASSO 9 · o resumo do mes.
 *
 * ★ E o unico email da regua que o lojista QUER receber, e por isso ele e o
 * que sustenta os outros: quem abre o resumo todo mes abre o resto. Vai pra
 * TODOS os planos de proposito -- o dado ja existe e hoje so o Premium o ve no
 * painel, entao mostrar o numero e o argumento mais honesto que existe pra
 * subir de plano.
 */
export async function sendLojaResumoMensalEmail(args: {
  to: string; nome: string; loja: string; lojaId: string; mes: string
  cliques: number; itens: number; pedidos: number; premium: boolean
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const V = voc(args.colecionador)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}/analytics`, 'regua_loja_resumo', 'cta-button')
  // Escala comum pras tres barras: comparar cliques com pedidos so significa
  // alguma coisa se as barras dividirem o mesmo maximo.
  const teto = Math.max(args.cliques, args.itens, args.pedidos, 1)
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1(`A ${loja} em ${escapeHtml(args.mes)}`)}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    <div style="margin:20px 0 6px;">
      ${barraNumero('Cliques nos seus contatos', args.cliques, teto, '#60a5fa')}
      ${barraNumero('Itens à venda hoje', args.itens, teto, '#a855f7')}
      ${barraNumero('Pedidos recebidos', args.pedidos, teto, '#22c55e')}
    </div>
    ${p(args.premium
        ? 'O detalhe por canal e por dia está no seu painel de analytics.'
        : 'No Premium você vê de onde vem cada clique, quais itens são mais vistos e o movimento dia a dia.')}
    ${btn('Ver o painel →', url)}${rodape}
  `, `${args.loja}: ${args.cliques} cliques e ${args.pedidos} pedidos em ${args.mes}`)
  return enviarNurture({ template: 'loja-resumo-mensal', from: FROM, to: args.to, subject: subjUser(`A ${args.loja} em ${args.mes}`), montarHtml })
}

/**
 * PASSO 10 · reativacao, UMA vez, aos 60 dias parada.
 *
 * ★ Uma vez e so. Loja que nao responde a este vira lista fria e sai da regua:
 * insistir com quem nao volta nao recupera ninguem e queima o dominio de quem
 * ainda le. O texto diz a saida na primeira linha, de proposito.
 */
export async function sendLojaReativacaoEmail(args: {
  to: string; nome: string; loja: string; lojaId: string; dias: number
  /** true = pessoa fisica vendendo da propria colecao. Default: loja. */
  colecionador?: boolean
}) {
  const ehCol = !!args.colecionador
  const V = voc(ehCol)
  const first = primeiroNome(args.nome, V.tratamento)
  const loja = escapeHtml(args.loja || V.semNome)
  const url = addUtm(`${APP_URL}/minha-loja/${args.lojaId}`, 'regua_loja_reativacao', 'cta-button')
  const montarHtml = (rodape: string) => baseLayout(`
    ${badge(V.badge, '#f59e0b', '')}
    ${h1('Ainda faz sentido para você?')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`A <b style="color:#f0f0f0;">${loja}</b> está há <b style="color:#f0f0f0;">${args.dias} dias</b> sem movimento por aqui. Este é o único email que eu mando sobre isso — se não for a hora, é só ignorar que eu não insisto.`)}
    ${p(`A ${V.substantivo} continua no ar e nada do que você cadastrou foi apagado. Se quiser retomar, o painel está do mesmo jeito que você deixou.`)}
    ${btn(ehCol ? 'Abrir minha página →' : 'Abrir minha loja →', url)}${rodape}
  `, `A ${args.loja} está parada há ${args.dias} dias`)
  return enviarNurture({ template: 'loja-reativacao', from: FROM, to: args.to, subject: subjUser(`A ${args.loja} está parada faz um tempo`), montarHtml })
}

export async function sendNegociacaoExpirandoEmail(args: {
  to: string; nome: string; cardName: string; price: number | null
  anuncioId: string; horasRestantes: number
}) {
  const url = convoUrl(args.anuncioId, 'mkt_negociacao_expirando')
  const first = primeiroNome(args.nome, 'colecionador')
  const carta = escapeHtml(args.cardName || 'a carta')
  const valor = args.price ? ` (${fmtBRLemail(args.price)})` : ''
  const html = baseLayout(`
    ${badge('Marketplace', '#f59e0b', '')}
    ${h1('Sua negociação está prestes a expirar ⏰')}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`A negociação de <b style="color:#f0f0f0;">${carta}</b>${valor} está sem resposta. Em <b style="color:#f0f0f0;">${args.horasRestantes}h</b> o anúncio volta para o marketplace e fica livre para qualquer pessoa.`)}
    ${p('Basta responder pelo chat da Bynx para o prazo reiniciar.')}
    ${btn('Responder agora →', url)}
  `, `Faltam ${args.horasRestantes}h na negociação de ${args.cardName}`)
  return enviar({ template: 'negociacao-expirando', from: FROM, to: args.to, subject: subjUser(`⏰ Faltam ${args.horasRestantes}h: ${args.cardName}`), html })
}

/**
 * A negociacao ficou parada e o anuncio voltou pro marketplace.
 *
 * ★ DOIS TEXTOS, um por papel: pro vendedor e boa noticia (a carta voltou a
 * vender), pro comprador e perda (ele deixou de ter a reserva). Mandar o mesmo
 * texto pros dois seria dizer "seu anuncio voltou" pra quem nao tem anuncio.
 *
 * ★ Sino sozinho nao bastaria: o publico e majoritariamente mobile e nao abre
 * o app todo dia. Volume esperado e baixissimo -- 5 casos em 3 meses.
 *
 * O CTA leva ao ANUNCIO, nao a conversa (que e o destino dos outros quatro):
 * a negociacao acabou, e o que interessa agora e ver se a carta segue livre.
 */
export async function sendNegociacaoExpiradaEmail(args: {
  to: string; nome: string; papel: 'vendedor' | 'comprador'
  cardName: string; price: number | null; anuncioSlug: string; horas: number
}) {
  const first = primeiroNome(args.nome, 'colecionador')
  const carta = escapeHtml(args.cardName || 'a carta')
  const valor = args.price ? ` (${fmtBRLemail(args.price)})` : ''
  const url = addUtm(`${APP_URL}/anuncio/${args.anuncioSlug}`, 'mkt_negociacao_expirada', 'cta-button')
  const ehVendedor = args.papel === 'vendedor'

  const corpo = ehVendedor
    ? `${p(`Olá, ${escapeHtml(first)}.`)}
       ${p(`A negociação de <b style="color:#f0f0f0;">${carta}</b>${valor} ficou ${args.horas}h sem resposta, então liberamos seu anúncio — ele já está aparecendo de novo para todo mundo no marketplace.`)}
       ${p('Se vocês ainda estão combinando, é só a pessoa demonstrar interesse outra vez.')}`
    : `${p(`Olá, ${escapeHtml(first)}.`)}
       ${p(`A negociação de <b style="color:#f0f0f0;">${carta}</b>${valor} ficou ${args.horas}h parada, então o anúncio voltou para o marketplace e não está mais reservado para você.`)}
       ${p('Se ainda quiser a carta, é só demonstrar interesse de novo — mas agora ela está livre para qualquer um.')}`

  const html = baseLayout(`
    ${badge('Marketplace', '#f59e0b', '')}
    ${h1(ehVendedor ? 'Seu anúncio voltou ao marketplace 🔄' : 'A carta voltou a ficar disponível 🔄')}
    ${corpo}
    ${btn('Ver o anúncio →', url)}
  `, ehVendedor
      ? `${args.cardName} voltou a aparecer no marketplace`
      : `${args.cardName} não está mais reservada para você`)

  return enviar({ template: 'negociacao-expirada',
    from: FROM,
    to: args.to,
    subject: subjUser(ehVendedor
      ? `🔄 Seu anúncio voltou: ${args.cardName}`
      : `🔄 ${args.cardName} voltou a ficar disponível`),
    html,
  })
}

export async function sendMensagensNaoLidasEmail(args: {
  to: string; name: string; qtd: number; anuncioId: string
}) {
  const url = convoUrl(args.anuncioId, 'mkt_nao_lidas')
  const first = primeiroNome(args.name, 'colecionador')
  const plural = args.qtd > 1
  const titulo = plural ? `Você tem ${args.qtd} mensagens não lidas 💬` : 'Você tem uma mensagem não lida 💬'
  const corpo = plural
    ? `Há <b style="color:#f0f0f0;">${args.qtd} mensagens</b> te esperando no chat do marketplace da Bynx.`
    : 'Há uma mensagem te esperando no chat do marketplace da Bynx.'
  const html = baseLayout(`
    ${badge('Marketplace', '#f59e0b', '')}
    ${h1(titulo)}
    ${p(`Olá, ${escapeHtml(first)}.`)}
    ${p(`${corpo} Não deixe seu comprador ou vendedor no vácuo!`)}
    ${btn('Ver conversas →', url)}
  `, plural ? `${args.qtd} mensagens não lidas na Bynx` : 'Você tem uma mensagem não lida')
  const subject = subjUser(plural ? `💬 ${args.qtd} mensagens não lidas` : '💬 Você tem uma mensagem não lida')
  return enviar({ template: 'mensagens-nao-lidas', from: FROM, to: args.to, subject, html })
}

// ─── Stripe Connect (vendas on-site) ────────────────────────────────────────

/**
 * Recebimentos liberados: a loja ja pode vender na Bynx.
 * Disparado pelo webhook account.updated quando a conta vira `ativo`.
 */
export async function sendConnectAtivoEmail(args: {
  to: string
  nomeUser: string
  /** Ausente quem recebe SEM loja: a conta Connect vive na pessoa. */
  nomeLoja?: string | null
  lojaId?: string | null
  /** true = pagina de colecionador (tem `nomeLoja`, mas nao e loja). */
  colecionador?: boolean
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  // ★ PESSOA FISICA NAO TEM /minha-loja (24/09/2026, Quadro #389). Sem o
  // fallback, o e-mail mais comemorativo do fluxo levaria a um link morto.
  const url = args.lojaId ? `${APP_URL}/minha-loja/${args.lojaId}/pagamentos` : `${APP_URL}/recebimentos`
  const quem = args.nomeLoja?.trim() || null
  // ★ Tres casos, nao dois (25/11/2026): pessoa sem pagina, LOJA, e PAGINA DE
  //   COLECIONADOR -- que tem `nomeLoja` mas nao tem vitrine de selado e
  //   acessorio. Ate aqui ela caia no texto de loja.
  const ehLoja = !!quem && !args.colecionador

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;">
      <div style="font-size:48px;line-height:1;">🎉</div>
    </div>
    ${h1('Seus recebimentos estão ativos!')}
    ${p(ehLoja
      ? `${escapeHtml(firstName)}, a Stripe aprovou o cadastro de <strong style="color:#f0f0f0;">${escapeHtml(quem!)}</strong>. Sua loja já pode vender direto na Bynx — cartas, selados, acessórios e o que mais você tiver na vitrine.`
      : `${escapeHtml(firstName)}, a Stripe aprovou o seu cadastro. Os seus anúncios já podem ser comprados direto na Bynx, com pagamento, frete e rastreio por aqui.`)}
    ${p('O dinheiro das suas vendas cai na conta bancária que você cadastrou. A gente nunca toca nele — quem cuida disso é a Stripe.')}
    ${divider()}
    ${p('<strong style="color:#f0f0f0;">Como funciona:</strong>')}
    ${p(ehLoja ? '• O colecionador compra direto na sua vitrine, com Pix ou cartão' : '• O colecionador compra direto no seu anúncio, com Pix ou cartão')}
    ${p('• Você recebe o aviso do pedido e envia o produto')}
    ${p('• O valor cai na sua conta no prazo de repasse que você escolheu')}
    ${divider()}
    ${btnB2B(quem ? 'Ver meus pagamentos' : 'Ver meus recebimentos', addUtm(url, 'connect_ativo'), B2B_GRADIENT_PREMIUM, '#a855f7')}
  `, ehLoja ? 'Sua loja já pode vender na Bynx' : 'Você já pode vender na Bynx')

  return enviar({ template: 'connect-ativo',
    from: FROM,
    to: args.to,
    subject: subjUser(quem ? `🎉 ${quem}: seus recebimentos estão ativos!` : '🎉 Seus recebimentos estão ativos!'),
    html,
  })
}

/**
 * A Stripe pediu mais alguma informacao pra liberar os recebimentos.
 * Disparado quando a conta fica `restrito` COM pendencia real (currently_due /
 * past_due). Nunca disparar em `em_analise` — la nao ha nada a fazer, e o
 * email so geraria ansiedade e um clique que nao resolve nada.
 */
export async function sendConnectPendenciaEmail(args: {
  to: string
  nomeUser: string
  /** Ausente quem recebe SEM loja. Ver `sendConnectAtivoEmail`. */
  nomeLoja?: string | null
  lojaId?: string | null
  qtdPendencias: number
  /** true = pagina de colecionador (tem `nomeLoja`, mas nao e loja). */
  colecionador?: boolean
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const url = args.lojaId ? `${APP_URL}/minha-loja/${args.lojaId}/pagamentos` : `${APP_URL}/recebimentos`
  const quem = args.nomeLoja?.trim() || null
  const plural = args.qtdPendencias === 1 ? 'uma informação' : `${args.qtdPendencias} informações`

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;">
      <div style="font-size:48px;line-height:1;">📋</div>
    </div>
    ${h1('Falta pouco para você vender na Bynx')}
    ${p(quem
      ? `${escapeHtml(firstName)}, a Stripe precisa de ${plural} a mais para liberar os recebimentos de <strong style="color:#f0f0f0;">${escapeHtml(quem)}</strong>.`
      : `${escapeHtml(firstName)}, a Stripe precisa de ${plural} a mais para liberar os seus recebimentos.`)}
    ${p(quem
      ? `É rapidinho e você continua exatamente de onde parou. Enquanto isso, sua ${args.colecionador ? 'página' : 'loja'} segue no ar normalmente — só as vendas com pagamento pela Bynx que ficam esperando.`
      : 'É rapidinho e você continua exatamente de onde parou. Enquanto isso, seus anúncios seguem no ar normalmente — só a compra pela Bynx que fica esperando.')}
    ${divider()}
    ${btnB2B('Resolver agora', addUtm(url, 'connect_pendencia'), B2B_GRADIENT_PRO, '#8b5cf6')}
    ${p('<span style="color:rgba(255,255,255,0.4);font-size:13px;">Essas informações são exigidas pela Stripe, que processa os pagamentos com segurança. A Bynx não tem acesso aos seus dados bancários.</span>')}
  `, `A Stripe precisa de ${plural} para liberar seus recebimentos`)

  return enviar({ template: 'connect-pendencia',
    from: FROM,
    to: args.to,
    subject: subjUser(quem ? `📋 ${quem}: falta pouco para ativar seus recebimentos` : '📋 Falta pouco para ativar seus recebimentos'),
    html,
  })
}

// ─── Venda on-site (marketplace com Stripe Connect) ─────────────────────────

/** Lojista: vendeu, precisa enviar. E o email mais importante do fluxo. */
export async function sendVendaLojistaEmail(args: {
  to: string
  nomeUser: string
  nomeLoja: string
  /**
   * ★ AUSENTE quem vende SEM LOJA (01/10/2026, F5). Antes o tipo exigia a
   * string e o webhook passava o `loja_id` nulo do pedido: o botao do
   * e-mail apontava para `/minha-loja/null/pedidos`. Mesmo padrao do
   * `sendConnectAtivoEmail`, que ja nascia opcional.
   */
  lojaId?: string | null
  pedidoNumero: number | string
  itemNome: string
  liquidoBRL: string
  compradorNome: string
  endereco: string
  repassePrazo: number
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const semLoja = !args.lojaId
  const url = semLoja ? `${APP_URL}/vendas` : `${APP_URL}/minha-loja/${args.lojaId}/pedidos`

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;"><div style="font-size:48px;line-height:1;">💰</div></div>
    ${h1('Você vendeu!')}
    ${p(`${escapeHtml(firstName)}, <strong style="color:#f0f0f0;">${escapeHtml(args.itemNome)}</strong> ${semLoja ? 'foi vendido na Bynx' : 'foi vendido na sua vitrine da Bynx'}. O pagamento já está confirmado.`)}
    ${divider()}
    ${p(`<strong style="color:#f0f0f0;">Pedido #${args.pedidoNumero}</strong>`)}
    ${p(`Comprador: ${escapeHtml(args.compradorNome)}`)}
    ${p(`Entrega: ${escapeHtml(args.endereco)}`)}
    ${p(`Você recebe: <strong style="color:#22c55e;">${args.liquidoBRL}</strong> em até ${args.repassePrazo} dias`)}
    ${divider()}
    ${p('<strong style="color:#f0f0f0;">Agora é com você:</strong> envie o produto e marque o pedido como enviado (com o código de rastreio, se tiver). O comprador é avisado automaticamente.')}
    ${btnB2B('Ver o pedido', addUtm(url, 'venda_lojista'), B2B_GRADIENT_PREMIUM, '#a855f7')}
  `, `${args.itemNome} vendido — envie o produto`)

  return enviar({ template: 'venda-lojista',
    from: FROM,
    to: args.to,
    subject: subjUser(`💰 Você vendeu: ${args.itemNome}`),
    html,
  })
}

/** Comprador: pagou, esta tudo certo, e agora e so esperar. */
export async function sendPedidoCompradorEmail(args: {
  to: string
  nomeUser: string
  pedidoId: string
  pedidoNumero: number | string
  itemNome: string
  nomeLoja: string
  totalBRL: string
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const url = `${APP_URL}/pedido/${args.pedidoId}`

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;"><div style="font-size:48px;line-height:1;">✅</div></div>
    ${h1('Pagamento confirmado!')}
    ${p(`${escapeHtml(firstName)}, sua compra de <strong style="color:#f0f0f0;">${escapeHtml(args.itemNome)}</strong> na <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> foi confirmada.`)}
    ${divider()}
    ${p(`<strong style="color:#f0f0f0;">Pedido #${args.pedidoNumero}</strong>`)}
    ${p(`Total pago: <strong style="color:#f0f0f0;">${args.totalBRL}</strong>`)}
    ${divider()}
    ${p('A loja já foi avisada e vai preparar seu envio. Você recebe outro e-mail assim que ela despachar — e pode acompanhar tudo por aqui.')}
    ${btn('Acompanhar pedido', addUtm(url, 'pedido_comprador'))}
  `, `Pedido #${args.pedidoNumero} confirmado`)

  return enviar({ template: 'pedido-comprador',
    from: FROM,
    to: args.to,
    subject: subjUser(`✅ Pedido confirmado: ${args.itemNome}`),
    html,
  })
}

/** Comprador: a loja despachou. Fecha o ciclo da compra. */
/**
 * Lembrete de pagamento -- a sessao do checkout ainda esta VIVA.
 *
 * ★ POR QUE EXISTE (30/09/2026). O unico pedido de cliente real que a Bynx
 * teve (o #9, R$ 1.950,88, 5 Elite Trainer Box) nasceu num domingo as 21:34,
 * nunca chegou ao PaymentIntent e morreu 24h depois na expiracao da Stripe.
 * Ninguem falou com ele nesse meio tempo: o handler de
 * `checkout.session.expired` cancelava o pedido em silencio.
 *
 * ★ A DIFERENCA ENTRE ESTE E-MAIL E O DE EXPIRADO E O LINK. Aqui a Session
 * ainda existe, entao o botao leva DE VOLTA ao mesmo checkout, com o mesmo
 * preco e o mesmo frete ja cotados -- a pessoa continua de onde parou. Depois
 * de expirar nao ha o que continuar: o de expirado leva a vitrine e a compra
 * comeca de novo. Por isso sao duas funcoes e nao uma com condicional.
 */
export async function sendPagamentoLembreteEmail(args: {
  to: string
  nomeUser: string
  pedidoNumero: number | string
  itemNome: string
  nomeVendedor: string
  totalBRL: string
  /** URL da Session da Stripe, que so existe enquanto ela esta aberta. */
  urlCheckout: string
  /** Horas que ainda restam antes de a sessao vencer. */
  horasRestantes: number
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const prazo = args.horasRestantes >= 2
    ? `cerca de ${Math.floor(args.horasRestantes)} horas`
    : 'menos de uma hora'

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;"><div style="font-size:48px;line-height:1;">🛒</div></div>
    ${h1('Seu pedido está esperando o pagamento')}
    ${p(`${escapeHtml(firstName)}, o seu pedido de <strong style="color:#f0f0f0;">${escapeHtml(args.itemNome)}</strong> em <strong style="color:#f0f0f0;">${escapeHtml(args.nomeVendedor)}</strong> ficou sem concluir o pagamento.`)}
    ${divider()}
    ${p(`<strong style="color:#f0f0f0;">Pedido #${args.pedidoNumero}</strong>`)}
    ${p(`Total: <strong style="color:#f0f0f0;">${args.totalBRL}</strong>`)}
    ${divider()}
    ${p(`O item continua reservado para você por ${prazo}. O botão abaixo leva de volta para a mesma tela de pagamento, com o frete que você já escolheu.`)}
    ${btn('Concluir o pagamento', args.urlCheckout)}
    ${p('Se você desistiu, não precisa fazer nada: o pedido se cancela sozinho e nada é cobrado. E se alguma etapa travou, responda este e-mail que a gente resolve.')}
  `, `Conclua o pagamento do pedido #${args.pedidoNumero}`)

  return enviar({ template: 'pagamento-lembrete',
    from: FROM,
    to: args.to,
    subject: subjUser(`🛒 Falta só o pagamento: ${args.itemNome}`),
    html,
  })
}

/**
 * O pedido venceu sem pagamento. Nada foi cobrado, e a compra pode ser refeita.
 *
 * ★ NAO E UM E-MAIL DE ERRO, E UM CONVITE. O tom importa: a pessoa nao fez
 * nada errado e nao deve nada. O que ela precisa saber e (1) que nao foi
 * cobrada, porque essa e a primeira duvida de quem ve "pedido cancelado", e
 * (2) que o item ainda esta la.
 */
export async function sendPedidoExpiradoEmail(args: {
  to: string
  nomeUser: string
  pedidoNumero: number | string
  itemNome: string
  nomeVendedor: string
  /** Onde a compra recomeca: o produto, o anuncio ou a vitrine da loja. */
  urlVolta: string
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')

  const html = baseLayout(`
    ${h1('O prazo do seu pedido venceu')}
    ${p(`${escapeHtml(firstName)}, o pedido de <strong style="color:#f0f0f0;">${escapeHtml(args.itemNome)}</strong> em <strong style="color:#f0f0f0;">${escapeHtml(args.nomeVendedor)}</strong> foi cancelado porque o pagamento não foi concluído no prazo.`)}
    ${divider()}
    ${p('<strong style="color:#f0f0f0;">Nada foi cobrado de você.</strong> Nenhum valor saiu do seu cartão e não há nada a estornar.')}
    ${divider()}
    ${p('O item voltou para a vitrine e continua disponível. Se você ainda quiser, basta refazer a compra.')}
    ${btn('Ver o item de novo', addUtm(args.urlVolta, 'pedido_expirado'))}
    ${p('Se alguma coisa travou no caminho — o frete, a forma de pagamento, qualquer etapa da tela — responda este e-mail. Saber onde travou ajuda a gente a consertar.')}
  `, `Pedido #${args.pedidoNumero} cancelado por falta de pagamento`)

  return enviar({ template: 'pedido-expirado',
    from: FROM,
    to: args.to,
    subject: subjUser(`O prazo do pedido #${args.pedidoNumero} venceu`),
    html,
  })
}

export async function sendPedidoEnviadoEmail(args: {
  to: string
  nomeUser: string
  pedidoId: string
  pedidoNumero: number | string
  itemNome: string
  nomeLoja: string
  rastreio: string | null
  /** Nome pronto para exibir (Jadlog, Correios...). */
  transportadora?: string | null
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const url = `${APP_URL}/pedido/${args.pedidoId}`

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;"><div style="font-size:48px;line-height:1;">📦</div></div>
    ${h1('Seu pedido foi enviado!')}
    ${p(`${escapeHtml(firstName)}, a <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> despachou <strong style="color:#f0f0f0;">${escapeHtml(args.itemNome)}</strong>. Agora é só aguardar a entrega.`)}
    ${args.rastreio
      ? `${divider()}${p(`<strong style="color:#f0f0f0;">Código de rastreio${args.transportadora ? ` · ${escapeHtml(args.transportadora)}` : ''}</strong>`)}${p(`<span style="font-family:monospace;font-size:16px;color:#60a5fa;letter-spacing:0.05em;">${escapeHtml(args.rastreio)}</span>`)}`
      : ''}
    ${divider()}
    ${btn('Acompanhar pedido', addUtm(url, 'pedido_enviado'))}
  `, `${args.itemNome} está a caminho`)

  return enviar({ template: 'pedido-enviado',
    from: FROM,
    to: args.to,
    subject: subjUser(`📦 A caminho: ${args.itemNome}`),
    html,
  })
}


export async function sendReembolsoCompradorEmail(args: {
  to: string
  nomeUser: string
  pedidoId: string
  pedidoNumero: number | string
  itemNome: string
  nomeLoja: string
  valorCents: number
  motivo?: string | null
}) {
  const firstName = primeiroNome(args.nomeUser, 'Colecionador')
  const url = `${APP_URL}/pedido/${args.pedidoId}`
  const valor = (args.valorCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const html = baseLayout(`
    <div style="text-align:center;margin-bottom:20px;"><div style="font-size:48px;line-height:1;">↩️</div></div>
    ${h1('Seu pedido foi reembolsado')}
    ${p(`${escapeHtml(firstName)}, a <strong style="color:#f0f0f0;">${escapeHtml(args.nomeLoja)}</strong> cancelou o pedido de <strong style="color:#f0f0f0;">${escapeHtml(args.itemNome)}</strong> e o valor foi estornado.`)}
    ${divider()}
    ${p(`<strong style="color:#f0f0f0;">Valor reembolsado:</strong> <span style="color:#22c55e;font-weight:700;">${valor}</span>`)}
    ${args.motivo ? p(`<strong style="color:#f0f0f0;">Motivo informado pela loja:</strong> ${escapeHtml(args.motivo)}`) : ''}
    ${p('O estorno volta pro mesmo cartão em alguns dias úteis, no prazo do banco emissor.')}
    ${divider()}
    ${btn('Ver o pedido', addUtm(url, 'pedido_reembolsado'))}
  `, `Reembolso do pedido #${args.pedidoNumero}`)

  return enviar({ template: 'reembolso-comprador',
    from: FROM,
    to: args.to,
    subject: subjUser(`↩️ Reembolso: ${args.itemNome}`),
    html,
  })
}


// ═══════════════════════════════════════════════════════════════════════════
// LEILAO — avisos (fatia 3). Consumidor: /api/cron-leilao-avisos.
//
// ★ Os modelos so RENDERIZAM ({ subject, html }); quem envia e
// `enviarLoteEmails`, em lote (resend.batch.send, ate 100 por chamada). O cron
// de trial das lojas estourou 30s mandando um e-mail por vez (~3,3s cada);
// aqui um lote inteiro sai em uma chamada.
// ★ Sem emoji (nem no assunto), sem contracao, cores dos tokens da bynx-ui em
// hex (cliente de e-mail nao le var()). Horario sempre America/Sao_Paulo.
// ═══════════════════════════════════════════════════════════════════════════

export interface EmailRenderizado {
  to: string
  subject: string
  html: string
}

export type { EmailLoteItem, ResultadoEmail } from './email-lote'

/**
 * Envia e-mails ja renderizados em lotes de ate 100 (resend.batch.send) e
 * devolve o resultado POR MENSAGEM, na ordem da entrada. A logica (grupo nunca
 * partido, divisao ao meio na recusa de conteudo, envio unitario com chave)
 * esta em ./email-lote, que o autoteste cobre sem rede.
 *
 * ★ SDK resend 4.8.0: `emails.send(payload, { idempotencyKey })` e
 *   `batch.send(payload, { idempotencyKey })` aceitam chave (vai no header
 *   Idempotency-Key; o Resend guarda por 24h). A chave do lote vale para a
 *   chamada inteira, nao por item -- por isso so o envio UNITARIO usa a chave
 *   do item. Nao ha modo "permissivo" de lote nesta versao: um item invalido
 *   recusa o lote todo, dai a divisao.
 * ★ Chamadas em SERIE com pausa de 500ms entre elas (limite de requisicoes por
 *   segundo da conta). No caso normal e uma chamada so por 100 e-mails.
 */
export async function enviarLoteEmails(
  emails: EmailLoteItem[],
  opts: { tamanho?: number; deveParar?: () => boolean; from?: string } = {},
): Promise<ResultadoEmail[]> {
  const from = opts.from || FROM
  const payload = (e: EmailLoteItem) => ({ from, to: e.to, subject: e.subject, html: e.html })
  const erro = (e: { name?: string; message?: string } | null | undefined) =>
    ({ ok: false as const, nome: e?.name, erro: e?.message ?? JSON.stringify(e) })
  const res = await enviarIsolando(emails, {
    lote: async itens => {
      const r = await resend.batch.send(itens.map(payload))
      if (r.error) {
        console.error(`[email] FALHA no lote de ${itens.length} e-mail(s): ${r.error.name}: ${r.error.message}`)
        return erro(r.error)
      }
      return { ok: true }
    },
    um: async item => {
      const r = await resend.emails.send(payload(item), item.chave ? { idempotencyKey: item.chave } : undefined)
      if (r.error) {
        if (r.error.name !== 'invalid_idempotent_request') {
          console.error(`[email] FALHA no envio unitario: ${r.error.name}: ${r.error.message}`)
        }
        return erro(r.error)
      }
      return { ok: true }
    },
  }, { tamanho: opts.tamanho, deveParar: opts.deveParar, pausaMs: 500 })
  return res
}

/** Link absoluto do lote (ou do pagamento) com UTM. Caminho sai de leilao-urls. */
function urlLote(slug: string, campaign: string, pagar = false): string {
  return addUtm(`${URL_CANONICA}${pagar ? caminhoPagar(slug) : caminhoLote(slug)}`, campaign)
}

/** Bloco de destaque: rotulo pequeno + valor grande (tokens surface/border). */
function blocoLeilao(rotulo: string, valor: string, cor = '#f0f0f0'): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 4px;">
    <tr><td bgcolor="#12141a" style="background-color:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:16px 18px;${FONT}">
      <p style="margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:rgba(255,255,255,0.45);${FONT}">${rotulo}</p>
      <p style="margin:0;font-size:22px;font-weight:800;color:${cor};letter-spacing:-0.02em;${FONT}">${valor}</p>
    </td></tr>
  </table>`
}

function forte(t: string): string {
  return `<strong style="color:#f0f0f0;">${escapeHtml(t)}</strong>`
}

export interface LeilaoEmailArgs {
  to: string
  nome: string | null
  cardName: string
  slug: string
  precoCents: number
  minimoProximoCents?: number
  terminaEm?: string | null
  pagarAte?: string | null
  maximoCents?: number
  /** Loja do vendedor, para o link de Pagamentos (null = vende sem loja). */
  lojaId?: string | null
}

/** Participante: alguem cobriu o lance. */
export function renderLeilaoSuperadoEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Colecionador')
  const fim = prazoCurtoBrasilia(a.terminaEm)
  const html = baseLayout(`
    ${badge('Leilão', '#f59e0b', '')}
    ${h1('Seu lance foi superado')}
    ${p(`${escapeHtml(nome)}, outro participante passou o seu lance em ${forte(a.cardName)}.`)}
    ${blocoLeilao('Lance atual', formatarBRL(a.precoCents))}
    ${a.minimoProximoCents ? p(`Para voltar à frente, o lance mínimo agora é ${forte(formatarBRL(a.minimoProximoCents))}.`) : ''}
    ${fim ? p(`O lote termina em ${forte(fim)} (horário de Brasília), se não houver prorrogação.`) : ''}
    ${btn('Dar novo lance', urlLote(a.slug, 'leilao_superado'))}
  `, `Lance atual em ${a.cardName}: ${formatarBRL(a.precoCents)}`)
  return { to: a.to, subject: subjUser(`Seu lance foi superado: ${a.cardName}`), html }
}

/** Vencedor: arrematou, precisa pagar ate o prazo. */
export function renderLeilaoVenceuEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Colecionador')
  const prazo = prazoCurtoBrasilia(a.pagarAte)
  const html = baseLayout(`
    ${badge('Leilão', '#f59e0b', '')}
    ${h1(`Você venceu: ${escapeHtml(a.cardName)}`)}
    ${p(`${escapeHtml(nome)}, o lote é seu por ${forte(formatarBRL(a.precoCents))}.`)}
    ${prazo ? blocoLeilao('Pague até (horário de Brasília)', prazo, '#f59e0b') : ''}
    ${p('No pagamento você confere o frete e o total antes de confirmar. Sem o pagamento dentro do prazo, o arremate é cancelado e a loja é avisada.')}
    ${btn('Pagar', urlLote(a.slug, 'leilao_venceu', true))}
  `, prazo ? `Pague até ${prazo} (Brasília)` : `Você venceu: ${a.cardName}`)
  return {
    to: a.to,
    subject: subjUser(prazo
      ? `Você venceu: ${a.cardName}. Pague até ${prazo} (Brasília)`
      : `Você venceu: ${a.cardName}`),
    html,
  }
}

/** Participante: o lote terminou e outra pessoa venceu. */
export function renderLeilaoNaoVenceuEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Colecionador')
  const html = baseLayout(`
    ${badge('Leilão', '#f59e0b', '')}
    ${h1('Este lote terminou')}
    ${p(`${escapeHtml(nome)}, outro participante venceu ${forte(a.cardName)}. Você não paga nada.`)}
    ${blocoLeilao('Arrematado por', formatarBRL(a.precoCents))}
    ${a.maximoCents ? p(`Seu máximo era ${forte(formatarBRL(a.maximoCents))}.`) : ''}
    ${btn('Ver leilões abertos', addUtm(`${URL_CANONICA}${caminhoLeiloes()}`, 'leilao_nao_venceu'))}
  `, `${a.cardName} foi arrematado por ${formatarBRL(a.precoCents)}`)
  return { to: a.to, subject: subjUser(`Este lote terminou: ${a.cardName}`), html }
}

/** Vendedor: lote terminou sem nenhum lance. */
export function renderLeilaoSemLancesEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Lojista')
  const html = baseLayout(`
    ${badge('Leilão', '#f59e0b', '')}
    ${h1('O lote terminou sem lances')}
    ${p(`${escapeHtml(nome)}, o lote ${forte(a.cardName)} chegou ao fim sem nenhum lance. A carta continua com você.`)}
    ${p('Você pode colocar a carta em uma nova rodada quando quiser.')}
    ${btn('Ver o lote', urlLote(a.slug, 'leilao_sem_lances'))}
  `, `${a.cardName} terminou sem lances`)
  return { to: a.to, subject: subjUser(`Lote encerrado sem lances: ${a.cardName}`), html }
}

/** Vencedor: o prazo de pagamento passou. */
export function renderLeilaoCaloteVencedorEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Colecionador')
  const prazo = prazoCurtoBrasilia(a.pagarAte)
  const html = baseLayout(`
    ${badge('Leilão', '#ef4444', '')}
    ${h1('O prazo para pagar terminou')}
    ${p(`${escapeHtml(nome)}, o pagamento de ${forte(a.cardName)} (${forte(formatarBRL(a.precoCents))}) não foi confirmado${prazo ? ` até ${forte(prazo)} (horário de Brasília)` : ' dentro do prazo'}. O arremate foi cancelado e a loja foi avisada.`)}
    ${p('Se você pagou e mesmo assim recebeu este aviso, fale com o suporte da Bynx pelo app.')}
    ${btn('Ver o lote', urlLote(a.slug, 'leilao_calote_vencedor'))}
  `, `Pagamento de ${a.cardName} não confirmado`)
  return { to: a.to, subject: subjUser(`Prazo de pagamento encerrado: ${a.cardName}`), html }
}

/** Vendedor: o vencedor nao pagou. */
export function renderLeilaoCaloteVendedorEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Lojista')
  const prazo = prazoCurtoBrasilia(a.pagarAte)
  const html = baseLayout(`
    ${badge('Leilão', '#ef4444', '')}
    ${h1('O vencedor não pagou')}
    ${p(`${escapeHtml(nome)}, o vencedor de ${forte(a.cardName)} (${forte(formatarBRL(a.precoCents))}) não pagou${prazo ? ` até ${forte(prazo)} (horário de Brasília)` : ' dentro do prazo'}.`)}
    ${p('Nada foi cobrado e não há envio a fazer. A carta continua com você.')}
    ${btn('Ver o lote', urlLote(a.slug, 'leilao_calote_vendedor'))}
  `, `O vencedor de ${a.cardName} não pagou`)
  return { to: a.to, subject: subjUser(`Arremate não pago: ${a.cardName}`), html }
}

/** Onde o vendedor regulariza o recebimento: painel da loja ou /recebimentos. */
function urlRecebimento(lojaId: string | null | undefined, campaign: string): string {
  return addUtm(`${URL_CANONICA}${lojaId ? `/minha-loja/${lojaId}/pagamentos` : '/recebimentos'}`, campaign)
}

/** Vendedor: o vencedor quis pagar e o recebimento dele esta pendente. */
export function renderLeilaoBloqueioVendedorEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Lojista')
  const prazo = prazoCurtoBrasilia(a.pagarAte)
  const html = baseLayout(`
    ${badge('Leilão', '#f59e0b', '')}
    ${h1('Um arrematante quer pagar')}
    ${p(`${escapeHtml(nome)}, o vencedor de ${forte(a.cardName)} (${forte(formatarBRL(a.precoCents))}) tentou pagar, mas o seu recebimento pela Bynx está pendente. Enquanto isso, o pagamento fica travado.`)}
    ${p(prazo
      ? `Regularize até ${forte(prazo)} (horário de Brasília) e o pagamento libera na hora para o comprador. Depois desse prazo o arremate é cancelado.`
      : 'Regularize o quanto antes e o pagamento libera na hora para o comprador. Se o prazo terminar, o arremate é cancelado.')}
    ${btn('Regularizar o recebimento', urlRecebimento(a.lojaId, 'leilao_bloqueio_vendedor'))}
  `, `O vencedor de ${a.cardName} quer pagar`)
  return { to: a.to, subject: subjUser(`Pagamento travado: ${a.cardName}`), html }
}

/** Vencedor: arremate cancelado porque a loja nao conseguiu receber. */
export function renderLeilaoCanceladoVendedorCompradorEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Colecionador')
  const html = baseLayout(`
    ${badge('Leilão', '#f59e0b', '')}
    ${h1('O arremate foi cancelado')}
    ${p(`${escapeHtml(nome)}, a loja não conseguiu receber o pagamento de ${forte(a.cardName)} (${forte(formatarBRL(a.precoCents))}) dentro do prazo, então o arremate foi cancelado.`)}
    ${p('Nada foi cobrado no seu cartão e isso não conta contra você.')}
    ${btn('Ver leilões ao vivo', addUtm(`${URL_CANONICA}/leiloes`, 'leilao_cancelado_vendedor'))}
  `, `${a.cardName}: arremate cancelado, nada cobrado`)
  return { to: a.to, subject: subjUser(`Arremate cancelado: ${a.cardName}`), html }
}

/** Vendedor: arremate cancelado porque o recebimento dele estava pendente. */
export function renderLeilaoCanceladoVendedorLojaEmail(a: LeilaoEmailArgs): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Lojista')
  const html = baseLayout(`
    ${badge('Leilão', '#ef4444', '')}
    ${h1('Arremate cancelado')}
    ${p(`${escapeHtml(nome)}, o arremate de ${forte(a.cardName)} (${forte(formatarBRL(a.precoCents))}) foi cancelado porque o seu recebimento pela Bynx estava pendente e o comprador não conseguiu pagar.`)}
    ${p('Nada foi cobrado e não há envio a fazer. A carta continua com você. Regularize o recebimento antes da próxima rodada.')}
    ${btn('Regularizar o recebimento', urlRecebimento(a.lojaId, 'leilao_cancelado_vendedor_loja'))}
  `, `${a.cardName} foi cancelado: recebimento pendente`)
  return { to: a.to, subject: subjUser(`Arremate cancelado: ${a.cardName}`), html }
}


// ═══════════════════════════════════════════════════════════════════════════
// LEILAO — Protecao Bynx (reclamacao de pedido de leilao, fatia 7).
// Politica e prazos: src/lib/leilao-reclamacao.ts. Mesmas regras dos avisos do
// leilao: sem emoji (nem no assunto), sem contracao, cores dos tokens em hex,
// horario de Brasilia. Os modelos so renderizam; `enviarEmailRenderizado`
// manda um por vez (rotas) e o cron usa `enviarLoteEmails`.
// ═══════════════════════════════════════════════════════════════════════════

/** Envia UM e-mail ja renderizado. Falha nao lanca: loga e devolve o erro. */
export async function enviarEmailRenderizado(e: EmailRenderizado) {
  // template (exigido pelo log de envios da main desde out/26): um nome so para
  // os e-mails de pos-venda do leilao, que chegam aqui ja renderizados.
  return enviar({ template: 'leilao-pos-venda', from: FROM, to: e.to, subject: e.subject, html: e.html })
}

function urlPedidoComprador(pedidoId: string, campaign: string): string {
  return addUtm(`${URL_CANONICA}/pedido/${pedidoId}`, campaign)
}
function urlPedidosLoja(lojaId: string, campaign: string): string {
  return addUtm(`${URL_CANONICA}/minha-loja/${lojaId}/pedidos`, campaign)
}

export interface ReclamacaoEmailBase {
  to: string
  nome: string | null
  pedidoId: string
  pedidoNumero: number | string
  itemNome: string
  lojaNome: string
  lojaId: string
}

/** Loja: o comprador abriu uma reclamacao. */
export function renderReclamacaoAbertaLojaEmail(a: ReclamacaoEmailBase & {
  motivo: string
  descricao: string
  prazoLoja: string
}): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Lojista')
  const html = baseLayout(`
    ${badge('Proteção Bynx', '#f59e0b', '')}
    ${h1('Um comprador abriu uma reclamação')}
    ${p(`${escapeHtml(nome)}, o comprador do pedido #${escapeHtml(String(a.pedidoNumero))} (${forte(a.itemNome)}) relatou um problema: ${forte(a.motivo)}.`)}
    ${p(`<span style="color:rgba(255,255,255,0.75);">"${escapeHtml(a.descricao)}"</span>`)}
    ${blocoLeilao('Responda até (horário de Brasília)', escapeHtml(a.prazoLoja), '#f59e0b')}
    ${p('Você pode aceitar o estorno, propor um acordo ou enviar suas provas (rastreio, fotos do envio). Sem resposta no prazo, a decisão fica a favor do comprador.')}
    ${btnB2B('Responder', urlPedidosLoja(a.lojaId, 'reclamacao_aberta'))}
  `, `Reclamação no pedido #${a.pedidoNumero}. Responda até ${a.prazoLoja}`)
  return { to: a.to, subject: subjUser(`Reclamação no pedido #${a.pedidoNumero}: responda até ${a.prazoLoja}`), html }
}

/** Comprador: a loja respondeu. */
export function renderReclamacaoRespostaCompradorEmail(a: ReclamacaoEmailBase & {
  resposta: string
  texto: string
  contrapropostaCents: number | null
  prazoDecisao: string
}): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Colecionador')
  const html = baseLayout(`
    ${badge('Proteção Bynx', '#f59e0b', '')}
    ${h1('A loja respondeu sua reclamação')}
    ${p(`${escapeHtml(nome)}, a ${forte(a.lojaNome)} respondeu sobre o pedido #${escapeHtml(String(a.pedidoNumero))} (${forte(a.itemNome)}): ${forte(a.resposta)}.`)}
    ${a.texto ? p(`<span style="color:rgba(255,255,255,0.75);">"${escapeHtml(a.texto)}"</span>`) : ''}
    ${a.contrapropostaCents ? blocoLeilao('Proposta da loja', formatarBRL(a.contrapropostaCents)) : ''}
    ${p(`Agora a Bynx analisa o caso e decide${a.prazoDecisao ? ` até ${forte(a.prazoDecisao)} (horário de Brasília)` : ''}. Você recebe a decisão por e-mail.`)}
    ${btn('Ver o pedido', urlPedidoComprador(a.pedidoId, 'reclamacao_resposta'))}
  `, `A ${a.lojaNome} respondeu sobre o pedido #${a.pedidoNumero}`)
  return { to: a.to, subject: subjUser(`A loja respondeu sua reclamação: pedido #${a.pedidoNumero}`), html }
}

const TEXTO_DECISAO: Record<string, { titulo: string; comprador: string; loja: string }> = {
  estorno_total: {
    titulo: 'Reclamação resolvida com estorno total',
    comprador: 'A Bynx decidiu a seu favor e estornou o valor integral do pedido.',
    loja: 'A Bynx decidiu a favor do comprador e o valor integral foi estornado. O repasse deste pedido foi revertido.',
  },
  estorno_parcial: {
    titulo: 'Reclamação resolvida com estorno parcial',
    comprador: 'A Bynx decidiu por um estorno parcial do pedido.',
    loja: 'A Bynx decidiu por um estorno parcial ao comprador. O repasse deste pedido foi ajustado na mesma proporção.',
  },
  devolucao: {
    titulo: 'Devolução confirmada e estorno feito',
    comprador: 'A devolução foi confirmada e o valor restante do pedido foi estornado.',
    loja: 'A devolução foi confirmada e o valor restante foi estornado ao comprador. O repasse deste pedido foi revertido.',
  },
  devolucao_iniciada: {
    titulo: 'Decisão: devolução da carta',
    comprador: 'A Bynx decidiu pela devolução. Quando a carta chegar de volta à loja, o estorno é feito. A Bynx combina o envio com você.',
    loja: 'A Bynx decidiu pela devolução. Quando a carta chegar de volta, avise a Bynx para concluir o estorno.',
  },
  improcedente: {
    titulo: 'Reclamação encerrada sem estorno',
    comprador: 'A Bynx analisou as informações das duas partes e encerrou a reclamação sem estorno.',
    loja: 'A Bynx analisou o caso e encerrou a reclamação a favor da loja. Nada muda no seu repasse.',
  },
}

/** Comprador ou loja: a Bynx decidiu. `decisao` aceita 'devolucao_iniciada' (1o passo). */
/**
 * Desistencia contestada pela loja e decidida pela Bynx (11/10): mesmo
 * e-mail, mas sem chamar de "reclamacao" o que foi direito de arrependimento.
 * So estorno total, parcial ou improcedente (devolucao nao se aplica: a carta
 * ja voltou).
 */
/** Desistencia improcedente (#501): o que acontece com o que chegou na loja. */
const TEXTO_DESTINO_CARTA: Record<string, { comprador: string; loja: string }> = {
  devolver_comprador: {
    comprador: 'O que chegou na loja volta para você, com o frete por sua conta. A loja entra em contato para combinar o envio.',
    loja: 'Devolva ao comprador o que chegou, com o frete por conta dele. Combine o envio com ele antes de postar.',
  },
  retida_prova: {
    comprador: 'O que chegou na loja fica retido com ela como prova do caso.',
    loja: 'Guarde o que chegou como prova do caso. Não descarte nem revenda.',
  },
}

const TEXTO_DECISAO_DESISTENCIA: Record<string, { titulo: string; comprador: string; loja: string }> = {
  estorno_total: {
    titulo: 'Desistência concluída com estorno total',
    comprador: 'A Bynx analisou a contestação da loja e estornou o valor integral do pedido.',
    loja: 'A Bynx analisou a sua contestação e decidiu pelo estorno integral ao comprador. O repasse deste pedido foi revertido.',
  },
  estorno_parcial: {
    titulo: 'Desistência concluída com estorno parcial',
    comprador: 'A Bynx analisou a contestação da loja e decidiu por um estorno parcial do pedido.',
    loja: 'A Bynx analisou a sua contestação e decidiu por um estorno parcial ao comprador. O repasse deste pedido foi ajustado na mesma proporção.',
  },
  improcedente: {
    titulo: 'Desistência encerrada sem estorno',
    comprador: 'A Bynx analisou a contestação da loja e o vídeo da abertura do pacote: o que chegou na loja não é a carta vendida. Por isso não há estorno, e a venda continua valendo.',
    loja: 'A Bynx analisou a sua contestação e o vídeo da abertura e decidiu a favor da loja. Não há estorno, e a venda continua valendo.',
  },
}

export function renderReclamacaoDecisaoEmail(a: ReclamacaoEmailBase & {
  papel: 'comprador' | 'loja'
  decisao: string
  valorCents: number
  nota: string | null
  /** true = era desistencia (motivo 'arrependimento'), nao reclamacao. */
  desistencia?: boolean
  /** Desistencia improcedente: destino do que chegou na loja. */
  destinoCarta?: string
}): EmailRenderizado {
  const t = (a.desistencia ? TEXTO_DECISAO_DESISTENCIA[a.decisao] : null)
    || TEXTO_DECISAO[a.decisao] || TEXTO_DECISAO.improcedente
  const comprador = a.papel === 'comprador'
  const nome = primeiroNome(a.nome, comprador ? 'Colecionador' : 'Lojista')
  const html = baseLayout(`
    ${badge(a.desistencia ? 'Desistência da compra' : 'Proteção Bynx', '#f59e0b', '')}
    ${h1(t.titulo)}
    ${p(`${escapeHtml(nome)}, sobre o pedido #${escapeHtml(String(a.pedidoNumero))} (${forte(a.itemNome)}${comprador ? ` da ${forte(a.lojaNome)}` : ''}): ${comprador ? t.comprador : t.loja}`)}
    ${a.valorCents > 0 ? blocoLeilao('Valor estornado', formatarBRL(a.valorCents), '#22c55e') : ''}
    ${a.destinoCarta && TEXTO_DESTINO_CARTA[a.destinoCarta] ? p(comprador ? TEXTO_DESTINO_CARTA[a.destinoCarta].comprador : TEXTO_DESTINO_CARTA[a.destinoCarta].loja) : ''}
    ${a.nota ? p(`<strong style="color:#f0f0f0;">Observação da Bynx:</strong> ${escapeHtml(a.nota)}`) : ''}
    ${a.valorCents > 0 && comprador ? p('O estorno volta para o mesmo meio de pagamento em alguns dias úteis, no prazo do banco emissor.') : ''}
    ${comprador
      ? btn('Ver o pedido', urlPedidoComprador(a.pedidoId, 'reclamacao_decisao'))
      : btnB2B('Ver pedidos', urlPedidosLoja(a.lojaId, 'reclamacao_decisao'))}
  `, `${t.titulo}: pedido #${a.pedidoNumero}`)
  return { to: a.to, subject: subjUser(`${t.titulo}: pedido #${a.pedidoNumero}`), html }
}

/** Comprador: dia DIAS_AVISO_RECEBIMENTO depois do envio, sem confirmacao. */
export function renderRecebimentoAvisoEmail(a: ReclamacaoEmailBase & { fechaEm: string }): EmailRenderizado {
  const nome = primeiroNome(a.nome, 'Colecionador')
  const html = baseLayout(`
    ${badge('Proteção Bynx', '#f59e0b', '')}
    ${h1('Confirme ou nos conte se houve problema')}
    ${p(`${escapeHtml(nome)}, a ${forte(a.lojaNome)} enviou ${forte(a.itemNome)} (pedido #${escapeHtml(String(a.pedidoNumero))}) há ${DIAS_AVISO_RECEBIMENTO} dias e ainda não recebemos a sua confirmação.`)}
    ${p('Se a carta chegou bem, confirme o recebimento. Se chegou com problema ou ainda não chegou, abra uma reclamação pelo pedido.')}
    ${a.fechaEm ? blocoLeilao('Confirmação automática em (horário de Brasília)', escapeHtml(a.fechaEm)) : ''}
    ${p(`Depois da confirmação automática, você ainda tem ${DIAS_RECLAMAR} dias para relatar um problema.`)}
    ${btn('Abrir o pedido', urlPedidoComprador(a.pedidoId, 'recebimento_aviso'))}
  `, `Seu pedido #${a.pedidoNumero} chegou?`)
  return { to: a.to, subject: subjUser(`Seu pedido #${a.pedidoNumero} chegou? Confirme ou nos conte`), html }
}

/** Quem pediu aviso em /leiloes: uma loja marcou um leilao. Um envio por pedido. */
export function renderLeilaoMarcadoEmail(a: { to: string; nome: string | null; lojaNome: string; quando: string; nLotes: number; link: string }): EmailRenderizado {
  const nome = primeiroNome(a.nome || '', 'Colecionador')
  const html = baseLayout(`
    ${badge('Bynx Leilões', '#f59e0b', '')}
    ${h1('O leilão que você pediu para acompanhar foi marcado')}
    ${p(`${escapeHtml(nome)}, a ${forte(a.lojaNome)} marcou um leilão com ${a.nLotes} ${a.nLotes === 1 ? 'carta' : 'cartas'}.`)}
    ${blocoLeilao('Quando (horário de Brasília)', escapeHtml(a.quando))}
    ${p('Para dar lance, você precisa ter 18 anos ou mais, com CPF e CEP no cadastro. Só paga quem vence.')}
    ${btn('Ver o leilão', `${APP_URL}${a.link}`)}
    ${p('Este aviso vale uma vez. Para receber o próximo, é só pedir de novo na página de leilões.')}
  `, `${a.lojaNome} marcou um leilão`)
  return { to: a.to, subject: subjUser(`${a.lojaNome} marcou um leilão`), html }
}

/** Quem pediu "Quero ser avisado": uma loja abriu um leilao com prazo. */
export function renderLeilaoAbertoEmail(a: { to: string; nome: string | null; lojaNome: string; cartaNome: string; quando: string; link: string }): EmailRenderizado {
  const nome = primeiroNome(a.nome || '', 'Colecionador')
  const html = baseLayout(`
    ${badge('Bynx Leilões', '#f59e0b', '')}
    ${h1('O leilão que você pediu para acompanhar abriu')}
    ${p(`${escapeHtml(nome)}, a ${forte(a.lojaNome)} colocou ${forte(a.cartaNome)} em leilão.`)}
    ${blocoLeilao('Termina em (horário de Brasília)', escapeHtml(a.quando))}
    ${p('Para dar lance, você precisa ter 18 anos ou mais, com CPF e CEP no cadastro. Só paga quem vence.')}
    ${btn('Ver o leilão', `${APP_URL}${a.link}`)}
    ${p('Este aviso vale uma vez. Para receber o próximo, é só pedir de novo na página de leilões.')}
  `, `${a.lojaNome} abriu um leilão`)
  return { to: a.to, subject: subjUser(`${a.lojaNome} abriu um leilão: ${a.cartaNome}`), html }
}

/** Comprador e loja: cancelamento por atraso no envio (DIAS_UTEIS_ENVIO dias uteis). */
export function renderCancelamentoAtrasoEmail(a: ReclamacaoEmailBase & {
  papel: 'comprador' | 'loja'
  valorCents: number
}): EmailRenderizado {
  const comprador = a.papel === 'comprador'
  const nome = primeiroNome(a.nome, comprador ? 'Colecionador' : 'Lojista')
  const html = baseLayout(`
    ${badge('Proteção Bynx', '#ef4444', '')}
    ${h1(comprador ? 'Pedido cancelado e estornado' : 'Pedido cancelado por atraso no envio')}
    ${comprador
      ? p(`${escapeHtml(nome)}, o pedido #${escapeHtml(String(a.pedidoNumero))} (${forte(a.itemNome)}) não foi enviado pela ${forte(a.lojaNome)} dentro de ${DIAS_UTEIS_ENVIO} dias úteis. Como você pediu, ele foi cancelado e o valor integral foi estornado.`)
      : p(`${escapeHtml(nome)}, o pedido #${escapeHtml(String(a.pedidoNumero))} (${forte(a.itemNome)}) não foi enviado dentro de ${DIAS_UTEIS_ENVIO} dias úteis depois do pagamento. O comprador pediu o cancelamento e o valor foi estornado integralmente. O repasse deste pedido foi revertido e não há envio a fazer.`)}
    ${blocoLeilao('Valor estornado', formatarBRL(a.valorCents), '#22c55e')}
    ${comprador ? p('O estorno volta para o mesmo meio de pagamento em alguns dias úteis, no prazo do banco emissor.') : ''}
    ${comprador
      ? btn('Ver o pedido', urlPedidoComprador(a.pedidoId, 'cancelamento_atraso'))
      : btnB2B('Ver pedidos', urlPedidosLoja(a.lojaId, 'cancelamento_atraso'))}
  `, `Pedido #${a.pedidoNumero} cancelado`)
  return {
    to: a.to,
    subject: subjUser(comprador ? `Pedido #${a.pedidoNumero} cancelado e estornado` : `Pedido #${a.pedidoNumero} cancelado por atraso no envio`),
    html,
  }
}

/**
 * Comprador e loja: direito de arrependimento (art. 49 do CDC) em pedido de
 * leilao. Uma funcao para todas as etapas, mesmo layout:
 *   antes_do_envio  desistiu com o pedido pago: cancelado e estornado na hora
 *   aberto          desistiu depois do envio: comprador recebe a confirmacao
 *                   com data e hora e o prazo para postar; loja e avisada
 *   postado         (loja) o comprador informou o rastreio da devolucao
 *   entregue        (loja) a devolucao chegou: prazo para contestar
 *   contestado      (comprador) a loja contestou; a Bynx decide
 *   estornado       devolucao aceita (pela loja ou sem contestacao no prazo)
 *   expirado        o comprador nao postou no prazo: sem estorno
 */
export type EtapaArrependimento = 'antes_do_envio' | 'aberto' | 'postado' | 'entregue' | 'contestado' | 'estornado' | 'expirado'

export function renderArrependimentoEmail(a: ReclamacaoEmailBase & {
  papel: 'comprador' | 'loja'
  etapa: EtapaArrependimento
  /** "10/10 às 14:32" (Brasilia): registro da desistencia. */
  registradoEm?: string
  /** Prazo da etapa ja formatado: postar, contestar ou decidir. */
  prazo?: string
  rastreio?: string | null
  /** Etiqueta reversa (#500): codigo de postagem, quando ja saiu. */
  codigo?: string | null
  valorCents?: number
}): EmailRenderizado {
  const comprador = a.papel === 'comprador'
  const nome = escapeHtml(primeiroNome(a.nome, comprador ? 'Colecionador' : 'Lojista'))
  const num = escapeHtml(String(a.pedidoNumero))
  const item = forte(a.itemNome)
  const loja = forte(a.lojaNome)
  const valor = a.valorCents ? blocoLeilao('Valor estornado', formatarBRL(a.valorCents), '#22c55e') : ''
  const prazoBanco = comprador ? p('O estorno volta para o mesmo meio de pagamento em alguns dias úteis, no prazo do banco emissor.') : ''
  const semReputacao = comprador ? '' : p('Desistência não é reclamação e não afeta a reputação da loja.')

  let titulo = ''
  let corpo = ''
  let assunto = ''
  switch (a.etapa) {
    case 'antes_do_envio':
      titulo = comprador ? 'Compra cancelada e estornada' : 'O comprador desistiu antes do envio'
      corpo = comprador
        ? p(`${nome}, você desistiu da compra do pedido #${num} (${item}) antes do envio. O pedido foi cancelado e o valor integral foi estornado.`) + valor + prazoBanco
        : p(`${nome}, o comprador desistiu do pedido #${num} (${item}) antes do envio, como garante o Código de Defesa do Consumidor. O pedido foi cancelado, o valor foi estornado e o repasse foi revertido. Não envie a carta.`) + semReputacao
      assunto = comprador ? `Pedido #${a.pedidoNumero} cancelado e estornado` : `Pedido #${a.pedidoNumero}: comprador desistiu antes do envio`
      break
    case 'aberto':
      titulo = comprador ? 'Recebemos a sua desistência' : 'O comprador vai devolver a carta'
      corpo = comprador
        ? p(`${nome}, registramos a sua desistência do pedido #${num} (${item})${a.registradoEm ? ` em ${escapeHtml(a.registradoEm)} (horário de Brasília)` : ''}.`)
          + (a.codigo
            ? p(`Leve a carta a uma agência dos Correios até ${forte(a.prazo || '')} e mostre o código de postagem ${forte(a.codigo)}. O frete de volta é pago pela Bynx: não precisa imprimir etiqueta. Envie como recebeu: sleeve, toploader e envelope com proteção.`)
            : p('Estamos gerando o código de postagem dos Correios, com o frete de volta pago pela Bynx. Você recebe um aviso assim que ele sair, e o prazo de 7 dias para postar começa nessa hora.'))
          + p('Quando a devolução chegar e a loja conferir, o estorno integral sai no seu cartão, em 5 a 10 dias úteis no prazo do banco. Se não postar no prazo, a desistência expira e a compra continua valendo.')
        : p(`${nome}, o comprador desistiu do pedido #${num} (${item}) dentro dos 7 dias garantidos pelo Código de Defesa do Consumidor. Ele tem 7 dias para postar a carta de volta depois que o código de postagem sair.`)
          + p('A etiqueta de volta é paga pela Bynx e o rastreio aparece sozinho no painel. Quando a devolução chegar, você confere a carta. Se ela voltou trocada ou danificada, conteste com a prova pelo painel. Sem contestação, o estorno sai sozinho; a etiqueta e a taxa do cartão saem da comissão que voltaria para a loja.')
          + semReputacao
      assunto = comprador ? `Desistência do pedido #${a.pedidoNumero} registrada` : `Pedido #${a.pedidoNumero}: o comprador vai devolver a carta`
      break
    case 'postado':
      titulo = 'A devolução foi postada'
      corpo = p(`${nome}, o comprador postou a devolução do pedido #${num} (${item}).${a.rastreio ? ` Rastreio: ${forte(a.rastreio)}.` : ''}`)
        + p('Quando a carta chegar, confira antes de qualquer coisa. Se voltou trocada ou danificada, conteste pelo painel com o vídeo da abertura do pacote.')
      assunto = `Pedido #${a.pedidoNumero}: devolução postada`
      break
    case 'entregue':
      titulo = 'A devolução chegou na loja'
      corpo = p(`${nome}, a devolução do pedido #${num} (${item}) foi entregue na loja. Você tem até ${forte(a.prazo || '')} para contestar, se a carta voltou trocada ou danificada.`)
        + p('Sem contestação até lá, o estorno integral sai sozinho para o comprador.')
      assunto = `Pedido #${a.pedidoNumero}: devolução entregue, prazo para conferir`
      break
    case 'contestado':
      titulo = 'A loja contestou a devolução'
      corpo = p(`${nome}, a ${loja} contestou a devolução do pedido #${num} (${item}). A Bynx analisa as provas dos dois lados e decide até ${forte(a.prazo || '')} (horário de Brasília).`)
      assunto = `Pedido #${a.pedidoNumero}: devolução em análise`
      break
    case 'estornado':
      titulo = comprador ? 'Devolução concluída e estornada' : 'Devolução concluída'
      corpo = comprador
        ? p(`${nome}, a devolução do pedido #${num} (${item}) foi concluída e o valor integral foi estornado.`) + valor + prazoBanco
        : p(`${nome}, a devolução do pedido #${num} (${item}) foi concluída. O valor foi estornado ao comprador e o repasse deste pedido foi revertido.`) + semReputacao
      assunto = comprador ? `Pedido #${a.pedidoNumero}: estorno da devolução` : `Pedido #${a.pedidoNumero}: devolução concluída`
      break
    case 'expirado':
      titulo = 'A desistência expirou'
      corpo = comprador
        ? p(`${nome}, a devolução do pedido #${num} (${item}) não foi postada até ${forte(a.prazo || '')}. A desistência expirou e a compra continua valendo.`)
        : p(`${nome}, o comprador não postou a devolução do pedido #${num} (${item}) no prazo. A desistência expirou e a venda continua valendo.`)
      assunto = `Pedido #${a.pedidoNumero}: desistência expirada`
      break
  }

  const html = baseLayout(`
    ${badge('Desistência da compra', '#f59e0b', '')}
    ${h1(titulo)}
    ${corpo}
    ${comprador
      ? btn('Ver o pedido', urlPedidoComprador(a.pedidoId, `arrependimento_${a.etapa}`))
      : btnB2B('Ver pedidos', urlPedidosLoja(a.lojaId, `arrependimento_${a.etapa}`))}
  `, `Pedido #${a.pedidoNumero}`)
  return { to: a.to, subject: subjUser(assunto), html }
}

// ── Cupom de oferta de evento ("Me lembra do código") ────────────────────────
//
// Quem esta no evento clica no anuncio e nao fecha na hora. A landing pede o
// e-mail e este envio entrega o codigo para usar ate o prazo. Transacional e
// unico: a pessoa pediu agora, nao e lista. Sem emoji (regra de campanha).

export async function sendCupomEventoEmail(args: { to: string; oferta: OfertaEventoId }) {
  const ofe = ofertaEvento(args.oferta)
  const pct = ofe.descontoPct
  const linhaPlano = (plano: PlanoOferta) => {
    const periodo = plano === 'anual' ? 'no 1º ano' : 'no 1º mês'
    return `<tr><td style="padding:6px 0;font-size:13px;color:rgba(255,255,255,0.75);${FONT}">${escapeHtml(NOME_PLANO[plano])}</td><td align="right" style="padding:6px 0;font-size:13px;${FONT}"><s style="color:rgba(255,255,255,0.35);">R$ ${brlOferta(PRECO_CHEIO[plano])}</s>&nbsp; <strong style="color:#f0f0f0;">R$ ${brlOferta(precoComDesconto(PRECO_CHEIO[plano], pct))}</strong> <span style="color:rgba(255,255,255,0.45);">${periodo}</span></td></tr>`
  }
  const landing = addUtm(`${APP_URL}${ofe.landing}`, `${ofe.id}-lembrete`, 'cta-button')
  const html = baseLayout(`
    ${badge(`Oferta ${escapeHtml(ofe.evento)} · ${escapeHtml(ofe.cidade)}`, '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:12px;"></div>
    ${h1(`Seu código: ${escapeHtml(ofe.codigo)}`)}
    ${p(`Você pediu para a gente lembrar. Este código dá <strong style="color:#f0f0f0;">${pct}% de desconto na primeira cobrança</strong> de qualquer plano, e vale até <strong style="color:#f0f0f0;">${escapeHtml(ofe.fechaTexto)}</strong>, horário de Brasília.`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 8px;">
      <tr><td align="center" bgcolor="#1a1c24" style="background-color:#1a1c24;border:1px dashed rgba(245,158,11,0.6);border-radius:12px;padding:18px 16px;">
        <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#f59e0b;${FONT}">Código do cupom</span>
        <span style="display:block;margin-top:6px;font-size:28px;font-weight:800;letter-spacing:0.12em;color:#f0f0f0;${FONT}">${escapeHtml(ofe.codigo)}</span>
      </td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 0;">
      ${ofe.planos.map(linhaPlano).join('')}
    </table>
    ${divider()}
    ${p('<strong style="color:#f0f0f0;">Como usar</strong>')}
    ${p('1. Abra a página da oferta pelo botão abaixo e crie sua conta.<br/>2. Escolha o plano. O desconto entra sozinho no pagamento.<br/>3. Se preferir assinar pela página de planos, digite o código no campo de cupom na hora de pagar.')}
    ${btn('Garantir meu desconto', landing)}
    ${p('Oferta para quem nunca assinou a Bynx, uma por conta. Depois da primeira cobrança o plano renova pelo valor cheio, e você cancela quando quiser. Você tem 7 dias para desistir e receber 100% de volta.', 'font-size:12px;color:rgba(255,255,255,0.4);margin-top:20px;')}
  `, `Código ${ofe.codigo}: ${pct}% em qualquer plano até ${ofe.fechaTexto}.`,
  '<br/>Você recebeu este e-mail porque pediu o código na página da oferta. É um envio único, sem lista.')

  return enviar({
    template: 'cupom-evento', from: FROM, to: args.to,
    subject: subjUser(`Seu código ${ofe.codigo}: ${pct}% em qualquer plano`),
    html, categoria: 'transacional', campanha: ofe.id,
  })
}

// ── Programa de Parceiros: pedido recebido e cupom pronto ────────────────────
//
// A apresentacao (PDF) entra DEPOIS que a pessoa pede a parceria: e material
// de referencia e para repassar, nao de convencimento (decisao de 23/10/2026).
// Sempre como LINK, nunca anexo. Transacional, sem emoji, assinado "Bynx".

function linhaParceria(rotulo: string, valor: string): string {
  return `<tr><td style="padding:10px 0;border-bottom:1px solid #202227;font-size:14px;color:rgba(255,255,255,0.62);${FONT}">${rotulo}</td><td align="right" style="padding:10px 0;border-bottom:1px solid #202227;font-size:14px;font-weight:700;color:#f0f0f0;white-space:nowrap;${FONT}">${valor}</td></tr>`
}

export async function sendPedidoParceriaEmail(args: { to: string; nome?: string | null; instagram: string; userId?: string | null }) {
  const primeiro = primeiroNome(args.nome, 'criador')
  const html = baseLayout(`
    ${badge('Programa de Parceiros', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1(`Oi, ${escapeHtml(primeiro)}. Seu pedido de parceria chegou.`)}
    ${p(`A Bynx confere o seu perfil (<strong style="color:#f0f0f0;">@${escapeHtml(args.instagram)}</strong>) e cria o seu cupom. Enquanto isso, veja como funciona:`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0;border-top:1px solid #202227;">
      ${linhaParceria('Seus seguidores', '20% de desconto')}
      ${linhaParceria('1ª cobrança', '100% para você, até R$ 100')}
      ${linhaParceria('Renovações mensais', '20% das 11 seguintes')}
    </table>
    ${btn('Ver a apresentação', APRESENTACAO_PARCERIA.url)}
    ${p(`PDF, ${APRESENTACAO_PARCERIA.tamanho}. Os valores da apresentação são exemplo de cálculo, não previsão de ganho.`, 'font-size:12px;color:rgba(255,255,255,0.4);margin-top:20px;text-align:center;')}
  `, 'A Bynx confere o seu perfil e cria o seu cupom. Veja como funciona a comissão.',
  '<br/>Você recebeu este e-mail porque pediu para ser parceiro da Bynx.')

  return enviar({
    template: 'parceria-pedido', from: FROM, to: args.to,
    subject: subjUser('Recebemos o seu pedido de parceria'),
    html, categoria: 'transacional', campanha: 'parceria', userId: args.userId ?? null,
  })
}

export async function sendParceriaAprovadaEmail(args: { to: string; nome?: string | null; cupom: string; descontoPct: number; userId?: string | null }) {
  const primeiro = primeiroNome(args.nome, 'parceiro')
  const central = addUtm(`${APP_URL}/parceiros`, 'parceria-aprovada', 'cta-button')
  const html = baseLayout(`
    ${badge('Programa de Parceiros', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1(`${escapeHtml(primeiro)}, você agora é parceiro da Bynx.`)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 8px;">
      <tr><td align="center" bgcolor="#1a1c24" style="background-color:#1a1c24;border:1px dashed rgba(245,158,11,0.6);border-radius:12px;padding:18px 16px;">
        <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#f59e0b;${FONT}">Seu cupom</span>
        <span style="display:block;margin-top:6px;font-size:28px;font-weight:800;letter-spacing:0.12em;color:#f0f0f0;${FONT}">${escapeHtml(args.cupom)}</span>
        <span style="display:block;margin-top:6px;font-size:13px;color:rgba(255,255,255,0.5);${FONT}">${args.descontoPct}% para os seus seguidores na primeira cobrança</span>
      </td></tr>
    </table>
    ${p('Na Central do Parceiro você acompanha as assinaturas pelo seu cupom e quanto tem a receber.')}
    ${btn('Abrir a Central do Parceiro', central)}
    <p style="margin:16px 0 0;text-align:center;font-size:13px;${FONT}"><a href="${APRESENTACAO_PARCERIA.url}" style="color:rgba(255,255,255,0.62);font-weight:700;text-decoration:underline;">Apresentação para repassar (PDF)</a></p>
  `, `Seu cupom ${args.cupom} está ativo. Acompanhe tudo na Central do Parceiro.`,
  '<br/>Você recebeu este e-mail porque agora é parceiro da Bynx.')

  return enviar({
    template: 'parceria-aprovada', from: FROM, to: args.to,
    subject: subjUser('Seu cupom da Bynx está pronto'),
    html, categoria: 'transacional', campanha: 'parceria', userId: args.userId ?? null,
  })
}

// ── Suspensao e reativacao de conta ──────────────────────────────────────────
// Transacional: os Termos prometem aviso e canal de contestacao. O motivo NAO vai no e-mail (fica interno).

export async function sendContaSuspensaEmail(args: { to: string; nome?: string | null; userId?: string | null }) {
  const primeiro = primeiroNome(args.nome, 'colecionador')
  const html = baseLayout(`
    ${badge('Sua conta', '#f59e0b', 'rgba(245,158,11,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Sua conta foi suspensa')}
    ${p(`Oi, ${escapeHtml(primeiro)}.`)}
    ${p('A sua conta na Bynx foi suspensa. Enquanto a suspensão valer, o acesso às áreas da conta e as compras ficam bloqueados.')}
    ${p('Se você acredita que houve um engano, ou tem um pedido em andamento, responda escrevendo para <strong style="color:#f0f0f0;">suporte@bynx.gg</strong> a partir deste e-mail.')}
    ${btn('Falar com o suporte', 'mailto:suporte@bynx.gg')}
  `, 'O acesso está bloqueado. Veja como contestar.')
  return enviar({ template: 'conta-suspensa', from: FROM, replyTo: 'suporte@bynx.gg', to: args.to, subject: subjUser('Sua conta foi suspensa'), html, userId: args.userId ?? null })
}

export async function sendContaReativadaEmail(args: { to: string; nome?: string | null; userId?: string | null }) {
  const primeiro = primeiroNome(args.nome, 'colecionador')
  const html = baseLayout(`
    ${badge('Sua conta', '#22c55e', 'rgba(34,197,94,0.15)')}
    <div style="height:16px;"></div>
    ${h1('Sua conta foi reativada')}
    ${p(`Oi, ${escapeHtml(primeiro)}.`)}
    ${p('A suspensão da sua conta na Bynx foi retirada. Você já pode entrar e usar tudo como antes.')}
    ${btn('Abrir a Bynx', addUtm(APP_URL, 'conta-reativada', 'cta-button'))}
  `, 'A suspensão foi retirada.')
  return enviar({ template: 'conta-reativada', from: FROM, replyTo: 'suporte@bynx.gg', to: args.to, subject: subjUser('Sua conta foi reativada'), html, userId: args.userId ?? null })
}
