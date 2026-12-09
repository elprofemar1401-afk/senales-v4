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
    const CAP = +(process.env.CAPITAL || 3000), monto = CAP / 3, lineas = [], acciones = [];
    for (const m of V4.MON) {
      const x = R.monedas[m], pl = x.plan, n = pl.reglas;
      let l = `${m} ${px(m, x.cierre)} → ${pl.senal} (${n}/6 reglas)`;
      if (pl.senal === "COMPRAR") { acciones.push("COMPRAR " + m);
        l += `\n   Entrada: en la apertura (≈ ${px(m, x.cierre)})\n   Stop: ${px(m, pl.stopSiCompra)} (${pc(-pl.distStop)})\n   Monto: ${nf(monto)} USDT · riesgo ${nf(monto * pl.distStop)} USDT\n   Sin take profit: vender cuando las reglas bajen a 2 o menos`; }
      else if (pl.senal === "VENDER") { acciones.push("VENDER " + m); l += `\n   Vender toda la posición en la apertura (entró el ${pl.entrada.entrada} a ${px(m, pl.entrada.pe)})`; }
      else if (pl.senal === "MANTENER") l += `\n   Dentro desde ${pl.entrada.entrada} a ${px(m, pl.entrada.pe)} · stop ${px(m, pl.entrada.stop)} · va ${pc(pl.entrada.ret)}`;
      else { const pcmp = proxCompra(x); if (n <= 3 && pcmp) l += `\n   Compra con 4 de 6 reglas (hoy ${n})`; }
      lineas.push(l);
    }
    const hay = acciones.length > 0;
    await enviar(hay ? `SEÑAL: ${acciones.join(" · ")}` : `Cierre ${R.monedas.BTC.fecha}: sin operaciones`,
      lineas.join("\n") + "\n\nSolo simulación. La entrada es en la apertura, justo después de las 7 p. m.", hay ? 5 : 3, hay ? ["rotating_light"] : ["chart_with_upwards_trend"]);
  } else {   // previo: solo avisa si con el precio actual alguna moneda cambiaría al cierre
    const cambios = V4.MON.map(m => { const x = R.monedas[m], pl = x.plan, a = pl.reglas, b = x.provisional ? Math.round(x.provisional.exp * 6) : a;
        const tipo = !pl.enPosicion && a <= 3 && b >= 4 ? "COMPRA" : pl.enPosicion && a > 2 && b <= 2 ? "VENTA" : null;
        return tipo && `${m} a ${px(m, x.provisional.precio)}: cerraría con ${b}/6 reglas (hoy ${a}/6) → posible ${tipo}`; }).filter(Boolean);
    if (cambios.length) await enviar("Posible señal V4 al cierre (7 p. m.)", cambios.join("\n") + "\n\nSe confirma solo al cierre diario.", 4, ["warning"]);
    else console.log("Sin cambios previstos");
  }
})().catch(e => { console.error(e); process.exit(1); });
