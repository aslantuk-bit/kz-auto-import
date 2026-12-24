"""Где лежат данные. В собранном приложении KZAI_HOME указывает на Application Support."""
import os
import threading
from contextlib import contextmanager
from pathlib import Path

HOME = Path(os.environ.get("KZAI_HOME") or Path(__file__).resolve().parent)
RAW = HOME / "sources" / "raw"
OUT = HOME / "out"
PORT = 8796   # 8790 занимает чат ZTE (Open WebUI)


@contextmanager
def replacing(path):
    """Временный файл рядом, с тем же расширением: по выходе без ошибки он целиком заменяет path,
    при обрыве удаляется, а прежний path остаётся."""
    path = Path(path)
    tmp = path.with_name(f".{path.stem}.{os.getpid()}-{threading.get_ident()}.tmp{path.suffix}")
    try:
        yield tmp
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def write_text(path, text, encoding="utf-8"):
    """Запись через временный файл и os.replace: обрыв на середине не оставляет обрезанный файл."""
    with replacing(path) as tmp:
        tmp.write_text(text, encoding=encoding)
