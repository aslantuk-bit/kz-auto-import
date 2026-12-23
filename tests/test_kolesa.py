"""Kolesa: правило «не стирать, только дополнять». Без сети, страницы выдачи вымышленные."""
import json
import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import kolesa  # noqa: E402

СЛУГ = "вымышленная/модель"


def _карточка(цена, год=2020):
    return f'class="a-card x"> <span>{format(цена, ',').replace(',', ' ')} ₸</span> {год} г. 2.0 л бензин '


def _страница(цены, год=2020):
    return ("Найдено&nbsp;15&nbsp;объявлений " + "".join(_карточка(c, год) for c in цены))


@pytest.fixture
def файл(tmp_path, monkeypatch):
    f = tmp_path / "kolesa_prices.json"
    monkeypatch.setattr(kolesa, "FILE", f)
    return f


def _запомнить(файл, год="2020", **поля):
    запись = {"n": 5, "found": 15, "med": 9_000_000, "p25": 8_000_000, "p75": 10_000_000, "v": "2.0", "f": "бензин"}
    запись.update(поля)
    файл.write_text(json.dumps({"models": {СЛУГ: {"years": {год: запись}}}}), encoding="utf-8")
    return запись


def test_пустая_выдача_не_затирает_сохранённое(файл):
    было = _запомнить(файл)
    пустая = kolesa.parse_page("<html>вёрстка сменилась</html>", 2020)
    assert пустая["n"] == 0 and пустая["med"] is None
    with pytest.raises(RuntimeError, match="пуст"):
        kolesa.сохранить_выдачу(СЛУГ, 2020, пустая)
    assert json.loads(файл.read_text(encoding="utf-8"))["models"][СЛУГ]["years"]["2020"] == было


def test_пропавшие_поля_остаются(файл):
    _запомнить(файл)
    новая = kolesa.parse_page(_страница([5_000_000, 5_100_000, 5_200_000]).replace(" 2.0 л бензин", ""), 2020)
    assert новая["v"] is None and новая["f"] is None
    r = kolesa.сохранить_выдачу(СЛУГ, 2020, новая)
    assert r["v"] == "2.0" and r["f"] == "бензин"          # пустое не затёрло
    assert r["med"] == 5_100_000 and r["n"] == 3            # новое записано
    assert json.loads(файл.read_text(encoding="utf-8"))["models"][СЛУГ]["years"]["2020"] == r


def test_новая_модель_пишется_как_раньше(файл):
    r = kolesa.сохранить_выдачу(СЛУГ, 2021, kolesa.parse_page(_страница([4_000_000, 4_100_000, 4_200_000], 2021), 2021))
    assert r["med"] == 4_100_000
    assert СЛУГ in json.loads(файл.read_text(encoding="utf-8"))["models"]


def test_бедная_выдача_не_затирает_хорошую(файл):
    было = _запомнить(файл)
    бедная = kolesa.parse_page(_страница([5_000_000]), 2020)
    with pytest.raises(RuntimeError, match="мало"):
        kolesa.сохранить_выдачу(СЛУГ, 2020, бедная)
    assert json.loads(файл.read_text(encoding="utf-8"))["models"][СЛУГ]["years"]["2020"] == было


def test_бедная_запись_обновляется(файл):
    _запомнить(файл, n=2)
    r = kolesa.сохранить_выдачу(СЛУГ, 2020, kolesa.parse_page(_страница([5_000_000]), 2020))
    assert r["n"] == 1


def test_дата_у_каждой_записи_а_старый_файл_читается(файл):
    _запомнить(файл)
    data = json.loads(файл.read_text(encoding="utf-8"))
    data["date"] = "2026-01-01"
    файл.write_text(json.dumps(data), encoding="utf-8")
    assert kolesa.market(СЛУГ, 2020)["date"] == "2026-01-01"       # у старой записи даты нет — дата файла
    r = kolesa.сохранить_выдачу(СЛУГ, 2021, kolesa.parse_page(_страница([4_000_000] * 3, 2021), 2021))
    assert r["date"] == date.today().isoformat()
    assert kolesa.market(СЛУГ, 2021)["date"] == r["date"]
    assert kolesa.market(СЛУГ, 2020)["date"] == "2026-01-01"
