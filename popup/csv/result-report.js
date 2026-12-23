/**
 * result-report.js — the HTML result file of a CSV run: one self-contained page
 * (a dashboard) that works offline. The rows go in as JSON; the code below that
 * draws them is put in the page as its own source (Function#toString), so it is
 * plain code here: checked, linted and partly tested like the rest.
 *
 * What the page does: light / dark theme; filter by result, by failed step, by
 * search, and by a column's value ("first_name contains an", accents ignored);
 * hide columns, or the redundant ones at once (empty, or the same, in every row);
 * a row opens to its failures, its screenshots and every field (Input data /
 * Read from page, a tab each); screenshots open full screen, ← / → through all.
 *
 * Pure — no chrome.*.
 */

/* ── shared by the page and the tests: injected into the page as source ── */

export function blank(v) { return v == null || String(v).trim() === ''; }

// Case and accents do not count: "binh" finds "Bình".
export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

// "549.000 ₫", "$1,200.50", "12%", "-3": a number in the cell, with or without a unit.
export function isNum(s) {
  return /^[$€£¥₫]?\s*-?\d[\d.,\s]*(?:₫|đ|%|[a-z]{3})?$/i.test(String(s ?? '').trim());
}

// Either "." or "," may group thousands or mark decimals. Both in one number: the
// last is the decimal mark. One alone, once, not followed by exactly 3 digits:
// decimal ("12.5"); otherwise thousands ("1.290.000", "1,234").
export function toNum(s) {
  let t = String(s ?? '').replace(/[^\d.,-]/g, '');
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  if (last >= 0) {
    const both = t.includes('.') && t.includes(',');
    const decimal = both || (t.split(t[last]).length === 2 && t.length - last - 1 !== 3);
    t = decimal ? `${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}` : t.replace(/[.,]/g, '');
  }
  return Number(t);
}

/** Does a cell's value meet a column filter { op, v }? */
export function cfMatch(value, { op, v }) {
  const a = norm(value), b = norm(v);
  switch (op) {
    case 'contains': return a.includes(b);
    case 'ncontains': return !a.includes(b);
    case 'eq': return a === b;
    case 'neq': return a !== b;
    case 'empty': return blank(value);
    case 'nempty': return !blank(value);
    case 'gt': return isNum(value) && isNum(v) && toNum(value) > toNum(v);
    case 'lt': return isNum(value) && isNum(v) && toNum(value) < toNum(v);
    default: return true;
  }
}

