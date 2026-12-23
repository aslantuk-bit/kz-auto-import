/* Ввоз авто в Казахстан — веб-версия. Данные: data.json, расчёт: calc.js (перенос calc.py). */
(async function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => (n == null || isNaN(n) ? "—" : Math.round(n).toLocaleString("ru-RU"));
  const mln = (n) => (n / 1e6).toFixed(1).replace(".", ",") + " млн";
  const pct = (n, d = 0) => (Number.isFinite(n) ? n.toFixed(d).replace(".", ",") + "%" : "—");
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  let data;
  try {
    const res = await fetch("data.json?v=1.8.2");
    if (!res.ok) throw new Error("HTTP " + res.status);
    data = await res.json();
  } catch (e) {
    document.getElementById("asof").textContent = "Не удалось загрузить ставки (data.json) — обновите страницу. Цифры на ней без данных неверны.";
    throw e;
  }
  const K = KZCalc.make(data.constants);
  const C = data.constants;
  const now = new Date(), TODAY = { y: now.getFullYear(), m: now.getMonth() + 1 };
  const dmy = (iso) => iso.split("-").reverse().join(".");
  $("#asof").textContent = `Ставки сверены ${dmy(data.asOf)} · МРП ${fmt(C.MRP)} тг · EUR ${C.EUR.toFixed(2).replace(".", ",")} тг на ${dmy(data.fxDate)}`;
  $("#asof-about").textContent = dmy(data.asOf);
  $("#asof-foot").textContent = `Ставки сверены ${dmy(data.asOf)}`;
  const stale = [];   // те же тексты, что calc.stale_notes
  if (TODAY.y > C.MRP_YEAR) stale.push(`Идёт ${TODAY.y} год, а расчёт — по МРП ${C.MRP_YEAR} года (${C.MRP} тг): сборы, утильсбор, порог акциза и ОГПО по МРП ${TODAY.y} года здесь не пересчитаны.`);
  if (Math.floor((Date.UTC(TODAY.y, TODAY.m - 1, now.getDate()) - Date.parse(data.fxDate)) / 864e5) > 30) stale.push(`Курсы валют старые — на ${dmy(data.fxDate)}: суммы в тенге могут заметно отличаться.`);
  if (Math.floor((Date.UTC(TODAY.y, TODAY.m - 1, now.getDate()) - Date.parse(data.asOf)) / 864e5) > 31) stale.push(`Ставки сверены ${dmy(data.asOf)}: с тех пор акты и ставки могли измениться.`);
  $("#stale").hidden = !stale.length;
  $("#stale").innerHTML = stale.map((t) => `<div class="flag">${esc(t)}</div>`).join("");

  const COMPONENTS = [
    ["duty", "Пошлина", "ЕТТ ЕАЭС (Решение № 80) или ставки РК по ВТО (Решение № 59)", "--s1"],
    ["etp", "Единая ставка физлица", "Решение Совета ЕЭК № 107, прил. 2, табл. 2", "--s2"],
    ["customs_fee", "Таможенный сбор", "ПП РК № 171: 6 МРП за декларацию", "--s3"],
    ["excise", "Акциз", "НК ст. 537: 100 тг/см³ свыше 3 000 см³; 10% от 18 000 МРП", "--s4"],
    ["vat", "НДС 16%", "НК ст. 503 (третьи страны — ст. 466, ЕАЭС — ст. 518)", "--s5"],
    ["abroad", "Платежи в Кыргызстане", "пошлина по ЕТТ, НДС 12% и сбор 0,4% при растаможке в КР", "--ink-3"],
    ["util", "Утильсбор", "Приказ МЭПР № 54 от 20.03.2026, прил. 4", "--s6"],
    ["reg_fee", "Сбор за регистрацию", "НК ст. 615 п. 3", "--s7"],
    ["docs", "Техпаспорт и номера", "НК ст. 667: 1,25 + 2,8 МРП", "--s8"],
  ];
  const ROUTES = [
    ["dt", "ДТ", "третьи", "Третьи страны · ДТ", "Юрлицо или физлицо, декларация на товары", "--s1"],
    ["ptd", "ПТД", "третьи", "Третьи страны · ПТД", "Физлицо, личное пользование, единая ставка", "--s2"],
    ["kg_ul", "ЕАЭС_ЮЛ", "третьи", "Через Кыргызстан · ЮЛ", "Растаможка в КР по ЕТТ, в РК — НДС 16% через ФНО 328.00", "--s3"],
    ["kg_fl", "ЕАЭС_ФЛ", "третьи", "Через Кыргызстан · ФЛ", "Растаможка в КР по ЕТТ с НДС 12%, в РК — утильсбор и регистрация", "--s4"],
    ["ru_ul", "ЕАЭС_ЮЛ", "РФ_РБ", "Россия/Беларусь · ЮЛ", "Машина с рынка России или Беларуси; утильсбор по коэффициенту 2", "--s5"],
    ["ru_fl", "ЕАЭС_ФЛ", "РФ_РБ", "Россия/Беларусь · ФЛ", "Машина с рынка России или Беларуси; утильсбор по коэффициенту 2", "--s6"],
  ].map(([id, mode, origin, label, who, color]) => ({ id, mode, origin, label, who, color }));
  const isRu = (r) => r.origin === "РФ_РБ";
  const FUEL = { "бензин": "Бензин", "дизель": "Дизель", "гибрид_двс": "Гибрид (мощнее ДВС)", "гибрид_эл": "Гибрид (мощнее электромотор)", "электро": "Электромобиль" };
  const engineLabel = (f, cc) => FUEL[f] + (f === "электро" ? "" : " " + (cc / 1000).toFixed(1).replace(".", ",") + " л");

  /* ---------- подсказка ---------- */
  const tip = $("#tip");
  document.addEventListener("mousemove", (e) => {
    const t = e.target.closest?.("[data-tip]");
    if (!t) { tip.hidden = true; return; }
    tip.innerHTML = t.getAttribute("data-tip");
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + "px";
    tip.style.top = (e.clientY + 16 + h > innerHeight ? e.clientY - h - 10 : e.clientY + 16) + "px";
  });
  const tipHtml = (title, lines) => `<div class="t">${esc(title)}</div>` + lines.map((l) => `<div>${l}</div>`).join("");

  /* ---------- графики ---------- */
  const ctx = document.createElement("canvas").getContext("2d");
  const textW = (s, size = 12) => { ctx.font = `${size}px ${getComputedStyle(document.body).fontFamily}`; return ctx.measureText(s).width; };
  const niceTicks = (max, n = 5) => {
    const raw = max / n, mag = 10 ** Math.floor(Math.log10(raw || 1)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const out = []; for (let v = 0; ; v += step) { out.push(+v.toFixed(6)); if (v >= max - 1e-9) break; } return out;
  };
  const tickLbl = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(".", ","));

  function stackedBars(el, rows, legendEl, unit = "млн тг") {
    const W = Math.max(el.clientWidth, 280), compact = W < 560, barH = 20, top = 4, axisH = 30;
    const rowH = compact ? 50 : 36;   // на узком экране подпись над баром
    const labW = compact ? 0 : Math.min(Math.max(...rows.map((r) => textW(r.label))) + 12, W * 0.42);
    const endW = Math.max(...rows.map((r) => textW(mln(r.total) + " тг"))) + 22;
    const plotW = W - labW - endW;
    const maxM = Math.max(...rows.map((r) => r.total)) / 1e6 || 1;
    const ticks = niceTicks(maxM), xmax = ticks[ticks.length - 1];
    const x = (m) => labW + (m / xmax) * plotW;
    const H = top + rows.length * rowH + axisH;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
    s += ticks.map((t) => `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${top + rows.length * rowH}" stroke="var(--grid)"/><text x="${x(t)}" y="${H - 12}" text-anchor="middle">${tickLbl(t)}</text>`).join("");
    s += `<text x="${labW + plotW / 2}" y="${H}" text-anchor="middle" style="fill:var(--ink-3)">${unit}</text>`;
    rows.forEach((r, i) => {
      const y = top + i * rowH + (compact ? rowH - barH - 6 : (rowH - barH) / 2);
      let acc = 0;
      s += compact
        ? `<text x="0" y="${y - 6}" class="lbl-strong">${esc(r.label)}</text>`
        : `<text x="${labW - 10}" y="${y + barH / 2 + 4}" text-anchor="end" class="lbl-strong">${esc(r.label)}</text>`;
      const parts = r.parts.filter((p) => p.value > 0);
      parts.forEach((p, j) => {
        const x0 = x(acc / 1e6), x1 = x((acc + p.value) / 1e6);
        acc += p.value;
        const w = Math.max(x1 - x0 - (j < parts.length - 1 ? 2 : 0), 1);
        const rx = j === parts.length - 1 ? 4 : 0;
        s += `<rect class="bar" x="${x0}" y="${y}" width="${w}" height="${barH}" rx="${rx}" fill="var(${p.color})" data-tip="${esc(tipHtml(r.label, [`${esc(p.label)}: <b>${fmt(p.value)} тг</b>`]))}"/>`;
        if (rx && w > 8) s += `<rect x="${x0}" y="${y}" width="${Math.min(w, 6)}" height="${barH}" fill="var(${p.color})" pointer-events="none"/>`;
      });
      s += `<text x="${x(acc / 1e6) + 6}" y="${y + barH / 2 + 4}">${mln(r.total)} тг</text>`;
    });
    el.innerHTML = s + "</svg>";
    if (legendEl) {
      const used = new Set(rows.flatMap((r) => r.parts.filter((p) => p.value > 0).map((p) => p.label)));
      legendEl.innerHTML = rows[0].parts.filter((p) => used.has(p.label)).map((p) => `<span><i style="background:var(${p.color})"></i>${esc(p.label)}</span>`).join("");
    }
  }

  function lineChart(el, xs, series, { yFmt = tickLbl, yTitle = "", rule = null, tipFmt = (v) => v } = {}, legendEl) {
    const W = Math.max(el.clientWidth, 300), H = 260, top = 18, bottom = 34;
    const all = series.flatMap((s) => s.values);
    const ticks = niceTicks(Math.max(...all) || 1), ymax = ticks[ticks.length - 1];
    const left = Math.max(...ticks.map((t) => textW(yFmt(t)))) + 12, right = Math.max(10, textW(String(xs[xs.length - 1])) / 2 + 4);
    const pw = W - left - right, ph = H - top - bottom;
    const x = (i) => left + (xs.length === 1 ? pw / 2 : (i / (xs.length - 1)) * pw);
    const y = (v) => top + ph - (v / ymax) * ph;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
    s += ticks.map((t) => `<line x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}" stroke="var(--grid)"/><text x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${yFmt(t)}</text>`).join("");
    const every = Math.ceil((xs.length * Math.max(...xs.map((v) => textW(String(v)))) + xs.length * 10) / pw);
    s += xs.map((v, i) => (i % every ? "" : `<text x="${x(i)}" y="${H - bottom + 18}" text-anchor="middle">${esc(v)}</text>`)).join("");
    if (yTitle) s += `<text x="${left}" y="10" style="fill:var(--ink-3)">${esc(yTitle)}</text>`;
    if (rule) s += `<line x1="${x(rule.index)}" x2="${x(rule.index)}" y1="${top}" y2="${top + ph}" stroke="var(--ink-3)" stroke-dasharray="4 4"/><text x="${x(rule.index) + 5}" y="${top + 10}" style="fill:var(--ink-3)">${esc(rule.label)}</text>`;
    series.forEach((se) => {
      s += `<polyline fill="none" stroke="var(${se.color})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${se.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}"/>`;
    });
    series.forEach((se) => {
      s += se.values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="var(${se.color})" stroke="var(--panel)" stroke-width="1.5"/><circle cx="${x(i)}" cy="${y(v)}" r="11" fill="transparent" data-tip="${esc(tipHtml(se.name, [`${esc(xs[i])}: <b>${tipFmt(v)}</b>`]))}"/>`).join("");
    });
    el.innerHTML = s + "</svg>";
    if (legendEl) legendEl.innerHTML = series.map((se) => `<span><i style="background:var(${se.color})"></i>${esc(se.name)}</span>`).join("");
  }

  function groupedBars(el, cats, series, legendEl) {
    const W = Math.max(el.clientWidth, 300), barH = 13, gap = 3, groupH = series.length * (barH + gap) + 12, axisH = 30;
    const labW = Math.max(...cats.map((c) => textW(c))) + 12;
    const endW = textW("00,0 млн") + 22, pw = W - labW - endW;
    const max = Math.max(...series.flatMap((s) => s.values)) / 1e6;
    const ticks = niceTicks(max), xmax = ticks[ticks.length - 1];
    const x = (m) => labW + (m / xmax) * pw;
    const H = cats.length * groupH + axisH;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
    s += ticks.map((t) => `<line x1="${x(t)}" x2="${x(t)}" y1="0" y2="${cats.length * groupH}" stroke="var(--grid)"/><text x="${x(t)}" y="${H - 12}" text-anchor="middle">${tickLbl(t)}</text>`).join("");
    s += `<text x="${labW + pw / 2}" y="${H}" text-anchor="middle" style="fill:var(--ink-3)">млн тг</text>`;
    cats.forEach((c, i) => {
      const y0 = i * groupH + 6;
      s += `<text x="${labW - 10}" y="${y0 + (series.length * (barH + gap)) / 2 + 3}" text-anchor="end" class="lbl-strong">${esc(c)}</text>`;
      series.forEach((se, j) => {
        const v = se.values[i], y = y0 + j * (barH + gap), w = Math.max(x(v / 1e6) - labW, v > 0 ? 2 : 0);
        s += `<rect x="${labW}" y="${y}" width="${w}" height="${barH}" rx="3" fill="var(${se.color})" data-tip="${esc(tipHtml(c, [`${esc(se.name)}: <b>${fmt(v)} тг</b>`]))}"/>`;
        s += `<text x="${labW + w + 5}" y="${y + barH - 2}">${mln(v)}</text>`;
      });
    });
    el.innerHTML = s + "</svg>";
    legendEl.innerHTML = series.map((se) => `<span><i style="background:var(${se.color})"></i>${esc(se.name)}</span>`).join("");
  }

  const partsOf = (r, withMarket = false) => {
    const p = COMPONENTS.map(([k, label, , color]) => ({ key: k, label, color, value: r[k] }));
    if (withMarket) {
      p.push({ key: "delivery", label: "Доставка до границы ЕАЭС", color: "--ink-2", value: r.delivery });
      p.push({ key: "market", label: "Рыночные расходы (оценка)", color: "--ink-3", value: r.market });
    }
    return p;
  };

  /* ---------- вкладки ---------- */
  const tabs = [...document.querySelectorAll("nav.tabs button")];
  function showTab(name, push = true) {
    if (!tabs.some((b) => b.dataset.tab === name)) name = "calc";
    tabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
    document.querySelectorAll("main section").forEach((s) => (s.hidden = s.id !== name));
    if (push && location.hash.split("?")[0] !== "#" + name) history.replaceState(null, "", "#" + name);
    render[name]?.();
  }
  tabs.forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  addEventListener("hashchange", () => showTab(location.hash.slice(1).split("?")[0] || "calc", false));

  /* ---------- калькулятор ---------- */
  const yearSel = $("#year"), monthSel = $("#month");
  for (let y = TODAY.y; y >= 1995; y--) yearSel.add(new Option(y, y));
  for (let m = 1; m <= 12; m++) monthSel.add(new Option(m, m));
  yearSel.value = 2022; monthSel.value = 6;
  const KOL = data.kolesa || { models: {} };
  Object.entries(KOL.models).sort((a, b) => a[1].name.localeCompare(b[1].name)).forEach(([slug, m]) => $("#model").add(new Option(m.name, slug)));
  Object.keys(C.OGPO_TERR).forEach((name) => $("#region").add(new Option(name, name)));
  $("#region").value = C.OGPO_REGION;
  let selectedRoute = null;

  // Ссылка на расчёт: #calc?p=15000&d=2000&c=EUR&f=бензин&v=2000&y=2022&m=6&mk=1&r=г. Алматы (r — с версии 1.8.0)
  // (в ссылках до версии 1.2.0 параметра d нет: доставка тогда была внутри цены, поэтому d = 0)
  const [hashTab, hashQuery] = location.hash.slice(1).split("?");
  if (hashQuery) {
    const q = new URLSearchParams(hashQuery);
    // чужое значение списка из ссылки (валюта, год…) оставляло бы поле пустым и давало NaN во всех суммах
    const set = (id, v) => { const el = $("#" + id); if (v != null && (!el.options || [...el.options].some((o) => o.value === String(v)))) el.value = v; };
    set("price", q.get("p")); set("deliv", q.get("d") ?? 0); set("cur", q.get("c")); set("fuel", q.get("f")); set("cc", q.get("v"));
    set("year", q.get("y")); set("month", q.get("m")); set("model", q.get("md")); $("#market").checked = q.get("mk") === "1";
    if (q.get("r") && C.OGPO_TERR[q.get("r")] != null) $("#region").value = q.get("r");
  }

  // Последний расчёт хранится в браузере: после перезагрузки страницы поля заполнены теми же значениями.
  // Ссылка на расчёт (#calc?…) важнее сохранённого.
  const STORE = "kzai.calc.v1", FIELDS = ["price", "deliv", "cur", "fuel", "cc", "year", "month", "model", "region"];
  if (!hashQuery) {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || "null");
      if (s) {
        FIELDS.forEach((id) => { if (s[id] != null && [...($("#" + id).options || [{ value: s[id] }])].some((o) => o.value == s[id])) $("#" + id).value = s[id]; });
        $("#market").checked = !!s.market; $("#show-ru").checked = !!s.showRu;
      }
    } catch { /* хранилище недоступно — начнём с исходных значений */ }
  }
  function saveCar() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...Object.fromEntries(FIELDS.map((id) => [id, $("#" + id).value])),
        market: $("#market").checked, showRu: $("#show-ru").checked }));
    } catch { /* приватный режим и т. п. */ }
  }

  function readCar() {
    const price = Math.max(+$("#price").value || 0, 0), deliv = Math.max(+$("#deliv").value || 0, 0);
    const cur = $("#cur").value, fuel = $("#fuel").value;
    const ev = fuel === "электро";
    $("#cc").disabled = ev;
    const cc = ev ? 0 : Math.max(Math.round(+$("#cc").value || 0), 0);
    const y = +yearSel.value, m = +monthSel.value;
    const months = (TODAY.y - y) * 12 + (TODAY.m - m) - (now.getDate() < 15 ? 1 : 0);   // как в приложении
    const toEur = (x) => (x * data.fx[cur]) / data.fx.EUR;
    return { priceEur: toEur(price), delivEur: toEur(deliv), price, deliv, cur, fuel, cc, age: Math.max(Math.floor(months / 12), 0), ageReg: TODAY.y - y, y, m, region: $("#region").value };
  }

  function renderCalc() {
    const car = readCar(), market = $("#market").checked, key = market ? "total_market" : "total";
    const need = car.priceEur <= 0 || (car.fuel !== "электро" && car.cc <= 0);
    $("#need").hidden = !need;
    $("#need").textContent = need ? "Укажите цену покупки и объём двигателя — без них суммы ниже неверны." : "";
    const rows = ROUTES.map((r) => ({ ...r, ...K.calc({ price_eur: car.priceEur, delivery_eur: car.delivEur, fuel: car.fuel, cc: car.cc, age: car.age, mode: r.mode, origin: r.origin, age_reg: car.ageReg, region: car.region }) }));
    const ok = rows.filter((r) => !r.blocked);
    const pool = ok.length ? ok : rows;
    const best = pool.reduce((a, b) => (b[key] < a[key] ? b : a), pool[0]);
    if (!selectedRoute || !rows.some((r) => r.id === selectedRoute)) selectedRoute = best.id;
    $("#best").innerHTML = `Дешевле всего: <b>${esc(best.label)}</b> — ${esc(best.who[0].toLowerCase() + best.who.slice(1))}.`;
    $("#best-total").innerHTML = `${fmt(best[key])}<small>тг</small>`;
    $("#best-share").textContent = pct((100 * best[key]) / best.value_kzt);
    const dt = rows.find((x) => x.id === "dt");
    const tp = KZTips.forCar(K, C, { price_eur: car.priceEur, deliv_eur: car.delivEur, fuel: car.fuel, cc: car.cc, age: car.age,
      age_reg: car.ageReg, year: car.y, month: car.m, today_year: TODAY.y, today_month: TODAY.m });
    renderTips(tp.general);
    renderKolesa($("#model").value, car.y, best);
    $("#ages").textContent = `Цена покупки ${fmt(best.value_kzt)} тг (${fmt(car.priceEur)} €), таможенная стоимость по ДТ с доставкой — ${fmt(dt.customs_value)} тг. Для таможни машине ${car.age} полных лет, для сбора за регистрацию — ${car.ageReg} (считается «включая год выпуска»).`;

    const showRu = $("#show-ru").checked;
    const plot = rows.filter((r) => showRu || !isRu(r));
    stackedBars($("#cmp-chart"), plot.map((r) => ({ label: r.label, total: r[key], parts: partsOf(r, market) })), $("#cmp-legend"));
    $("#ru-note").textContent = showRu ? "" : "Россия/Беларусь: " + rows.filter(isRu).map((r) => `${r.label.split(" · ")[1]} — ${mln(r[key])} тг`).join("; ") + ". Утильсбор по коэффициенту 2 сжимает остальные бары, поэтому скрыт.";

    const head = ["Маршрут", "Итого, тг", "От стоимости", "Как сэкономить", "Пошлина / ЕТП", "НДС", "Акциз", "Утильсбор", "Сбор за регистрацию", "Налог на транспорт в год", "Ограничения"];
    $("#cmp-table").innerHTML = `<thead><tr>${head.map((h, i) => `<th class="${i && i !== 3 && i < 10 ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>` +
      rows.map((r) => `<tr class="${r.blocked ? "blocked" : ""} ${r.id === best.id ? "is-best" : ""}"><td>${esc(r.label)}</td><td class="num"><b>${fmt(r[key])}</b></td><td class="num">${pct((100 * r[key]) / r.value_kzt)}</td><td class="tip-cell">${esc(tp.routes[r.id] || "")}</td><td class="num">${fmt(r.duty + r.etp)}</td><td class="num">${fmt(r.vat)}</td><td class="num">${fmt(r.excise)}</td><td class="num">${fmt(r.util)}</td><td class="num">${fmt(r.reg_fee)}</td><td class="num">${fmt(r.tax_year)}</td><td>${esc(r.flags.map((f) => f.split(" (")[0].split(":")[0]).join("; "))}</td></tr>`).join("") + "</tbody>";

    $("#route-seg").innerHTML = rows.map((r) => `<button type="button" data-route="${r.id}" aria-pressed="${r.id === selectedRoute}">${esc(r.label)}</button>`).join("");
    const r = rows.find((x) => x.id === selectedRoute);
    $("#route-who").textContent = r.who + (r.duty_basis !== "—" ? ` · ставка пошлины: ${r.duty_basis}` : "");
    const hint = tp.lines[r.id] || {};
    const lines = COMPONENTS.filter(([k]) => r[k] > 0).map(([k, label, norm]) => `<tr><td>${label}</td><td class="num">${fmt(r[k])}</td><td>${esc(norm)}</td><td class="tip-cell">${esc(hint[PY_KEY[k]] || "")}</td></tr>`);
    lines.push(`<tr class="total"><td>Итого обязательные</td><td class="num">${fmt(r.total)}</td><td></td><td class="tip-cell">${esc(tp.routes[r.id] || "")}</td></tr>`);
    if (market && r.delivery) lines.push(`<tr><td>Доставка и страховка до границы ЕАЭС</td><td class="num">${fmt(r.delivery)}</td><td>ваша сумма; по ДТ входит в таможенную стоимость (ТК ЕАЭС ст. 40)</td><td></td></tr>`);
    if (market) lines.push(`<tr><td>ОГПО на год</td><td class="num">${fmt(r.ogpo)}</td><td>Закон об ОГПО, ст. 19; ${esc(car.region)}, первый договор, водитель 25+ со стажем больше 2 лет</td><td></td></tr>`,
      `<tr><td>Прочие рыночные расходы (оценка)</td><td class="num">${fmt(r.market - r.ogpo)}</td><td>брокер, СВХ, СБКТС, ЭПТС, банк 0,5%, посредник за рубежом $500 — рыночные диапазоны</td><td></td></tr>`);
    $("#route-table").innerHTML = `<thead><tr><th>Платёж</th><th class="num">Сумма, тг</th><th>Норма</th><th>Как сэкономить</th></tr></thead><tbody>${lines.join("")}</tbody>`;
    $("#route-flags").innerHTML = r.flags.map((f) => `<div class="flag">${esc(f)}</div>`).join("");
    $("#route-tax").textContent = `После регистрации — налог на транспорт около ${fmt(r.tax_year)} тг в год (НК ст. 565).`;
  }
  const PY_KEY = { duty: "пошлина", etp: "ЕТП_СТП", customs_fee: "таможенный_сбор", excise: "акциз", vat: "НДС",
    abroad: "за_рубежом", util: "утильсбор", reg_fee: "сбор_первичная_регистрация", docs: "СРТС_и_номера" };
  const KIND = { "сейчас": ["✅", "можно сделать с этой машиной"], "выбор": ["🔁", "если выбирать машину или уточнить код"], "внимание": ["⚠️", "учесть"] };
  function renderKolesa(slug, year, best) {
    const el = $("#kolesa-box");
    el.hidden = !slug;
    if (!slug) return;
    const m = KOL.models[slug], y = m && m.years[String(year)];
    const url = `https://kolesa.kz/cars/${slug}/?year[from]=${year}&year[to]=${year}`;
    const title = `<div class="tips-title">Ввезти самому или купить в Казахстане — ${esc(m ? m.name : slug)} ${year} года</div>`;
    if (!y || (y.n || 0) < KOL.min) { el.innerHTML = title + `<p class="note" style="margin:0">На Kolesa мало объявлений этого года — сравнить не с чем. <a href="${url}" target="_blank" rel="noopener">Открыть выдачу</a></p>`; return; }
    const landed = best.value_kzt + best.total_market, diff = y.med - landed;
    const fig = (l, v) => `<div class="figure"><div class="label">${l}</div><div class="value" style="font-size:clamp(18px,2.6vw,24px)">${v}</div></div>`;
    el.innerHTML = title + `<div class="figures">${fig("Ввоз под ключ", mln(landed) + " тг")}${fig("Kolesa, медиана", mln(y.med) + " тг")}${fig(diff > 0 ? "Ввоз выгоднее" : "Купить здесь дешевле", mln(Math.abs(diff)) + " тг")}</div>` +
      `<p class="note" style="margin:6px 0 0">По ${y.n} объявлениям из ${fmt(y.found)}${y.v ? `, обычно ${y.v} л` : ""}${y.f ? `, ${y.f}` : ""}; разброс ${mln(y.p25)}–${mln(y.p75)} тг. Kolesa.kz на ${y.date || KOL.date ? dmy((y.date || KOL.date).slice(0, 10)) : "—"}. Цены объявлений — цены продавцов, торг обычно 5–10%; машины уже на учёте в РК. «Ввоз под ключ» — цена, доставка, все платежи и рыночные расходы по самому дешёвому маршруту. <a href="${url}" target="_blank" rel="noopener">Объявления на Kolesa</a></p>`;
  }

  function renderTips(items) {
    const el = $("#tips-best");
    el.hidden = !items.length;
    if (!items.length) return;
    const li = (t) => `<li><span class="tip-kind" title="${KIND[t.kind][1]}">${KIND[t.kind][0]}</span> ${esc(t.text)}</li>`;
    el.innerHTML = `<div class="tips-title">Как сэкономить на этой машине</div><ul>${items.slice(0, 5).map(li).join("")}</ul>` +
      (items.length > 5 ? `<details><summary>Ещё ${items.length - 5}</summary><ul>${items.slice(5).map(li).join("")}</ul></details>` : "") +
      `<p class="note" style="margin:6px 0 0">✅ можно сделать с этой машиной · 🔁 если выбирать машину или уточнить код · ⚠️ учесть. Порядок — по размеру выгоды.</p>`;
  }

  $("#route-seg").addEventListener("click", (e) => { const b = e.target.closest("button[data-route]"); if (b) { selectedRoute = b.dataset.route; renderCalc(); } });
  $("#car").addEventListener("input", () => { renderCalc(); saveCar(); });
  $("#show-ru").addEventListener("change", () => { renderCalc(); saveCar(); });
  $("#share").addEventListener("click", async () => {
    const c = readCar();
    const q = new URLSearchParams({ p: c.price, d: c.deliv, md: $("#model").value, c: c.cur, f: c.fuel, v: c.cc, y: c.y, m: c.m, mk: $("#market").checked ? 1 : 0, r: c.region });
    const url = location.origin + location.pathname + "#calc?" + q.toString();
    history.replaceState(null, "", "#calc?" + q.toString());
    try { await navigator.clipboard.writeText(url); $("#share-status").textContent = "Ссылка скопирована — по ней откроется этот же расчёт."; }
    catch { $("#share-status").textContent = url; }
  });


  /* ---------- грузовики, мото, спецтехника ---------- */
  const VH = KZVehicles.make(C), VK = KZVehicles.KINDS;
  const VH_ROUTE = { dt: "Третьи страны · ДТ", ptd: "Третьи страны · ПТД", ru_ul: "Россия/Беларусь · ЮЛ", ru_fl: "Россия/Беларусь · ФЛ" };
  const VH_LINES = [["пошлина", "Пошлина", "ЕТТ ЕАЭС (Решение № 80) или ставки РК по ВТО (Решение № 59)"],
    ["ЕТП_СТП", "Совокупный платёж (ПТД)", "Решение № 107, прил. 2, табл. 2, п. 1: пошлина по ЕТТ + НДС"],
    ["таможенный_сбор", "Таможенный сбор", "ПП РК № 171: 6 МРП"], ["НДС", "НДС 16%", "НК ст. 503"],
    ["утильсбор", "Утильсбор", "приказ МЭПР № 54, прил. 4 (мото и строительная техника не облагаются)"],
    ["сбор_первичная_регистрация", "Сбор за регистрацию", "НК ст. 615 п. 3"], ["СРТС_и_номера", "Техпаспорт и номера", "НК ст. 667"]];
  const vhGroups = [...new Set(Object.values(VK).map((v) => v[1]))];
  vhGroups.forEach((g) => $("#vh-group").add(new Option(g, g)));
  for (let y = TODAY.y; y >= 1990; y--) $("#vh-year").add(new Option(y, y));
  for (let m = 1; m <= 12; m++) $("#vh-month").add(new Option(m, m));
  $("#vh-year").value = TODAY.y - 4; $("#vh-month").value = 6;
  Object.keys(C.OGPO_TERR).forEach((name) => $("#vh-region").add(new Option(name, name)));
  $("#vh-region").value = C.OGPO_REGION;
  const VH_STORE = "kzai.veh.v1", VH_FIELDS = ["vh-group", "vh-kind", "vh-price", "vh-cur", "vh-deliv", "vh-year", "vh-month", "vh-mass", "vh-payload", "vh-cc", "vh-kw", "vh-region"];
  function fillKinds() {
    const g = $("#vh-group").value, cur = $("#vh-kind").value;
    $("#vh-kind").innerHTML = "";
    Object.entries(VK).filter(([, v]) => v[1] === g).forEach(([k, v]) => $("#vh-kind").add(new Option(v[0], k)));
    if ([...$("#vh-kind").options].some((o) => o.value === cur)) $("#vh-kind").value = cur;
  }
  let vhSaved = null;
  try { vhSaved = JSON.parse(localStorage.getItem(VH_STORE) || "null"); } catch { /* нет хранилища */ }
  if (vhSaved && vhGroups.includes(vhSaved["vh-group"])) $("#vh-group").value = vhSaved["vh-group"];
  fillKinds();
  if (vhSaved) {
    VH_FIELDS.forEach((id) => { const el = $("#" + id); if (vhSaved[id] != null && (!el.options || [...el.options].some((o) => o.value == vhSaved[id]))) el.value = vhSaved[id]; });
    $("#vh-eco4").checked = vhSaved.eco4 !== false; $("#vh-electric").checked = !!vhSaved.electric;
  }
  let vhRoute = null;
  function renderVehicles() {
    const kind = $("#vh-kind").value, fields = VK[kind][3];
    document.querySelectorAll("#veh [data-f]").forEach((el) => (el.hidden = !fields.includes(el.dataset.f)));
    $("#vh-region-f").hidden = VK[kind][1] === "Самоходная техника";
    const cur = $("#vh-cur").value, k = data.fx[cur] / data.fx.EUR, y = +$("#vh-year").value, mo = +$("#vh-month").value;
    const months = (TODAY.y - y) * 12 + (TODAY.m - mo) - (now.getDate() < 15 ? 1 : 0);
    const m = { kind, price_eur: (+$("#vh-price").value || 0) * k, age: Math.max(Math.floor(months / 12), 0), age_reg: TODAY.y - y,
      delivery_eur: (+$("#vh-deliv").value || 0) * k, mass: fields.includes("mass") ? +$("#vh-mass").value || 0 : 0,
      payload: fields.includes("payload") ? +$("#vh-payload").value || 0 : 0, cc: fields.includes("cc") ? Math.round(+$("#vh-cc").value || 0) : 0,
      kw: fields.includes("kw") ? +$("#vh-kw").value || 0 : 0, eco4: fields.includes("eco4") ? $("#vh-eco4").checked : true,
      electric: fields.includes("electric") ? $("#vh-electric").checked : false, mode: "ДТ", origin: "третьи", region: $("#vh-region").value };
    const need = m.price_eur <= 0 || (fields.includes("cc") && m.cc <= 0 && !m.electric);
    $("#vh-need").hidden = !need;
    $("#vh-need").textContent = need ? "Укажите цену покупки и объём двигателя — без них суммы ниже неверны." : "";
    const rows = VH.routesFor(m).map(([id, mode, origin]) => ({ id, label: VH_ROUTE[id], ...VH.calcMachine({ ...m, mode, origin }) }));
    const third = rows.filter((r) => (r.id === "dt" || r.id === "ptd") && !new RegExp(C.BLOCKING).test(r["примечания"]));
    const best = third.reduce((a, b) => (b["итого_обязательные"] < a["итого_обязательные"] ? b : a), third[0]);
    if (!vhRoute || !rows.some((r) => r.id === vhRoute)) vhRoute = best.id;
    $("#vh-best").innerHTML = `Дешевле всего из третьих стран: <b>${esc(best.label)}</b>. Регистрирует: ${esc(best["регистрирует"])}.`;
    $("#vh-total").innerHTML = `${fmt(best["итого_обязательные"])}<small>тг</small>`;
    $("#vh-tax").innerHTML = `${fmt(best["налог_на_транспорт_год"])}<small>тг</small>`;
    $("#vh-ages").textContent = `Для таможни технике ${m.age} полных лет, для сбора за регистрацию — ${m.age_reg} (включая год выпуска).`;
    const tp = VH.tips(m, TODAY.y), box = $("#vh-tips");
    box.hidden = !tp.length;
    box.innerHTML = `<div class="tips-title">Как сэкономить на этой технике</div><ul>${tp.map((t) => `<li>${esc(t.text)}</li>`).join("")}</ul>`;
    $("#vh-table").innerHTML = `<thead><tr><th>Маршрут</th><th class="num">Итого, тг</th><th class="num">С доставкой и услугами</th><th class="num">Пошлина / СТП</th><th class="num">НДС</th><th class="num">Утильсбор</th><th class="num">Сбор за регистрацию</th><th>Примечания</th></tr></thead><tbody>` +
      rows.map((r) => `<tr class="${r.id === best.id ? "is-best" : ""}"><td>${esc(r.label)}</td><td class="num"><b>${fmt(r["итого_обязательные"])}</b></td><td class="num">${fmt(r["итого_с_рыночными"])}</td><td class="num">${fmt(r["пошлина"] + r["ЕТП_СТП"])}</td><td class="num">${fmt(r["НДС"])}</td><td class="num">${fmt(r["утильсбор"])}</td><td class="num">${fmt(r["сбор_первичная_регистрация"])}</td><td class="tip-cell">${esc(r["примечания"])}</td></tr>`).join("") + "</tbody>";
    $("#vh-seg").innerHTML = rows.map((r) => `<button type="button" data-route="${r.id}" aria-pressed="${r.id === vhRoute}">${esc(r.label)}</button>`).join("");
    const r = rows.find((x) => x.id === vhRoute);
    $("#vh-who").textContent = `Ставка пошлины: ${r["ставка_пошлины"]} · регистрирует ${r["регистрирует"]}`;
    $("#vh-lines").innerHTML = `<thead><tr><th>Платёж</th><th class="num">Сумма, тг</th><th>Норма</th></tr></thead><tbody>` +
      VH_LINES.filter(([key]) => r[key] > 0).map(([key, label, norm]) => `<tr><td>${label}</td><td class="num">${fmt(r[key])}</td><td>${esc(norm)}</td></tr>`).join("") +
      `<tr class="total"><td>Итого обязательные</td><td class="num">${fmt(r["итого_обязательные"])}</td><td></td></tr><tr><td>Доставка и рыночные расходы (оценка)</td><td class="num">${fmt(r["доставка_кзт"] + r["рыночные_оценка"])}</td><td>доставка; брокер, СВХ, СБКТС или сертификат, ОГПО, банк 0,5%, посредник за рубежом $500</td></tr></tbody>`;
    $("#vh-flags").innerHTML = r["примечания"].split("; ").filter(Boolean).map((f) => `<div class="flag">${esc(f)}</div>`).join("");
    try { localStorage.setItem(VH_STORE, JSON.stringify({ ...Object.fromEntries(VH_FIELDS.map((id) => [id, $("#" + id).value])), eco4: $("#vh-eco4").checked, electric: $("#vh-electric").checked })); } catch { /* нет хранилища */ }
  }
  $("#vh-group").addEventListener("change", () => { fillKinds(); renderVehicles(); });
  $("#veh").addEventListener("input", (e) => { if (e.target.id !== "vh-group") renderVehicles(); });
  $("#vh-seg").addEventListener("click", (e) => { const b = e.target.closest("button[data-route]"); if (b) { vhRoute = b.dataset.route; renderVehicles(); } });

  /* ---------- термины ---------- */
  /* ---------- что выгодно ввезти ---------- */
  const DL = data.deals || { rows: [], summary: [] };
  const dlCats = [...new Set(DL.summary.map((r) => r.категория))];
  let dlCat = dlCats[0];
  const signed = (n) => `<span class="${n > 0 ? "gain" : "loss"}">${n > 0 ? "+" : "−"}${mln(Math.abs(n))}</span>`;
  function renderDeals() {
    const routes = Object.values(DL.routes || {}).map((r) => r.name).join(", ");
    $("#dl-meta").textContent = `Kolesa.kz на ${DL.date ? DL.date.slice(0, 10).split("-").reverse().join(".") : "—"}; за рубежом: ${routes}. В расчёт берутся модель и год, где и там, и на Kolesa не меньше ${DL.reliable} объявлений${DL.reliable_other ? ` (мотоциклы и спецтехника: за рубежом от ${DL.reliable_other[0]}, на Kolesa от ${DL.reliable_other[1]} — объявлений меньше, цифры ориентировочные)` : ""}.`;
    $("#dl-cat").innerHTML = dlCats.map((c) => `<button type="button" data-cat="${esc(c)}" aria-pressed="${c === dlCat}">${esc(c)}</button>`).join("");
    const sum = DL.summary.filter((r) => r.категория === dlCat);
    $("#dl-sum").innerHTML = `<thead><tr><th>Модель</th><th>Откуда</th><th class="num">В плюсе</th><th class="num">Медиана выгоды</th><th class="num">Лучший год</th><th class="num">Ввоз / Kolesa</th></tr></thead><tbody>` +
      sum.map((r) => `<tr><td>${esc(r.модель)}</td><td>${esc(r.страна)}</td><td class="num">${r.в_плюсе} из ${r.годов}</td><td class="num">${signed(r.медиана_выгоды_кзт)}</td><td class="num">${r.лучший_год}: ${signed(r.лучшая_выгода_кзт)}</td><td class="num">${mln(r.лучший_итого_кзт)} / ${mln(r.лучший_kolesa_кзт)}</td></tr>`).join("") + "</tbody>";
    const pos = $("#dl-pos").checked;
    const rows = DL.rows.filter((r) => r.категория === dlCat && (!pos || r.выгода_кзт > 0));
    $("#dl-rows").innerHTML = `<thead><tr><th>Модель</th><th class="num">Год</th><th>Откуда</th><th>Что</th><th class="num">Цена там</th><th class="num">Платежи</th><th class="num">Доставка и услуги</th><th class="num">Ввоз под ключ</th><th class="num">Kolesa</th><th class="num">Выгода</th></tr></thead><tbody>` +
      rows.map((r) => `<tr><td>${esc(r.модель)}</td><td class="num">${r.год}</td><td>${esc(r.страна)}</td><td>${esc(r.детали || "")}${r.режим ? ` · ${esc(r.режим)}` : ""}</td><td class="num">${mln(r.цена_там_кзт)}</td><td class="num">${mln(r.платежи_кзт)}</td><td class="num">${mln(r.доставка_и_услуги_кзт)}</td><td class="num">${mln(r.итого_ввоз_кзт)}</td><td class="num"><a href="${esc(r.kolesa_url)}" target="_blank" rel="noopener">${mln(r.kolesa_медиана)}</a></td><td class="num">${signed(r.выгода_кзт)} <span class="note">${r.выгода_pct > 0 ? "+" : ""}${String(r.выгода_pct).replace(".", ",")}%</span></td></tr>`).join("") + "</tbody>";
  }
  $("#dl-cat").addEventListener("click", (e) => { const b = e.target.closest("button[data-cat]"); if (b) { dlCat = b.dataset.cat; renderDeals(); } });
  $("#dl-pos").addEventListener("change", renderDeals);

  function renderGlossary() {
    const g = data.glossary;
    $("#gl-cmp").innerHTML = `<thead><tr><th></th><th>ДТ — декларация на товары</th><th>ПТД — пассажирская таможенная декларация</th></tr></thead><tbody>` +
      g.dt_vs_ptd.map(([k, dt, ptd]) => `<tr><td>${esc(k)}</td><td data-label="ДТ">${esc(dt)}</td><td data-label="ПТД">${esc(ptd)}</td></tr>`).join("") + "</tbody>";
    const groups = [...new Set(g.terms.map(([grp]) => grp))];
    $("#gl-terms").innerHTML = groups.map((grp) => `<details class="q"><summary>${esc(grp)}</summary><dl class="terms">${
      g.terms.filter(([x]) => x === grp).map(([, t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join("")}</dl></details>`).join("");
  }
  renderGlossary();

  /* ---------- как сэкономить ---------- */
  function renderSavings() {
    const d = data.savings;
    const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    const block = (b) => {
      if (b.t === "p") return `<p style="margin:0">${rich(b.text)}</p>`;
      if (b.t === "list") return `<ul class="findings">${b.items.map((x) => `<li>${rich(x)}</li>`).join("")}</ul>`;
      if (b.t === "steps") return `<ol class="steps">${b.items.map((x) => `<li><b>${rich(x.title)}</b> — ${rich(x.text)}</li>`).join("")}</ol>`;
      if (b.t === "figures") return `<div class="figures">${b.items.map(([l, v]) => `<div class="figure"><div class="label">${rich(l)}</div><div class="value" style="font-size:clamp(20px,3vw,26px)">${rich(v)}</div></div>`).join("")}</div>`;
      if (b.t === "note") return `<p class="note" style="margin:0">${rich(b.text)}</p>`;
      if (b.t === "warn") return `<div class="flag">${rich(b.text)}</div>`;
      if (b.t === "table") {
        const num = new Set(b.num || []);
        return (b.caption ? `<p class="note" style="margin:0">${rich(b.caption)}</p>` : "") +
          `<div class="table-wrap"><table><thead><tr>${b.head.map((h, i) => `<th class="${num.has(i) ? "num" : ""}">${rich(h)}</th>`).join("")}</tr></thead><tbody>` +
          b.rows.map((r) => `<tr>${r.map((c, i) => `<td class="${num.has(i) ? "num" : ""}">${rich(c)}</td>`).join("")}</tr>`).join("") + "</tbody></table></div>";
      }
      return "";
    };
    const toc = `<div class="card stack"><h2 class="section-title">Содержание</h2><ol class="toc">${d.sections.map((s) => `<li><button type="button" class="link" data-sv="${esc(s.id)}">${esc(s.title)}</button></li>`).join("")}</ol></div>`;
    $("#sv").innerHTML = toc + d.sections.map((s) => `<div class="card stack" id="sv-${esc(s.id)}"><h2 class="section-title">${esc(s.title)}</h2>${s.blocks.map(block).join("")}</div>`).join("") +
      `<p class="note">${rich(d.footer)}</p>`;
  }
  $("#sv").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-sv]");
    if (b) document.getElementById("sv-" + b.dataset.sv)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  /* ---------- аналитика ---------- */
  let grid = null;
  const S = C.SCENARIO;
  function buildGrid() {
    grid = [];
    for (const r of ROUTES) for (const [fuel, cc] of S.engines) for (const age of S.ages) for (const price of S.prices)
      grid.push({ route: r, engine: engineLabel(fuel, cc), fuel, cc, age, price, ...K.calc({ price_eur: price, delivery_eur: C.DELIVERY_EUR, fuel, cc, age, mode: r.mode, origin: r.origin, age_reg: null }) });
  }
  const anEngine = $("#an-engine"), anPrice = $("#an-price"), anAge = $("#an-age");
  S.engines.forEach(([f, cc]) => anEngine.add(new Option(engineLabel(f, cc), engineLabel(f, cc))));
  S.prices.forEach((p) => anPrice.add(new Option(fmt(p) + " €", p)));
  S.ages.forEach((a) => anAge.add(new Option(a, a)));
  anEngine.value = "Бензин 2,0 л"; anPrice.value = 15000; anAge.value = 4;
  $("#an-deliv").textContent = fmt(C.DELIVERY_EUR);

  function renderAnalytics() {
    if (!grid) buildGrid();
    const eng = anEngine.value, price = +anPrice.value, age = +anAge.value, showRu = $("#an-ru").checked;
    const routes = ROUTES.filter((r) => showRu || !isRu(r));
    const pick = (f) => grid.filter(f);
    const cur = pick((g) => g.engine === eng && g.price === price && g.age === age);
    const by = Object.fromEntries(cur.map((g) => [g.route.id, g]));
    const cheap = cur.filter((g) => !isRu(g.route) && !g.blocked).reduce((a, b) => (b.total < a.total ? b : a));
    const dtByAge = Object.fromEntries(pick((g) => g.engine === eng && g.price === price && g.route.id === "dt").map((g) => [g.age, g.total]));
    // что меняется по ДТ между 2 и 3 годами для выбранного двигателя — те же тексты, что ui/page_analytics.py
    const at = (a) => grid.find((g) => g.engine === eng && g.price === price && g.route.id === "dt" && g.age === a);
    const feeWas = Math.round(at(2).reg_fee / C.MRP), feeNow = Math.round(at(3).reg_fee / C.MRP);
    const dutyFree = at(2).duty === 0 && at(3).duty === 0;
    const duty = dutyFree ? "пошлина остаётся 0" : "пошлина переходит на ставки для б/у";
    $("#an-age-note").textContent = `С трёх лет сбор за первичную регистрацию — ${feeNow} МРП (${(feeNow * C.MRP / 1e6).toFixed(2).replace(".", ",")} млн тг) вместо ${feeWas} МРП. По ДТ ${duty}${dutyFree ? "" : " (по ставкам РК по ВТО — 15%)"}. ` +
      (at(3).fuel === "электро" ? "По ПТД электромобиль в любом возрасте облагается одинаково: пошлина 15% и НДС."
        : "По ПТД с трёх лет единая ставка считается от объёма, а не от цены, а старше 5 лет она выше (3,0–5,7 €/см³ вместо 1,5–3,6) — второй скачок на графике.");
    const f = [
      `Дешевле всего — <b>${esc(cheap.route.label)}</b>: ${mln(cheap.total)} тг против ${mln(by.dt.total)} тг по ДТ из третьих стран.`,
      `Из России или Беларуси та же машина обойдётся в <b>${mln(by.ru_fl.total)} тг</b> платежей — в ${Math.round(by.ru_fl.total / cheap.total)} раз больше, почти целиком утильсбор.`,
      `Переход машины из 2 в 3 года добавляет <b>${mln(dtByAge[3] - dtByAge[2])} тг</b> по ДТ: сбор за регистрацию растёт с ${feeWas} до ${feeNow} МРП, ${duty}.`,
      `ПТД для физлица здесь ${by.ptd.total < by.dt.total ? "дешевле" : "дороже"} ДТ на ${mln(Math.abs(by.ptd.total - by.dt.total))} тг${age >= 5 ? ", но старше 5 лет ЭПТС по ПТД не оформят" : ""}.`,
    ];
    $("#findings").innerHTML = f.map((x) => `<li>${x}</li>`).join("");

    stackedBars($("#an-struct"), routes.map((r) => ({ label: r.label, total: by[r.id].total, parts: partsOf(by[r.id]) })), $("#an-struct-legend"));

    const ages = S.ages;
    lineChart($("#an-age-chart"), ages, routes.map((r) => ({ name: r.label, color: r.color,
      values: ages.map((a) => grid.find((g) => g.route.id === r.id && g.engine === eng && g.price === price && g.age === a).total / 1e6) })),
      { yTitle: "млн тг", rule: { index: ages.indexOf(3), label: "3 года" }, tipFmt: (v) => fmt(v * 1e6) + " тг" }, $("#an-age-legend"));

    const prices = S.prices;
    lineChart($("#an-price-chart"), prices.map((p) => fmt(p) + " €"), routes.map((r) => ({ name: r.label, color: r.color,
      values: prices.map((p) => grid.find((g) => g.route.id === r.id && g.engine === eng && g.price === p && g.age === age).share_pct) })),
      { yTitle: "% от стоимости", yFmt: (v) => v + "%", tipFmt: (v) => pct(v) }, $("#an-price-legend"));

    // тепловая карта ПТД − ДТ
    const neg = cssVar("--div-neg"), neg2 = cssVar("--div-neg-2"), mid = cssVar("--div-mid"), pos2 = cssVar("--div-pos-2"), pos = cssVar("--div-pos");
    const cells = [];
    let lim = 0.001;
    for (const a of ages) for (const p of prices) {
      const pt = grid.find((g) => g.route.id === "ptd" && g.engine === eng && g.price === p && g.age === a);
      const dt = grid.find((g) => g.route.id === "dt" && g.engine === eng && g.price === p && g.age === a);
      const d = (pt.total - dt.total) / 1e6;
      cells.push({ a, p, d, na: a >= 5 });
      if (a < 5) lim = Math.max(lim, Math.abs(d));
    }
    const mix = (c1, c2, t) => { const h = (c) => c.match(/\w\w/g).map((x) => parseInt(x, 16)); const A = h(c1), B = h(c2); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(",")})`; };
    const color = (d) => { const t = Math.min(Math.abs(d) / lim, 1); return d < 0 ? (t < .5 ? mix(mid, neg2, t * 2) : mix(neg2, neg, (t - .5) * 2)) : (t < .5 ? mix(mid, pos2, t * 2) : mix(pos2, pos, (t - .5) * 2)); };
    const heat = $("#an-heat");
    heat.style.gridTemplateColumns = `auto repeat(${prices.length}, minmax(64px, 1fr))`;
    heat.innerHTML = `<div class="hdr">возраст</div>` + prices.map((p) => `<div class="hdr">${fmt(p)} €</div>`).join("") +
      ages.map((a) => `<div class="rowh">${a}</div>` + cells.filter((c) => c.a === a).map((c) => c.na
        ? `<div class="cell" style="background:var(--line-2);color:var(--ink-3)" data-tip="${esc(tipHtml(`${a} лет, ${fmt(c.p)} €`, ["ЭПТС по ПТД не оформят — сравнивать не с чем"]))}">нет ЭПТС</div>`
        : `<div class="cell" style="background:${color(c.d)};color:${Math.abs(c.d) > lim * 0.55 ? "#fff" : "var(--ink)"}" data-tip="${esc(tipHtml(`${a} лет, ${fmt(c.p)} €`, [`ПТД минус ДТ: <b>${(c.d >= 0 ? "+" : "") + c.d.toFixed(2).replace(".", ",")} млн тг</b>`]))}">${(c.d >= 0 ? "+" : "") + c.d.toFixed(1).replace(".", ",")}</div>`).join("")).join("");

    const e = pick((g) => g.route.id === "dt" && g.price === price && g.age === age).sort((a, b) => a.total - b.total);
    stackedBars($("#an-engines"), e.map((g) => ({ label: g.engine, total: g.total, parts: partsOf(g) })), $("#an-engines-legend"));

    const base = 50 * C.MRP;
    groupedBars($("#an-util"), ["Электромобиль", "до 1 000 см³", "1 001–2 000 см³", "2 001–3 000 см³", "свыше 3 000 см³"], [
      { name: "Другие страны и сборка РК", color: "--s1", values: [C.UTIL_EV["третьи"], ...C.UTIL_K1].map((k) => k * base) },
      { name: "Россия, Беларусь", color: "--s8", values: [C.UTIL_EV["РФ_РБ"], ...C.UTIL_K2].map((k) => k * base) },
    ], $("#an-util-legend"));
  }
  [anEngine, anPrice, anAge, $("#an-ru")].forEach((el) => el.addEventListener("change", renderAnalytics));

  /* ---------- база ставок ---------- */
  const blocks = [...new Set(data.rates.map((r) => r.block))].sort((a, b) => a.localeCompare(b, "ru"));
  blocks.forEach((b) => $("#r-block").add(new Option(b, b)));
  const range = (a, b, unit) => (a == null && b == null ? "" : a == null ? `до ${fmt(b)}${unit}` : b == null ? `от ${fmt(a)}${unit}` : `${fmt(a)}–${fmt(b)}${unit}`);
  const rateText = (r) => {
    const p = [];
    if (r.pct != null) p.push(pct(r.pct, r.pct % 1 ? 1 : 0));
    if (r.spec != null) p.push(`${String(r.spec).replace(".", ",")} ${r.spec_unit || ""}`.trim());
    if (r.mrp != null && r.block !== "Утилизационный платёж") p.push(`${String(r.mrp).replace(".", ",")} МРП`);
    if (r.coef != null) p.push(`коэфф. ${String(r.coef).replace(".", ",")}`);
    if (!p.length && r.rate_text) p.push(r.rate_text);
    return p.join(" · ");
  };
  let openRate = null;
  function renderRates() {
    const q = $("#r-q").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const block = $("#r-block").value, rel = $("#r-rel").value, cur = $("#r-cur").checked;
    const rows = data.rates.filter((r) => (!block || r.block === block) && (!rel || r.rel === rel) && (!cur || r.current === "да") &&
      (!q.length || q.every((w) => Object.values(r).join(" ").toLowerCase().includes(w))));
    $("#r-count").textContent = `Найдено ${rows.length} из ${data.rates.length}.`;
    const head = ["id", "Блок", "Платёж", "Категория ТС", "Двигатель", "Объём, см³", "Возраст, лет", "Ставка", "тг (2026)", "Дост."];
    $("#r-table").innerHTML = `<thead><tr>${head.map((h, i) => `<th class="${i === 8 ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>` +
      rows.map((r) => {
        let tr = `<tr data-id="${r.id}"><td>${r.id}</td><td>${esc(r.block)}</td><td>${esc(r.kind)}</td><td>${esc(r.category)}</td><td>${esc(r.fuel)}</td><td>${range(r.cc_from, r.cc_to, "")}</td><td>${range(r.age_from, r.age_to, "")}</td><td>${esc(rateText(r))}</td><td class="num">${r.kzt != null && !isNaN(+r.kzt) ? fmt(+r.kzt) : ""}</td><td><span class="chip rel-${esc(r.rel)}">${esc(r.rel)}</span></td></tr>`;
        if (r.id === openRate) {
          const dl = [["Этап", r.stage], ["Код ТН ВЭД", r.hs], ["Категория ЕЭК", r.eec], ["Субъект", r.subject], ["Происхождение", r.origin], ["Режим", r.regime],
            ["Минимум", r.minimum], ["Формула", r.formula], ["Действует", [r.from, r.to].filter(Boolean).join(" — ")], ["Примечание", r.note],
            ["Норма", [r.act, r.article].filter(Boolean).join(", ")]].filter(([, v]) => v);
          tr += `<tr class="detail"><td colspan="10"><dl>${dl.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}${r.url ? `<dt>Источник</dt><dd><a href="${esc(r.url)}" target="_blank" rel="noopener">открыть</a></dd>` : ""}</dl></td></tr>`;
        }
        return tr;
      }).join("") + "</tbody>";
  }
  $("#r-table").addEventListener("click", (e) => {
    if (e.target.closest("a") || e.target.closest("tr.detail")) return;
    const tr = e.target.closest("tr[data-id]"); if (!tr) return;
    openRate = openRate === tr.dataset.id ? null : tr.dataset.id; renderRates();
  });
  ["#r-q", "#r-block", "#r-rel", "#r-cur"].forEach((s) => $(s).addEventListener("input", renderRates));

  /* ---------- спорные и о данных ---------- */
  function renderQuestions() {
    $("#q-list").innerHTML = data.questions.map((q, i) => `<details class="q"><summary>${i + 1}. ${esc(q.q)}</summary><p><b>В чём неясность.</b> ${esc(q.issue)}</p><p><b>Как учтено.</b> ${esc(q.how)}</p>${q.pos ? `<p><b>Есть письменная позиция госоргана:</b> ${esc(q.pos)}.</p>` : ""}</details>`).join("");
  }
  function renderAbout() {
    $("#cond-table").innerHTML = `<thead><tr><th>Условие</th><th>Категория ТС</th><th>Норма</th><th>Дост.</th></tr></thead><tbody>` +
      data.conditions.map((c) => `<tr><td>${esc(c.what)}${c.note ? `<div class="note">${esc(c.note)}</div>` : ""}</td><td>${esc(c.category)}</td><td>${esc([c.act, c.article].filter(Boolean).join(", "))}</td><td><span class="chip rel-${esc(c.rel)}">${esc(c.rel)}</span></td></tr>`).join("") + "</tbody>";
    $("#src-table").innerHTML = `<thead><tr><th>Акт</th><th class="num">Записей</th><th>Блоки</th></tr></thead><tbody>` +
      data.sources.map((s) => `<tr><td>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.act)}</a>` : esc(s.act)}</td><td class="num">${s.n}</td><td>${esc(s.blocks)}</td></tr>`).join("") + "</tbody>";
  }

  const render = { calc: renderCalc, vehicles: renderVehicles, deals: renderDeals, savings: renderSavings, analytics: renderAnalytics, rates: renderRates, questions: renderQuestions, about: renderAbout };
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => render[tabs.find((b) => b.getAttribute("aria-selected") === "true").dataset.tab]?.(), 150); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => render.analytics && !$("#analytics").hidden && renderAnalytics());
  showTab(hashTab || "calc", false);
  document.fonts?.ready.then(() => render[tabs.find((b) => b.getAttribute("aria-selected") === "true").dataset.tab]?.());
})();
