// Adapts the saved probes to the new names, once. Only files of this scratch folder.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const change = (file, pairs) => {
  let text = readFileSync(join(here, file), "utf8");
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error(`${file}: ${text.split(from).length - 1} x ${from}`);
    text = text.split(from).join(to);
  }
  writeFileSync(join(here, file), text);
};
change("look-r1/draw.test.ts", [
  ['await press(profile, "Send");', 'await press(profile, "Send this question");'],
]);
change("look-r1/shot.ts", [
  // The tabs hold their words below a multiple of the size.
  ["const written = css(style, props.allowFontScaling === false ? 1 : scale);", "const limit = typeof props.maxFontSizeMultiplier === \"number\" ? props.maxFontSizeMultiplier : Infinity;\n    const written = css(style, props.allowFontScaling === false ? 1 : Math.min(scale, limit));"],
  // A field says how many of its lines can be seen.
  ["  if(e.classList.contains('t')){", "  if(e.dataset.field!==undefined){ const s=getComputedStyle(e), pad=parseFloat(s.paddingTop)+parseFloat(s.paddingBottom)+parseFloat(s.borderTopWidth)*2; const g=document.createRange(); g.selectNodeContents(e); const line=g.getClientRects()[0]; const lh=line?line.height:0; out.push(name+' FIELD '+e.dataset.field+' '+Math.round(b.height)+' high, a line '+lh.toFixed(1)+', lines to be seen '+((b.height-pad)/lh).toFixed(2)); }\n  if(e.classList.contains('t')){"],
]);
