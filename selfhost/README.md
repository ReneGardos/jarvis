# Jarvis AI-server

Din egen sprogmodel til Jarvis – intet tokenloft. Kør `./install.sh` og indsæt forbindelseskoden i Jarvis → Indstillinger → Egen AI-server.

Se den fulde vejledning: [docs/EGEN-AI-SERVER.md](../docs/EGEN-AI-SERVER.md)

- `install.sh` – opsætning, flytning, `--show`, `--stop`
- `docker-compose.yml` – Ollama, adgangsvagt, tunnel/Caddy
- `gate/server.mjs` – adgangsvagten (nøgle, CORS, hastighedsgrænse); tests: `node --test selfhost/gate/server.test.mjs`
