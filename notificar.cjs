/* Envía la señal V4 al celular por ntfy (https://ntfy.sh). Lo ejecuta GitHub Actions.
   Uso: node notificar.cjs cierre|previo|prueba   (variable NTFY_TOPIC = canal secreto) */
require("./v4.js");
const V4 = globalThis.V4, modo = process.argv[2] || "cierre", TOPIC = process.env.NTFY_TOPIC;
const APP = "https://elprofemar1401-afk.github.io/senales-v4/";
const nf = (x, d = 0) => x.toLocaleString("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d });
const px = (m, x) => nf(x, m === "BTC" ? 0 : 2);
const pc = x => (x >= 0 ? "+" : "-") + nf(Math.abs(x) * 100, 1) + " %";

function veredicto(x) {
  const n = Math.round(x.exp * 6), sube = x.reglas.filter(r => r.cambioHoy && r.on).length, baja = x.reglas.filter(r => r.cambioHoy && !r.on).length;
  if (sube && !baja) return n === sube ? "COMPRAR" : "COMPRAR MÁS";
  if (baja && !sube) return n === 0 ? "VENDER TODO" : "VENDER PARTE";
  if (sube && baja) return "AJUSTAR";
  return n > 0 ? "MANTENER" : "ESPERAR";
}
function proxCompra(x) {
  const nv = x.niveles, p = x.cierre, lv = x.reglas.filter(r => !r.on).map(r => r.id === "donchian" ? nv.donchian.techo : nv[r.id]);
  return lv.length ? Math.min(...lv) : null;
}
async function enviar(title, message, priority, tags) {
  if (!TOPIC) { console.log("(sin NTFY_TOPIC)\n" + title + "\n" + message); return; }
  const r = await fetch("https://ntfy.sh", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: TOPIC, title, message, priority, tags, click: APP }) });
  console.log("ntfy", r.status, await r.text());
  if (!r.ok) process.exit(1);
}

(async () => {
  if (modo === "prueba") return enviar("Prueba Señales V4", "Si ves esto, los avisos funcionan. Llegará uno cada día después de las 7 p. m.", 4, ["white_check_mark"]);
  const R = await V4.calcular();
  const cons = R.carteras.Conservadora.objetivoHoy;
  if (modo === "cierre") {
    const lineas = [], acciones = [];
    for (const m of V4.MON) {
      const x = R.monedas[m], v = veredicto(x), n = Math.round(x.exp * 6), pc4 = nf(n / 6 * 100), pcc = nf(cons[m] * 3 * 100);
      if (!["MANTENER", "ESPERAR"].includes(v)) acciones.push(`${v} ${m}`);
      let l = `${m} ${px(m, x.cierre)} → ${v}\n   ${n}/6 reglas · V4 ${pc4} % · Conservadora ${pcc} % de lo asignado a ${m}`;
      const pcmp = proxCompra(x); if (n < 6 && pcmp) l += `\n   Próxima compra si cierra sobre ${px(m, pcmp)} (${pc(pcmp / x.cierre - 1)})`;
      lineas.push(l);
    }
    const hay = acciones.length > 0;
    await enviar(hay ? `SEÑAL V4: ${acciones.join(" · ")}` : `V4 cierre ${R.monedas.BTC.fecha}: sin cambios`,
      lineas.join("\n") + "\n\nSolo simulación. Ejecuta, si quieres, antes de que avance mucho el precio.", hay ? 5 : 3, hay ? ["rotating_light"] : ["chart_with_upwards_trend"]);
  } else {   // previo: solo avisa si con el precio actual alguna moneda cambiaría al cierre
    const cambios = V4.MON.filter(m => R.monedas[m].provisional && Math.round(R.monedas[m].provisional.exp * 6) !== Math.round(R.monedas[m].exp * 6))
      .map(m => { const x = R.monedas[m], a = Math.round(x.exp * 6), b = Math.round(x.provisional.exp * 6);
        return `${m} a ${px(m, x.provisional.precio)}: cerraría con ${b}/6 reglas (hoy ${a}/6) → posible ${b > a ? "COMPRA" : "VENTA"}`; });
    if (cambios.length) await enviar("Posible señal V4 al cierre (7 p. m.)", cambios.join("\n") + "\n\nSe confirma solo al cierre diario.", 4, ["warning"]);
    else console.log("Sin cambios previstos");
  }
})().catch(e => { console.error(e); process.exit(1); });
