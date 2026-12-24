"""Дымовые проверки страниц через AppTest: каждая отрисовывается без исключений.

Запуск: .venv/bin/python tests/test_app.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import conftest  # noqa: E402,F401 — копия данных, и когда файл запущен сам по себе
from streamlit.testing.v1 import AppTest  # noqa: E402


def page(mod, fn):
    return AppTest.from_string(
        f"import sys; sys.path.insert(0, {str(ROOT)!r})\n"
        f"import importlib; importlib.import_module({mod!r}).{fn}()\n", default_timeout=60)


def check(at, name):
    at.run()
    assert not at.exception, f"{name}: {at.exception}"
    print("ok ", name)
    return at


def test_calc():
    from ui.common import STATE_FILE
    STATE_FILE.unlink(missing_ok=True)
    at = check(page("ui.page_calc", "render"), "калькулятор")
    assert any("Дешевле всего" in m.value for m in at.markdown)
    at.selectbox(key="calc_fuel").set_value("электро")
    check(at, "калькулятор: электромобиль")
    at.selectbox(key="calc_fuel").set_value("бензин")
    at.run()
    at.number_input(key="calc_vol").set_value(3500)
    at.selectbox(key="calc_year").set_value(2012)
    at.selectbox(key="calc_cur").set_value("USD")
    at.toggle(key="calc_market").set_value(True)
    at.toggle(key="calc_show_ru").set_value(True)
    check(at, "калькулятор: старый 3,5 л, USD, рынок, РФ")


def test_inputs_survive():
    """Введённое в калькуляторе остаётся после ухода со страницы и в новом сеансе (state/inputs.json)."""
    from ui.common import STATE_FILE
    STATE_FILE.unlink(missing_ok=True)
    at = check(page("ui.page_calc", "render"), "калькулятор: исходные значения")
    at.number_input(key="calc_price").set_value(31000.0)
    at.number_input(key="calc_vol").set_value(2400)
    at.selectbox(key="calc_cur").set_value("USD")
    at.run()
    again = check(page("ui.page_calc", "render"), "калькулятор: новый сеанс")
    assert again.number_input(key="calc_price").value == 31000.0
    assert again.number_input(key="calc_vol").value == 2400
    assert again.selectbox(key="calc_cur").value == "USD"
    assert any("Как сэкономить на этой машине" in m.value for m in again.markdown)
    STATE_FILE.unlink(missing_ok=True)


def test_no_price():
    """Цена 0 или пустой объём — просьба заполнить, а не расчёт и не падение."""
    from ui.common import STATE_FILE
    STATE_FILE.unlink(missing_ok=True)
    for mod, key in (("ui.page_calc", "calc_price"), ("ui.page_vehicles", "vh_price")):
        at = check(page(mod, "render"), f"{mod}: до нуля")
        at.number_input(key=key).set_value(0.0)
        check(at, f"{mod}: цена 0")
        assert any("Укажите цену" in i.value for i in at.info)
    STATE_FILE.unlink(missing_ok=True)


def test_vehicles():
    at = check(page("ui.page_vehicles", "render"), "техника: грузовик")
    for group, kind in (("Мотоциклы", "moto"), ("Самоходная техника", "excavator"), ("Самоходная техника", "combine"),
                        ("Грузовики и спецмашины", "tractor_unit")):
        at.selectbox(key="vh_group").set_value(group)
        at.run()
        at.selectbox(key="vh_kind").set_value(kind)
        check(at, f"техника: {kind}")


def test_stale_warning_on_every_calculating_page():
    """Курсы и ставки устарели — предупреждение есть везде, где показан расчёт, а не только в «Актуализации»."""
    from datetime import date

    import calc
    old = calc.FX_DATE, calc.AS_OF
    calc.FX_DATE = calc.AS_OF = date(2020, 1, 1)
    try:
        for mod in ("page_calc", "page_vehicles", "page_deals", "page_savings", "page_analytics"):
            at = check(page(f"ui.{mod}", "render"), f"{mod}: старые курсы")
            text = " ".join(w.value for w in at.warning)
            assert "Курсы валют старые" in text and "Ставки сверены" in text, (mod, text)
    finally:
        calc.FX_DATE, calc.AS_OF = old


def test_deals():
    at = check(page("ui.page_deals", "render"), "что выгодно ввезти")
    at.toggle(key="dl_pos").set_value(False)
    check(at, "что выгодно ввезти: все годы")


def test_analytics():
    at = check(page("ui.page_analytics", "render"), "аналитика")
    at.selectbox(key="an_engine").set_value("Электромобиль")
    at.toggle(key="an_ru").set_value(True)
    check(at, "аналитика: электромобиль + РФ")


def test_analytics_jump_text_follows_engine():
    """Текст о скачке с 2 на 3 года — по ставкам выбранного двигателя, в выводах и под графиком."""
    at = check(page("ui.page_analytics", "render"), "аналитика: скачок")
    for engine, fee, duty in (("Электромобиль", ("25", "250"), "пошлина остаётся 0"),
                              ("Гибрид (мощнее электромотор) 1.5 л", ("50", "500"), "пошлина остаётся 0"),
                              ("Бензин 2.0 л", ("50", "500"), "ставки для б/у")):
        at.selectbox(key="an_engine").set_value(engine)
        at.run()
        finding = next(m.value for m in at.markdown if "из 2 в 3" in m.value)
        assert f"растёт с {fee[0]} до {fee[1]} МРП" in finding and duty in finding, finding
        under = next(c.value for c in at.caption if c.value.startswith("С трёх лет"))
        assert f"{fee[1]} МРП" in under and f"вместо {fee[0]} МРП" in under and duty in under, under


def test_savings():
    at = check(page("ui.page_savings", "render"), "как сэкономить")
    assert any("Как сэкономить" in t.value for t in at.title)


def test_rates():
    at = check(page("ui.page_rates", "render"), "база ставок")
    at.text_input(key="rt_text").set_value("электромобиль")
    at.toggle(key="rt_current").set_value(False)
    check(at, "база ставок: поиск")


def test_misc():
    check(page("ui.page_misc", "questions"), "спорные вопросы")
    at = check(page("ui.page_misc", "update"), "актуализация")
    at.button(key="upd_offline").click()
    check(at, "актуализация: пересборка без интернета")


if __name__ == "__main__":
    for t in (test_inputs_survive, test_calc, test_no_price, test_stale_warning_on_every_calculating_page, test_vehicles, test_deals, test_savings, test_analytics, test_analytics_jump_text_follows_engine, test_rates, test_misc):
        t()
    print("все страницы отрисованы")
