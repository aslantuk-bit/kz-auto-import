"""Возраст в «Что выгодно ввезти»: по полным годам там, где известен месяц выпуска."""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import calc  # noqa: E402
from abroad import deals  # noqa: E402

МАРШРУТ = {"delivery_eur": 2500, "export_eur": 400}


def test_возраст_с_месяцем_по_полным_годам(monkeypatch):
    monkeypatch.setattr(calc, "AS_OF", date(2026, 11, 28))
    monkeypatch.setattr(deals, "TODAY_YEAR", 2026)
    ages = []
    real = calc.calc
    monkeypatch.setattr(calc, "calc", lambda car: ages.append((car.возраст, car.возраст_рег)) or real(car))
    deals.landed(15000, "бензин", 2000, 2021, МАРШРУТ, month=12)   # 4 года 11 месяцев
    assert set(ages) == {(4, 5)}
    ages.clear()
    deals.landed(15000, "бензин", 2000, 2021, МАРШРУТ)             # известен только год — как было
    assert set(ages) == {(5, 5)}


def test_полные_годы_день_рождения_пятнадцатого():
    assert calc.full_years(2021, 11, date(2026, 11, 14)) == 4
    assert calc.full_years(2021, 11, date(2026, 11, 15)) == 5
    assert calc.full_years(2026, 12, date(2026, 11, 28)) == 0
