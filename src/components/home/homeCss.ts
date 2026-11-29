/**
 * CSS da Home interna (/dashboard-financeiro). Camada VIVA aprovada pelo Du em 29/11/2026 (mockup "Inicio Viva"),
 * sobre o cockpit da direcao A. Tudo prefixado com hm- (classes e modificadores).
 *
 * VIDA = a estrutura de painel da casa do Poke Creators Club (isolation + overflow hidden + lavagens radiais
 * + hairline) em tokens da Bynx: so ac-1 e ac-2, nenhuma cor de evento. Ritmo: tres paineis de cor (faixa de
 * patrimonio, meta, Club), o resto quieto ou com lavagem leve. Pokebola translucida so em tres lugares.
 * Motion 0.15s/0.2s ease; o brilho holografico segue o ponteiro (sem animacao temporizada); tudo respeita
 * prefers-reduced-motion.
 *
 * LAYOUT: no celular tudo e uma coluna e a ordem de leitura vem de `order` (.hm-o1 a .hm-o13); os contêineres
 * (.hm-main, .hm-rail, .hm-duo) viram `display: contents` para os blocos entrarem na mesma coluna. A partir de
 * 1024 px viram grade 1fr + 340 px. Dentro do AppLayout nao ha padding proprio (16 px no celular, 24 no desktop).
 * O sangramento de borda a borda da faixa "Em movimento" e so ate 768 px (breakpoint do AppLayout).
 */
