"""Точка входа приложения «Ввоз авто в РК» (и собранного .app, и запуска из исходников).

Двойной щелчок: если сервер не запущен — поднимает его отдельным процессом (тот же исполняемый
файл с KZAI_SERVER_CHILD=1), ждёт порт, открывает браузер и завершается. Повторный щелчок
просто открывает вкладку. macOS не создаёт второй процесс запущенного бандла, поэтому
запускающий процесс не должен жить долго.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

APP_NAME = "Ввоз авто в РК"
PORT = 8790
URL = f"http://localhost:{PORT}"
FROZEN = getattr(sys, "frozen", False)
DATA_DIRS = ("sources/raw", "out")
DATA_VERSION = "1.8.1"   # поднимать, когда меняется состав данных в бандле (сценарии, таблицы): tests/test_data_version.py


def bundle_dir():
    return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))


def data_home():
    if FROZEN:
        return Path.home() / "Library" / "Application Support" / APP_NAME
    return bundle_dir()


def ensure_data(home):
    """Копирует базу из бандла в Application Support: при первом запуске и при новой версии данных.

    Прежние данные при смене версии не удаляются, а переносятся в backup-<версия>-<время>; внесённое владельцем
    (курсы и МРП новее вложенных, отмеченные редакции актов, цены Kolesa, журнал) возвращается оттуда (carry_over).
    """
    (home / "logs").mkdir(parents=True, exist_ok=True)
    if home == bundle_dir():
        return
    stamp = home / "data_version.txt"
    old = stamp.read_text().strip() if stamp.exists() else "до-1.2.0"
    backup = None
    if old != DATA_VERSION and any((home / sub).exists() for sub in DATA_DIRS):
        backup = home / f"backup-{old}-{time.strftime('%Y%m%d-%H%M%S')}"
        for sub in DATA_DIRS:
            if (home / sub).exists():
                (backup / sub).parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(home / sub), str(backup / sub))
    for sub in DATA_DIRS:
        if not (home / sub).exists():
            shutil.copytree(bundle_dir() / sub, home / sub)
    new_params = False
    if backup is not None:
        try:
            new_params = carry_over(backup, home)
        except Exception as e:  # прежние файлы могли быть любыми: программа открывается и со вложенными данными
            print(f"прежние курсы и цены перенесены не все, они в {backup}: {e}", file=sys.stderr)
            new_params = True   # часть могла перенестись: таблицы посчитать заново
    stamp.write_text(DATA_VERSION)
    if new_params:
        rebuild()


def _read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _iso(edition):
    """«15.12.2026» → «20261215» для сравнения редакций."""
    return "".join(reversed((edition or "").split(".")))


def carry_over(old, home):
    """Возвращает из прежних данных то, что новее вложенного в сборку. True — изменились параметры расчёта."""
    from paths import write_text   # не сверху: paths читает KZAI_HOME, а main задаёт его позже импорта

    def both(name):
        a, b = _read_json(old / "sources" / "raw" / name), _read_json(home / "sources" / "raw" / name)
        return (a, b) if a and b else (None, None)

    def save(name, data):
        write_text(home / "sources" / "raw" / name, json.dumps(data, ensure_ascii=False, indent=2) + "\n")

    changed = False
    was, new = both("calc_params.json")
    if was:
        before = dict(new)
        if was.get("fx", {}).get("date", "") > new.get("fx", {}).get("date", ""):
            new["fx"] = was["fx"]
        built = new.get("as_of", "")
        checked = was.get("as_of", "") > built            # актуализация сверяла акты позже сборки
        marks = was.get("вручную", {})                    # что и когда задано в окне (actualize.set_params)
        years = was.get("MRP_year", 0), new.get("MRP_year", 0)
        for key in ("MRP", "MRP_year", "VAT", "CUSTOMS_FEE_MRP", "LUX_MRP"):
            newer = checked or marks.get(key, "") >= built
            if key.startswith("MRP") and years[0] != years[1]:
                newer = years[0] > years[1]
            if key in was and newer:
                new[key] = was[key]
        if checked:
            new["as_of"] = was["as_of"]
        kept = {k: d for k, d in marks.items() if d >= built}
        if kept:
            new["вручную"] = kept
        changed = new != before
        if changed:
            save("calc_params.json", new)

    was, new = both("watch.json")
    if was:
        editions = new.setdefault("editions", {})
        later = {k: v for k, v in was.get("editions", {}).items() if _iso(v) > _iso(editions.get(k))}
        if later:
            editions.update(later)
            save("watch.json", new)

    was, new = both("kolesa_prices.json")
    if was:
        added = False
        for slug, model in was.get("models", {}).items():
            years = new.setdefault("models", {}).setdefault(slug, {"years": {}}).setdefault("years", {})
            for year, rec in model.get("years", {}).items():
                cur = years.get(year)
                if cur is None or (rec.get("date") or was.get("date") or "") > (cur.get("date") or new.get("date") or ""):
                    years[year] = rec
                    added = True
        if added:
            save("kolesa_prices.json", new)

    journal = Path("out") / "актуализация_журнал.csv"
    if (old / journal).exists() and not (home / journal).exists():
        shutil.copy2(old / journal, home / journal)
    return changed


def rebuild():
    """Таблицы из сборки посчитаны по вложенным курсам — пересчитать по перенесённым (как «Только пересобрать»)."""
    try:
        sys.path.insert(0, str(bundle_dir()))
        import actualize
        actualize.run(offline=True)
    except Exception as e:  # приложение должно открыться и без пересборки: кнопка есть в «Актуализации»
        print(f"пересборка после переноса курсов не удалась: {e}", file=sys.stderr)


def port_busy():
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", PORT)) == 0


def serve():
    from streamlit.web import cli as stcli
    sys.argv = [
        "streamlit", "run", str(bundle_dir() / "app.py"),
        f"--server.port={PORT}", "--server.address=127.0.0.1", "--server.headless=true",
        "--server.fileWatcherType=none", "--global.developmentMode=false",
        "--browser.gatherUsageStats=false", "--client.toolbarMode=minimal",
        "--theme.base=light", "--theme.primaryColor=#2a78d6", "--theme.backgroundColor=#ffffff",
        "--theme.secondaryBackgroundColor=#f4f5f7", "--theme.textColor=#1f2328",
    ]
    sys.exit(stcli.main())


def launch(home):
    log = open(home / "logs" / "server.log", "ab")
    cmd = [sys.executable] if FROZEN else [sys.executable, str(Path(__file__).resolve())]
    subprocess.Popen(cmd, env=dict(os.environ, KZAI_SERVER_CHILD="1"), cwd=home, stdin=subprocess.DEVNULL,
                     stdout=log, stderr=log, start_new_session=True)
    for _ in range(240):          # до 60 с: первый запуск собранного приложения долгий
        if port_busy():
            return True
        time.sleep(0.25)
    return False


def main():
    home = data_home()
    os.environ["KZAI_HOME"] = str(home)
    if os.environ.get("KZAI_SERVER_CHILD") == "1":
        serve()
        return
    ensure_data(home)
    if "--actualize" in sys.argv:   # «…/MacOS/VvozAuto --actualize [--offline]» — актуализация без окна
        sys.path.insert(0, str(bundle_dir()))
        import actualize
        out = actualize.run(offline="--offline" in sys.argv, progress=lambda t: print("·", t, flush=True))
        for i in out["пункты"]:
            print(f"[{i['статус']:6}] {i['этап']} · {i['что']}: {i['подробно']}")
        print("итог:", out["итог"], "ставки сверены", out["as_of"])
        sys.modules["calc"].print_stale()
        return
    if not port_busy() and not launch(home):
        subprocess.run(["open", str(home / "logs" / "server.log")], check=False)
        return
    subprocess.run(["open", URL], check=False)


if __name__ == "__main__":
    main()
