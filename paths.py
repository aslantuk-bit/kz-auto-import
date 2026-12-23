"""Где лежат данные. В собранном приложении KZAI_HOME указывает на Application Support."""
import os
import threading
from pathlib import Path

HOME = Path(os.environ.get("KZAI_HOME") or Path(__file__).resolve().parent)
RAW = HOME / "sources" / "raw"
OUT = HOME / "out"
PORT = 8790


def write_text(path, text, encoding="utf-8"):
    """Запись через временный файл и os.replace: обрыв на середине не оставляет обрезанный файл."""
    path = Path(path)
    tmp = path.with_name(f".{path.name}.{os.getpid()}-{threading.get_ident()}.tmp")
    try:
        tmp.write_text(text, encoding=encoding)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
