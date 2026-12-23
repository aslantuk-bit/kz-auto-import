/* Калькулятор платежей при ввозе легкового автомобиля в РК — перенос calc.py.
   Константы приходят из data.json (их источник — calc.py), здесь только логика.
   Сверка с Python на всех сценариях: node web/parity_test.mjs */
(function (root) {
  "use strict";

  function make(K) {
    const band = (v, edges) => { for (let i = 0; i < edges.length; i++) if (v <= edges[i]) return i; return edges.length; };
    const isEl = (t) => t === "гибрид_эл" || t === "электро";
    // маршрут «третьи страны → растаможка в КГ/АМ → РК»
    const transit = (c) => c.mode.startsWith("ЕАЭС") && c.origin === "третьи";
    const country = (c) => c.country || "КГ";
    // доставка из третьих стран: у ДТ, ПТД и растаможки в КГ/АМ; в таможенную стоимость — по ДТ и в КГ/АМ
    const delivery = (c) => (c.mode === "ДТ" || c.mode === "ПТД" || transit(c) ? c.delivery_eur || 0 : 0);
    const baseEur = (c) => c.price_eur + (c.mode === "ДТ" || transit(c) ? delivery(c) : 0);

    function dutyEtt(c) {
      const v = baseEur(c) * K.EUR;
      if (isEl(c.fuel)) return 0.15 * v;
      const ice = c.fuel === "дизель" ? "дизель" : "бензин";
      if (c.age < 3) return ice === "бензин" && c.cc > 2800 ? 0.125 * v : 0.15 * v;
      let mn, over7;
      if (ice === "бензин") { const b = band(c.cc, K.ETT_PETROL_EDGES); mn = K.ETT_PETROL_MIN_3_7[b]; over7 = K.ETT_PETROL_OVER7[b]; }
      else { const b = band(c.cc, K.ETT_DIESEL_EDGES); mn = K.ETT_DIESEL_MIN_3_7[b]; over7 = K.ETT_DIESEL_OVER7[b]; }
      if (c.age <= 7) return Math.max(0.20 * v, mn * c.cc * K.EUR);
      return over7 * c.cc * K.EUR;
    }

    function dutyWto(c) {   // null — позиции нет в перечне ВТО, применяется ЕТТ
      const v = baseEur(c) * K.EUR;
      if (isEl(c.fuel)) return 0;
      if (c.age < 3) return null;
      if (c.age <= 7) return 0.15 * v;
      if ((c.fuel === "бензин" || c.fuel === "гибрид_двс") && c.cc > 1500 && c.cc <= 3000)
        return Math.min(Math.max(0.5 * c.cc * K.EUR, 0.15 * v), 0.18 * v);
      return Math.max(0.15 * v, 0.6 * c.cc * K.EUR);
    }

    function etp(c) {
      if (c.fuel === "электро") { const duty = 0.15 * c.price_eur * K.EUR; return duty + K.VAT * (c.price_eur * K.EUR + duty); }
      if (c.age < 3) {
        for (const [limit, pct, mn] of K.PTD_NEW)
          if (limit === null || c.price_eur <= limit) return Math.max(pct * c.price_eur, mn * c.cc) * K.EUR;
      }
      const b = band(c.cc, K.PTD_EDGES);
      return (c.age <= 5 ? K.PTD_3_5[b] : K.PTD_OVER5[b]) * c.cc * K.EUR;
    }

    function abroad(c) {   // платежи в стране растаможки: пошлина по ЕТТ, НДС (только у физлица), сборы
      const a = K.ABROAD[country(c)], base = baseEur(c) * K.EUR, duty = dutyEtt(c);
      const evFree = c.fuel === "электро" && a["НДС_электро_до"] != null && c.age < a["НДС_электро_до"];
      const vat = evFree || c.mode === "ЕАЭС_ЮЛ" ? 0 : a["НДС"] * (base + duty);
      const eco = (a["эко"].find(([top]) => c.age <= top) || [0, 0])[1] * base;
      return { duty_abroad: duty, vat_abroad: vat, fees_abroad: a["сбор"] * base + eco };
    }

    function util(c) {
      if (c.fuel === "электро") return 50 * K.MRP * K.UTIL_EV[c.origin];
      const k = c.origin === "третьи" ? K.UTIL_K1 : K.UTIL_K2;
      return 50 * K.MRP * k[band(c.cc, K.UTIL_EDGES)];
    }

    const regAge = (c) => (c.age_reg == null ? c.age : c.age_reg);

    function regFee(c) {   // НК ст. 615 п. 3; происхождение не влияет
      const ev = c.fuel === "электро", a = regAge(c);
      if (a < 2) return 0.25 * K.MRP;
      if (a < 3) return (ev ? 25 : 50) * K.MRP;
      return (ev ? 250 : 500) * K.MRP;
    }

    function transportTax(c) {   // НК ст. 565, легковые
      if (c.fuel === "электро") return 0;
      const steps = [[1100, 1, null], [1500, 2, null], [2000, 3, 1500], [2500, 6, 2000],
                     [3000, 9, 2500], [4000, 15, 3000], [Infinity, 117, 4000]];
      let tax = 0;
      for (const [top, mrp, base] of steps) if (c.cc <= top) { tax = mrp * K.MRP + (base ? 7 * (c.cc - base) : 0); break; }
      const a = regAge(c);
      if (a > 20) tax *= 0.5; else if (a > 10) tax *= 0.7;
      return tax;
    }

    // ОГПО за год нового страхователя (водитель 25+, стаж больше 2 лет) — как calc.ogpo
    function ogpo(region, kind, years) {
      const terr = K.OGPO_TERR[region || K.OGPO_REGION] ?? K.OGPO_TERR[K.OGPO_REGION] ?? 1;
      return K.OGPO_BASE_MRP * K.MRP * terr * K.OGPO_TYPE[kind || "M1"] * ((years || 0) > K.OGPO_OLD_AFTER ? K.OGPO_OLD : 1) *
        (kind === "moto" ? 1 : K.OGPO_NEWCOMER);
    }

    function calc(c) {
      const v = c.price_eur * K.EUR;
      let base = baseEur(c) * K.EUR;
      const r = { duty: 0, duty_basis: "—", etp: 0, customs_fee: 0, excise_cc: 0, excise_lux: 0, vat: 0,
                  duty_abroad: 0, vat_abroad: 0, fees_abroad: 0 };
      if (transit(c)) {
        Object.assign(r, abroad(c));
        r.duty_basis = `ЕТТ в стране растаможки (${K.ABROAD[country(c)]["название"]})`;
        base += r.duty_abroad + r.fees_abroad;   // цена покупки у продавца в КГ/АМ
      }
      const exciseCc = c.fuel !== "электро" && c.cc > 3000 ? 100 * c.cc : 0;
      const lux = base >= K.LUX_THRESHOLD ? Math.max(0.10 * base - exciseCc, 0) : 0;
      if (c.mode === "ДТ") {
        const ett = dutyEtt(c), wto = dutyWto(c);
        if (wto !== null && wto <= ett) { r.duty = wto; r.duty_basis = "ВТО (Решение № 59)"; }
        else { r.duty = ett; r.duty_basis = "ЕТТ (Решение № 80)"; }
        r.customs_fee = K.CUSTOMS_FEE_MRP * K.MRP;
        r.excise_cc = exciseCc; r.excise_lux = lux;
        r.vat = K.VAT * (base + r.duty + exciseCc + lux);
      } else if (c.mode === "ПТД") {
        r.etp = etp(c);
        r.duty_basis = c.fuel === "электро" ? "СТП (ЕТТ + НДС)" : "ЕТП (Решение № 107)";
        r.excise_lux = lux;
      } else if (c.mode === "ЕАЭС_ЮЛ") {
        r.excise_cc = exciseCc; r.excise_lux = lux; r.vat = K.VAT * ((transit(c) ? base : v) + exciseCc + lux);
      } else if (c.mode === "ЕАЭС_ФЛ") {
        r.excise_lux = lux;
      } else throw new Error("режим " + c.mode);
      r.util = util(c);
      r.reg_fee = regFee(c);
      r.docs = (1.25 + 2.8) * K.MRP;
      r.excise = r.excise_cc + r.excise_lux;
      r.abroad = r.duty_abroad + r.vat_abroad + r.fees_abroad;
      r.total = r.duty + r.etp + r.customs_fee + r.excise_cc + r.excise_lux + r.vat + r.abroad + r.util + r.reg_fee + r.docs;
      r.ogpo = ogpo(c.region, "M1", regAge(c));
      let market = r.ogpo + (c.mode === "ДТ" || c.mode === "ПТД" ? K.MARKET["брокер"] + K.MARKET["СВХ"] : 0);
      if (c.mode === "ДТ" || c.mode === "ПТД") market += K.MARKET["СБКТС"] + K.MARKET["ЭПТС"];
      if (transit(c)) { const a = K.ABROAD[country(c)]; market += a["посредник_eur"] * K.EUR + a["перегон_кзт"] + K.MARKET["СБКТС"] + K.MARKET["ЭПТС"]; }
      market += K.BANK_PCT * v + (c.origin === "третьи" ? K.AGENT_KZT : 0);
      r.market = market;
      r.delivery = delivery(c) * K.EUR;
      r.total_market = r.total + market + r.delivery;
      r.value_kzt = v;
      r.customs_value = c.mode === "ДТ" || transit(c) ? baseEur(c) * K.EUR : c.mode === "ПТД" ? v : 0;
      r.share_pct = v ? 100 * r.total / v : 0;
      r.tax_year = transportTax(c);
      const flags = [];
      if (c.mode === "ПТД" && c.age > 5) flags.push("ЭПТС по ПТД только до 5 лет (приказ МПС № 474, с 26.09.2026, по СМИ) — регистрация невозможна");
      if (r.duty_basis.startsWith("ВТО")) flags.push("условный выпуск: обращение только в РК");
      if (c.mode === "ДТ" || c.mode === "ПТД") flags.push(K.FLAG_SBKTS_LIMIT, K.FLAG_EURO5);
      if (transit(c)) {
        const name = K.ABROAD[country(c)]["название"];
        flags.push(`регистрация в РК не подтверждена: ЭПТС выдаёт ${name}, обмена данными ЭПТС с РК нет (Правила ЭПТС, п. 5-1; МПС РК); документ о соответствии, оформленный там, в РК действует (ТР ТС 018/2011; письменная позиция МТИ от 11.11.2026)`);
        if (country(c) === "АМ") flags.push("путь из Армении — транзитом через Россию: риск утильсбора по коэффициенту 2");
        if (c.mode === "ЕАЭС_ФЛ") flags.push("НДС 16% в РК не начислен (ввоз не для бизнеса, НК ст. 514 п. 6); спорно для машины дороже 360 МРП (Критерии № 690)");
        if (c.fuel === "электро") flags.push(`электромобиль, ввезённый в ${name} по льготе ЕАЭС, нельзя передавать резидентам РК (Решение Совета ЕЭК № 111); расчёт — для растаможки по ЕТТ`);
      }
      if (c.mode === "ПТД" && lux) flags.push("акциз 10% при ПТД — спорно");
      r.flags = flags;
      r.blocked = flags.some((f) => new RegExp(K.BLOCKING).test(f));
      return r;
    }

    return { calc, dutyEtt, dutyWto, etp, abroad, util, regFee, transportTax, ogpo };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { make };
  else root.KZCalc = { make };
})(typeof window !== "undefined" ? window : globalThis);
