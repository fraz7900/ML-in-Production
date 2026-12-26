// Review only: what the app draws as HTML, for measuring: letters times `scale` (not where the app forbids it), lines cut
// as `numberOfLines` cuts them, what takes a finger marked with data-tap.
import { StyleSheet } from "react-native";
import type { Drawn } from "./hands";

const PLAIN = ["flex", "flexGrow", "flexShrink", "fontWeight", "opacity", "zIndex"];
const PAIRS: Record<string, string[]> = {
  paddingVertical: ["padding-top", "padding-bottom"], paddingHorizontal: ["padding-left", "padding-right"],
  marginVertical: ["margin-top", "margin-bottom"], marginHorizontal: ["margin-left", "margin-right"],
};
const esc = (words: unknown): string => String(words).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const css = (style: unknown, scale: number): string =>
  Object.entries((StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>).flatMap(([name, given]) => {
    if (given === undefined || given === null) return [];
    const value = name === "fontSize" ? (given as number) * scale : given;
    const written = typeof value === "number" && !PLAIN.includes(name) ? `${value}px` : String(value);
    return (PAIRS[name] ?? [name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)]).map((one) => `${one}:${written}`);
  }).join(";");

export function shot(drawn: readonly Drawn[], scale = 1): string {
  let html = "";
  const open: number[] = [];
  let skip = Infinity;
  let inner: unknown;
  for (const { type, props, words, depth = 0 } of drawn) {
    if (depth > skip) continue;
    skip = Infinity;
    while (open.length > 0 && open[open.length - 1]! >= depth) {
      html += "</div>";
      open.pop();
    }
    inner = props.contentContainerStyle ?? inner;
    if (typeof type !== "string") continue;
    const tap = typeof props.onClick === "function" ? ` data-tap="${esc(props.accessibilityLabel ?? words)}"` : "";
    let style = props.style;
    if (type === "View" && inner !== undefined) {
      style = [inner, props.style];
      inner = undefined;
    }
    const limit = typeof props.maxFontSizeMultiplier === "number" ? props.maxFontSizeMultiplier : Infinity;
    const written = css(style, props.allowFontScaling === false ? 1 : Math.min(scale, limit));
    if (written.includes("display:none")) skip = depth;
    else if (type.endsWith("Text")) {
      const cut = typeof props.numberOfLines === "number" && props.numberOfLines > 0 ? `;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;-webkit-line-clamp:${props.numberOfLines}` : "";
      html += `<div dir="auto" class="t" style="${esc(written + cut)}">${esc(words)}</div>`;
      skip = depth;
    } else if (type.endsWith("TextInput")) {
      const value = String(props.value ?? "");
      html += `<div dir="auto" class="t" data-field="${esc(props.accessibilityLabel)}" style="${esc(written)}">${esc(value === "" ? (props.placeholder ?? " ") : value)}</div>`;
    } else if (type.endsWith("Switch")) html += `<div class="switch">${props.value === true ? "●" : "○"}</div>`;
    else {
      html += `<div${tap} style="${esc(written)}">`;
      open.push(depth);
    }
  }
  return html + "</div>".repeat(open.length);
}

/** Measured in the browser and written into #out: runs over the edge, low things to tap, words broken inside. */
const MEASURE = `
const out=[];
for(const p of document.querySelectorAll('.phone')){
 const r=p.getBoundingClientRect(), name=p.dataset.name;
 for(const e of p.querySelectorAll('div')){
  const b=e.getBoundingClientRect(); if(b.width===0)continue;
  if(b.right>r.right+1||b.left<r.left-1) out.push(name+' OVER EDGE by '+Math.round(b.right-r.right)+': '+(e.innerText||'').slice(0,50));
  if(e.dataset.tap!==undefined&&(b.height<47.5||b.width<44)) out.push(name+' SMALL TAP '+Math.round(b.width)+'x'+Math.round(b.height)+': '+e.dataset.tap.slice(0,40));
  if(e.dataset.field!==undefined){ const s=getComputedStyle(e), pad=parseFloat(s.paddingTop)+parseFloat(s.paddingBottom)+parseFloat(s.borderTopWidth)*2; const g=document.createRange(); g.selectNodeContents(e); const line=g.getClientRects()[0]; const lh=line?line.height:0; out.push(name+' FIELD '+e.dataset.field+' '+Math.round(b.height)+' high, a line '+lh.toFixed(1)+', lines to be seen '+((b.height-pad)/lh).toFixed(2)); }
  if(e.classList.contains('t')){
   const s=getComputedStyle(e), c=document.createElement('canvas').getContext('2d'); c.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;
   const room=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);
   for(const w of (e.innerText||'').split(/\\s+/)) if(c.measureText(w).width>room+1) out.push(name+' WORD BROKEN ('+Math.round(c.measureText(w).width)+' in '+Math.round(room)+'): '+w.slice(0,40));
   if(e.scrollHeight>e.clientHeight+2&&s.overflow==='hidden'&&!s.webkitLineClamp) out.push(name+' CUT: '+e.innerText.slice(0,40));
  }
 }
 for(const t of p.querySelectorAll('[data-tap]')){ const o=t.parentElement, s=getComputedStyle(o); if(s.borderRadius!=='24px'||o.children.length!==1)continue; const a=t.getBoundingClientRect(), b=o.getBoundingClientRect(); out.push(name+' TILE '+Math.round(b.width)+'x'+Math.round(b.height)+', takes a finger '+Math.round(a.width)+'x'+Math.round(a.height)+' = '+Math.round(100*a.width*a.height/b.width/b.height)+' %: '+t.dataset.tap.slice(0,20)); }
}
document.getElementById('out').textContent=[...new Set(out)].join('\\n');`;

export interface Phone { name: string; html: string; width: number; page: string; text: string }
export function book(phones: readonly Phone[]): string {
  return `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:12px;display:flex;flex-wrap:wrap;gap:12px;background:#888;font-family:Roboto,"Noto Sans",sans-serif;align-items:flex-start}
.phone,.phone div{display:flex;flex-direction:column;position:relative;box-sizing:border-box;border:0 solid;flex-shrink:0;min-width:0}
.phone .t{display:block;max-width:100%;overflow-wrap:anywhere;white-space:pre-wrap}</style>
${phones.map((one) => `<div class="phone" data-name="${esc(one.name)}" style="width:${one.width}px;background:${one.page};color:${one.text}">${one.html}</div>`).join("\n")}
<pre id="out" style="background:#fff;width:100%"></pre><script>${MEASURE}</script>`;
}
