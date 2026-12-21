import os
from pathlib import Path
from dotenv import load_dotenv

# config.py -> bot -> backend -> BetterLifeTG/.env
env_path = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(dotenv_path=env_path)

TOKEN = os.getenv("TOKEN")
if not TOKEN:
    raise ValueError("Переменная TOKEN не найдена в файле .env")
