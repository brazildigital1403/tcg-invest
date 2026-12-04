// E-mails do calendario da trend (03/12/2026, mockup e testes aprovados pelo Du). Cada aviso do
// sino sai tambem por e-mail, no molde do Club (o do Amigo Secreto). SOMENTE servidor.
// Sem emoji, sem contracao; cores em hex porque cliente de e-mail nao le var().

import { escapeHtml } from '../email'
import { diaExtenso, horaCurta } from './trend'

const F = "font-family:'DM Sans',Arial,Helvetica,sans-serif;"
const BASE = 'https://bynx.gg'
const CAL = `${BASE}/pokecreatorsclub/feed?trend=1&utm_source=email&utm_medium=transacional&utm_campaign=trend`
const ORG = `${BASE}/pokecreatorsclub/feed?organizar=1&utm_source=email&utm_medium=transacional&utm_campaign=trend`
const FEED = `${BASE}/pokecreatorsclub/feed?utm_source=email&utm_medium=transacional&utm_campaign=trend`

type Vizinho = { dia: string; hora: string; arroba: string | null; nome: string | null }
export type DadosEmailTrend = {
  id: string
  tipo: 'vez' | 'mudou' | 'chamado' | 'lembrete' | 'liberada' | 'ausente' | null
  email?: string
  arroba?: string | null
  trend?: string
  dia?: string
  hora?: string
  antes?: Vizinho | null
  depois?: Vizinho | null
  /** So no 'mudou': a vez que a pessoa tinha antes da mudanca. */
  era?: { dia: string; hora: string } | null
  quem?: string | null
  motivo?: string | null
  espera?: number | null
}

