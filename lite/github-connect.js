// Forbind GitHub med ét tryk (Jarvis opretter sin egen GitHub-app). Bruges af Indstillinger og Udvikling.
import { github } from "./account.js";

/** Send manifestet til GitHub i et nyt vindue (eller åbn installationen, hvis appen allerede findes). */
export async function startGithubConnect(status = null) {
  if (status?.app && !status.installed && status.manage_url) {
    window.open(status.manage_url, "_blank", "noopener");
    return;
  }
  const r = await github.start();
  const f = document.createElement("form");
  f.method = "POST"; f.action = r.action; f.target = "_blank"; f.style.display = "none";
  const i = document.createElement("input"); i.type = "hidden"; i.name = "manifest"; i.value = r.manifest;
  f.appendChild(i); document.body.appendChild(f); f.submit(); f.remove();
}

export const githubStatus = () => github.status();
