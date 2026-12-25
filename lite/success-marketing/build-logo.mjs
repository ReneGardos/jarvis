// Tegner logoet fra ../marketing-logo.js ind i logo.svg og i forsidens top, så der kun er ét logo at rette i.
// Kør: node lite/success-marketing/build-logo.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { logo } from "../marketing-logo.js";

export const icon = () => logo(64, "s", { full: false }).replace(/ class="mk-logo"/, "").replace(/ class="mk-[^"]*"/g, "").replace(/ class=""/g, "").replace(/\n\s*/g, "") + "\n";
export const hero = () => logo(760, "h", { on: [0, 3, 8, 11], live: true }).replace(/ width="760" height="760"/, "").replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true"').replace(/ class=""/g, "").replace(/\n\s*/g, "");
export const put = (html) => html.replace(/<!-- logo -->[\s\S]*?<!-- \/logo -->/, `<!-- logo -->${hero()}<!-- /logo -->`);

if (process.argv[1]?.endsWith("build-logo.mjs")) {
  const at = (f) => new URL(f, import.meta.url);
  writeFileSync(at("logo.svg"), icon());
  writeFileSync(at("index.html"), put(readFileSync(at("index.html"), "utf8")));
}
