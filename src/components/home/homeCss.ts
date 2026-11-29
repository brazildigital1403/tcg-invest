/**
 * CSS da Home interna (/dashboard-financeiro). Portado do mockup aprovado em 29/11/2026
 * (direcao A, Cockpit). Prefixo hm-. So tokens var(--bx-*) e var(--ac-*): nenhum hex de
 * acento, nenhuma fonte nova (a DM Sans vem do shell). Motion 0.15s ease, hover translateY(-2px).
 *
 * LAYOUT: no celular tudo e uma coluna e a ordem de leitura vem de `order` (.o1 a .o13);
 * os dois contêineres (.hm-main e .hm-rail) e o .hm-duo viram `display: contents` para os
 * blocos participarem da mesma coluna. A partir de 1024 px viram grade 1fr + 340 px, cada
 * coluna na ordem do DOM. Dentro do AppLayout nao ha padding proprio: o .tcg-content ja da
 * 16 px no celular e 24 px no desktop.
 */
export const HOME_CSS = `
.hm { max-width: 1100px; margin: 0 auto; font-family: 'DM Sans', system-ui, sans-serif; color: var(--bx-text); }
.hm a { color: inherit; text-decoration: none; }
.hm h1, .hm h2, .hm h3 { margin: 0; text-wrap: balance; }
.hm p { margin: 0; }
.hm button { font-family: inherit; }
.hm a:focus-visible, .hm button:focus-visible, .hm summary:focus-visible { outline: 2px solid var(--ac-1); outline-offset: 2px; }
.hm .hm-ic { flex: none; }

.hm-grid { display: flex; flex-direction: column; gap: 12px; }
.hm-main, .hm-rail, .hm-duo { display: contents; }
.hm-full { order: 0; }
.hm .o1 { order: 1; } .hm .o2 { order: 2; } .hm .o3 { order: 3; } .hm .o4 { order: 4; } .hm .o5 { order: 5; }
.hm .o6 { order: 6; } .hm .o7 { order: 7; } .hm .o8 { order: 8; } .hm .o9 { order: 9; } .hm .o10 { order: 10; }
.hm .o11 { order: 11; } .hm .o12 { order: 12; } .hm .o13 { order: 13; }
.hm-only-d { display: none !important; }
/* Contêiner dos blocos lazy: precisa de caixa para o IntersectionObserver enxergar. Vazio, nao ocupa espaco (folga negativa = gap). */
.hm-lz:empty { min-height: 1px; margin-bottom: -13px; }

.hm-gr h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.15; }
.hm-gr p { font-size: 14px; color: var(--bx-text-2); margin-top: 4px; }
.hm-gr-p { display: none; }

.hm-t { position: relative; background: var(--bx-surface); border: 1px solid var(--bx-border); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 12px; min-width: 0; transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease; }
.hm-t.hero { background: var(--bx-hero-wash), var(--bx-surface); border-color: rgba(var(--ac-1-rgb), 0.28); border-radius: 18px; }
a.hm-t:hover { transform: translateY(-2px); background: var(--bx-surface-2); border-color: var(--bx-border-2); box-shadow: 0 14px 28px -18px rgba(0,0,0,0.75); }
a.hm-t:active { transform: translateY(0); background: var(--bx-surface-3); }
.hm-th { display: flex; align-items: center; gap: 10px; min-width: 0; min-height: 24px; }
.hm-th svg { color: var(--bx-text-3); }
.hm-th h3 { font-size: 14px; font-weight: 700; letter-spacing: -0.005em; min-width: 0; }
.hm-th .go { margin-left: auto; color: var(--bx-text-3); display: flex; }
.hm-more { margin-left: auto; min-height: 44px; margin-block: -12px; margin-right: -6px; padding: 0 6px; display: inline-flex; align-items: center; gap: 2px; font-size: 12px; font-weight: 600; color: var(--bx-text-3); border-radius: 10px; transition: color 0.15s ease; }
.hm-more:hover { color: var(--bx-text); }
.hm-pl { min-width: 22px; height: 22px; padding: 0 7px; border-radius: 999px; background: rgba(var(--ac-1-rgb), 0.14); color: var(--ac-1); font-size: 12px; font-weight: 800; display: grid; place-items: center; }
.hm-sub { font-size: 12px; color: var(--bx-text-2); line-height: 1.4; }
.hm-mut { font-size: 12px; color: var(--bx-text-2); }

.hm-b { min-height: 44px; border-radius: 12px; padding: 0 16px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-size: 14px; font-weight: 700; border: 1px solid var(--bx-border-2); background: var(--bx-surface-2); color: var(--bx-text); cursor: pointer; transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease; white-space: nowrap; }
.hm-b:hover { transform: translateY(-2px); background: var(--bx-surface-3); }
.hm-b:active { transform: translateY(0); background: var(--bx-surface); }
.hm-b.p { background: var(--ac-grad); color: var(--bx-brand-ink); border-color: transparent; font-weight: 800; }
.hm-b.p:hover { background: var(--ac-grad); box-shadow: 0 12px 24px -12px rgba(var(--ac-1-rgb), 0.65); }
.hm-b.p:active { filter: brightness(0.93); box-shadow: none; }
.hm-b.lg { min-height: 48px; font-size: 15px; }
.hm-b.blk { width: 100%; }
.hm-b.sm { font-size: 13px; padding: 0 14px; }
.hm-b.g { background: none; border-color: transparent; color: var(--bx-text-2); }
.hm-b.g:hover { background: var(--bx-surface-2); color: var(--bx-text); }

.hm-lab { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--bx-text-2); }
.hm-rowt { display: flex; align-items: center; justify-content: space-between; min-height: 20px; }
.hm-lnk { white-space: nowrap; background: none; border: 0; color: var(--bx-text-2); font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px; min-height: 44px; margin-block: -12px; margin-right: -8px; padding: 0 8px; border-radius: 10px; cursor: pointer; transition: color 0.15s ease, background 0.15s ease; }
.hm-lnk:hover { color: var(--bx-text); background: var(--bx-surface-2); }
.hm-lnk svg { transition: transform 0.15s ease; }
.hm-lnk[aria-expanded="true"] svg { transform: rotate(180deg); }
.hm-num { font-size: 36px; font-weight: 800; letter-spacing: -0.035em; line-height: 1.05; font-variant-numeric: tabular-nums; }
.hm-num .cur { font-size: 18px; font-weight: 700; letter-spacing: 0; color: var(--bx-text-2); margin-right: 2px; }
.hm-srow { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.hm-chg { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; background: rgba(34,197,94,0.12); color: var(--bx-green); }
.hm-chg.neg { background: rgba(239,68,68,0.12); color: var(--bx-red); }
.hm-src { font-size: 11px; color: var(--bx-text-2); line-height: 1.4; }
.hm-fx { display: none; }
.hm-spk { margin-top: 2px; }
.hm-spk svg { display: block; width: 100%; height: 60px; }
.hm-spk path.ln { fill: none; stroke: var(--ac-1); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.hm-spk path.ar { fill: rgba(var(--ac-1-rgb), 0.12); stroke: none; }

.hm-lim { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border-radius: 16px; border: 1px solid var(--bx-border); background: var(--bx-surface); }
.hm-lim-t { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; color: var(--bx-text-2); }
.hm-lim-t b { color: var(--bx-text); font-weight: 700; }
.hm-lim p { font-size: 12px; color: var(--bx-text-2); }
.hm-lim a.pl { color: var(--ac-1); font-weight: 700; }
.hm-bar { height: 6px; border-radius: 999px; background: var(--bx-surface-3); overflow: hidden; }
.hm-bar i { display: block; height: 100%; border-radius: 999px; background: var(--ac-grad); }
.hm-lim .hm-bar { height: 4px; }
.hm-lim .hm-bar i { background: var(--ac-1); }

.hm-ring { position: relative; width: 56px; height: 56px; flex: none; }
.hm-ring svg { width: 56px; height: 56px; transform: rotate(-90deg); }
.hm-ring circle { fill: none; stroke-width: 6; }
.hm-ring .bgc { stroke: var(--bx-surface-3); }
.hm-ring .fg { stroke: var(--ac-1); stroke-linecap: round; }
.hm-ring b { position: absolute; inset: 0; display: grid; place-items: center; font-size: 12px; font-weight: 800; font-variant-numeric: tabular-nums; }

.hm-chip { width: 36px; height: 36px; border-radius: 10px; flex: none; display: grid; place-items: center; background: var(--bx-surface-3); border: 1px solid var(--bx-border); color: var(--bx-text-2); }
.hm-rows { display: flex; flex-direction: column; margin-block: -4px; }
.hm-rw { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px; margin: 0 -8px; border-radius: 12px; transition: background 0.15s ease; cursor: pointer; width: auto; background: none; border: 0; text-align: left; color: inherit; }
.hm-rw + .hm-rw { position: relative; }
.hm-rw + .hm-rw::before { content: ""; position: absolute; top: 0; left: 8px; right: 8px; height: 1px; background: var(--bx-border); }
.hm-rw:hover { background: var(--bx-surface-2); }
.hm-rw:active { background: var(--bx-surface-3); }
.hm-rt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.hm-rt b { font-size: 14px; font-weight: 600; line-height: 1.3; }
.hm-rt small { font-size: 12px; color: var(--bx-text-2); }
.hm-rw .go { color: var(--bx-text-3); }
.hm-ok { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 14px; border-radius: 12px; border: 1px dashed var(--bx-border-2); font-size: 13px; color: var(--bx-text-2); }
.hm-ok svg { color: var(--bx-green); }
.hm-ok b { color: var(--bx-text); font-weight: 600; }
.hm-ps-x { margin-left: auto; width: 44px; height: 44px; margin-block: -12px; margin-right: -10px; display: grid; place-items: center; background: none; border: 0; color: var(--bx-text-3); cursor: pointer; border-radius: 10px; transition: color 0.15s ease, background 0.15s ease; }
.hm-ps-x:hover { color: var(--bx-text); background: var(--bx-surface-2); }
.hm-kick { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ac-1); }

.hm-qa { display: grid; grid-template-columns: 1.4fr 1fr; gap: 8px; }
.hm-qa3 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.hm-qa3 .hm-b.p { grid-column: 1 / -1; }

.hm-set { display: flex; align-items: center; gap: 12px; }
.hm-slogo { width: 48px; height: 48px; flex: none; border-radius: 12px; border: 1px solid var(--bx-border-2); background: var(--bx-surface-3); display: grid; place-items: center; font-size: 12px; font-weight: 800; letter-spacing: 0.02em; color: var(--bx-text-2); overflow: hidden; }
.hm-slogo img { width: 100%; height: 100%; object-fit: contain; padding: 4px; }
.hm-si { flex: 1; min-width: 0; }
.hm-si b { display: block; font-size: 14px; font-weight: 700; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hm-si .hm-sub { margin-bottom: 6px; display: block; }

.hm-tools { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.hm-tool { min-height: 60px; display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-radius: 12px; border: 1px solid var(--bx-border); background: var(--bx-surface-2); font-size: 13px; font-weight: 600; line-height: 1.25; cursor: pointer; transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease; }
.hm-tool svg { color: var(--ac-1); }
.hm-tool:hover { transform: translateY(-2px); background: var(--bx-surface-3); border-color: var(--bx-border-2); }

.hm-shelf { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.hm-car { display: flex; gap: 10px; overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-inline: 16px; margin: 0 -16px; padding: 2px 16px 6px; scrollbar-width: none; }
.hm-car::-webkit-scrollbar { display: none; }
.hm-ci { flex: 0 0 148px; scroll-snap-align: start; min-width: 0; display: block; }
.hm-ci > a { display: block; height: 100%; }
.hm-ci > a > div { height: 100%; }
.hm-lz > .hm-t { height: 100%; }
.hm-ci .dl { font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--bx-green); margin-top: 5px; display: block; }
.hm-ci .dl.dn { color: var(--bx-red); }
.hm-endc { flex: 0 0 96px; border: 1px dashed var(--bx-border-2); border-radius: 18px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--bx-text-2); text-align: center; transition: background 0.15s ease; }
.hm-endc:hover { background: var(--bx-surface-2); }

.hm-line { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 13px; color: var(--bx-text-2); }
.hm-line svg { color: var(--bx-text-3); }
.hm-line b { color: var(--bx-text); font-weight: 600; }
.hm-line + .hm-line { border-top: 1px solid var(--bx-border); }
.hm-svc { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px; margin: 0 -8px; border-radius: 12px; cursor: pointer; transition: background 0.15s ease; }
.hm-svc:hover { background: var(--bx-surface-2); }
.hm-svc + .hm-svc { border-top: 1px solid var(--bx-border); border-radius: 0 0 12px 12px; }
.hm-svc b { font-size: 14px; font-weight: 700; display: block; }
.hm-svc .hm-sub { display: block; }
.hm-pth { width: 56px; aspect-ratio: 3 / 4; flex: none; border-radius: 10px; border: 1px solid var(--bx-border-2); background: linear-gradient(160deg, var(--bx-surface-3), var(--bx-surface)); display: grid; place-items: center; color: var(--bx-text-faint); overflow: hidden; }
.hm-pth img { width: 100%; height: 100%; object-fit: cover; }
.hm-ptitle { font-size: 15px; font-weight: 700; line-height: 1.3; letter-spacing: -0.01em; }
.hm-links { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.hm-links a { min-height: 44px; display: flex; align-items: center; justify-content: center; border-radius: 12px; border: 1px solid var(--bx-border); background: var(--bx-surface); font-size: 13px; font-weight: 600; color: var(--bx-text-2); transition: background 0.15s ease, color 0.15s ease; }
.hm-links a:hover { background: var(--bx-surface-2); color: var(--bx-text); }

.hm-hist > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 10px; min-height: 24px; }
.hm-hist > summary::-webkit-details-marker { display: none; }
.hm-hist > summary h3 { font-size: 14px; font-weight: 700; }
.hm-hist > summary svg:first-child { color: var(--bx-text-3); }
.hm-hist > summary .chev { margin-left: auto; color: var(--bx-text-3); display: flex; transition: transform 0.15s ease; }
.hm-hist[open] > summary .chev { transform: rotate(180deg); }
.hm-hbody { margin-top: 12px; display: flex; flex-direction: column; gap: 12px; }
.hm-seg { display: inline-flex; border: 1px solid var(--bx-border-2); border-radius: 12px; overflow: hidden; align-self: flex-start; }
.hm-seg button { min-height: 44px; padding: 0 14px; background: none; border: 0; color: var(--bx-text-2); font-size: 13px; font-weight: 700; cursor: pointer; transition: background 0.15s ease, color 0.15s ease; }
.hm-seg button[aria-pressed="true"] { background: rgba(var(--ac-1-rgb), 0.14); color: var(--ac-1); }
.hm-skel { border-radius: 12px; background: linear-gradient(90deg, var(--bx-surface-2), var(--bx-surface-3), var(--bx-surface-2)); background-size: 200% 100%; animation: hm-sh 1.4s ease infinite; }
@keyframes hm-sh { from { background-position: 100% 0; } to { background-position: -100% 0; } }

@media (min-width: 1024px) {
  .hm-grid { display: grid; grid-template-columns: minmax(0, 1fr) 340px; column-gap: 16px; row-gap: 16px; align-items: start; }
  .hm-full { grid-column: 1 / -1; }
  .hm-main, .hm-rail { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .hm-duo { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: stretch; }
  .hm .o1, .hm .o2, .hm .o3, .hm .o4, .hm .o5, .hm .o6, .hm .o7, .hm .o8, .hm .o9, .hm .o10, .hm .o11, .hm .o12, .hm .o13 { order: 0; }
  .hm-lz:empty { margin-bottom: -17px; }
  .hm-only-m { display: none !important; }
  .hm-only-d { display: inline-flex !important; }
  .hm-gr { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
  .hm-gr-p { display: block; }
  .hm-gr-actions { display: flex; gap: 8px; flex: none; }
  .hm-gr-actions .hm-b { min-width: 150px; }
  .hm-t.hero.hm-faixa { flex-direction: row; align-items: center; gap: 0; padding: 20px 24px; }
  .hm-t.hero .hm-fx { display: flex; flex-direction: column; gap: 4px; padding-left: 24px; margin-left: 24px; border-left: 1px solid var(--bx-border); min-width: 150px; }
  .hm-fx .v { font-size: 22px; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .hm-fx .v.pos { color: var(--bx-green); } .hm-fx .v.neg { color: var(--bx-red); }
  .hm-faixa-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
  .hm-num { font-size: 44px; }
  .hm-car { margin: 0 -16px; }
  .hm-ci { flex-basis: 160px; }
}
@media (prefers-reduced-motion: reduce) {
  .hm *, .hm *::before, .hm *::after { transition: none !important; animation: none !important; }
}
`
