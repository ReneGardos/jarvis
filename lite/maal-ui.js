import { mmTilMeter } from "./maal.js";

export function renderMaal(container) {
  container.innerHTML = `
    <div class="card maal-card">
      <h2>Lyn-omregner</h2>
      <p class="muted">Indtast millimeter, og se omregningen til meter med det samme.</p>
      <div class="row maal-row">
        <label class="maal-label" for="mmInput">Millimeter (mm)</label>
        <input id="mmInput" class="maal-input" type="number" value="1000" />
      </div>
      <div class="maal-output-box">
        <div class="muted maal-output-title">Resultat i meter</div>
        <div id="meterOutput" class="maal-output-val">1 m</div>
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
