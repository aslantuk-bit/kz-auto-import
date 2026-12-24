"""Тесты работают на копии данных: «Актуализация» в test_app.py пересобирает базу, книгу и data.json сайта,
а калькулятор пишет state/inputs.json. До 24.12.2026 всё это попадало в сам репозиторий."""
import atexit
import os
import shutil
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOME = Path(tempfile.mkdtemp(prefix="kzai-tests-"))
atexit.register(shutil.rmtree, HOME, ignore_errors=True)
for name in ("sources", "out", "docs", "web"):
    shutil.copytree(ROOT / name, HOME / name, ignore=shutil.ignore_patterns("*_parity.json", "*.log"))
os.environ["KZAI_HOME"] = str(HOME)
