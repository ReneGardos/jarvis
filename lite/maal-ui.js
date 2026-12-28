import { mmTilMeter } from "./maal.js";

export function renderMaal(container) {
  container.innerHTML = `
    <div class="card" style="max-width: 600px; margin: 20px auto; padding: 24px;">
      <h2>Lyn-omregner</h2>
      <p class="muted">Indtast millimeter, og se omregningen til meter med det samme.</p>
      <div class="row" style="margin-top: 16px;">
        <label style="display: block; font-weight: 600; margin-bottom: 8px;">Millimeter (mm)</label>
        <input id="mmInput" type="number" value="1000" style="width: 100%; padding: 12px; font-size: 18px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--text);" />
      </div>
      <div style="margin-top: 24px; text-align: center; padding: 20px; background: var(--line); border-radius: 12px;">
        <div class="muted" style="font-size: 14px; text-transform: uppercase; letter-spacing: 1px;">Resultat i meter</div>
        <div id="meterOutput" style="font-size: 48px; font-weight: 700; color: var(--accent); margin-top: 8px;">1 m</div>
      </div>
    </div>
  `;

  const input = container.querySelector("#mmInput");
  const output = container.querySelector("#meterOutput");

  const update = () => {
    const val = input.value;
    const m = mmTilMeter(val);
    output.textContent = `${m.toLocaleString("da-DK")} m`;
  };

  input.addEventListener("input", update);
  update();
}