const p = (t: string) => `<p style="margin:0 0 16px;font-size:17px;line-height:26px;color:#c9cacc;">${t}</p>`
const fraco = (t: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:23px;color:#8b8c90;">${t}</p>`
const b = (t: string) => `<b style="color:#f0f0f0;">${t}</b>`
const am = (t: string) => `<span style="color:#f59e0b;">${t}</span>`
const vez = (k: string, h: string, d: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;"><tr><td bgcolor="#12141a" style="background-color:#12141a;border:1px solid #202227;border-radius:12px;padding:16px 18px;${F}"><div style="font-size:12px;line-height:18px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#6b6c6f;">${k}</div><div style="font-size:36px;line-height:42px;font-weight:800;color:#f0f0f0;">${h}</div><div style="font-size:16px;line-height:24px;font-weight:700;color:#f0f0f0;">${d}</div></td></tr></table>`
const btn = (l: string, h: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:8px 0 10px;"><a href="${h}" target="_blank" class="btn" style="display:inline-block;padding:0 40px;height:56px;line-height:56px;min-width:220px;text-align:center;border-radius:12px;background-color:#f59e0b;background-image:linear-gradient(135deg,#f59e0b,#ef4444);color:#0a0a0a;${F}font-size:17px;font-weight:800;text-decoration:none;">${l}</a></td></tr></table>`
const btn2 = (l: string, h: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:8px 0 10px;"><a href="${h}" target="_blank" class="btn" style="display:inline-block;padding:0 32px;height:48px;line-height:48px;text-align:center;border-radius:12px;border:1px solid #3a3c42;color:#f0f0f0;${F}font-size:16px;font-weight:700;text-decoration:none;">${l}</a></td></tr></table>`
const lnk = (l: string, h: string) => `<p style="margin:0 0 8px;text-align:center;font-size:15px;line-height:22px;"><a href="${h}" target="_blank" style="color:#8b8c90;text-decoration:underline;">${l}</a></p>`

function casca(titulo: string, pre: string, h1: string, corpo: string): string {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${titulo}</title><!--[if mso]><style>td,th,a,p,span,div{font-family:Arial,sans-serif!important}</style><![endif]--><style>@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700;800&display=swap');:root{color-scheme:dark;supported-color-schemes:dark}body{margin:0!important;padding:0!important;background-color:#080a0f!important;-webkit-text-size-adjust:100%}img{border:0;outline:none;text-decoration:none}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}@media only screen and (max-width:480px){.casca{padding:0!important}.cartao{border-radius:0!important;border-left:0!important;border-right:0!important}.px{padding-left:16px!important;padding-right:16px!important}.topo{padding:16px 16px 12px!important}.h1{font-size:28px!important;line-height:34px!important}.btn{display:block!important;padding-left:0!important;padding-right:0!important}}</style></head><body style="margin:0;padding:0;background-color:#080a0f;" bgcolor="#080a0f"><div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#080a0f;">${pre}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#080a0f" style="background-color:#080a0f;"><tr><td align="center" class="casca" style="padding:24px 12px;background-color:#080a0f;" bgcolor="#080a0f"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;"><tr><td class="topo" style="padding:0 4px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="left" valign="middle"><a href="${BASE}/pokecreatorsclub" target="_blank" style="text-decoration:none;"><img src="${BASE}/amigo-secreto/poke-creators-club.png" width="120" height="60" alt="Poké Creators Club" style="display:block;width:120px;height:60px;border:0;color:#f0f0f0;${F}font-size:16px;font-weight:800;"/></a></td><td align="right" valign="middle" style="${F}font-size:13px;line-height:20px;font-weight:700;letter-spacing:0.08em;color:#6b6c6f;text-transform:uppercase;">Trend</td></tr></table></td></tr><tr><td class="cartao" bgcolor="#0d0f14" style="background-color:#0d0f14;border:1px solid #202227;border-radius:18px;overflow:hidden;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" bgcolor="#f59e0b" style="height:4px;font-size:1px;line-height:4px;background-color:#f59e0b;background-image:linear-gradient(90deg,#f59e0b,#ef4444);">&nbsp;</td></tr></table><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="px" style="padding:36px 40px 28px;${F}"><h1 class="h1" style="margin:0 0 16px;font-size:34px;line-height:40px;font-weight:800;color:#f0f0f0;">${h1}</h1>${corpo}<p style="margin:14px 0 0;text-align:center;font-size:14px;line-height:21px;color:#8b8c90;">Se algo mudar, vale o que está na página da trend. Horários de Brasília.</p></td></tr></table></td></tr><tr><td align="center" style="padding:18px 16px 0;${F}font-size:12px;line-height:18px;color:#6b6c6f;">Você recebe este e-mail porque participa do Poké Creators Club.<br><a href="${BASE}/pokecreatorsclub" target="_blank" style="color:#6b6c6f;">bynx.gg/pokecreatorsclub</a></td></tr></table></td></tr></table></body></html>`
}

/** "@x, às 10h" no mesmo dia; "@x, domingo, 6 de dezembro, às 10h" em outro dia. */
function vizinho(v: Vizinho, dia: string): string {
  const quem = v.arroba ? `@${v.arroba}` : v.nome || ''
  const quando = v.dia === dia ? `às ${horaCurta(v.hora)}` : `${diaExtenso(v.dia)}, às ${horaCurta(v.hora)}`
  return `${b(escapeHtml(quem))}, ${quando}`
}

/** Devolve nulo quando falta dado: a rota descarta em vez de mandar e-mail pela metade. */
export function renderEmailTrend(d: DadosEmailTrend): { subject: string; html: string } | null {
  if (!d.tipo || !d.trend || !d.dia || !d.hora) return null
  const T = escapeHtml(d.trend)
  const eu = d.arroba ? `@${escapeHtml(d.arroba)}, ` : ''
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  const dia = diaExtenso(d.dia)
  const hora = horaCurta(d.hora)
  const quando = `${dia}, às ${hora}`
  const viz = [d.antes ? `Antes de você: ${vizinho(d.antes, d.dia)}.` : '', d.depois ? `Depois de você: ${vizinho(d.depois, d.dia)}.` : ''].filter(Boolean).join('<br>')
  const sair = btn('Ver o calendário', CAL) + lnk('Não vou conseguir postar', CAL)

  if (d.tipo === 'vez') {
    const s = `Sua vez na trend: ${quando}`
    return { subject: s, html: casca(escapeHtml(s), `${T}: você posta ${quando}.`, `Você está na trend ${am(T)}.`,
      p(`${cap(`${eu}o calendário saiu.`)} Este é o seu horário de postar:`) + vez('Sua vez', hora, dia) + (viz ? fraco(viz) : '')
      + p('O horário é compromisso. Poste nessa hora e envie o link pela página da trend.') + sair) }
  }
  if (d.tipo === 'mudou') {
    const s = `Sua vez na trend mudou: ${quando}`
    return { subject: s, html: casca(escapeHtml(s), `${T}: agora você posta ${quando}.`, `Sua vez na trend ${am('mudou')}.`,
      p(`${cap(`${eu}a organização ajustou o calendário da trend ${T}.`)}`) + vez('Sua vez agora', hora, dia)
      + (d.era?.dia && d.era.hora ? fraco(`Antes: ${diaExtenso(d.era.dia)}, às ${horaCurta(d.era.hora)}.`) : '') + (viz ? fraco(viz) : '')
      + p('Se o novo horário não der, avise pela página.') + sair) }
  }
  if (d.tipo === 'chamado') {
    const s = 'Abriu uma vez na trend e ela é sua'
    return { subject: s, html: casca(s, `${T}: você posta ${quando}.`, `Abriu uma vez e ${am('ela é sua')}.`,
      p(`${cap(`${eu}você estava na lista de espera da trend ${T} e a organização chamou você.`)}`) + vez('Sua vez', hora, dia)
      + p('O horário é compromisso. Se não der, avise pela página para a vez ir para outra pessoa.') + sair) }
  }
  if (d.tipo === 'lembrete') {
    const s = `Hoje é a sua vez na trend, às ${hora}`
    return { subject: s, html: casca(escapeHtml(s), `${T}: você posta hoje, às ${hora}.`, `Hoje é a ${am('sua vez')}.`,
      p(`${cap(`${eu}hoje você posta na trend ${T}.`)}`) + vez('Hoje', hora, dia)
      + p('Depois de postar, envie o link pela página. É ele que aparece no calendário e na casa do Club.')
      + btn('Enviar meu post', CAL) + lnk('Não vou conseguir postar', CAL)) }
  }
  if (d.tipo === 'liberada') {
    const s = 'Sua vez na trend foi liberada'
    return { subject: s, html: casca(s, `${T}: a organização liberou a sua vez.`, 'Sua vez foi liberada.',
      p(`${cap(`${eu}você avisou que não conseguiria postar na trend ${T}.`)} A organização liberou a sua vez de ${b(quando)}.`)
      + p('Você não precisa fazer mais nada. Na próxima trend, é só tocar em "Quero participar".') + btn2('Abrir o Feed do Club', FEED)) }
  }
  const quem = `@${escapeHtml(d.quem || '?')}`
  const n = d.espera ?? 0
  const espera = n === 0 ? 'Não há ninguém na lista de espera.' : n === 1 ? 'Há 1 pessoa na lista de espera.' : `Há ${n} pessoas na lista de espera.`
  const s = `@${d.quem || '?'} avisou que não consegue postar na trend`
  return { subject: s, html: casca(escapeHtml(s), `${T}: a vez de ${quando} precisa de uma decisão.`, `${am(quem)} não consegue postar.`,
    p(`Trend ${T}. A vez é ${b(quando)}.`) + (d.motivo ? fraco(`Motivo: ${b(escapeHtml(d.motivo))}.`) : '')
    + p(`${espera} No Organizar você ${n ? 'chama alguém, ' : ''}deixa a vez vaga ou mantém a pessoa.`) + btn('Resolver no Organizar', ORG)) }
}