const REPORT_CSS = `
:root{color-scheme:light;--bg:#f4f6f9;--surface:#fff;--surface-2:#f8fafc;--text:#0f172a;--muted:#64748b;--border:#e2e8f0;--border-strong:#cbd5e1;--accent:#2563eb;--accent-soft:#eff6ff;--passed:#047857;--failed:#dc2626;--broken:#b45309;--stopped:#64748b;--passed-bg:#ecfdf5;--failed-bg:#fef2f2;--broken-bg:#fffbeb;--stopped-bg:#f1f5f9;--exp:#047857;--c-input:#2563eb;--c-read:#7c3aed;--shadow:0 1px 2px rgba(15,23,42,.05),0 8px 24px rgba(15,23,42,.06);--font:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",sans-serif;--mono:ui-monospace,"Cascadia Code",Consolas,monospace}
:root[data-theme=dark]{color-scheme:dark;--bg:#0a0f1a;--surface:#111827;--surface-2:#0d1422;--text:#e5e7eb;--muted:#94a3b8;--border:#1f2937;--border-strong:#374151;--accent:#60a5fa;--accent-soft:rgba(96,165,250,.14);--passed:#34d399;--failed:#f87171;--broken:#fbbf24;--stopped:#9ca3af;--passed-bg:rgba(52,211,153,.12);--failed-bg:rgba(248,113,113,.12);--broken-bg:rgba(251,191,36,.12);--stopped-bg:rgba(156,163,175,.12);--exp:#6ee7b7;--c-input:#60a5fa;--c-read:#a78bfa;--shadow:0 1px 2px rgba(0,0,0,.5),0 8px 24px rgba(0,0,0,.35)}
*{box-sizing:border-box}
html,body{margin:0}
body{background:var(--bg);color:var(--text);font:13px/1.5 var(--font);-webkit-font-smoothing:antialiased}
button,input,select{font:inherit;color:inherit}
h1,h3,h4{margin:0}
[hidden]{display:none!important}
.muted{color:var(--muted)}
.meta{font-size:12.5px}
.meta span+span::before{content:"·";margin:0 7px;opacity:.6}
.btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 11px;border:1px solid var(--border);background:var(--surface);color:var(--text);border-radius:8px;cursor:pointer;white-space:nowrap}
.btn:hover{border-color:var(--border-strong);background:var(--surface-2)}
.btn.icon{width:32px;padding:0;justify-content:center}
.btn svg{width:16px;height:16px;flex:none}
.btn.sm{height:28px;font-size:12px;padding:0 9px}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.btn.primary:hover{background:var(--accent);filter:brightness(1.08)}
.btn:disabled{opacity:.5;cursor:default}
.badge{font-size:11px;font-weight:600;background:var(--accent-soft);color:var(--accent);border-radius:99px;padding:1px 7px}
.chips{display:inline-flex;gap:6px;flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border:1px solid var(--border);background:var(--surface);border-radius:99px;cursor:pointer;white-space:nowrap}
.chip:hover{border-color:var(--border-strong)}
.chip .c{color:var(--muted);font-variant-numeric:tabular-nums}
.chip[aria-pressed=true]{background:var(--text);border-color:var(--text);color:var(--surface)}
.chip[aria-pressed=true] .c{color:inherit;opacity:.7}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none}
.dot.passed{background:var(--passed)}.dot.failed{background:var(--failed)}.dot.broken{background:var(--broken)}.dot.stopped{background:var(--stopped)}
.search{position:relative;display:inline-flex;align-items:center}
.search svg{position:absolute;left:9px;width:15px;height:15px;color:var(--muted);pointer-events:none}
.search input{height:32px;width:200px;padding:0 10px 0 30px;border:1px solid var(--border);border-radius:8px;background:var(--surface);outline:none}
.search input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.pill{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 9px;border-radius:99px;font-size:12px;font-weight:600;white-space:nowrap}
.pill i{width:6px;height:6px;border-radius:50%;background:currentColor}
.pill.passed{color:var(--passed);background:var(--passed-bg)}.pill.failed{color:var(--failed);background:var(--failed-bg)}.pill.broken{color:var(--broken);background:var(--broken-bg)}.pill.stopped{color:var(--stopped);background:var(--stopped-bg)}
.empty{color:var(--muted);opacity:.6}
.thumb{display:block;padding:0;border:1px solid var(--border);border-radius:6px;overflow:hidden;background:var(--surface-2);cursor:zoom-in;line-height:0}
.thumb img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
.thumb:hover,.thumb:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.miss{aspect-ratio:16/10;border:1px dashed var(--border-strong);border-radius:6px;display:grid;place-items:center;color:var(--muted);font-size:12px;background:var(--surface-2)}
.fl{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.fl li{border-left:3px solid var(--failed);background:var(--failed-bg);border-radius:6px;padding:8px 10px}
.fl li.broken{border-left-color:var(--broken);background:var(--broken-bg)}
.fl-h{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}
.fl-step{font-weight:700}
.fl-in{color:var(--muted)}
.fl-kind{margin-left:auto;font-size:11px;font-weight:600;color:var(--failed)}
.fl li.broken .fl-kind{color:var(--broken)}
.fl-why{margin-top:4px;font:12px/1.5 var(--mono);display:grid;overflow-wrap:anywhere}
.fl-why .exp{color:var(--exp)}.fl-why .got{color:var(--failed)}
input[type=checkbox]{accent-color:var(--accent);width:15px;height:15px;margin:0}
.colpop{position:fixed;inset:auto;margin:0;width:330px;overflow:auto;padding:0;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:12px;box-shadow:var(--shadow)}
.cp-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px 8px}
.cp-head span{color:var(--muted);font-size:12px}
.cp-acts{display:flex;gap:6px;padding:0 14px 10px;flex-wrap:wrap}
.cp-find{position:sticky;top:0;background:var(--surface);padding:6px 14px;border-top:1px solid var(--border);border-bottom:1px solid var(--border);display:flex;align-items:center;gap:8px;z-index:1}
.cp-find svg{width:15px;height:15px;color:var(--muted);flex:none}
.cp-find input{border:0;background:none;outline:none;flex:1;height:28px}
.cp-g{padding:6px 0}
.cp-g+.cp-g{border-top:1px solid var(--border)}
.cp-gh{display:flex;align-items:center;gap:8px;padding:6px 14px;font-weight:600;font-size:12px;cursor:pointer}
.cp-c{display:flex;align-items:center;gap:8px;padding:4px 14px 4px 37px;cursor:pointer}
.cp-c:hover{background:var(--surface-2)}
.cp-c span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cp-c em{font-style:normal;font-size:10.5px;color:var(--muted);border:1px solid var(--border);border-radius:4px;padding:0 5px;white-space:nowrap;max-width:130px;overflow:hidden;text-overflow:ellipsis}
.cfp{width:320px}
.cfp-body{display:grid;gap:10px;padding:4px 14px 14px}
.cfp-body label{display:grid;gap:4px;font-size:12px;color:var(--muted);font-weight:600}
.cfp-body select,.cfp-body input{height:32px;padding:0 8px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font-weight:400;outline:none}
.cfp-body select:focus,.cfp-body input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.cfp-hint{font-size:11.5px;color:var(--muted)}
.cfp-acts{display:flex;justify-content:flex-end;gap:6px}
dialog.viewer{width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:rgba(2,6,23,.96);color:#e2e8f0;grid-template-rows:auto minmax(0,1fr) auto}
dialog.viewer[open]{display:grid}
dialog.viewer::backdrop{background:transparent}
.v-top{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid #1e293b}
.v-cap{display:flex;align-items:center;gap:12px;min-width:0;flex:1;flex-wrap:wrap}
.v-cap b{font-size:14px}
.v-cap span{color:#94a3b8;font-size:12.5px;display:flex;gap:8px;align-items:center}
.v-tools{display:flex;align-items:center;gap:6px}
.v-count{color:#94a3b8;font-variant-numeric:tabular-nums;margin-right:6px}
.v-btn{width:34px;height:34px;display:inline-grid;place-items:center;border:1px solid #334155;background:#0f172a;color:#e2e8f0;border-radius:8px;cursor:pointer}
.v-btn:hover{background:#1e293b}
.v-btn svg,.v-nav svg{width:18px;height:18px}
.v-stage{display:grid;grid-template-columns:60px minmax(0,1fr) 60px;grid-template-rows:minmax(0,1fr);align-items:center;min-height:0}
.v-img{height:100%;min-height:0;display:grid;place-items:center;overflow:hidden;padding:14px}
.v-img img{max-width:100%;max-height:100%;object-fit:contain;border-radius:6px;box-shadow:0 10px 40px rgba(0,0,0,.5);cursor:zoom-in;background:#fff}
.v-img.actual{overflow:auto;place-items:start center}
.v-img.actual img{max-width:none;max-height:none;cursor:zoom-out}
.v-nav{justify-self:center;width:44px;height:44px;border-radius:50%;border:0;background:rgba(255,255,255,.1);color:#fff;cursor:pointer;display:grid;place-items:center}
.v-nav:hover{background:rgba(255,255,255,.22)}
.v-strip{display:flex;gap:8px;overflow-x:auto;padding:10px 14px;border-top:1px solid #1e293b}
.v-th{position:relative;flex:none;width:112px;height:70px;padding:0;border:2px solid transparent;border-radius:6px;overflow:hidden;background:#0f172a;cursor:pointer;opacity:.55}
.v-th.on{border-color:#60a5fa;opacity:1}
.v-th:hover{opacity:1}
.v-th img{width:100%;height:100%;object-fit:cover;object-position:top}
.v-th span{position:absolute;left:4px;bottom:3px;font-size:10.5px;background:rgba(2,6,23,.8);color:#fff;padding:0 4px;border-radius:3px}
.d-head{background:linear-gradient(135deg,#1e3a8a,#312e81);color:#fff}
:root[data-theme=dark] .d-head{background:linear-gradient(135deg,#0f1d4a,#1e1b4b)}
.d-head-in{max-width:1320px;margin:0 auto;padding:20px 24px 66px;display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
.d-head h1{font-size:20px}
.d-head .meta{color:#c7d2fe}
.d-head .meta b{color:#fff;font-weight:600}
.d-head .btn{background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.25);color:#fff}
.d-wrap{max-width:1320px;margin:-48px auto 0;padding:0 24px 60px;display:grid;gap:16px}
.d-kpis{display:grid;grid-template-columns:1.3fr repeat(4,1fr);gap:12px}
.d-kpi{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:14px 16px;box-shadow:var(--shadow);text-align:left;display:grid;gap:2px;position:relative;overflow:hidden}
button.d-kpi{cursor:pointer}
button.d-kpi:hover{border-color:var(--border-strong)}
.d-kpi::before{content:"";position:absolute;left:0;top:0;right:0;height:3px;background:var(--c,var(--accent))}
.d-kpi span{font-size:12px;color:var(--muted);font-weight:500}
.d-kpi b{font-size:26px;line-height:1.15}
.d-kpi small{font-size:11.5px;color:var(--muted)}
.d-kpi.main b{font-size:34px}
.d-kpi.passed{--c:var(--passed)}.d-kpi.failed{--c:var(--failed)}.d-kpi.broken{--c:var(--broken)}.d-kpi.stopped{--c:var(--stopped)}
.d-kpi[aria-pressed=true]{outline:2px solid var(--c);outline-offset:-2px}
.d-charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}
.d-card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px 18px;box-shadow:var(--shadow);min-width:0}
.d-card h3{font-size:13px;margin-bottom:12px}
.d-donut{display:flex;align-items:center;gap:18px}
.d-donut svg{width:120px;height:120px;flex:none}
.d-donut circle{fill:none;stroke-width:14}
.d-donut .trk{stroke:var(--surface-2)}
.d-donut .passed{stroke:var(--passed)}.d-donut .failed{stroke:var(--failed)}.d-donut .broken{stroke:var(--broken)}.d-donut .stopped{stroke:var(--stopped)}
.d-donut text{fill:var(--text);font-weight:700;font-size:18px}
.d-donut text.sub{fill:var(--muted);font-size:9px;font-weight:500}
.d-leg{list-style:none;margin:0;padding:0;display:grid;gap:6px;font-size:12.5px;flex:1}
.d-leg li{display:flex;align-items:center;gap:8px}
.d-leg b{margin-left:auto;font-variant-numeric:tabular-nums}
.d-bars{display:grid;gap:4px}
.d-barrow{display:grid;grid-template-columns:minmax(0,1fr) 110px 22px;gap:10px;align-items:center;border:0;background:none;padding:6px;border-radius:6px;cursor:pointer;text-align:left}
.d-barrow:hover{background:var(--surface-2)}
.d-barrow[aria-pressed=true]{background:var(--surface-2);box-shadow:inset 0 0 0 1px var(--failed)}
.d-bl{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.d-bt{height:8px;background:var(--surface-2);border-radius:99px;overflow:hidden}
.d-bt span{display:block;height:100%;border-radius:99px;background:var(--failed)}
.d-bt span.broken{background:var(--broken)}
.d-ev{display:grid;gap:12px;align-content:start}
.d-ev-n{font-size:28px;font-weight:700;line-height:1}
.d-ev-n span{font-size:13px;font-weight:400}
.d-ev-stack{display:flex;padding-left:14px}
.d-ev-stack img{width:72px;height:45px;object-fit:cover;object-position:top;border-radius:6px;border:2px solid var(--surface);margin-left:-14px;box-shadow:0 2px 6px rgba(0,0,0,.18);background:#fff}
.d-tablecard{padding:16px 0 0}
.d-th{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:0 18px 12px}
.d-th h3{margin:0}
.d-note{font-size:12px;color:var(--muted);margin-right:auto}
.d-cfbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:0 18px 12px;font-size:12px}
.d-cfbar .lbl{color:var(--muted);font-weight:600;margin-right:2px}
.d-tip{color:var(--muted)}
.d-tip svg{width:11px;height:11px;vertical-align:-1px}
.cfchip{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 4px 0 10px;border:1px solid color-mix(in srgb,var(--accent) 45%,var(--border));background:var(--accent-soft);color:var(--text);border-radius:8px}
.cfchip b{color:var(--accent)}
.cfchip i{font-style:normal;color:var(--muted)}
.cfchip button{width:20px;height:20px;border:0;background:none;border-radius:4px;cursor:pointer;color:var(--muted);display:grid;place-items:center}
.cfchip button:hover{background:var(--surface);color:var(--failed)}
.cfchip button svg{width:13px;height:13px}
.d-cfclear{border:0;background:none;color:var(--accent);cursor:pointer;font-size:12px;padding:0 6px}
.d-box{overflow-x:auto}
.d-t{width:100%;border-collapse:collapse}
.d-t th{font-size:11.5px;color:var(--muted);font-weight:600;text-align:left;padding:8px 12px;border-bottom:1px solid var(--border);border-top:1px solid var(--border);background:var(--surface-2);white-space:nowrap}
.d-t td{padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:middle}
.d-t .cell{max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.d-t th .d-hf{width:20px;height:20px;border:0;border-radius:4px;background:none;color:var(--muted);cursor:pointer;vertical-align:middle;margin-left:4px;padding:0;display:inline-grid;place-items:center;opacity:.55}
.d-t th .d-hf svg{width:12px;height:12px}
.d-t th:hover .d-hf{opacity:1}
.d-t th .d-hf:hover{background:var(--accent-soft);color:var(--accent)}
.d-t th.cfon{color:var(--accent);background:var(--accent-soft)}
.d-t th.cfon .d-hf{opacity:1;color:var(--accent)}
.d-t td.cfon{background:color-mix(in srgb,var(--accent) 6%,var(--surface))}
.d-r{cursor:pointer}
.d-r:hover td,.d-r.open td{background:var(--surface-2)}
.d-r.open td{border-bottom-color:transparent}
.d-chev svg{width:16px;height:16px;color:var(--muted);transition:transform .15s;display:block}
.d-r.open .d-chev svg{transform:rotate(180deg)}
.d-iss{font-size:12px;color:var(--failed);max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.d-r.broken .d-iss{color:var(--broken)}
.d-evc{display:flex;align-items:center;gap:8px;white-space:nowrap}
.d-evc .thumb{width:46px;height:29px}
.d-x>td{background:var(--surface-2);padding:6px 18px 22px;box-shadow:inset 3px 0 0 var(--c)}
.d-x.failed{--c:var(--failed)}.d-x.broken{--c:var(--broken)}.d-x.passed{--c:var(--passed)}.d-x.stopped{--c:var(--stopped)}
.d-xin{display:grid;gap:14px}
.d-sec{background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;box-shadow:0 1px 2px rgba(15,23,42,.04)}
.d-sec>h4{display:flex;align-items:center;gap:8px;margin:0;padding:10px 16px;font-size:13px;font-weight:700;background:var(--surface-2);border-bottom:1px solid var(--border)}
.d-sec>h4 svg{width:16px;height:16px;color:var(--sc,var(--muted))}
.d-sec>.body{padding:14px 16px}
.d-sec.fail{--sc:var(--failed)}.d-sec.ev{--sc:#8b5cf6}
.d-sec.all{border-color:color-mix(in srgb,var(--accent) 35%,var(--border))}
.d-sec>.hd{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 12px 8px 16px;background:var(--accent-soft);border-bottom:1px solid var(--border)}
.d-sec>.hd h4{display:flex;align-items:center;gap:8px;margin:0 auto 0 0;font-size:14px;font-weight:700}
.d-sec>.hd h4 svg{width:16px;height:16px;color:var(--accent)}
.fl-hide{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);cursor:pointer}
.d-xshots{display:flex;gap:12px;overflow-x:auto}
.d-xshots figure{margin:0;flex:none;width:230px}
.d-xshots .thumb,.d-xshots .miss{width:100%;aspect-ratio:16/10;height:auto}
.d-xshots figcaption{font-size:12px;color:var(--muted);margin-top:4px}
.ft,.ftab{--gc:var(--c-input)}
.ft.read,.ftab.read{--gc:var(--c-read)}
.ftabs{display:flex;gap:4px;margin-bottom:-1px;position:relative}
.ftab{display:inline-flex;align-items:center;gap:7px;padding:8px 14px;border:1px solid transparent;border-bottom:0;border-radius:8px 8px 0 0;background:none;cursor:pointer;font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
.ftab svg{width:15px;height:15px}
.ftab .n{background:var(--muted);color:#fff;border-radius:99px;padding:0 7px;font-size:11px;letter-spacing:0}
.ftab[aria-selected=true]{color:var(--gc);background:var(--surface);border-color:var(--border);box-shadow:inset 0 3px 0 var(--gc)}
.ftab[aria-selected=true] .n{background:var(--gc)}
.ft{border:1px solid var(--border);border-radius:0 10px 10px 10px;overflow:hidden;background:var(--surface)}
.ft-rows{columns:3 290px;column-gap:0}
.fr{position:relative;display:grid;grid-template-columns:minmax(90px,42%) minmax(0,1fr) 20px;gap:10px;align-items:center;padding:6px 8px 6px 12px;border-bottom:1px solid var(--border);border-right:1px solid var(--border);break-inside:avoid}
.fr:nth-child(even){background:var(--surface-2)}
.fr .fk{color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fr .fv{font-weight:500;overflow-wrap:anywhere}
.fr.cfon{background:var(--accent-soft)!important;box-shadow:inset 3px 0 0 var(--accent)}
.kv-f{display:grid;place-items:center;position:absolute;top:50%;right:5px;transform:translateY(-50%);width:20px;height:20px;border:0;border-radius:5px;background:none;color:var(--muted);cursor:pointer;opacity:0}
.kv-f svg{width:13px;height:13px}
.fr:hover .kv-f,.kv-f:focus-visible{opacity:1}
.kv-f:hover{background:var(--accent-soft);color:var(--accent)}
.d-none{text-align:center;color:var(--muted);padding:40px!important}
@media (max-width:980px){.d-kpis{grid-template-columns:repeat(2,1fr)}}
@media print{.btn,.chips,.search,.d-hf,.d-cfbar,.kv-f,.fl-hide{display:none!important}body{background:#fff}}
`;

