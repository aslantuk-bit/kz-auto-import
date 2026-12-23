"""Установка новой сборки поверх прежних данных (kzai_app.ensure_data): таблицы заменяются, внесённое
владельцем — курсы и МРП новее вложенных, отмеченные редакции, цены Kolesa, журнал — переносится."""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import actualize  # noqa: E402
import kzai_app  # noqa: E402

СБОРКА = {"as_of": "2026-11-28", "MRP": 4325, "MRP_year": 2026, "VAT": 0.16, "CUSTOMS_FEE_MRP": 6,
          "LUX_MRP": 18000, "fx": {"date": "2026-11-28", "USD": 458.0, "EUR": 502.0, "CNY": 68.0, "RUB": 5.5}}
СВЕЖИЙ = {"date": "2026-12-20", "USD": 500.0, "EUR": 560.0, "CNY": 70.0, "RUB": 6.0}
ЗАПИСЬ = {"n": 5, "found": 9, "med": 1_000_000}


def _писать(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def _читать(path):
    return json.loads(path.read_text(encoding="utf-8"))


def _данные(root, params, editions, kolesa, table):
    _писать(root / "sources" / "raw" / "calc_params.json", params)
    _писать(root / "sources" / "raw" / "watch.json", {"editions": editions, "mrp_law": {"year": 2026}})
    _писать(root / "sources" / "raw" / "kolesa_prices.json", kolesa)
    (root / "out").mkdir(parents=True, exist_ok=True)
    (root / "out" / "сценарии.csv").write_text(table, encoding="utf-8")


@pytest.fixture
def папки(tmp_path, monkeypatch):
    bundle, home = tmp_path / "bundle", tmp_path / "home"
    _данные(bundle, СБОРКА, {"A": "01.11.2026", "B": "01.11.2026"},
            {"date": "2026-10-18", "models": {"a/b": {"years": {"2020": ЗАПИСЬ}}}}, "новые")
    monkeypatch.setattr(kzai_app, "bundle_dir", lambda: bundle)
    пересборки = []
    monkeypatch.setattr(kzai_app, "rebuild", lambda: пересборки.append(1), raising=False)

    def прежние(params=СБОРКА, editions=None, kolesa=None):
        _данные(home, params, editions or {}, kolesa or {"date": "2026-10-18", "models": {}}, "старые")
        (home / "data_version.txt").write_text("1.8.0")
        kzai_app.ensure_data(home)
        return _читать(home / "sources" / "raw" / "calc_params.json")
    return home, прежние, пересборки


def test_таблицы_заменяются_а_свежие_курсы_и_мрп_остаются(папки):
    home, прежние, пересборки = папки
    p = прежние({**СБОРКА, "fx": СВЕЖИЙ, "MRP": 4700, "MRP_year": 2027})
    assert (home / "out" / "сценарии.csv").read_text(encoding="utf-8") == "новые"
    assert p["fx"] == СВЕЖИЙ and (p["MRP"], p["MRP_year"]) == (4700, 2027)
    assert пересборки == [1]                       # таблицы пересчитаны по перенесённым курсам


def test_старые_курсы_и_мрп_не_переносятся(папки):
    _, прежние, пересборки = папки
    старые = {**СБОРКА, "as_of": "2025-12-01", "MRP": 3932, "MRP_year": 2025,
              "fx": {**СВЕЖИЙ, "date": "2026-10-18"}}
    assert прежние(старые) == СБОРКА and not пересборки


def test_мрп_введённый_в_окне_переносится(папки, tmp_path, monkeypatch):
    _, прежние, _ = папки
    f = tmp_path / "p.json"
    _писать(f, СБОРКА)
    monkeypatch.setattr(actualize, "PARAMS", f)
    actualize.set_params(MRP=4400, MRP_year=2026, VAT=0.16, CUSTOMS_FEE_MRP=6)
    p = прежние(_читать(f))
    assert p["MRP"] == 4400 and p["fx"] == СБОРКА["fx"]


def test_редакции_цены_и_журнал_не_теряются(папки):
    home, _, _ = папки
    (home / "out").mkdir(parents=True)
    (home / "out" / "актуализация_журнал.csv").write_text("время\n1\n", encoding="utf-8")
    _, прежние, _ = папки
    прежние(editions={"A": "15.12.2026", "B": "01.01.2026"},
            kolesa={"date": "2026-10-18", "models": {"c/d": {"years": {"2021": ЗАПИСЬ}},
                    "a/b": {"years": {"2020": {**ЗАПИСЬ, "med": 2_000_000, "date": "2026-12-01"}}}}})
    raw = home / "sources" / "raw"
    assert _читать(raw / "watch.json")["editions"] == {"A": "15.12.2026", "B": "01.11.2026"}
    models = _читать(raw / "kolesa_prices.json")["models"]
    assert models["c/d"]["years"]["2021"]["med"] == 1_000_000
    assert models["a/b"]["years"]["2020"]["med"] == 2_000_000
    assert (home / "out" / "актуализация_журнал.csv").read_text(encoding="utf-8") == "время\n1\n"


def test_испорченные_прежние_данные_не_мешают_открыться(папки):
    home, прежние, _ = папки
    p = прежние({**СБОРКА, "fx": "не словарь"})
    assert p["fx"] == СБОРКА["fx"]
    assert (home / "data_version.txt").read_text() == kzai_app.DATA_VERSION
