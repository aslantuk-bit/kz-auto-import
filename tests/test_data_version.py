"""Таблицы в сборке меняются только вместе с DATA_VERSION (kzai_app.py): иначе после установки новой сборки
в папке данных остаются прежние сценарии, база и книга. Отпечатки — tests/data_version.json.

После подъёма DATA_VERSION: .venv/bin/python tests/test_data_version.py --write
"""
import hashlib
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import kzai_app  # noqa: E402

MANIFEST = Path(__file__).with_name("data_version.json")
CSV = ("сценарии.csv", "ставки.csv", "параметры.csv", "условия.csv", "источники.csv")


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def отпечатки(out):
    """Отпечатки содержимого: у базы и книги сами файлы меняются при каждой пересборке (даты), данные — нет."""
    from openpyxl import load_workbook
    res = {n: _sha((out / n).read_text(encoding="utf-8-sig").replace("\r\n", "\n")) for n in CSV}
    con = sqlite3.connect(f"file:{out / 'kz_auto_import.sqlite'}?mode=ro", uri=True)
    res["kz_auto_import.sqlite"] = _sha("\n".join(con.iterdump()))
    con.close()
    wb = load_workbook(out / "kz_auto_import_2026-10.xlsx", read_only=True)
    res["kz_auto_import_2026-10.xlsx"] = _sha(repr([(ws.title, list(ws.values)) for ws in wb.worksheets]))
    wb.close()
    return res


def test_tables_change_only_with_data_version():
    было = json.loads(MANIFEST.read_text(encoding="utf-8"))
    стало = отпечатки(ROOT / "out")
    изменились = sorted(n for n in стало if стало[n] != было["files"].get(n))
    assert not (изменились and было["DATA_VERSION"] == kzai_app.DATA_VERSION), \
        f"изменились {изменились}, а DATA_VERSION всё ещё {kzai_app.DATA_VERSION}: поднимите его в kzai_app.py"
    assert not изменились and было["DATA_VERSION"] == kzai_app.DATA_VERSION, \
        "отпечатки устарели: .venv/bin/python tests/test_data_version.py --write"


if __name__ == "__main__":
    if "--write" in sys.argv:
        стало = отпечатки(ROOT / "out")
        if MANIFEST.exists():
            было = json.loads(MANIFEST.read_text(encoding="utf-8"))
            if было["files"] != стало and было["DATA_VERSION"] == kzai_app.DATA_VERSION:
                sys.exit("таблицы изменились — сначала поднимите DATA_VERSION в kzai_app.py")
        MANIFEST.write_text(json.dumps({"DATA_VERSION": kzai_app.DATA_VERSION, "files": стало},
                                       ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print("записано:", MANIFEST)
    else:
        test_tables_change_only_with_data_version()
        print("ok")