/* ── the page: runs in the downloaded file, not here ── */

/* global norm, isNum, toNum, blank, cfMatch */
function reportApp() {
  'use strict';
  const D = JSON.parse(document.getElementById('data').textContent);
  const KINDS = ['passed', 'failed', 'broken', 'stopped'];
  const LABEL = { passed: 'Passed', failed: 'Failed', broken: 'Broken', stopped: 'Stopped' };
  const GROUP = { input: 'Input data', read: 'Read from page', shot: 'Evidence' };
  const OPS = { contains: 'contains', ncontains: 'does not contain', eq: 'is', neq: 'is not', empty: 'is empty', nempty: 'is not empty', gt: '>', lt: '<' };
  const NO_ARG = new Set(['empty', 'nempty']);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ic = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ICON = {
    sun: ic('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    moon: ic('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
    cols: ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>'),
    search: ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    x: ic('<path d="M18 6 6 18M6 6l12 12"/>'),
    left: ic('<path d="m15 18-6-6 6-6"/>'),
    right: ic('<path d="m9 18 6-6-6-6"/>'),
    down: ic('<path d="m6 9 6 6 6-6"/>'),
    zoom: ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/>'),
    dl: ic('<path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"/>'),
    img: ic('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>'),
    filter: ic('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>'),
    file: ic('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'),
    eye: ic('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    list: ic('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  };

  const total = D.rows.length;
  const tally = Object.fromEntries(KINDS.map((k) => [k, D.rows.filter((r) => r.v === k).length]));
  const pct = (n) => (total ? Math.round((n * 1000) / total) / 10 : 0);
  const colOf = (k) => D.cols.find((c) => c.k === k);
  const dataCols = D.cols.filter((c) => c.g !== 'shot');
  const shotCols = D.cols.filter((c) => c.g === 'shot');
  // Redundant: empty in every row, or the same in every row.
  const EMPTY = new Set(dataCols.filter((c) => D.rows.every((r) => blank(r.d[c.k]))).map((c) => c.k));
  const SAME = new Set(total > 1 ? dataCols.filter((c) => !EMPTY.has(c.k) && D.rows.every((r) => r.d[c.k] === D.rows[0].d[c.k])).map((c) => c.k) : []);
  const REDUNDANT = new Set([...EMPTY, ...SAME]);
  D.rows.forEach((r) => { r._t = [...Object.values(r.d), ...r.f.flatMap((f) => [f.label, f.reason, f.type, f.scName])].join(' ').toLowerCase(); });

  const stepKey = (f) => `${f.sc}#${f.index}`;
  const STEPS = [...D.rows.reduce((m, r) => {
    r.f.forEach((f) => { const k = stepKey(f); const g = m.get(k) || { k, f, n: new Set() }; g.n.add(r.n); m.set(k, g); });
    return m;
  }, new Map()).values()].sort((a, b) => b.n.size - a.n.size);

  // Hidden columns are kept per scenario; the theme for every report.
  const STORE = `pqa-report:${D.meta.scenario || ''}`;
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off: not kept */ } };
  const root = document.documentElement;
  root.dataset.theme = load('pqa-report-theme', null) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  const S = { v: 'all', q: '', step: null, cf: [], hidden: new Set(load(`${STORE}:hidden`, []).filter((k) => colOf(k))) };
  const OPEN = new Set();
  let FTAB = 'input', NOEMPTY = false;

  const rowsShown = () => {
    const q = S.q.trim().toLowerCase();
    return D.rows.filter((r) => (S.v === 'all' || r.v === S.v) && (!S.step || r.f.some((f) => stepKey(f) === S.step))
      && (!q || r._t.includes(q)) && S.cf.every((f) => cfMatch(r.d[f.k], f)));
  };
  const colsShown = (g) => D.cols.filter((c) => (!g || c.g === g) && !S.hidden.has(c.k));
  const keyCols = (n) => colsShown().filter((c) => c.g !== 'shot').slice(0, n);
  const titleOf = (r) => keyCols(2).map((c) => r.d[c.k]).filter((v) => !blank(v)).join(' · ') || `Row ${r.n}`;

  /* ── pieces ── */
  const pill = (v) => `<span class="pill ${v}"><i></i>${LABEL[v]}</span>`;
  const val = (v) => (blank(v) ? '<span class="empty">—</span>' : esc(v));
  const stepLabel = (f) => `Step ${f.index}${f.scName ? ` in ${esc(f.scName)}` : ''} · ${esc(f.type)}${f.label ? ` “${esc(f.label)}”` : ''}`;
  const thumb = (r, c) => (r.s[c.k] ? `<button type="button" class="thumb" data-shot="${r.n}|${esc(c.k)}" title="${esc(c.label)} — row ${r.n}"><img src="${r.s[c.k]}" alt="${esc(c.label)}, row ${r.n}" loading="lazy"></button>` : '<span class="empty">—</span>');
  const why = (reason) => {
    if (!reason) return '';
    const at = reason.lastIndexOf(', got "');
    return at < 0 ? `<div class="fl-why">${esc(reason)}</div>` : `<div class="fl-why"><span class="exp">${esc(reason.slice(0, at))}</span><span class="got">Got ${esc(reason.slice(at + 6))}</span></div>`;
  };
  const failsHtml = (fs) => `<ol class="fl">${fs.map((f) => `<li class="${f.kind === 'assert' ? 'failed' : 'broken'}"><div class="fl-h"><span class="fl-step">Step ${f.index}</span>${f.scName ? `<span class="fl-in">in ${esc(f.scName)}</span>` : ''}<span>${esc(f.type)}${f.label ? ` “${esc(f.label)}”` : ''}</span><span class="fl-kind">${f.kind === 'assert' ? 'Check failed' : 'Step broken'}</span></div>${why(f.reason)}</li>`).join('')}</ol>`;
  const issue = (r) => (r.f[0] ? `Step ${r.f[0].index}: ${r.f[0].reason || r.f[0].type}` : '');

  function sync() {
    $$('[data-v]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === S.v)));
    $$('[data-step]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.step === S.step)));
    $$('[data-act=cols]').forEach((b) => { b.querySelector('.badge')?.remove(); if (S.hidden.size) b.insertAdjacentHTML('beforeend', `<span class="badge">${S.hidden.size} hidden</span>`); });
    const dark = root.dataset.theme === 'dark';
    $$('[data-act=theme]').forEach((b) => { b.innerHTML = dark ? ICON.sun : ICON.moon; b.title = dark ? 'Light theme' : 'Dark theme'; });
  }
  function set(p) {
    Object.assign(S, p);
    if ('hidden' in p) save(`${STORE}:hidden`, [...S.hidden]);
    render();
    sync();
  }

  /* ── the page ── */
  const nImg = D.rows.reduce((n, r) => n + Object.keys(r.s).length, 0);
  const maxN = Math.max(1, ...STEPS.map((g) => g.n.size));
  function donut() {
    const R = 46, C = 2 * Math.PI * R, ks = KINDS.filter((k) => tally[k]);
    let off = 0;
    const segs = ks.map((k) => {
      const len = (C * tally[k]) / total, l = ks.length > 1 ? Math.max(len - 2, 0) : len;
      const s = `<circle class="${k}" r="${R}" cx="60" cy="60" stroke-dasharray="${l} ${C - l}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`;
      off += len;
      return s;
    }).join('');
    return `<svg viewBox="0 0 120 120" role="img" aria-label="${pct(tally.passed)}% passed"><circle class="trk" r="${R}" cx="60" cy="60"/>${segs}<text x="60" y="63" text-anchor="middle">${pct(tally.passed)}%</text><text x="60" y="77" text-anchor="middle" class="sub">passed</text></svg>`;
  }
  const m = D.meta;
  const metaLine = [m.scenario && `<b>${esc(m.scenario)}</b>`, m.file && esc(m.file), `${total} rows · ${D.cols.length} columns`, m.time && esc(m.time), m.version && `Pocket QA ${esc(m.version)}`]
    .filter(Boolean).map((s) => `<span>${s}</span>`).join('');
  document.getElementById('app').innerHTML = `
<header class="d-head"><div class="d-head-in"><div><h1>CSV Run Result</h1><div class="meta">${metaLine}</div></div><button type="button" class="btn icon" data-act="theme" aria-label="Toggle light / dark theme"></button></div></header>
<div class="d-wrap">
  <section class="d-kpis"><div class="d-kpi main"><span>Pass rate</span><b>${pct(tally.passed)}%</b><small>${tally.passed} of ${total} rows passed</small></div>
    ${KINDS.map((k) => `<button type="button" class="d-kpi ${k}" data-v="${k}" aria-pressed="false"><span>${LABEL[k]}</span><b>${tally[k]}</b><small>${pct(tally[k])}% of rows</small></button>`).join('')}</section>
  <section class="d-charts">
    <div class="d-card"><h3>Result breakdown</h3><div class="d-donut">${donut()}<ul class="d-leg">${KINDS.filter((k) => tally[k]).map((k) => `<li><i class="dot ${k}"></i>${LABEL[k]}<b>${tally[k]}</b></li>`).join('')}</ul></div></div>
    <div class="d-card"><h3>Failures by step</h3><div class="d-bars">${STEPS.map((g) => `<button type="button" class="d-barrow" data-step="${esc(g.k)}" aria-pressed="false"><span class="d-bl" title="${stepLabel(g.f)}">${stepLabel(g.f)}</span><span class="d-bt"><span class="${g.f.kind === 'assert' ? '' : 'broken'}" style="width:${(g.n.size / maxN) * 100}%"></span></span><b>${g.n.size}</b></button>`).join('') || '<p class="muted">No failures.</p>'}</div></div>
    ${shotCols.length ? `<div class="d-card d-ev"><h3>Evidence</h3><div class="d-ev-n">${nImg} <span class="muted">image${nImg === 1 ? '' : 's'} · ${shotCols.length} per row</span></div>${nImg ? `<div class="d-ev-stack">${D.rows.flatMap((r) => Object.values(r.s)).slice(0, 5).map((s) => `<img src="${s}" alt="">`).join('')}</div><div><button type="button" class="btn" data-act="gallery">${ICON.img}Open gallery</button></div>` : ''}</div>` : ''}
  </section>
  <section class="d-card d-tablecard"><div class="d-th"><h3>Rows</h3><span class="d-note" data-note></span>
    <div class="chips" role="group" aria-label="Filter by result">${['all', ...KINDS.filter((k) => tally[k])].map((k) => `<button type="button" class="chip" data-v="${k}" aria-pressed="false">${k === 'all' ? 'All' : `<i class="dot ${k}"></i>${LABEL[k]}`}<span class="c">${k === 'all' ? total : tally[k]}</span></button>`).join('')}</div>
    <label class="search">${ICON.search}<input type="search" data-act="q" placeholder="Search rows, values, errors…" aria-label="Search rows"></label>
    ${dataCols.length ? `<button type="button" class="btn" data-cfopen="">${ICON.filter}Filter</button>` : ''}
    <button type="button" class="btn" data-act="cols" popovertarget="cp">${ICON.cols}<span>Columns</span></button></div>
    <div class="d-cfbar" data-cfbar></div><div class="d-box" data-table></div></section>
</div>`;

  const cfText = (f) => `<b>${esc(colOf(f.k)?.label)}</b> <i>${OPS[f.op]}</i>${NO_ARG.has(f.op) ? '' : ` “${esc(f.v)}”`}`;
  const fcols = (g, r) => colsShown(g).filter((c) => !NOEMPTY || !blank(r.d[c.k]));
  const fq = (r, c) => (blank(r.d[c.k]) ? '' : `<button type="button" class="kv-f" data-cfq="${esc(c.k)}|${esc(r.d[c.k])}" title="Show rows where ${esc(c.label)} is “${esc(r.d[c.k])}”" aria-label="Filter by this value">${ICON.filter}</button>`);
  // Every field of a row: Input data / Read from page, a tab each. The tab picked stays for every row.
  function fieldsHtml(r) {
    const gs = ['input', 'read'].map((g) => [g, fcols(g, r)]).filter(([, cs]) => cs.length);
    if (!gs.length) return '<p class="empty">No fields to show.</p>';
    const [cg, ccs] = gs.find(([g]) => g === FTAB) || gs[0];
    const on = new Set(S.cf.map((f) => f.k));
    return `<div class="ftabs" role="tablist">${gs.map(([g, cs]) => `<button type="button" role="tab" class="ftab ${g}" data-ftab="${g}" aria-selected="${g === cg}">${g === 'input' ? ICON.file : ICON.eye}${GROUP[g]}<span class="n">${cs.length}</span></button>`).join('')}</div>`
      + `<div class="ft ${cg}" role="tabpanel"><div class="ft-rows">${ccs.map((c) => `<div class="fr${on.has(c.k) ? ' cfon' : ''}"><span class="fk" title="${esc(c.label)}">${esc(c.label)}</span><span class="fv">${val(r.d[c.k])}</span>${fq(r, c)}</div>`).join('')}</div></div>`;
  }

  function render() {
    const rows = rowsShown(), shots = colsShown('shot');
    // The key columns, plus any column a filter is on, so what it matched shows.
    const keys = keyCols(4);
    S.cf.forEach((f) => { if (!keys.some((c) => c.k === f.k) && colOf(f.k)) keys.push(colOf(f.k)); });
    const on = new Set(S.cf.map((f) => f.k));
    const more = colsShown().filter((c) => c.g !== 'shot' && !keys.includes(c)).length;
    $('[data-note]').textContent = `${rows.length} of ${total} rows${more > 0 ? ` · ${keys.length} columns here, ${more} more in each row` : ''}`;
    $('[data-cfbar]').innerHTML = S.cf.length
      ? `<span class="lbl">Filters</span>${S.cf.map((f, i) => `<span class="cfchip">${cfText(f)}<button type="button" data-cfdel="${i}" title="Remove this filter" aria-label="Remove filter">${ICON.x}</button></span>`).join('')}<button type="button" class="d-cfclear" data-cfclear>Clear all</button>`
      : `<span class="d-tip">Tip: <b>Filter</b>, the ${ICON.filter} on a column, or on a field in an open row, shows only the rows with that value. Click a row to open it.</span>`;
    const nc = keys.length + 3 + (shots.length ? 1 : 0) + 1;
    $('[data-table]').innerHTML = `<table class="d-t"><thead><tr><th style="width:34px"></th><th style="width:40px">#</th><th>Result</th>${keys.map((c) => `<th class="${on.has(c.k) ? 'cfon' : ''}">${esc(c.label)}<button type="button" class="d-hf" data-cfopen="${esc(c.k)}" title="Filter by ${esc(c.label)}" aria-label="Filter by ${esc(c.label)}">${ICON.filter}</button></th>`).join('')}${shots.length ? '<th>Evidence</th>' : ''}<th>Issue</th></tr></thead><tbody>${rows.map((r) => {
      const open = OPEN.has(r.n), ev = shots.filter((c) => r.s[c.k]);
      const tr = `<tr class="d-r ${r.v}${open ? ' open' : ''}" data-row="${r.n}" tabindex="0" aria-expanded="${open}"><td><span class="d-chev">${ICON.down}</span></td><td class="muted">${r.n}</td><td>${pill(r.v)}</td>`
        + keys.map((c) => `<td${on.has(c.k) ? ' class="cfon"' : ''}><div class="cell" title="${esc(r.d[c.k])}">${val(r.d[c.k])}</div></td>`).join('')
        + (shots.length ? `<td><div class="d-evc">${ev.length ? thumb(r, ev[0]) : ''}<span class="muted">${ev.length ? `${ev.length} img` : '—'}</span></div></td>` : '')
        + `<td><div class="d-iss" title="${esc(issue(r))}">${esc(issue(r))}</div></td></tr>`;
      if (!open) return tr;
      const nf = fcols('input', r).length + fcols('read', r).length;
      return `${tr}<tr class="d-x ${r.v}"><td colspan="${nc}"><div class="d-xin">
        ${r.f.length ? `<section class="d-sec fail"><h4>${ICON.x}Failures <span class="badge">${r.f.length}</span></h4><div class="body">${failsHtml(r.f)}</div></section>` : ''}
        ${shots.length ? `<section class="d-sec ev"><h4>${ICON.img}Evidence <span class="badge">${ev.length}</span></h4><div class="body"><div class="d-xshots">${shots.map((c) => `<figure>${r.s[c.k] ? thumb(r, c) : '<div class="miss">Not captured</div>'}<figcaption>${esc(c.label)}</figcaption></figure>`).join('')}</div></div></section>` : ''}
        <section class="d-sec all"><div class="hd"><h4>${ICON.list}All fields <span class="badge">${nf}</span></h4><label class="fl-hide"><input type="checkbox" data-noempty${NOEMPTY ? ' checked' : ''}> Hide empty</label></div><div class="body">${fieldsHtml(r)}</div></section>
      </div></td></tr>`;
    }).join('') || `<tr><td colspan="${nc}" class="d-none">No rows match the filters.</td></tr>`}</tbody></table>`;
  }

  /* ── Columns: hide / show, by group, the redundant ones at once ── */
  const pop = document.createElement('div');
  pop.id = 'cp';
  pop.className = 'colpop';
  pop.setAttribute('popover', '');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Columns');
  pop.innerHTML = `<div class="cp-head"><b>Columns</b><span class="cp-n"></span></div>
<div class="cp-acts"><button type="button" class="btn sm" data-colact="all">Show all</button><button type="button" class="btn sm" data-colact="redundant"${REDUNDANT.size ? '' : ' disabled'} title="Empty in every row, or the same in every row">Hide redundant (${REDUNDANT.size})</button></div>
<label class="cp-find">${ICON.search}<input type="search" data-colq placeholder="Find a column…" aria-label="Find a column"></label>
${['input', 'read', 'shot'].filter((g) => D.cols.some((c) => c.g === g)).map((g) => `<div class="cp-g"><label class="cp-gh"><input type="checkbox" data-grp="${g}"> ${GROUP[g]} <span class="muted">${D.cols.filter((c) => c.g === g).length}</span></label>${D.cols.filter((c) => c.g === g).map((c) => `<label class="cp-c" data-name="${esc(c.label.toLowerCase())}"><input type="checkbox" data-col="${esc(c.k)}"><span>${esc(c.label)}</span>${EMPTY.has(c.k) ? '<em>empty in all rows</em>' : SAME.has(c.k) ? `<em title="Same in every row">same: ${esc(D.rows[0].d[c.k])}</em>` : ''}</label>`).join('')}</div>`).join('')}`;
  document.body.append(pop);
  const popSync = () => {
    $$('[data-col]', pop).forEach((i) => { i.checked = !S.hidden.has(i.dataset.col); });
    $$('[data-grp]', pop).forEach((i) => {
      const ks = D.cols.filter((c) => c.g === i.dataset.grp).map((c) => c.k);
      const n = ks.filter((k) => !S.hidden.has(k)).length;
      i.checked = n === ks.length;
      i.indeterminate = n > 0 && n < ks.length;
    });
    $('.cp-n', pop).textContent = `${D.cols.length - S.hidden.size} of ${D.cols.length} shown`;
  };
  const place = (el, anchor, alignRight) => {
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth;
    const top = Math.max(8, Math.min(r.bottom + 6, innerHeight - Math.min(el.offsetHeight, innerHeight - 16) - 8));
    el.style.top = `${top}px`;
    el.style.left = `${Math.max(8, Math.min(alignRight ? r.right - w : r.left, innerWidth - w - 8))}px`;
    el.style.maxHeight = `${innerHeight - top - 8}px`;
  };
  pop.addEventListener('toggle', (e) => { if (e.newState === 'open') { popSync(); place(pop, $('[data-act=cols]'), true); } });
  pop.addEventListener('change', (e) => {
    const t = e.target, h = new Set(S.hidden);
    if (t.dataset.col) { if (t.checked) h.delete(t.dataset.col); else h.add(t.dataset.col); }
    if (t.dataset.grp) D.cols.filter((c) => c.g === t.dataset.grp).forEach((c) => (t.checked ? h.delete(c.k) : h.add(c.k)));
    set({ hidden: h });
    popSync();
  });
  pop.addEventListener('input', (e) => {
    if (!e.target.matches('[data-colq]')) return;
    const q = e.target.value.trim().toLowerCase();
    $$('.cp-c', pop).forEach((l) => { l.hidden = !!q && !l.dataset.name.includes(q); });
  });

  /* ── Filter by a column's value ── */
  const cfp = document.createElement('div');
  cfp.className = 'colpop cfp';
  cfp.setAttribute('popover', '');
  cfp.setAttribute('role', 'dialog');
  cfp.setAttribute('aria-label', 'Filter by column');
  cfp.innerHTML = `<div class="cp-head"><b>Filter by column</b><span>rows must match every filter</span></div>
<div class="cfp-body">
  <label>Column<select data-cfk>${['input', 'read'].filter((g) => D.cols.some((c) => c.g === g)).map((g) => `<optgroup label="${GROUP[g]}">${D.cols.filter((c) => c.g === g).map((c) => `<option value="${esc(c.k)}">${esc(c.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
  <label>Condition<select data-cfo>${Object.entries(OPS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
  <label data-cfvw>Value<input data-cfv list="cfvals" autocomplete="off" placeholder="e.g. An"><datalist id="cfvals"></datalist></label>
  <div class="cfp-hint">Case and accents do not count: “binh” finds “Bình”. Pick a value from the list or type your own.</div>
  <div class="cfp-acts"><button type="button" class="btn sm" data-cfcancel>Cancel</button><button type="button" class="btn sm primary" data-cfapply>Add filter</button></div>
</div>`;
  document.body.append(cfp);
  const cfk = $('[data-cfk]', cfp), cfo = $('[data-cfo]', cfp), cfv = $('[data-cfv]', cfp);
  const cfFill = () => {
    const vals = [...new Set(D.rows.map((r) => r.d[cfk.value]).filter((v) => !blank(v)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 200);
    $('#cfvals', cfp).innerHTML = vals.map((v) => `<option value="${esc(v)}">`).join('');
    $('[data-cfvw]', cfp).hidden = NO_ARG.has(cfo.value);
  };
  const cfOpen = (anchor, k) => {
    if (k) cfk.value = k;
    cfv.value = '';
    cfFill();
    cfp.showPopover();
    place(cfp, anchor, false);
    (NO_ARG.has(cfo.value) ? cfo : cfv).focus();
  };
  const cfApply = () => {
    if (!NO_ARG.has(cfo.value) && !cfv.value.trim()) { cfv.focus(); return; }
    cfp.hidePopover();
    set({ cf: [...S.cf, { k: cfk.value, op: cfo.value, v: cfv.value.trim() }] });
  };
  cfk.addEventListener('change', cfFill);
  cfo.addEventListener('change', cfFill);
  cfv.addEventListener('keydown', (e) => { if (e.key === 'Enter') cfApply(); });

  /* ── Evidence viewer: full screen, ←/→ through every image shown, Z actual size ── */
  const V = document.createElement('dialog');
  V.className = 'viewer';
  V.setAttribute('aria-label', 'Evidence viewer');
  V.innerHTML = `<div class="v-top"><div class="v-cap"><b data-vt></b><span data-vs></span></div><div class="v-tools"><span class="v-count" data-vc></span><button type="button" class="v-btn" data-va="fit" title="Actual size (Z)">${ICON.zoom}</button><a class="v-btn" data-vd title="Download this image">${ICON.dl}</a><button type="button" class="v-btn" data-va="close" title="Close (Esc)">${ICON.x}</button></div></div>
<div class="v-stage"><button type="button" class="v-nav" data-va="prev" aria-label="Previous image">${ICON.left}</button><div class="v-img" data-vi><img alt=""></div><button type="button" class="v-nav" data-va="next" aria-label="Next image">${ICON.right}</button></div>
<div class="v-strip" data-vstrip></div>`;
  document.body.append(V);
  let VL = [], VI = 0;
  const shotList = () => { const cs = colsShown('shot'); return rowsShown().flatMap((r) => cs.filter((c) => r.s[c.k]).map((c) => ({ src: r.s[c.k], n: r.n, k: c.k, label: c.label, r }))); };
  function vShow(i) {
    VI = (i + VL.length) % VL.length;
    const x = VL[VI], box = $('[data-vi]', V);
    $('img', box).src = x.src;
    box.classList.remove('actual');
    $('[data-vt]', V).textContent = `Row ${x.n} · ${x.label}`;
    $('[data-vs]', V).innerHTML = `${pill(x.r.v)}<span>${esc(titleOf(x.r))}</span>`;
    $('[data-vc]', V).textContent = `${VI + 1} / ${VL.length}`;
    const a = $('[data-vd]', V);
    a.href = x.src;
    a.download = `row${String(x.n).padStart(2, '0')}_${x.k.replace(/[^\w.-]+/g, '_')}.png`;
    $$('.v-th', V).forEach((b, j) => b.classList.toggle('on', j === VI));
    $$('.v-th', V)[VI]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  function openViewer(n, k) {
    VL = shotList();
    let i = VL.findIndex((x) => x.n === n && x.k === k);
    if (i < 0) { // a hidden column or a filtered-out row: that row's own images
      const r = D.rows.find((x) => x.n === n);
      VL = shotCols.filter((c) => r.s[c.k]).map((c) => ({ src: r.s[c.k], n, k: c.k, label: c.label, r }));
      i = Math.max(0, VL.findIndex((x) => x.k === k));
    }
    if (!VL.length) return;
    $('[data-vstrip]', V).innerHTML = VL.map((x, j) => `<button type="button" class="v-th" data-vj="${j}" title="Row ${x.n} · ${esc(x.label)}"><img src="${x.src}" alt=""><span>#${x.n} ${esc(x.label)}</span></button>`).join('');
    if (!V.open) V.showModal();
    vShow(i);
  }
  V.addEventListener('click', (e) => {
    const b = e.target.closest('[data-va],[data-vj]');
    if (b?.dataset.vj) { vShow(Number(b.dataset.vj)); return; }
    const a = b?.dataset.va;
    if (a === 'prev') vShow(VI - 1);
    else if (a === 'next') vShow(VI + 1);
    else if (a === 'close') V.close();
    else if (a === 'fit' || e.target.matches('[data-vi] img')) $('[data-vi]', V).classList.toggle('actual');
    else if (e.target.matches('.v-stage, [data-vi]')) V.close();
  });

  /* ── one listener for every control ── */
  document.addEventListener('click', (e) => {
    if (V.contains(e.target)) return;
    const t = e.target.closest('[data-v],[data-step],[data-shot],[data-act=theme],[data-act=gallery],[data-colact],[data-cfopen],[data-cfapply],[data-cfcancel],[data-cfdel],[data-cfclear],[data-cfq],[data-ftab],tr.d-r');
    if (!t) return;
    if (t.matches('[data-v]')) set({ v: S.v === t.dataset.v ? 'all' : t.dataset.v });
    else if (t.matches('[data-step]')) set({ step: S.step === t.dataset.step ? null : t.dataset.step });
    else if (t.matches('[data-shot]')) { const [n, k] = t.dataset.shot.split('|'); openViewer(Number(n), k); }
    else if (t.matches('[data-act=gallery]')) { const L = shotList(); if (L.length) openViewer(L[0].n, L[0].k); }
    else if (t.matches('[data-act=theme]')) { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; save('pqa-report-theme', root.dataset.theme); sync(); }
    else if (t.matches('[data-colact]')) { set({ hidden: t.dataset.colact === 'all' ? new Set() : new Set([...S.hidden, ...REDUNDANT]) }); popSync(); }
    else if (t.matches('[data-cfopen]')) cfOpen(t, t.dataset.cfopen);
    else if (t.matches('[data-cfapply]')) cfApply();
    else if (t.matches('[data-cfcancel]')) cfp.hidePopover();
    else if (t.matches('[data-cfdel]')) set({ cf: S.cf.filter((_, i) => i !== Number(t.dataset.cfdel)) });
    else if (t.matches('[data-cfclear]')) set({ cf: [] });
    else if (t.matches('[data-cfq]')) { const s = t.dataset.cfq, at = s.indexOf('|'); set({ cf: [...S.cf, { k: s.slice(0, at), op: 'eq', v: s.slice(at + 1) }] }); }
    else if (t.matches('[data-ftab]')) { FTAB = t.dataset.ftab; render(); }
    else { const n = Number(t.dataset.row); if (OPEN.has(n)) OPEN.delete(n); else OPEN.add(n); render(); }
  });
  document.addEventListener('change', (e) => { if (e.target.matches('[data-noempty]')) { NOEMPTY = e.target.checked; render(); } });
  document.addEventListener('input', (e) => { if (e.target.matches('[data-act=q]')) set({ q: e.target.value }); });
  document.addEventListener('keydown', (e) => {
    if (V.open) {
      if (e.key === 'ArrowLeft') vShow(VI - 1);
      else if (e.key === 'ArrowRight') vShow(VI + 1);
      else if (e.key === 'z' || e.key === 'Z') $('[data-vi]', V).classList.toggle('actual');
      return;
    }
    if (e.key === '/' && !e.target.closest('input,textarea,select')) { e.preventDefault(); $('[data-act=q]')?.focus(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.d-r')) { e.preventDefault(); e.target.click(); }
  });
  render();
  sync();
}

const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The page for `model`: { meta: { scenario, file, version, time }, cols: [{ k, label, g }],
 * rows: [{ n, v, d, s, f }] } (g: input | read | shot; d: text by column, s: image
 * data URLs by column, f: failures).
 */
export function reportHtml(model) {
  // "<" escaped: no value can end the script ("</script>") the data sits in.
  const json = JSON.stringify(model).replace(/</g, '\\u003c');
  const code = [blank, norm, isNum, toNum, cfMatch].map(String).join('\n') + `\n(${reportApp})();`;
  const title = `CSV Run Result${model.meta.scenario ? ` — ${model.meta.scenario}` : ''}`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(title)}</title><style>${REPORT_CSS}</style></head>
<body><div id="app"><noscript>This report needs JavaScript to show its rows.</noscript></div>
<script type="application/json" id="data">${json}</script>
<script>${code.replace(/<\/(script)/gi, '<\\/$1')}</script></body></html>`;
}
