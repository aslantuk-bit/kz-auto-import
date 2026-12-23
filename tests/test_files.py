"""Целостность файлов и устаревание расчёта. Запуск: .venv/bin/python tests/test_files.py (без сети)."""
import json
import sys
import tempfile
import zipfile
from datetime import date, timedelta
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import actualize  # noqa: E402
import calc  # noqa: E402
import kolesa  # noqa: E402
import report  # noqa: E402


def test_published_workbook_parses():
    """Все XML книги в репозитории читаются (иначе Excel считает файл повреждённым)."""
    with zipfile.ZipFile(ROOT / "out" / "kz_auto_import_2026-10.xlsx") as z:
        for n in z.namelist():
            if n.endswith((".xml", ".rels")):
                ElementTree.fromstring(z.read(n))


def test_core_repair():
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "b.xlsx"
        with zipfile.ZipFile(f, "w") as z:
            z.writestr("docProps/core.xml", '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/'
                       'package/2006/metadata/core-properties"><dc:creator>TAS</dc:creator></cp:coreProperties>')
        report.чинить_свойства(str(f))
        ElementTree.fromstring(zipfile.ZipFile(f).read("docProps/core.xml"))


def test_stale_notes():
    assert not calc.stale_notes(min(calc.FX_DATE, calc.AS_OF))
    assert any("сверены" in n for n in calc.stale_notes(calc.AS_OF + timedelta(days=32)))
    assert not any("сверены" in n for n in calc.stale_notes(calc.AS_OF + timedelta(days=31)))
    later = date(calc.MRP_YEAR + 1, 1, 1)
    assert any("МРП" in n for n in calc.stale_notes(later))
    assert any("Курсы" in n for n in calc.stale_notes(calc.FX_DATE + timedelta(days=31)))


def test_command_line_shows_stale_notes():
    """Напоминание об устаревших курсах и ставках видно и в командной строке (на копии данных)."""
    import os, shutil, subprocess
    with tempfile.TemporaryDirectory() as d:
        shutil.copytree(ROOT / "sources", Path(d) / "sources")
        shutil.copytree(ROOT / "out", Path(d) / "out")
        f = Path(d) / "sources" / "raw" / "calc_params.json"
        p = json.loads(f.read_text(encoding="utf-8"))
        p["as_of"] = p["fx"]["date"] = "2020-01-01"
        f.write_text(json.dumps(p), encoding="utf-8")
        for script in (["calc.py"], ["-m", "abroad.deals"]):
            r = subprocess.run([sys.executable, *script], cwd=ROOT, capture_output=True, text=True,
                               env={**os.environ, "KZAI_HOME": d, "PYTHONDONTWRITEBYTECODE": "1"})
            assert r.returncode == 0, r.stderr[-300:]
            assert "Курсы валют старые" in r.stdout and "Ставки сверены" in r.stdout, (script, r.stdout[-300:])


def test_zero_price_does_not_crash():
    assert calc.calc(calc.Car(0, "бензин", 2000, 4))["доля_обязательных_pct"] == 0


def _swap(obj, **values):
    old = {k: getattr(obj, k) for k in values}
    for k, v in values.items():
        setattr(obj, k, v)
    return old


def test_bad_rates_and_stub_page_change_nothing():
    with tempfile.TemporaryDirectory() as d:
        params = Path(d) / "p.json"
        params.write_text(actualize.PARAMS.read_text(encoding="utf-8"), encoding="utf-8")
        before = params.read_text(encoding="utf-8")
        xml = "<r>" + "".join(f"<item><title>{c}</title><description>0.0</description></item>"
                              for c in ("EUR", "USD", "CNY", "RUB")) + "</r>"
        old = _swap(actualize, PARAMS=params, fetch=lambda url, timeout=60: xml)
        try:
            rep = actualize.Report()
            actualize.step_fx(rep, date.today())
            assert rep.items[-1]["статус"] == "fail" and params.read_text(encoding="utf-8") == before
            actualize.fetch = lambda url, timeout=60: "<html>проверка браузера</html>"
            rep = actualize.Report()
            actualize.step_acts(rep, {})
            assert {i["статус"] for i in rep.items[:len(actualize.ACTS)]} == {"warn"}, rep.items
        finally:
            _swap(actualize, **old)


def test_real_jump_of_rate_can_be_accepted():
    """Настоящий скачок курса не застревает навсегда: его предлагают применить."""
    with tempfile.TemporaryDirectory() as d:
        params = Path(d) / "p.json"
        params.write_text(actualize.PARAMS.read_text(encoding="utf-8"), encoding="utf-8")
        fx = {**json.loads(params.read_text(encoding="utf-8"))["fx"]}
        new = {c: round(fx[c] * (1.6 if c == "RUB" else 1), 4) for c in ("EUR", "USD", "CNY", "RUB")}
        xml = "<r>" + "".join(f"<item><title>{c}</title><description>{v}</description></item>" for c, v in new.items()) + "</r>"
        old = _swap(actualize, PARAMS=params, REPORT=Path(d) / "r.json", fetch=lambda url, timeout=60: xml)
        try:
            rep = actualize.Report()
            actualize.step_fx(rep, date.today())
            assert json.loads(params.read_text(encoding="utf-8"))["fx"] == fx
            actualize.apply(rep.items[-1]["действие"])
            got = json.loads(params.read_text(encoding="utf-8"))["fx"]
            assert {c: got[c] for c in new} == new
        finally:
            _swap(actualize, **old)