export const HOME_CSS = `
.hm { position: relative; isolation: isolate; container-type: inline-size; max-width: 1100px; margin: 0 auto; font-family: 'DM Sans', system-ui, sans-serif; color: var(--bx-text); }
.hm::before { content: ""; position: absolute; z-index: -1; left: -16px; right: -16px; top: -16px; height: 360px; pointer-events: none;
  background: radial-gradient(90% 100% at 10% 0%, rgba(var(--ac-1-rgb), 0.15), transparent 70%), radial-gradient(70% 80% at 100% 16%, rgba(var(--ac-2-rgb), 0.10), transparent 72%); }
.hm a { color: inherit; text-decoration: none; }
.hm h1, .hm h2, .hm h3 { margin: 0; text-wrap: balance; }
.hm p { margin: 0; }
.hm button { font-family: inherit; }
.hm a:focus-visible, .hm button:focus-visible, .hm summary:focus-visible { outline: 2px solid var(--ac-1); outline-offset: 2px; }

/* ---------- grade e ordem ---------- */
.hm-grid { display: flex; flex-direction: column; gap: 12px; }
.hm-main, .hm-rail, .hm-duo { display: contents; }
.hm-full { order: 0; }
.hm-o1 { order: 1; } .hm-o2 { order: 2; } .hm-o3 { order: 3; } .hm-o4 { order: 4; } .hm-o5 { order: 5; }
.hm-o6 { order: 6; } .hm-o7 { order: 7; } .hm-o8 { order: 8; } .hm-o9 { order: 9; } .hm-o10 { order: 10; }
.hm-o11 { order: 11; } .hm-o12 { order: 12; } .hm-o13 { order: 13; }
.hm-only-d { display: none !important; }
/* Contêiner dos blocos lazy: precisa de caixa para o IntersectionObserver enxergar. Vazio, nao ocupa espaco (folga negativa = gap). */
.hm-lz:empty { min-height: 1px; margin-bottom: -13px; }
.hm-ic { flex: none; }

/* ---------- saudacao ---------- */
.hm-gr h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.15; }
.hm-gr h1 em { font-style: normal; background: var(--ac-grad); -webkit-background-clip: text; background-clip: text; color: transparent; }
.hm-gr p { margin-top: 2px; font-size: 13px; color: var(--bx-text-2); }
.hm-gr p b { color: var(--bx-text); font-weight: 700; }
.hm-gr-d { display: none; }

/* ---------- cartao base (blocos quietos) ---------- */
.hm-t { position: relative; background: var(--bx-surface); border: 1px solid var(--bx-border); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 12px; min-width: 0; transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.2s ease; }
a.hm-t:hover { transform: translateY(-2px); background: var(--bx-surface-2); border-color: var(--bx-border-2); box-shadow: 0 14px 28px -18px rgba(0,0,0,0.75); }
a.hm-t:active { transform: translateY(0); background: var(--bx-surface-3); }
.hm-th { display: flex; align-items: center; gap: 10px; min-width: 0; min-height: 24px; }
.hm-th svg { color: var(--bx-text-3); }
.hm-th h3 { font-size: 14px; font-weight: 700; letter-spacing: -0.005em; min-width: 0; }
.hm-th .hm-go { margin-left: auto; color: var(--bx-text-3); display: flex; }
.hm-more { margin-left: auto; min-height: 44px; margin-block: -12px; margin-right: -6px; padding: 0 6px; display: inline-flex; align-items: center; gap: 2px; font-size: 12px; font-weight: 600; color: var(--bx-text-3); border-radius: 10px; transition: color 0.15s ease; }
.hm-more:hover { color: var(--bx-text); }
.hm-sub { font-size: 12px; color: var(--bx-text-2); line-height: 1.4; }
.hm-mut { font-size: 12px; color: var(--bx-text-2); }
.hm-src { font-size: 11px; color: var(--bx-text-2); line-height: 1.4; }

/* ---------- painel (estrutura do Club) ---------- */
.hm-pal { position: relative; isolation: isolate; overflow: hidden; border-radius: 18px; padding: 16px; display: flex; flex-direction: column; gap: 12px; min-width: 0;
  border: 1px solid rgba(255, 255, 255, 0.08); background: var(--bx-bg-elev); transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.2s ease; }
a.hm-pal:hover { transform: translateY(-2px); box-shadow: 0 16px 32px -20px rgba(var(--ac-1-rgb), 0.5); }
.hm-bola { position: absolute; z-index: -1; pointer-events: none; width: 300px; height: 300px; color: var(--ac-1); opacity: 0.16; display: block; }
.hm-bola svg { width: 100%; height: 100%; display: block; }
.hm-kk { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ac-1); }
.hm-kk svg { width: 14px; height: 14px; }
.hm-kk-m { color: var(--bx-text-2); }
.hm-cnt { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--ac-grad); color: var(--bx-brand-ink); font-size: 11px; font-weight: 800; display: inline-grid; place-items: center; letter-spacing: 0; }
.hm-sh { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; }
.hm-sh h2 { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.2; margin-top: 4px; }
.hm-lnk2 { display: inline-flex; align-items: center; gap: 2px; min-height: 44px; margin-block: -12px; padding: 0 4px 0 8px; font-size: 12px; font-weight: 700; color: var(--bx-text-2); border-radius: 10px; white-space: nowrap; transition: color 0.15s ease; }
.hm-lnk2:hover { color: var(--bx-text); }
.hm-pillp { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: 0.02em; border: 1px solid rgba(var(--ac-1-rgb), 0.55); background: rgba(var(--ac-1-rgb), 0.12); color: var(--ac-1); white-space: nowrap; }
.hm-pillp-n { border-color: var(--bx-border-2); background: var(--bx-surface-2); color: var(--bx-text-2); }
.hm-pillp-f { border-color: transparent; background: var(--ac-grad); color: var(--bx-brand-ink); }

.hm-sec { display: flex; flex-direction: column; gap: 12px; min-width: 0; }

/* ---------- botoes ---------- */
.hm-b { min-height: 44px; border-radius: 12px; padding: 0 16px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-size: 14px; font-weight: 700; border: 1px solid var(--bx-border-2); background: var(--bx-surface-2); color: var(--bx-text); cursor: pointer; transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.2s ease; white-space: nowrap; }
.hm-b:hover { transform: translateY(-2px); background: var(--bx-surface-3); }
.hm-b:active { transform: translateY(0); background: var(--bx-surface); }
.hm-b-p { background: var(--ac-grad); color: var(--bx-brand-ink); border-color: transparent; font-weight: 800; box-shadow: 0 10px 24px -10px rgba(var(--ac-1-rgb), 0.55); }
.hm-b-p:hover { background: var(--ac-grad); box-shadow: 0 12px 24px -12px rgba(var(--ac-1-rgb), 0.65); }
.hm-b-p:active { filter: brightness(0.93); box-shadow: none; }
.hm-b-lg { min-height: 48px; font-size: 15px; }
.hm-b-sm { font-size: 13px; padding: 0 14px; }
.hm-b-soft { background: rgba(var(--ac-1-rgb), 0.12); border-color: rgba(var(--ac-1-rgb), 0.45); color: var(--ac-1); }
.hm-b-soft:hover { background: rgba(var(--ac-1-rgb), 0.2); }
.hm-b-soft2 { background: rgba(var(--ac-2-rgb), 0.12); border-color: rgba(var(--ac-2-rgb), 0.5); color: var(--bx-text); }
.hm-b-soft2:hover { background: rgba(var(--ac-2-rgb), 0.22); }
.hm-b-ac { color: var(--ac-1); }

/* ---------- leque de cartas (receita do LequeCartas) ---------- */
.hm-lq { position: relative; flex: none; }
.hm-lc { position: absolute; border-radius: 5%; background: var(--bx-surface-3); transform: rotate(var(--r)); transform-origin: 50% 100%; z-index: var(--z, 1);
  box-shadow: 0 10px 22px -6px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.14); transition: transform 0.2s ease; }
.hm-lq:hover .hm-lc { transform: rotate(var(--r)) translateY(-2px); }
.hm-lc-img { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; }
.hm-lc-img img { object-fit: cover; }
.hm-lc-falta { filter: grayscale(1) brightness(0.85); opacity: 0.42; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.28); outline: 1px dashed rgba(255, 255, 255, 0.5); outline-offset: -1px; }
.hm-ck { position: absolute; left: 50%; margin-left: -9px; top: -6px; width: 18px; height: 18px; border-radius: 999px; background: var(--bx-green); color: var(--bx-brand-ink); display: grid; place-items: center; box-shadow: 0 0 0 2px var(--bx-bg-elev); z-index: 3; }
.hm-ck svg { width: 11px; height: 11px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.hm-lc-verso { background: repeating-linear-gradient(45deg, rgba(var(--ac-1-rgb), 0.16) 0 6px, rgba(var(--ac-2-rgb), 0.10) 6px 12px), var(--bx-bg-elev); display: grid; place-items: center; }
.hm-lc-verso::before { content: ""; position: absolute; inset: 5%; border-radius: 4%; border: 1px dashed rgba(255, 255, 255, 0.3); }
.hm-lc-verso img { width: 78%; height: auto; display: block; position: relative; }
.hm-lc-verso svg { width: 56%; height: auto; color: var(--ac-1); opacity: 0.9; }
.hm-lc-vazio { display: grid; place-items: center; color: var(--bx-text-faint); background: linear-gradient(160deg, var(--bx-surface-3), var(--bx-surface)); }
.hm-lc-vazio svg { width: 46%; height: auto; }

/* ---------- brilho holografico: segue o ponteiro, sem animacao temporizada ---------- */
.hm-holo { position: relative; }
.hm-lc.hm-holo { position: absolute; }
.hm-holo::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; mix-blend-mode: screen; z-index: 2; transition: opacity 0.2s ease;
  background: linear-gradient(115deg, transparent calc(var(--mx, 50%) - 24%), rgba(var(--ac-1-rgb), 0.45) calc(var(--mx, 50%) - 9%), rgba(255, 255, 255, 0.5) var(--mx, 50%), rgba(var(--ac-2-rgb), 0.45) calc(var(--mx, 50%) + 9%), transparent calc(var(--mx, 50%) + 24%)); }
.hm-holo:hover::after { opacity: 1; }

/* ---------- faixa de patrimonio (painel 1 de 3) ---------- */
.hm-hero2 { padding: 16px 16px 0; gap: 0; border-color: rgba(var(--ac-1-rgb), 0.34);
  background: radial-gradient(75% 95% at 100% 0%, rgba(var(--ac-1-rgb), 0.27), transparent 66%), radial-gradient(70% 80% at 0% 100%, rgba(var(--ac-2-rgb), 0.20), transparent 70%), var(--bx-bg-elev);
  box-shadow: 0 18px 40px -26px rgba(var(--ac-1-rgb), 0.55); }
.hm-hero2 .hm-bola { right: -86px; top: -64px; }
.hm-hrow { display: flex; align-items: center; justify-content: space-between; min-height: 20px; position: relative; z-index: 3; }
.hm-hlab { display: flex; align-items: baseline; gap: 8px; }
.hm-lab { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--bx-text-2); }
.hm-lnk { white-space: nowrap; background: none; border: 0; color: var(--bx-text-2); font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px; min-height: 44px; margin-block: -12px; margin-right: -8px; padding: 0 8px; border-radius: 10px; cursor: pointer; transition: color 0.15s ease, background 0.15s ease; }
.hm-lnk:hover { color: var(--bx-text); background: var(--bx-surface-2); }
.hm-lnk svg { transition: transform 0.15s ease; }
.hm-lnk[aria-expanded="true"] svg { transform: rotate(180deg); }
.hm-hmain { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: start; margin-top: 4px; }
.hm-hl { display: flex; flex-direction: column; gap: 8px; padding-top: 6px; min-width: 0; position: relative; z-index: 3; }
.hm-num { font-size: 36px; font-weight: 800; letter-spacing: -0.035em; line-height: 1.05; font-variant-numeric: tabular-nums; }
.hm-num .hm-cur { font-size: 18px; font-weight: 700; letter-spacing: 0; color: var(--bx-text-2); margin-right: 2px; }
.hm-hero2 .hm-num { font-size: clamp(24px, 8.6cqw, 32px); text-shadow: 0 0 32px rgba(var(--ac-1-rgb), 0.38); white-space: nowrap; position: relative; z-index: 3; }
.hm-hero2 .hm-num-n6 { font-size: clamp(22px, 7.6cqw, 28px); }
.hm-hero2 .hm-num-n7 { font-size: clamp(20px, 6.9cqw, 24px); }
.hm-hero2 .hm-num .hm-cur { font-size: 0.5em; }
.hm-hero2 .hm-src { max-width: min(200px, 100%); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.hm-srow { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.hm-chg { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; background: rgba(34,197,94,0.12); color: var(--bx-green); }
.hm-chg-neg { background: rgba(239,68,68,0.12); color: var(--bx-red); }
.hm-hero2 .hm-lq { margin: 16px 0 -20px 0; }
.hm-spk2 { position: relative; height: 38px; margin: 0 -16px 0; }
.hm-spk2 svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; overflow: visible; }
.hm-spk2 .hm-ln { fill: none; stroke: var(--ac-1); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
.hm-spk2 .hm-ar { fill: rgba(var(--ac-1-rgb), 0.12); stroke: none; }
.hm-hx { margin: 10px 0 0; padding: 12px 0 0; border-top: 1px solid rgba(255, 255, 255, 0.1); display: flex; flex-direction: column; gap: 8px; position: relative; z-index: 3; }
.hm-seg { display: inline-flex; align-self: flex-start; max-width: 100%; border: 1px solid var(--bx-border-2); border-radius: 12px; overflow: hidden; }
.hm-seg button { min-height: 44px; padding: 0 14px; border: 0; background: none; color: var(--bx-text-2); font-size: 13px; font-weight: 700; cursor: pointer; transition: background 0.15s ease, color 0.15s ease; }
.hm-seg button + button { border-left: 1px solid var(--bx-border); }
.hm-seg button:hover { background: var(--bx-surface-2); }
.hm-seg button[aria-pressed="true"] { background: rgba(var(--ac-1-rgb), 0.14); color: var(--ac-1); }
.hm-hsum { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--bx-text-2); }
.hm-hsum b { font-size: 13px; color: var(--bx-text); }
.hm-chart { position: relative; height: 120px; }
.hm-chart svg { width: 100%; height: 100%; display: block; overflow: visible; }
.hm-chart .hm-ln { fill: none; stroke: var(--ac-1); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
.hm-chart .hm-ar { fill: rgba(var(--ac-1-rgb), 0.12); stroke: none; }
.hm-chart .hm-gl { stroke: var(--bx-border); stroke-width: 1; vector-effect: non-scaling-stroke; }
.hm-axis { display: flex; justify-content: space-between; font-size: 11px; color: var(--bx-text-2); font-variant-numeric: tabular-nums; }
.hm-fx { display: none; }

/* ---------- fila: "Precisa de voce" no cartao de missao do Club ---------- */
.hm-mis { position: relative; border-radius: 18px; padding: 14px 16px 6px; border: 1px solid rgba(var(--ac-1-rgb), 0.35); display: flex; flex-direction: column; gap: 4px;
  background: radial-gradient(90% 130% at 0% 0%, rgba(var(--ac-1-rgb), 0.11), transparent 70%), var(--bx-bg-elev); box-shadow: 0 14px 30px -22px rgba(0, 0, 0, 0.8); animation: hm-virar 0.2s ease; transform-origin: 0 50%; }
/* a borda em gradiente cheio fica para quando ha item com prazo; sem prazo, 1 px do acento */
.hm-mis-prazo { border-color: transparent;
  background: radial-gradient(90% 130% at 0% 0%, rgba(var(--ac-1-rgb), 0.13), transparent 70%) padding-box, linear-gradient(var(--bx-bg-elev), var(--bx-bg-elev)) padding-box, linear-gradient(135deg, rgba(var(--ac-1-rgb), 0.75), rgba(var(--ac-2-rgb), 0.75)) border-box; }
.hm-mis .hm-cnt { background: rgba(var(--ac-1-rgb), 0.16); color: var(--ac-1); }
@keyframes hm-virar { from { transform: perspective(600px) rotateY(90deg); } to { transform: none; } }
.hm-mhd { display: flex; align-items: center; gap: 8px; min-height: 24px; }
.hm-mi { display: flex; align-items: center; gap: 14px; padding: 4px 0 8px; }
.hm-art { position: relative; width: 40px; height: 56px; flex: none; border-radius: 6px; background: var(--bx-surface-3); transform: rotate(-5deg); box-shadow: 0 8px 16px -6px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.16); margin-left: 4px; overflow: hidden; }
.hm-art img { object-fit: cover; }
.hm-tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.hm-tx b { font-size: 15px; font-weight: 700; line-height: 1.3; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.hm-tx small { font-size: 12px; color: var(--bx-text-2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.hm-rows { display: flex; flex-direction: column; margin-block: -4px; }
.hm-mis .hm-rows { margin-block: 0 4px; }
.hm-chip { width: 36px; height: 36px; border-radius: 10px; flex: none; display: grid; place-items: center; background: var(--bx-surface-3); border: 1px solid var(--bx-border); color: var(--bx-text-2); }
.hm-chip-ac { background: rgba(var(--ac-1-rgb), 0.14); border-color: rgba(var(--ac-1-rgb), 0.32); color: var(--ac-1); }
.hm-rw { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px; margin: 0 -8px; border-radius: 12px; transition: background 0.15s ease; cursor: pointer; width: auto; background: none; border: 0; text-align: left; color: inherit; }
.hm-rw + .hm-rw { position: relative; }
.hm-rw + .hm-rw::before { content: ""; position: absolute; top: 0; left: 8px; right: 8px; height: 1px; background: var(--bx-border); }
.hm-rw:hover { background: var(--bx-surface-2); }
.hm-rw:active { background: var(--bx-surface-3); }
.hm-rt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.hm-rt b { font-size: 14px; font-weight: 600; line-height: 1.3; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.hm-rt small { font-size: 12px; color: var(--bx-text-2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.hm-okp { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 14px; border-radius: 16px; border: 1px dashed var(--bx-border-2); background: rgba(34, 197, 94, 0.04); font-size: 13px; color: var(--bx-text-2); }
.hm-okp b { color: var(--bx-text); font-weight: 600; }
.hm-bk { position: relative; width: 36px; height: 36px; flex: none; color: var(--bx-text-3); }
.hm-bk > svg { width: 36px; height: 36px; }
.hm-ok2 { position: absolute; right: -4px; bottom: -3px; width: 16px; height: 16px; border-radius: 999px; background: var(--bx-green); color: var(--bx-brand-ink); display: grid; place-items: center; box-shadow: 0 0 0 2px var(--bx-bg); }
.hm-ok2 svg { width: 10px; height: 10px; }
.hm-lim { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border-radius: 16px; border: 1px solid var(--bx-border); background: var(--bx-surface); }
.hm-lim-t { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; color: var(--bx-text-2); }
.hm-lim-t b { color: var(--bx-text); font-weight: 700; }
.hm-lim p { font-size: 12px; color: var(--bx-text-2); }
.hm-lim a { color: var(--ac-1); font-weight: 700; }
.hm-bar { height: 4px; border-radius: 999px; background: var(--bx-surface-3); overflow: hidden; }
.hm-bar i { display: block; height: 100%; border-radius: 999px; background: var(--ac-grad); }

/* ---------- acoes ---------- */
.hm-qa { display: grid; grid-template-columns: 1.4fr 1fr; gap: 8px; }

/* ---------- continuar ticando (lavagem do acento 1) ---------- */
.hm-a1 { border-color: rgba(var(--ac-1-rgb), 0.26); background: radial-gradient(85% 100% at 0% 0%, rgba(var(--ac-1-rgb), 0.22), transparent 68%), radial-gradient(60% 70% at 100% 100%, rgba(var(--ac-2-rgb), 0.08), transparent 70%), var(--bx-bg-elev); }
.hm-tkm { display: flex; align-items: center; gap: 14px; }
.hm-tklogo { width: 116px; height: 76px; flex: none; object-fit: contain; filter: drop-shadow(0 8px 16px rgba(0, 0, 0, 0.55)); display: block; }
.hm-tkcode { width: 116px; height: 76px; flex: none; display: grid; place-items: center; font-size: 28px; font-weight: 800; letter-spacing: 0.02em; background: var(--ac-grad); -webkit-background-clip: text; background-clip: text; color: transparent; }
.hm-tki { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.hm-pct { font-size: 28px; font-weight: 800; letter-spacing: -0.035em; line-height: 1; font-variant-numeric: tabular-nums; }
.hm-pct small { font-size: 15px; font-weight: 700; color: var(--bx-text-2); letter-spacing: 0; }
.hm-nm { font-size: 14px; font-weight: 700; line-height: 1.25; }
.hm-sg10 { display: flex; gap: 3px; }
.hm-sg10 i { flex: 1; height: 8px; border-radius: 999px; background: var(--bx-surface-3); }
.hm-sg10 i.hm-on { background: var(--ac-grad); }
.hm-sg10 i.hm-half { background: linear-gradient(90deg, var(--ac-1) 50%, var(--bx-surface-3) 50%); }
.hm-tkf { display: flex; align-items: center; gap: 8px; margin-top: auto; }
.hm-tkf .hm-b { flex: none; }
.hm-minis { display: flex; gap: 8px; margin-left: auto; }
.hm-mini { display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 8px; border-radius: 12px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--bx-border); transition: transform 0.15s ease, background 0.15s ease; }
.hm-mini:hover { transform: translateY(-2px); background: rgba(255, 255, 255, 0.07); }
.hm-mini img { width: 38px; height: 26px; object-fit: contain; display: block; }
.hm-mini b { font-size: 12px; font-weight: 800; font-variant-numeric: tabular-nums; }
.hm-sigla { width: 38px; height: 26px; display: grid; place-items: center; border-radius: 6px; background: rgba(var(--ac-1-rgb), 0.16); border: 1px solid rgba(var(--ac-1-rgb), 0.5); color: var(--ac-1); font-size: 12px; font-weight: 800; letter-spacing: 0.02em; }

/* ---------- meta mais proxima (painel 2 de 3, lavagem do acento 2) ---------- */
.hm-a2 { border-color: rgba(var(--ac-2-rgb), 0.32); background: radial-gradient(85% 100% at 100% 0%, rgba(var(--ac-2-rgb), 0.24), transparent 68%), radial-gradient(60% 70% at 0% 100%, rgba(var(--ac-1-rgb), 0.12), transparent 70%), var(--bx-bg-elev); }
.hm-mtop { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.hm-a2 .hm-kk { color: var(--ac-2); }
.hm-mlq { display: flex; justify-content: center; padding-top: 4px; }
.hm-mrow { display: flex; align-items: center; gap: 12px; justify-content: space-between; }
.hm-ring2 { position: relative; width: 60px; height: 60px; flex: none; }
.hm-ring2 svg { width: 60px; height: 60px; transform: rotate(-90deg); }
.hm-ring2 circle { fill: none; stroke-width: 6; }
.hm-ring2 .hm-bgc { stroke: rgba(255, 255, 255, 0.1); }
.hm-ring2 .hm-fg { stroke-linecap: round; }
.hm-ring2 b { position: absolute; inset: 0; display: grid; place-items: center; font-size: 13px; font-weight: 800; font-variant-numeric: tabular-nums; }
.hm-mt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.hm-mt b { font-size: 18px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.2; }
.hm-mt span { font-size: 12px; color: var(--bx-text-2); }
.hm-mt span em { font-style: normal; color: var(--bx-text); font-weight: 700; }

/* ---------- em movimento (faixa de sangria no celular, lavagem leve) ---------- */
.hm-mov { position: relative; isolation: isolate; overflow: hidden; margin: 4px 0 0; padding: 20px 20px 16px; display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--bx-border); border-radius: 18px;
  background: radial-gradient(70% 80% at 92% 0%, rgba(var(--ac-1-rgb), 0.13), transparent 70%), radial-gradient(60% 70% at 0% 100%, rgba(var(--ac-2-rgb), 0.09), transparent 70%); }
.hm-mov .hm-bola { right: -100px; top: -40px; opacity: 0.11; width: 340px; height: 340px; }
.hm-mcar { display: flex; gap: 12px; overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-inline: 16px; margin: 0 -20px; padding: 8px 20px 12px; scrollbar-width: none; align-items: center; }
.hm-mcar::-webkit-scrollbar { display: none; }
.hm-mci { flex: 0 0 128px; scroll-snap-align: start; position: relative; min-width: 0; border-radius: 18px; transition: transform 0.15s ease; }
.hm-mci-top { flex-basis: 160px; }
.hm-mci > a { display: block; border-radius: 18px; }
.hm-mci-top > a { box-shadow: 0 18px 34px -18px rgba(var(--ac-1-rgb), 0.6); outline: 1px solid rgba(var(--ac-1-rgb), 0.5); outline-offset: -1px; }
.hm-mci:hover { transform: translateY(-2px); }
.hm-tab { position: absolute; top: 12px; right: 0; z-index: 3; height: 22px; padding: 0 10px; display: inline-flex; align-items: center; font-size: 10.5px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; transform: skewX(-8deg); background: var(--ac-grad); color: var(--bx-brand-ink); box-shadow: 0 4px 10px rgba(0, 0, 0, 0.45); }
.hm-dl { display: inline-flex; align-items: center; align-self: flex-start; height: 20px; padding: 0 8px; border-radius: 999px; background: rgba(34, 197, 94, 0.12); margin-top: 6px; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--bx-green); }
.hm-dl-dn { background: rgba(239, 68, 68, 0.12); color: var(--bx-red); }
.hm-segp { display: flex; gap: 4px; }
.hm-segp i { flex: 1; height: 4px; border-radius: 999px; background: var(--bx-surface-3); transition: background 0.15s ease; }
.hm-segp i.hm-on { background: var(--ac-grad); }
.hm-sk { border-radius: 12px; background: linear-gradient(90deg, var(--bx-surface-2), var(--bx-surface-3), var(--bx-surface-2)); background-size: 200% 100%; animation: hm-sh 1.4s ease infinite; }
@keyframes hm-sh { from { background-position: 100% 0; } to { background-position: -100% 0; } }

/* ---------- ferramentas (cartoes coloridos com adesivo) ---------- */
.hm-tls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.hm-tl { position: relative; isolation: isolate; overflow: hidden; min-height: 128px; padding: 12px; border-radius: 16px; display: flex; flex-direction: column; justify-content: space-between; gap: 6px; border: 1px solid rgba(var(--ac-1-rgb), 0.24); background: var(--w1), var(--w2), var(--bx-bg-elev); transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.2s ease; cursor: pointer; }
.hm-tl:hover { transform: translateY(-2px); border-color: rgba(var(--ac-1-rgb), 0.5); box-shadow: 0 16px 28px -18px rgba(var(--ac-1-rgb), 0.6); }
.hm-t1 { --w1: radial-gradient(90% 90% at 0% 0%, rgba(var(--ac-1-rgb), 0.26), transparent 70%); --w2: radial-gradient(60% 60% at 100% 100%, rgba(var(--ac-2-rgb), 0.08), transparent 70%); }
.hm-t2 { --w1: radial-gradient(90% 90% at 100% 0%, rgba(var(--ac-2-rgb), 0.26), transparent 70%); --w2: radial-gradient(60% 60% at 0% 100%, rgba(var(--ac-1-rgb), 0.10), transparent 70%); border-color: rgba(var(--ac-2-rgb), 0.26); }
.hm-t3 { --w1: radial-gradient(90% 90% at 0% 100%, rgba(var(--ac-1-rgb), 0.22), transparent 70%); --w2: radial-gradient(70% 70% at 100% 0%, rgba(var(--ac-2-rgb), 0.16), transparent 70%); }
.hm-t4 { --w1: radial-gradient(90% 90% at 100% 100%, rgba(var(--ac-2-rgb), 0.22), transparent 70%); --w2: radial-gradient(60% 60% at 0% 0%, rgba(var(--ac-1-rgb), 0.14), transparent 70%); border-color: rgba(var(--ac-2-rgb), 0.26); }
.hm-stk { width: 64px; height: 64px; object-fit: contain; object-position: left center; filter: drop-shadow(0 8px 12px rgba(0, 0, 0, 0.5)); display: block; transition: transform 0.2s ease; }
.hm-tl:hover .hm-stk { transform: translateY(-2px); }
.hm-tl b { font-size: 14px; font-weight: 700; line-height: 1.25; letter-spacing: -0.005em; display: block; }
.hm-tl small { display: block; font-size: 12px; color: var(--bx-text-2); line-height: 1.35; margin-top: 1px; }
.hm-tl .hm-go { position: absolute; right: 10px; top: 12px; color: var(--bx-text-3); display: flex; }

/* ---------- Poke Creators Club (painel 3 de 3, a casa do Club em tokens da Bynx) ---------- */
.hm-clubp { padding: 16px; border-color: rgba(var(--ac-2-rgb), 0.34); gap: 12px;
  background: radial-gradient(70% 55% at 100% 0%, rgba(var(--ac-2-rgb), 0.26), transparent 70%), radial-gradient(70% 60% at 0% 100%, rgba(var(--ac-1-rgb), 0.16), transparent 70%), var(--bx-bg);
  box-shadow: 0 18px 40px -26px rgba(var(--ac-2-rgb), 0.6); }
.hm-clubp .hm-bola { color: var(--ac-2); right: -90px; bottom: -110px; width: 300px; height: 300px; opacity: 0.16; }
.hm-clubp::before { content: ""; position: absolute; z-index: -1; top: 0; left: 0; width: 84px; height: 84px; opacity: 0.4; clip-path: polygon(0 0, 100% 0, 0 100%);
  background: repeating-linear-gradient(-40deg, var(--ac-2) 0 9px, transparent 9px 16px, rgba(255, 255, 255, 0.85) 16px 19px, transparent 19px 30px); pointer-events: none; }
.hm-chead { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: start; }
.hm-cllogo { width: 150px; height: 75px; margin-left: 6px; margin-top: 4px; filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.5)); object-fit: contain; display: block; }
.hm-ctxt { display: flex; flex-direction: column; gap: 4px; }
.hm-ctxt h3 { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.2; }
.hm-ctxt p { font-size: 13px; color: var(--bx-text-2); }
.hm-ev { display: flex; align-items: center; gap: 12px; padding: 8px 12px 8px 8px; border-radius: 12px; border: 1px solid rgba(var(--ac-2-rgb), 0.45); background: rgba(var(--ac-2-rgb), 0.10); min-height: 60px; transition: transform 0.15s ease, background 0.15s ease; }
.hm-ev:hover { transform: translateY(-2px); background: rgba(var(--ac-2-rgb), 0.16); }
.hm-esc { width: 44px; height: 44px; flex: none; object-fit: contain; filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.5)); }
.hm-et { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.hm-et b { font-size: 14px; font-weight: 700; line-height: 1.25; }
.hm-et span { font-size: 12px; color: var(--bx-text-2); }
.hm-selos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.hm-selo { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 2px 8px; border-radius: 12px; transition: transform 0.15s ease, background 0.15s ease; min-height: 44px; }
.hm-selo:hover { transform: translateY(-2px); background: rgba(255, 255, 255, 0.05); }
.hm-selo img { width: 84px; height: 84px; object-fit: contain; display: block; filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.45)); }
.hm-selo span { font-size: 11px; color: var(--bx-text-2); font-weight: 600; text-align: center; line-height: 1.3; }
.hm-selo span b { color: var(--bx-text); }
.hm-nb { position: absolute; top: 4px; right: 12px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--bx-red); color: var(--bx-text); font-size: 10px; font-weight: 800; display: grid; place-items: center; box-shadow: 0 0 0 2px var(--bx-bg); font-style: normal; }

/* ---------- servicos de bancada (quieto, com a prova real do produto) ---------- */
.hm-q { background: var(--bx-surface); border-color: var(--bx-border); }
.hm-svr { display: flex; align-items: center; gap: 14px; min-height: 76px; padding: 8px; margin: 0 -8px; border-radius: 12px; cursor: pointer; transition: background 0.15s ease; }
.hm-svr:hover { background: var(--bx-surface-2); }
.hm-svr + .hm-svr { position: relative; }
.hm-svr + .hm-svr::before { content: ""; position: absolute; top: 0; left: 8px; right: 8px; height: 1px; background: var(--bx-border); }
.hm-pg { width: 46px; aspect-ratio: 220 / 311; flex: none; border-radius: 6px; object-fit: cover; background: var(--bx-text); box-shadow: 0 8px 16px -6px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.18); transform: rotate(-4deg); margin-left: 4px; transition: transform 0.2s ease; display: block; }
.hm-svr:nth-of-type(even) .hm-pg { transform: rotate(4deg); }
.hm-svr:hover .hm-pg { transform: rotate(0) translateY(-2px); }
.hm-svr .hm-tx b { font-size: 14px; font-weight: 700; display: block; }
.hm-svr .hm-sub { display: block; }

/* ---------- blog (capa inteira em cima, titulo embaixo) ---------- */
.hm-blog { position: relative; display: flex; flex-direction: column; border-radius: 18px; overflow: hidden; border: 1px solid var(--bx-border); background: var(--bx-surface); isolation: isolate; box-shadow: var(--bx-shadow); transition: transform 0.15s ease, border-color 0.15s ease; }
a.hm-blog:hover { transform: translateY(-2px); border-color: var(--bx-border-2); }
.hm-bi { position: relative; aspect-ratio: 1200 / 630; overflow: hidden; background: var(--bx-bg-elev); }
.hm-bi img { object-fit: cover; }
.hm-bi-vazia { background: radial-gradient(80% 90% at 80% 0%, rgba(var(--ac-1-rgb), 0.32), transparent 70%), radial-gradient(70% 80% at 0% 100%, rgba(var(--ac-2-rgb), 0.24), transparent 70%), var(--bx-bg-elev); }
.hm-bi-vazia .hm-bola { z-index: 1; right: -40px; top: -40px; width: 200px; height: 200px; }
.hm-bb { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 4px; }
.hm-bb h3 { font-size: 17px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.25; text-wrap: balance; }
.hm-bb p { font-size: 12px; color: var(--bx-text-2); }
.hm-bmeta { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 4px; }
.hm-chipg { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: 0.03em; background: var(--bx-surface-2); border: 1px solid var(--bx-border-2); color: var(--bx-text); }

/* ---------- historico (descanso: quieto) ---------- */
.hm-hist2 { border-radius: 16px; border: 1px solid var(--bx-border); background: var(--bx-surface); padding: 0; gap: 0; }
.hm-hist2 > summary { list-style: none; display: flex; align-items: center; gap: 10px; min-height: 60px; padding: 0 16px; cursor: pointer; border-radius: 16px; }
.hm-hist2 > summary::-webkit-details-marker { display: none; }
.hm-hist2 > summary h3 { font-size: 14px; font-weight: 700; white-space: nowrap; }
.hm-hist2 > summary > svg { color: var(--bx-text-3); }
.hm-mini-s { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.hm-spkm { width: 40px; height: 28px; position: relative; }
.hm-spkm svg { width: 100%; height: 100%; overflow: visible; display: block; }
.hm-spkm .hm-ln { fill: none; stroke: var(--ac-1); stroke-width: 1.8; vector-effect: non-scaling-stroke; stroke-linecap: round; stroke-linejoin: round; }
.hm-chev { color: var(--bx-text-3); display: flex; transition: transform 0.15s ease; }
.hm-hist2[open] > summary .hm-chev { transform: rotate(180deg); }
.hm-hbody { padding: 0 16px 16px; display: flex; flex-direction: column; gap: 12px; }

/* ---------- usuario novo: boas-vindas com leque ---------- */
.hm-welc { padding: 18px 16px 16px; gap: 12px; border-color: rgba(var(--ac-1-rgb), 0.36);
  background: radial-gradient(80% 70% at 50% 0%, rgba(var(--ac-1-rgb), 0.30), transparent 68%), radial-gradient(70% 60% at 100% 100%, rgba(var(--ac-2-rgb), 0.22), transparent 70%), var(--bx-bg-elev); box-shadow: 0 18px 40px -26px rgba(var(--ac-1-rgb), 0.55); }
.hm-welc .hm-bola { left: 50%; top: -60px; margin-left: -190px; width: 380px; height: 380px; opacity: 0.12; }
.hm-lqc { display: flex; justify-content: center; margin: 4px 0 2px; }
.hm-welc h2 { font-size: 22px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.2; text-align: center; }
.hm-welc .hm-sub { text-align: center; font-size: 13px; }
.hm-nx-t { position: absolute; top: 6px; right: 6px; z-index: 4; }
.hm-ps-x { width: 44px; height: 44px; display: grid; place-items: center; background: none; border: 0; color: var(--bx-text-2); cursor: pointer; border-radius: 12px; transition: color 0.15s ease, background 0.15s ease; }
.hm-ps-x:hover { color: var(--bx-text); background: var(--bx-surface-2); }
.hm-tw2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.hm-tw2 .hm-b { min-height: 56px; justify-content: flex-start; padding: 0 12px; gap: 10px; }
.hm-tw2 .hm-b img { width: 40px; height: 40px; object-fit: contain; flex: none; filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.5)); }
.hm-blk { width: 100%; }

/* ---------- rodape de conta ---------- */
.hm-links { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.hm-links a { min-height: 44px; display: flex; align-items: center; justify-content: center; border-radius: 12px; border: 1px solid var(--bx-border); background: var(--bx-surface); font-size: 13px; font-weight: 600; color: var(--bx-text-2); transition: background 0.15s ease, color 0.15s ease; }
.hm-links a:hover { background: var(--bx-surface-2); color: var(--bx-text); }

/* ---------- ate o breakpoint do AppLayout: faixa em sangria no celular ---------- */
@media (max-width: 768px) {
  .hm-mov { margin: 4px -16px 0; padding: 18px 0 14px; border-width: 1px 0; border-radius: 0; }
  .hm-mov > .hm-sh, .hm-mov > .hm-src, .hm-mov > .hm-segp { margin-inline: 16px; }
  .hm-mov .hm-bola { right: -80px; top: -30px; width: 250px; height: 250px; opacity: 0.09; }
  .hm-mcar { margin: 0; padding: 8px 16px 12px; }
}

/* ---------- desktop ---------- */
@media (min-width: 1024px) {
  .hm-grid { display: grid; grid-template-columns: minmax(0, 1fr) 340px; column-gap: 16px; row-gap: 16px; align-items: start; }
  .hm-full { grid-column: 1 / -1; }
  .hm-main, .hm-rail { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .hm-duo { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: stretch; }
  .hm-o1, .hm-o2, .hm-o3, .hm-o4, .hm-o5, .hm-o6, .hm-o7, .hm-o8, .hm-o9, .hm-o10, .hm-o11, .hm-o12, .hm-o13 { order: 0; }
  .hm-lz:empty { margin-bottom: -17px; }
  .hm-lz > .hm-pal { height: 100%; }
  .hm-only-m { display: none !important; }
  .hm-only-d { display: inline-flex !important; }
  .hm-gr { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
  .hm-gr h1 { font-size: 32px; }
  .hm-gr-d { display: block; }
  .hm-gr-actions { display: flex; gap: 8px; flex: none; }
  .hm-gr-actions .hm-b { min-width: 150px; }
  .hm-hero2 { padding: 22px 28px 0; }
  .hm-hero2 .hm-hmain { grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr) auto; gap: 36px; align-items: center; margin-top: 8px; }
  .hm-hero2 .hm-num { font-size: 52px; }
  .hm-hero2 .hm-num .hm-cur { font-size: 24px; }
  .hm-hero2 .hm-src { max-width: none; }
  .hm-hero2 .hm-bola { right: 40px; top: -80px; width: 380px; height: 380px; }
  .hm-hero2 .hm-lq { margin: 4px 0 0 0; }
  .hm-hero2 .hm-spk2 { height: 64px; margin: 8px -28px 0; }
  .hm-fx { display: flex; flex-direction: column; gap: 4px; border-left: 1px solid rgba(255, 255, 255, 0.1); padding-left: 32px; }
  .hm-fx .hm-v { font-size: 28px; font-weight: 800; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; line-height: 1.1; color: var(--bx-text); }
  .hm-fx .hm-pos { color: var(--bx-green); }
  .hm-fx .hm-neg { color: var(--bx-red); }
  .hm-tkm { gap: 10px; }
  .hm-tklogo, .hm-tkcode { width: 128px; height: 86px; }
  .hm-pal { padding: 18px; }
  .hm-pal.hm-hero2 { padding: 22px 28px 0; }
  .hm-tl { min-height: 150px; padding: 14px; }
  .hm-stk { width: 76px; height: 76px; }
  .hm-tls { gap: 12px; }
  .hm-clubp .hm-ev { display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 4px 12px; }
  .hm-clubp .hm-ev .hm-esc { width: 64px; height: 64px; grid-row: 1 / span 2; }
  .hm-clubp .hm-ev .hm-pillp { grid-column: 2; justify-self: start; }
  .hm-clubp .hm-ev .hm-et b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .hm-mov { padding: 20px 20px 16px; }
  .hm-mci { flex-basis: 160px; }
  .hm-mci-top { flex-basis: 184px; }
}
/* contêiner estreito (largura do conteudo): numero e legenda da faixa encolhem sem quebrar */
@container (max-width: 331px) { .hm-hero2 { --fs: 0.92; } }
@container (max-width: 301px) { .hm-hero2 { --fs: 0.8; } }
@container (max-width: 331px) { .hm-hero2 .hm-src { font-size: 10.5px; } .hm-mis { padding-inline: 14px; } .hm-mi { gap: 10px; } .hm-tx b { font-size: 14px; } }
@container (max-width: 301px) { .hm-hero2 .hm-chg { white-space: nowrap; font-size: 11px; padding: 0 8px; } .hm-hero2 .hm-chg svg { display: none; } .hm-hero2 .hm-src { -webkit-line-clamp: 3; } }
@media (prefers-reduced-motion: reduce) {
  .hm *, .hm *::before, .hm *::after { transition: none !important; animation: none !important; }
}
`
