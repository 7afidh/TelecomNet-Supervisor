
from pathlib import Path
from datetime import timedelta

from flask import Flask, jsonify, send_from_directory
from dotenv import load_dotenv

from .config import Config
from .db import init_db
from .routes.api import api_bp

BASE_DIR = Path(__file__).resolve().parents[2]
FRONTEND_DIR = BASE_DIR / "frontend"


def create_app():
    load_dotenv(BASE_DIR / ".env")

    app = Flask(__name__, static_folder=None)
    app.config.from_object(Config)

    app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(minutes=30)
    app.config["SESSION_COOKIE_HTTPONLY"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
    app.config["SESSION_COOKIE_SECURE"] = False

    init_db(app.config["DATABASE_PATH"])

    app.register_blueprint(api_bp, url_prefix="/api")

    @app.get("/")
    def index():
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.get("/<path:filename>")
    def frontend_files(filename):
        return send_from_directory(FRONTEND_DIR, filename)

    @app.get("/api/health")
    def health():
        return jsonify({
            "status": "ok",
            "application": "TelecomNet-Supervisor"
        })

    return app
