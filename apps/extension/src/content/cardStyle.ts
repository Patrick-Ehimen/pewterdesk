// The hover card's styles, inside its shadow root (design/extension 04). The
// brand tokens come in beside these, and the card carries the trader's
// `data-theme`, so it follows the extension's theme whatever the site's.
export const cardCss = `
:host{all:initial}
.hc{width:330px;font:12px/1.4 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;
  background:var(--pd-bg);color:var(--pd-text);border:1px solid var(--pd-border-strong);border-radius:12px;
  box-shadow:0 18px 48px rgb(0 0 0 / .5);overflow:hidden}
.hc[hidden],.pill[hidden]{display:none}
.mono{font-family:ui-monospace,"JetBrains Mono",Menlo,monospace}
.up{color:var(--pd-buy)}.dn{color:var(--pd-sell)}.dim{color:var(--pd-pewter-dim)}
button{font:inherit;color:inherit;cursor:pointer}

.hc-h{display:flex;align-items:center;gap:10px;padding:12px 12px 8px}
.coin{width:30px;height:30px;border-radius:99px;display:grid;place-items:center;font-weight:600;font-size:9.5px;
  color:var(--pd-pewter);background:var(--pd-surface-raised);border:1px solid var(--pd-border-strong);flex:none;overflow:hidden}
.coin.logo{background:none;border-color:transparent}
.coin img{width:100%;height:100%;object-fit:contain}
.t{flex:1;line-height:1.3;min-width:0}
.t .nm{display:flex;align-items:center;gap:6px}
.t b{font-size:14px;font-weight:600}
.tag{font-size:10px;padding:1px 6px;border-radius:5px;background:var(--pd-surface-raised);color:var(--pd-pewter)}
.t .sub{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--pd-pewter-dim);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vl{width:12px;height:12px;border-radius:3px;flex:none}
.p{text-align:right;line-height:1.3}
.p b{display:block;font-size:15px;font-weight:500}
.p span{font-size:11px}

.tabs{display:flex;gap:16px;padding:0 12px;border-bottom:1px solid var(--pd-border)}
.tabs button{border:0;background:none;padding:6px 0 7px;font-size:12px;color:var(--pd-pewter);border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs button.on{color:var(--pd-text);border-bottom-color:var(--pd-brass)}

.body{padding:10px 12px 12px;min-height:60px}
.chart{display:block;width:100%;height:96px}
.range{display:flex;justify-content:space-between;font-size:10.5px;color:var(--pd-pewter-dim);margin-top:6px}
.bar{position:relative;height:3px;border-radius:99px;background:var(--pd-border-strong);margin:6px 0 12px}
.bar i{position:absolute;top:-4px;width:2px;height:11px;border-radius:2px;background:var(--pd-text);transform:translateX(-1px)}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.tile{border:1px solid var(--pd-border);border-radius:8px;padding:7px 9px;background:var(--pd-surface)}
.tile span{display:block;font-size:10px;color:var(--pd-pewter-dim)}
.tile b{display:block;font-size:12.5px;font-weight:500;margin-top:2px}
.note{font-size:10.5px;color:var(--pd-pewter-dim);margin:8px 0 0;line-height:1.45}

.vt{width:100%;border-collapse:collapse;font-size:11.5px}
.vt th{font-weight:400;color:var(--pd-pewter-dim);text-align:right;padding:0 0 5px;font-size:10.5px}
.vt td{padding:4px 0;text-align:right;border-top:1px solid var(--pd-border)}
.vt th:first-child,.vt td:first-child{text-align:left}
.vt td:first-child{display:flex;align-items:center;gap:6px}
.vt tr.lead td{background:var(--pd-surface)}
.vt tr.quiet td{color:var(--pd-pewter-dim)}

.rows{display:flex;flex-direction:column;gap:5px}
.row{display:flex;justify-content:space-between;gap:10px;font-size:11.5px}
.row span:first-child{color:var(--pd-pewter);white-space:nowrap}

.foot{display:flex;align-items:center;gap:6px;padding:8px 12px;border-top:1px solid var(--pd-border)}
.btn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;border-radius:7px;
  border:1px solid var(--pd-border-strong);background:var(--pd-surface);font-size:11.5px}
.btn:hover{border-color:var(--pd-pewter-dim)}
.btn.on{color:var(--pd-brass-text);border-color:color-mix(in srgb,var(--pd-brass) 55%,var(--pd-border))}
.btn svg{width:12px;height:12px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.btn.icon{padding:0;width:26px;justify-content:center}
.brand{margin-left:auto;display:flex;align-items:center;gap:5px;font-size:10.5px;color:var(--pd-pewter-dim)}
.mark{width:14px;height:14px;flex:none}
.mark-light,[data-tone="light"] .mark-dark{display:none}
[data-tone="light"] .mark-light{display:block}
.hint{font-size:10.5px;color:var(--pd-warning);padding:0 12px 8px}

.pick-h{padding:11px 12px 8px;border-bottom:1px solid var(--pd-border)}
.pick-h b{display:block;font-size:13px;font-weight:600}
.pick-h span{font-size:11px;color:var(--pd-pewter-dim)}
.choice{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border:0;border-bottom:1px solid var(--pd-border);background:none;text-align:left}
.choice:hover{background:var(--pd-surface)}
.choice .t b{font-size:12.5px}
.choice .p b{font-size:12px}
.small-foot{display:flex;align-items:center;gap:8px;padding:8px 12px;font-size:11px;color:var(--pd-pewter-dim)}
.small-foot button{border:0;background:none;padding:0;color:var(--pd-pewter);font-size:11px}
.small-foot button:hover{color:var(--pd-text);text-decoration:underline}

.compact{display:flex;align-items:center;gap:10px;padding:8px 12px;width:100%;border:0;background:none;text-align:left}
.compact .coin{width:22px;height:22px;font-size:8px}
.compact b{font-size:12.5px;font-weight:600}
.compact .sp{flex:1}
.hc.is-compact{width:auto;min-width:200px}

.sk{display:block;border-radius:6px;background:linear-gradient(90deg,var(--pd-surface) 0%,var(--pd-surface-raised) 50%,var(--pd-surface) 100%);
  background-size:200% 100%;animation:sk 1.3s ease-in-out infinite}
.sk.chart{height:96px}
.sk.line{height:9px;width:60%;margin-top:5px}
@keyframes sk{from{background-position:100% 0}to{background-position:-100% 0}}
@media (prefers-reduced-motion:reduce){.sk{animation:none}}

.pill{display:inline-flex;align-items:center;gap:7px;padding:5px 11px;border-radius:99px;border:1px solid var(--pd-border-strong);
  background:var(--pd-bg);color:var(--pd-text);font:12px Inter,system-ui,sans-serif;box-shadow:0 8px 22px rgb(0 0 0 / .4)}
.pill .mark{width:15px;height:15px}
.pill .dim{font-size:11.5px}
`;
