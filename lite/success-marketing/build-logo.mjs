// Tegner ikonet logo.svg fra ../marketing-logo.js, så S'ets form kun står ét sted.
// Kør: node lite/success-marketing/build-logo.mjs
import { writeFileSync } from "node:fs";
import { flat } from "../marketing-logo.js";

if (process.argv[1]?.endsWith("build-logo.mjs")) writeFileSync(new URL("logo.svg", import.meta.url), flat());