def test_two_threads_write_whole_files():
    from concurrent.futures import ThreadPoolExecutor
    import paths
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "k.json"
        with ThreadPoolExecutor(8) as pool:
            for _ in range(60):
                list(pool.map(lambda n: paths.write_text(f, json.dumps(["я" * n] * 50)), range(100, 900, 100)))
                json.loads(f.read_text(encoding="utf-8"))


def test_broken_prices_file_is_not_overwritten():
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "k.json"
        f.write_text('{"models": {"a/b"', encoding="utf-8")
        old = _swap(kolesa, FILE=f)
        try:
            try:
                kolesa.сохранить_выдачу("x/y", 2020, {"n": 3, "med": 1})
            except RuntimeError:
                pass
            assert f.read_text(encoding="utf-8") == '{"models": {"a/b"'
        finally:
            _swap(kolesa, **old)


def test_years_in_savings_follow_the_data():
    """Годы выпуска в «Как сэкономить» — от года сверки ставок, а не вписаны буквами."""
    import savings
    old = _swap(calc, AS_OF=date(2027, 2, 1), MRP_YEAR=2027)
    try:
        text = json.dumps(savings.compute()["sections"], ensure_ascii=False)
    finally:
        _swap(calc, **old)
    for part in ("для машины 2025 года это", "2027 или 2026", "регистрация в 2027", "машина 2025 года становится",
                 "Машина 2026 года в 2028-м", "при МРП 2027 года", "декабря 2024 года в 2027-м", "января 2025-го"):
        assert part in text, part


def test_calendar_reminds_about_texts_with_written_years():
    rep = actualize.Report()
    actualize.step_calendar(rep, date(2026, 12, 1))
    assert not any("Годы в текстах" in i["что"] for i in rep.items)
    actualize.step_calendar(rep, date(2027, 1, 10))
    assert any(i["что"] == "Годы в текстах" and i["статус"] == "warn" for i in rep.items)


def test_interrupted_table_writes_keep_previous_files():
    """Обрыв при записи сценариев или книги оставляет прежний файл целым и не оставляет мусора."""
    import shutil

    import pandas as pd

    def boom(path, *a, **k):
        Path(path).write_text("обрезок", encoding="utf-8")
        raise OSError("диск заполнен")

    with tempfile.TemporaryDirectory() as d:
        out = Path(d)
        for f in (ROOT / "out").iterdir():
            if f.suffix in (".csv", ".sqlite", ".xlsx"):
                shutil.copy(f, out / f.name)
        before = {f.name: f.read_bytes() for f in out.iterdir()}
        import paths
        old_out = _swap(paths, OUT=out)
        old_report = _swap(report, OUT=out, XLSX=str(out / "kz_auto_import_2026-10.xlsx"))
        old_csv = pd.DataFrame.to_csv
        old_style = report.style
        try:
            pd.DataFrame.to_csv = lambda self, path, *a, **k: boom(path)
            try:
                calc.write_scenarios()
            except OSError:
                pass
            pd.DataFrame.to_csv = old_csv

            def broken_style(ws, widths=None):   # обрыв, когда листы уже пишутся в книгу
                raise OSError("диск заполнен")
            report.style = broken_style
            try:
                report.main()
            except OSError:
                pass
        finally:
            pd.DataFrame.to_csv, report.style = old_csv, old_style
            _swap(paths, **old_out)
            _swap(report, **old_report)
        after = {f.name: f.read_bytes() for f in out.iterdir()}
        assert sorted(after) == sorted(before)
        assert [n for n in before if after[n] != before[n]] == []


def test_publish_refused_after_failed_selfcheck():
    bad = {"пункты": [{"этап": "Самопроверка", "что": "Калькулятор", "статус": "fail"}]}
    old = _swap(actualize, last_report=lambda: bad, github_token=lambda: None)
    try:
        try:
            actualize.publish_site()
        except RuntimeError as e:
            assert "самопровер" in str(e) or "с ошибками" in str(e), e
    finally:
        _swap(actualize, **old)


if __name__ == "__main__":
    failed = 0
    for name, t in list(globals().items()):
        if name.startswith("test_"):
            try:
                t()
                print("ok ", name)
            except Exception as e:  # noqa: BLE001 — показать все провалы
                failed += 1
                print("FAIL", name, type(e).__name__, str(e)[:150])
    sys.exit(1 if failed else 0)
