"""Собирает out/kz_auto_import_2026-10.xlsx из CSV, построенных build.py и calc.py."""
import sqlite3


import pandas as pd
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

import glossary
from questions import QUESTIONS
from paths import OUT, replacing
XLSX = f"{OUT}/kz_auto_import_2026-10.xlsx"

DICTIONARY = [
    ("id", "ключ записи R0001…"), ("блок", "вид платежа верхнего уровня"),
    ("этап", "когда платится: оформление, до регистрации, регистрация, ежегодно"),
    ("режим", "ДТ по ЕТТ / ДТ по ставкам РК по ВТО / ПТД (личное пользование)"),
    ("происхождение", "третьи страны / ЕАЭС / РФ-РБ (для утильсбора)"),
    ("ставка_адвалорная_pct", "процент от стоимости"),
    ("ставка_специфическая", "сумма за единицу (EUR/см³, тг/см³)"),
    ("минимум", "«но не менее» для комбинированных ставок"),
    ("ставка_МРП", "ставка в МРП (для утильсбора = 50 × коэффициент)"),
    ("стоимость_от / стоимость_до", "ценовые пороги (EUR для ПТД, тг для акциза 10%)"),
    ("стоимость_eur (сценарии)", "цена покупки без доставки, EUR"),
    ("доставка_eur (сценарии)", "доставка и страховка до границы ЕАЭС, EUR; учитывается только для ДТ и ПТД"),
    ("таможенная_стоимость_кзт", "база пошлины и НДС: по ДТ — цена плюс доставка, по ПТД — цена, для ЕАЭС — 0"),
    ("доставка_кзт", "сама доставка в тенге; входит в итого_с_рыночными"),
    ("сумма_тг_2026", "сумма в тенге при текущем МРП (лист «Параметры»)"),
    ("актуальна", "да — действует на дату сборки; нет — историческая редакция"),
    ("достоверность", "А акт · Б разъяснение · В СМИ · Г рынок · Д спорно"),
    ("исходный_файл / исходный_номер", "запись в sources/raw для проверки"),
]


def style(ws, widths=None):
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E78")
        cell.alignment = Alignment(wrap_text=True, vertical="top")
    for i, col in enumerate(ws.iter_cols(min_row=1, max_row=min(ws.max_row, 200)), 1):
        w = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[get_column_letter(i)].width = min(max(10, w * 0.9), 55) \
            if not widths else widths.get(i, 14)


def _свойства_tas(путь):
    """Свойства книги по правилу пользователя для документов этого ноутбука: автор и «Кем изменён» — TAS,
    без следов openpyxl, настоящие даты (~/konst-analiz/tools/doc_meta.py). Нет инструмента — пропуск."""
    import subprocess
    from pathlib import Path
    dm, py = Path.home() / "konst-analiz/tools/doc_meta.py", Path.home() / "docrag/.venv/bin/python"
    if dm.exists() and py.exists():
        subprocess.run([str(py), str(dm), "fix", путь], check=False, capture_output=True)
        чинить_свойства(путь)


ПРОСТРАНСТВА = {"dc": "http://purl.org/dc/elements/1.1/", "dcterms": "http://purl.org/dc/terms/",
                "xsi": "http://www.w3.org/2001/XMLSchema-instance"}


def чинить_свойства(путь):
    """openpyxl с lxml объявляет пространства имён на самих полях; после их замены в docProps/core.xml остаются
    префиксы без объявления, и книга не открывается. Дописывает объявления в корень, остальное не трогает."""
    import os
    import re
    import zipfile
    with zipfile.ZipFile(путь) as z:
        части = [(i, z.read(i)) for i in z.infolist()]
    core = next((b.decode("utf-8") for i, b in части if i.filename == "docProps/core.xml"), "")
    корень = re.search(r"<cp:coreProperties[^>]*>", core)
    if not корень:
        return
    нет = "".join(f' xmlns:{п}="{u}"' for п, u in ПРОСТРАНСТВА.items()
                  if re.search(rf"[<\s]{п}:", core) and f"xmlns:{п}=" not in корень.group(0))
    if not нет:
        return
    core = core.replace(корень.group(0), корень.group(0)[:-1] + нет + ">", 1)
    временный = f"{путь}.tmp"
    with zipfile.ZipFile(временный, "w", zipfile.ZIP_DEFLATED) as z:
        for i, b in части:
            z.writestr(i, core.encode("utf-8") if i.filename == "docProps/core.xml" else b)
    os.replace(временный, путь)


