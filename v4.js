/* Motor V4 en JavaScript: réplica de reglas_v4.py y papel_diario.py (solo simulación).
   Lo usan la página y el service worker. */
(function (g) {
  const MON = ["BTC", "ETH", "SOL"], CAPITAL = 3000, INICIO = "2026-12-08", COSTO_LADO = 0.0015;
  const HOSTS = ["https://data-api.binance.vision", "https://api.binance.com", "https://api1.binance.com"];
  const NOMBRES = { sma50: "Precio sobre media 50 d", sma100: "Precio sobre media 100 d", sma200: "Precio sobre media 200 d",
    mom50: "Momentum 50 d", mom100: "Momentum 100 d", donchian: "Ruptura canal 55/20 d" };

  const CACHE = {};
  async function velas(sym, limit = 1000) {
    const k = CACHE[sym], now = Date.now();
    // reutiliza las velas 10 min mientras siga abierto el mismo día
    if (k && now - k.at < 600000 && k.data[k.data.length - 1].fin >= now) return k.data;
    let err;
    for (const h of HOSTS) {
      try {
        const r = await fetch(`${h}/api/v3/klines?symbol=${sym}&interval=1d&limit=${limit}`, { cache: "no-store" });
        if (!r.ok) throw new Error(h + " " + r.status);
        const raw = await r.json();
        const data = raw.map(k => ({ t: k[0], fecha: new Date(k[0]).toISOString().slice(0, 10), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], fin: k[6] }));
        CACHE[sym] = { at: now, data }; return data;
      } catch (e) { err = e; }
    }
    throw err;
  }

  const sma = (c, n) => c.map((_, i) => { if (i < n - 1) return NaN; let s = 0; for (let j = i - n + 1; j <= i; j++) s += c[j]; return s / n; });
  function atr(d, n = 14) {
    const a = 1 / n, out = []; let y = NaN;
    d.forEach((x, i) => {
      const pc = i ? d[i - 1].c : NaN;
      const tr = Math.max(x.h - x.l, isNaN(pc) ? -Infinity : Math.abs(x.h - pc), isNaN(pc) ? -Infinity : Math.abs(x.l - pc));
      y = i ? (1 - a) * y + a * tr : tr; out.push(i >= n - 1 ? y : NaN);
    });
    return out;
  }
  function volAnual(c) {
    const r = c.map((x, i) => i ? x / c[i - 1] - 1 : NaN);
    return r.map((_, i) => {
      if (i < 30) return NaN; const w = r.slice(i - 29, i + 1); const m = w.reduce((s, x) => s + x, 0) / 30;
      return Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / 29) * Math.sqrt(365);
    });
  }

  /* Estado 0/1 de las 6 reglas en cada día + niveles del último día (igual que reglas_v4.reglas). */
  function reglas(d) {
    const c = d.map(x => x.c), n = c.length, R = {}, niv = {};
    for (const p of [50, 100, 200]) {
      const m = sma(c, p); R["sma" + p] = c.map((x, i) => isNaN(m[i]) ? NaN : +(x > m[i])); niv["sma" + p] = m[n - 1];
    }
    for (const L of [50, 100]) { R["mom" + L] = c.map((x, i) => i < L ? NaN : +(x > c[i - L])); niv["mom" + L] = c[n - 1 - L]; }
    const a = atr(d), alto = [], bajo = [];
    for (let i = 0; i < n; i++) {
      alto.push(i < 55 ? NaN : Math.max(...d.slice(i - 55, i).map(x => x.h)));
      bajo.push(i < 20 ? NaN : Math.min(...d.slice(i - 20, i).map(x => x.l)));
    }
    let dentro = false, stop = -Infinity; R.donchian = [];
    for (let t = 0; t < n; t++) {
      if (dentro && (c[t] < bajo[t] || d[t].l <= stop)) dentro = false;
      else if (!dentro && c[t] > alto[t]) { dentro = true; stop = c[t] - 3 * a[t]; }
      R.donchian.push(+dentro);
    }
    niv.donchian = { techo: Math.max(...d.slice(n - 55).map(x => x.h)), piso: Math.min(...d.slice(n - 20).map(x => x.l)), stop: dentro ? stop : null };
    return { R, niv };
  }
  const CLAVES = ["sma50", "sma100", "sma200", "mom50", "mom100", "donchian"];
  const media6 = (R, i) => { let s = 0; for (const k of CLAVES) { if (isNaN(R[k][i])) return NaN; s += R[k][i]; } return s / 6; };

  /* Todo el cálculo: señales al último cierre, versión provisional con precio en vivo y carteras en papel. */
  async function calcular(vivo = {}, inicio = INICIO) {
    const ahora = Date.now(), D = {};
    await Promise.all(MON.map(async m => { D[m] = await velas(m + "USDT"); }));
    const out = { generado: ahora, monedas: {}, carteras: {} };
    const S = {}, V = {}, P = {};
    for (const m of MON) {
      const todo = D[m], cerr = todo.filter(x => x.fin < ahora), hoy = todo.find(x => x.fin >= ahora);
      const { R, niv } = reglas(cerr), n = cerr.length, c = cerr.map(x => x.c), vol = volAnual(c);
      S[m] = {}; V[m] = {}; P[m] = {};
      cerr.forEach((x, i) => { S[m][x.fecha] = media6(R, i); V[m][x.fecha] = vol[i]; P[m][x.fecha] = x.c; });
      const desde = k => { let i = n - 1; while (i > 0 && R[k][i - 1] === R[k][n - 1]) i--; return cerr[i].fecha; };
      // provisional: el día en curso como si cerrara al precio en vivo
      let prov = null;
      if (hoy) {
        const px = vivo[m] || hoy.c, h2 = { ...hoy, c: px, h: Math.max(hoy.h, px), l: Math.min(hoy.l, px) };
        const x2 = reglas([...cerr, h2]), r2 = x2.R;
        prov = { precio: px, reglas: Object.fromEntries(CLAVES.map(k => [k, r2[k][n]])), exp: media6(r2, n),
          niveles: { ...x2.niv, donchian: { ...niv.donchian, stop: r2.donchian[n] ? (niv.donchian.stop ?? x2.niv.donchian.stop) : null } } };
      }
      out.monedas[m] = {
        fecha: cerr[n - 1].fecha, cierre: c[n - 1], cierreAnterior: c[n - 2], apertura: hoy ? hoy.o : c[n - 1],
        exp: media6(R, n - 1), vol: vol[n - 1], niveles: niv, provisional: prov,
        reglas: CLAVES.map(k => ({ id: k, nombre: NOMBRES[k], on: R[k][n - 1] === 1, desde: desde(k), cambioHoy: R[k][n - 1] !== R[k][n - 2] })),
        serie: cerr.slice(-120).map(x => [x.fecha, x.c])
      };
      const hace = new Date(Date.parse(cerr[n - 1].fecha) - 365 * 864e5).toISOString().slice(0, 10), sm = simularMoneda(cerr, hace);
      out.monedas[m].hist = { curva: sm.curva.map(x => [x[0], x[3]]), marcas: sm.marcas, episodios: sm.episodios, nCerr: sm.nCerr, nGan: sm.nGan, final: sm.final, hold: sm.hold };
      // última entrada/salida completa en toda la historia disponible (≈ 1000 días)
      const todoH = simularMoneda(cerr, cerr[0].fecha);
      out.monedas[m].ultimoEpi = todoH.episodios.slice(-2);
      const pl = simularPlan(cerr), pl1 = simularPlan(cerr, hace);
      out.monedas[m].plan = { ...pl.hoy, ultimas: pl.ops.slice(-2), anio: { ops: pl1.ops, nCerr: pl1.nCerr, nGan: pl1.nGan, final: pl1.final, hold: pl1.hold } };
    }
    // pesos objetivo (papel_diario.pesos_por_dia)
    const fechas = Object.keys(S.BTC).filter(f => MON.every(m => !isNaN(S[m][f]))).sort();
    const peso = (k, f) => {
      const w = {};
      for (const m of MON) {
        if (k === "V4") w[m] = S[m][f] / 3;
        else { const v = V[m][f]; const esc = isNaN(v) ? NaN : Math.min(0.60 / v, 1); w[m] = S[m][f] * esc; }
      }
      if (k !== "V4") { const fil = S.BTC[f] >= 0.5 ? 1 : 0; w.ETH *= fil; w.SOL *= fil; for (const m of MON) w[m] /= 3; }
      for (const m of MON) w[m] = Math.round((isNaN(w[m]) ? 0 : w[m]) * 1e4) / 1e4;
      return w;
    };
    // simulación en papel desde INICIO (idéntica a papel_diario.main)
    const dias = fechas.filter(f => f >= inicio);
    for (const k of ["V4", "Conservadora"]) {
      const cart = { capital: CAPITAL, pesos: { BTC: 0, ETH: 0, SOL: 0 } }, diario = [], ops = [];
      dias.forEach((f, j) => {
        const antes = cart.capital, idx = fechas.indexOf(f), fa = fechas[idx - 1];
        if (j > 0) cart.capital *= 1 + MON.reduce((s, m) => s + cart.pesos[m] * (P[m][f] / P[m][fa] - 1), 0);
        const obj = peso(k, f), nuevos = {};
        for (const m of MON) nuevos[m] = (Math.abs(obj[m] - cart.pesos[m]) >= 0.02 || obj[m] === 0) ? obj[m] : cart.pesos[m];
        let costo = 0;
        for (const m of MON) {
          const dw = nuevos[m] - cart.pesos[m];
          if (Math.abs(dw) > 1e-9) {
            const monto = Math.abs(dw) * cart.capital, cst = monto * COSTO_LADO; costo += cst;
            ops.push({ fecha: f, moneda: m, op: dw > 0 ? "COMPRA" : "VENTA", precio: P[m][f], monto, costo, antes: cart.pesos[m], despues: nuevos[m], reglas: Math.round(S[m][f] * 6) });
          }
        }
        cart.capital -= costo; cart.pesos = nuevos;
        diario.push({ fecha: f, capital: cart.capital, ret: cart.capital / antes - 1, exp: MON.reduce((s, m) => s + nuevos[m], 0) });
      });
      // valor marcado al precio en vivo
      const ult = fechas[fechas.length - 1];
      const vivoRet = MON.reduce((s, m) => s + cart.pesos[m] * ((vivo[m] || P[m][ult]) / P[m][ult] - 1), 0);
      out.carteras[k] = { capital: cart.capital, pesos: cart.pesos, valorVivo: cart.capital * (1 + vivoRet), diario, ops, objetivoHoy: peso(k, ult) };
    }
    return out;
  }


  /* Historia larga (desde 2017) paginando de a 1000 velas. Solo velas cerradas. */
  const LARGO = {};
  async function velasLargas(sym) {
    if (LARGO[sym] && Date.now() - LARGO[sym].at < 3600000) return LARGO[sym].data;
    let out = [], start = 0;
    for (let k = 0; k < 6; k++) {
      let raw = null, err;
      for (const h of HOSTS) {
        try { const r = await fetch(`${h}/api/v3/klines?symbol=${sym}&interval=1d&limit=1000&startTime=${start}`); if (!r.ok) throw new Error(r.status); raw = await r.json(); break; } catch (e) { err = e; }
      }
      if (!raw) throw err;
      out = out.concat(raw.map(k => ({ t: k[0], fecha: new Date(k[0]).toISOString().slice(0, 10), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], fin: k[6] })));
      if (raw.length < 1000) break;
      start = raw[raw.length - 1][0] + 1;
    }
    out = out.filter(x => x.fin < Date.now());
    LARGO[sym] = { at: Date.now(), data: out }; return out;
  }

  /* Simulación de una moneda siguiendo la V4: exposición = reglas compradas / 6,
     cambios ejecutados al cierre con 0,15 % por lado. Devuelve curva, compras/ventas y operaciones por regla. */
  function simularMoneda(d, desde, capital = 1000) {
    const { R } = reglas(d), c = d.map(x => x.c), n = d.length;
    let i0 = d.findIndex(x => x.fecha >= desde); if (i0 < 1) i0 = 1;
    let eq = capital, hold = capital * (1 - COSTO_LADO), w = 0, pico = capital, dd = 0, costos = 0;
    const curva = [], marcas = [], ops = [], epi = [];
    const abiertas = {};
    for (let i = i0; i < n; i++) {
      const r = c[i] / c[i - 1] - 1;
      if (i > i0) { eq *= 1 + w * r; hold *= 1 + r; }
      const s = media6(R, i), nw = isNaN(s) ? 0 : s;
      if (Math.abs(nw - w) > 1e-9) {
        const cst = Math.abs(nw - w) * eq * COSTO_LADO; eq -= cst; costos += cst;
        marcas.push({ fecha: d[i].fecha, precio: c[i], tipo: nw > w ? "COMPRA" : "VENTA", de: Math.round(w * 6), a: Math.round(nw * 6) });
        if (w === 0 && nw > 0) epi.push({ entrada: d[i].fecha, pe: c[i], eq0: eq + cst, max: Math.round(nw * 6) });
        else if (nw === 0 && epi.length && !epi[epi.length - 1].salida) Object.assign(epi[epi.length - 1], { salida: d[i].fecha, ps: c[i], ret: eq / epi[epi.length - 1].eq0 - 1 });
        if (epi.length && !epi[epi.length - 1].salida) epi[epi.length - 1].max = Math.max(epi[epi.length - 1].max, Math.round(nw * 6));
        w = nw;
      }
      for (const k of CLAVES) {
        const on = R[k][i] === 1;
        if (on && !abiertas[k]) abiertas[k] = { regla: NOMBRES[k], entrada: d[i].fecha, pe: c[i] };
        else if (!on && abiertas[k]) { const a = abiertas[k]; ops.push({ ...a, salida: d[i].fecha, ps: c[i], ret: (c[i] * (1 - COSTO_LADO)) / (a.pe * (1 + COSTO_LADO)) - 1, dias: (Date.parse(d[i].fecha) - Date.parse(a.entrada)) / 864e5 }); delete abiertas[k]; }
      }
      pico = Math.max(pico, eq); dd = Math.min(dd, eq / pico - 1);
      curva.push([d[i].fecha, eq, hold, c[i]]);
    }
    let ph = 0, ddh = 0; for (const x of curva) { ph = Math.max(ph, x[2]); ddh = Math.min(ddh, x[2] / ph - 1); }
    const abiertasL = Object.values(abiertas).map(a => ({ ...a, ret: c[n - 1] / a.pe - 1 }));
    const ab = epi.length && !epi[epi.length - 1].salida ? epi[epi.length - 1] : null;
    if (ab) Object.assign(ab, { ret: eq / ab.eq0 - 1, abierta: true });
    const cerr = epi.filter(e => !e.abierta), gan = cerr.filter(o => o.ret > 0), per = cerr.filter(o => o.ret <= 0);
    const prom = a => a.length ? a.reduce((s, o) => s + o.ret, 0) / a.length : 0;
    return { curva, marcas, ops, abiertas: abiertasL, final: eq, hold, dd, ddHold: ddh, costos, expHoy: w,
      episodios: epi, nCerr: cerr.length, nGan: gan.length,
      acierto: cerr.length ? gan.length / cerr.length : 0, promGan: prom(gan), promPer: prom(per),
      mejor: cerr.reduce((m, o) => o.ret > (m?.ret ?? -1) ? o : m, null), peor: cerr.reduce((m, o) => o.ret < (m?.ret ?? 9) ? o : m, null),
      sumGan: gan.reduce((s, o) => s + o.ret, 0), sumPer: per.reduce((s, o) => s + o.ret, 0) };
  }


  /* ---------- PLAN POR OPERACIÓN (elegido por Marlon, réplica de plan_v4.py / laboratorio5_tecnico.simular) ----------
     COMPRA: reglas pasan de <=3 a >=4 al cierre; entra en la apertura siguiente.
     STOP: borde inferior de la zona de más volumen de 60 días bajo el cierre, -0,5 %; si no hay o queda sobre la entrada, entrada - 2 ATR;
           siempre al menos 1 ATR bajo la entrada. VENTA: reglas <= 2 (en la apertura siguiente) o toca el stop. Sin take profit. */
  function zonaVolumen(d, ventana = 60, bins = 24) {
    const out = d.map(() => NaN);
    for (let t = ventana; t < d.length; t++) {
      let mn = Infinity, mx = -Infinity; const p = [], w = [];
      for (let j = t - ventana + 1; j <= t; j++) { const tp = (d[j].h + d[j].l + d[j].c) / 3; p.push(tp); w.push(d[j].v || 0); mn = Math.min(mn, tp); mx = Math.max(mx, tp); }
      if (mx === mn) { mn -= 0.5; mx += 0.5; }
      const paso = (mx - mn) / bins, h = new Array(bins).fill(0);
      p.forEach((x, k) => { let b = Math.floor((x - mn) / paso); if (b >= bins) b = bins - 1; h[b] += w[k]; });
      let best = -1, bi = -1;
      for (let b = 0; b < bins; b++) { const sup = mn + (b + 1) * paso; if (sup <= d[t].c && h[b] > best) { best = h[b]; bi = b; } }
      if (bi >= 0) out[t] = mn + bi * paso;
    }
    return out;
  }
  function simularPlan(d, desde = null, capital = 1000) {
    const { R } = reglas(d), n = d.length, a = atr(d), zv = zonaVolumen(d).map(x => x * 0.995);
    const S = d.map((_, i) => media6(R, i));
    let caja = capital, uds = 0, pend = false, ps = false, dentro = false, stop = 0, ent = 0, i0 = 0, pico = capital, dd = 0, hold = null;
    const ops = [], curva = [];
    for (let t = 0; t < n; t++) {
      const activo = !desde || d[t].fecha >= desde;
      if (pend && !dentro && isFinite(a[t - 1])) {
        ent = d[t].o; let nivel = zv[t - 1];
        if (!isFinite(nivel) || nivel >= ent) nivel = ent - 2 * a[t - 1];
        stop = Math.min(nivel, ent - a[t - 1]);
        uds = caja * (1 - COSTO_LADO) / ent; caja = 0; dentro = true; i0 = t;
        ops.push({ entrada: d[t].fecha, pe: ent, stop, riesgo: (ent - stop) / ent, base: ent * (1 + COSTO_LADO) });
      }
      pend = false;
      if (dentro) {
        let px = null, mot = null;
        if (ps) { px = d[t].o; mot = "señal de venta"; } else if (d[t].o <= stop) { px = d[t].o; mot = "stop"; } else if (d[t].l <= stop) { px = stop; mot = "stop"; }
        ps = false;
        if (px != null) { caja = uds * px * (1 - COSTO_LADO); uds = 0; dentro = false; Object.assign(ops[ops.length - 1], { salida: d[t].fecha, ps: px, motivo: mot, ret: px * (1 - COSTO_LADO) / ops[ops.length - 1].base - 1 }); }
        else if (S[t] <= 2 / 6) ps = true;
      }
      const eq = caja + uds * d[t].c;
      if (activo) { if (hold == null) hold = capital / d[t].c; pico = Math.max(pico, eq); dd = Math.min(dd, eq / pico - 1); curva.push([d[t].fecha, eq, hold * d[t].c * (1 - COSTO_LADO), d[t].c]); }
      const compra = t > 0 && S[t] >= 4 / 6 && S[t - 1] <= 3 / 6 && activo;
      if (!dentro && compra && t + 1 < n) pend = true;
    }
    const ult = n - 1, compraHoy = n > 1 && !dentro && S[ult] >= 4 / 6 && S[ult - 1] <= 3 / 6;
    const ab = dentro ? ops[ops.length - 1] : null; if (ab) Object.assign(ab, { abierta: true, ret: d[ult].c / ab.base - 1 });
    // stop si se comprara en la próxima apertura (aprox. con el cierre de hoy)
    const p = d[ult].c; let st = isFinite(zv[ult]) && zv[ult] < p ? zv[ult] : p - 2 * a[ult]; st = Math.min(st, p - a[ult]);
    const vis = ops.filter(o => !desde || o.entrada >= desde), cerr = vis.filter(o => !o.abierta), gan = cerr.filter(o => o.ret > 0), per = cerr.filter(o => o.ret <= 0);
    let ph = 0, ddh = 0; for (const x of curva) { ph = Math.max(ph, x[2]); ddh = Math.min(ddh, x[2] / ph - 1); }
    const prom = v => v.length ? v.reduce((s, o) => s + o.ret, 0) / v.length : 0;
    return {
      hoy: { senal: compraHoy ? "COMPRAR" : dentro && S[ult] <= 2 / 6 ? "VENDER" : dentro ? "MANTENER" : "ESPERAR", reglas: Math.round(S[ult] * 6),
        enPosicion: dentro, entrada: ab, stopSiCompra: st, distStop: (p - st) / p, precio: p, fecha: d[ult].fecha },
      ops: vis, curva, final: curva.length ? curva[curva.length - 1][1] : capital, hold: curva.length ? curva[curva.length - 1][2] : capital, dd, ddHold: ddh,
      nCerr: cerr.length, nGan: gan.length, acierto: cerr.length ? gan.length / cerr.length : 0, promGan: prom(gan), promPer: prom(per),
      mejor: cerr.reduce((m, o) => o.ret > (m ? m.ret : -1) ? o : m, null), peor: cerr.reduce((m, o) => o.ret < (m ? m.ret : 9) ? o : m, null)
    };
  }

  /* Huella de la señal cerrada: si cambia, hay alerta. */
  const huella = r => MON.map(m => `${m}:${Math.round(r.monedas[m].exp * 6)}`).join("|") + "|" +
    ["V4", "Conservadora"].map(k => MON.map(m => r.carteras[k].pesos[m].toFixed(4)).join(",")).join("|");

  /* Estado compartido entre la página y el service worker (Cache API). */
  async function leer(clave) {
    try { const c = await caches.open("v4-estado"); const r = await c.match("/_estado/" + clave); return r ? await r.json() : null; } catch (e) { return null; }
  }
  async function guardar(clave, valor) {
    try { const c = await caches.open("v4-estado"); await c.put("/_estado/" + clave, new Response(JSON.stringify(valor))); } catch (e) {}
  }
  /* Compara con la última señal vista; devuelve el texto de la alerta o null. */
  async function revisarCambio(r) {
    const h = huella(r), prev = await leer("huella");
    await guardar("huella", { h, fecha: r.monedas.BTC.fecha, exp: Object.fromEntries(MON.map(m => [m, Math.round(r.monedas[m].exp * 6)])) });
    if (!prev || prev.h === h) return null;
    const partes = MON.filter(m => prev.exp[m] !== Math.round(r.monedas[m].exp * 6))
      .map(m => `${m} ${prev.exp[m]}/6 → ${Math.round(r.monedas[m].exp * 6)}/6`);
    const ops = ["V4", "Conservadora"].flatMap(k => r.carteras[k].ops.filter(o => o.fecha === r.monedas.BTC.fecha)
      .map(o => `${k}: ${o.op === "COMPRA" ? "compra" : "venta"} ${o.moneda} ${Math.round(o.monto)} USDT`));
    return { titulo: "Cambió la señal V4 al cierre del " + r.monedas.BTC.fecha, cuerpo: [...partes, ...ops].join(" · ") || "Cambió la distribución de las carteras." };
  }

  g.V4 = { simularPlan, zonaVolumen, velasLargas, simularMoneda, COSTO_LADO, leer, guardar, revisarCambio, MON, CAPITAL, INICIO, NOMBRES, CLAVES, calcular, reglas, velas, huella };
})(typeof self !== "undefined" ? self : globalThis);