def main():
    rates = pd.read_csv(f"{OUT}/ставки.csv")
    params = pd.read_csv(f"{OUT}/параметры.csv")
    conds = pd.read_csv(f"{OUT}/условия.csv")
    src = pd.read_csv(f"{OUT}/источники.csv")
    sc = pd.read_csv(f"{OUT}/сценарии.csv")

    sc["возрастная_группа"] = pd.cut(sc["возраст"], [-1, 2, 4, 6, 99],
                                     labels=["0–2 года", "3–4 года", "5–6 лет", "7 лет и старше"])
    pivot = (sc[sc["тип"].isin(["бензин", "гибрид_двс"]) & (sc["объём"] == 2000)]
             .pivot_table(index=["маршрут", "возрастная_группа"], columns="стоимость_eur",
                          values="итого_обязательные", aggfunc="median", observed=True)
             .round(-3))
    pivot.columns = [f"{c:,} €".replace(",", " ") for c in pivot.columns]
    share = (sc.pivot_table(index="маршрут", columns="возрастная_группа",
                            values="доля_обязательных_pct", aggfunc="median", observed=True)
             .round(1))
    struct_cols = ["пошлина", "ЕТП_СТП", "таможенный_сбор", "акциз_объём", "акциз_10pct", "НДС", "за_рубежом",
                   "утильсбор", "сбор_первичная_регистрация", "СРТС_и_номера"]
    struct = sc.groupby("маршрут")[struct_cols].sum()
    struct = (struct.div(struct.sum(axis=1), axis=0) * 100).round(1)

    with replacing(XLSX) as tmp:
        with pd.ExcelWriter(tmp, engine="openpyxl") as xw:
            pd.DataFrame({"Раздел": [
                "Ставки", "Параметры", "Условия ввоза", "Сценарии", "Сводка: суммы",
                "Сводка: доля", "Сводка: структура", "Спорные вопросы", "Источники", "ДТ и ПТД", "Термины",
                "Словарь"],
                "Что внутри": [
                f"{len(rates)} ставок по всем платежам, нормализованы в одну таблицу",
                "МРП, НДС, курсы НБРК на дату последней актуализации",
                "запреты и ограничения, влияющие на ввоз и регистрацию",
                f"{len(sc)} расчётов полной стоимости ввоза легковых (9 двигателей × 12 возрастов × 6 цен × 6 маршрутов)",
                "медиана обязательных платежей, тг: бензин/гибрид 2,0 л по маршрутам, возрастам и ценам",
                "медиана доли обязательных платежей от стоимости авто, %",
                "из чего складываются платежи по маршрутам, % суммы",
                "что не подтверждено первоисточником, как учтено, есть ли письменная позиция госоргана",
                "нормативные акты и число опирающихся на них записей",
                "чем отличаются декларация на товары и пассажирская таможенная декларация",
                f"{len(glossary.TERMS)} терминов и сокращений с определениями",
                "описание полей"]}).to_excel(xw, sheet_name="Оглавление", index=False)
            rates.to_excel(xw, sheet_name="Ставки", index=False)
            params.to_excel(xw, sheet_name="Параметры", index=False)
            conds.to_excel(xw, sheet_name="Условия ввоза", index=False)
            sc.drop(columns="возрастная_группа").to_excel(xw, sheet_name="Сценарии", index=False)
            pivot.to_excel(xw, sheet_name="Сводка суммы")
            share.to_excel(xw, sheet_name="Сводка доля")
            struct.to_excel(xw, sheet_name="Сводка структура")
            pd.DataFrame(QUESTIONS, columns=["вопрос", "в чём неясность", "как учтено", "письменная позиция госоргана"]) \
                .to_excel(xw, sheet_name="Спорные вопросы", index=False)
            src.to_excel(xw, sheet_name="Источники", index=False)
            pd.DataFrame(glossary.DT_VS_PTD, columns=["что сравниваем", "ДТ", "ПТД"]) \
                .to_excel(xw, sheet_name="ДТ и ПТД", index=False)
            pd.DataFrame(glossary.TERMS, columns=["группа", "термин", "определение"]) \
                .to_excel(xw, sheet_name="Термины", index=False)
            pd.DataFrame(DICTIONARY, columns=["поле", "смысл"]).to_excel(xw, sheet_name="Словарь", index=False)
            for ws in xw.book.worksheets:
                style(ws)
        _свойства_tas(str(tmp))   # свойства правятся до замены: на месте книги всегда готовый файл
    with sqlite3.connect(f"{OUT}/kz_auto_import.sqlite") as con:
        sc.drop(columns="возрастная_группа").to_sql("сценарии", con, if_exists="replace", index=False)
        pd.DataFrame(QUESTIONS, columns=["вопрос", "неясность", "как_учтено", "позиция_госоргана"]) \
            .to_sql("спорные", con, if_exists="replace", index=False)
        con.execute("drop table if exists ответы")
    # VACUUM вычищает страницы удалённых и заменённых таблиц: в файле не остаётся старого текста
    con = sqlite3.connect(f"{OUT}/kz_auto_import.sqlite")
    con.execute("vacuum")
    con.close()
    print(XLSX)
    print(share.to_string())
    print(struct.to_string())


if __name__ == "__main__":
    main()
