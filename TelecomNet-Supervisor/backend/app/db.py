
import os
import sqlite3
from pathlib import Path
from werkzeug.security import generate_password_hash


def get_connection(database_path):
    Path(database_path).parent.mkdir(parents=True, exist_ok=True)

    connection = sqlite3.connect(database_path)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")

    return connection


def init_db(database_path):
    schema_path = (
        Path(__file__).resolve().parents[2]
        / "database"
        / "schema.sql"
    )

    with get_connection(database_path) as connection:

        # Création des tables sans supprimer les données existantes
        connection.executescript(
            schema_path.read_text(encoding="utf-8")
        )

        # Création des équipements de démonstration
        count = connection.execute(
            "SELECT COUNT(*) FROM equipment"
        ).fetchone()[0]

        if count == 0:
            demo_equipment = [
                (
                    "Routeur principal Moroni",
                    "192.0.2.10",
                    "Routeur",
                    "Moroni",
                    "online"
                ),
                (
                    "Switch agence Mutsamudu",
                    "192.0.2.20",
                    "Switch",
                    "Mutsamudu",
                    "online"
                ),
                (
                    "Serveur de supervision",
                    "192.0.2.30",
                    "Serveur",
                    "Moroni",
                    "warning"
                ),
                (
                    "Point d'accès Fomboni",
                    "192.0.2.40",
                    "Point d'accès",
                    "Fomboni",
                    "offline"
                ),
            ]

            connection.executemany(
                """
                INSERT INTO equipment
                (name, ip_address, equipment_type, location, status)
                VALUES (?, ?, ?, ?, ?)
                """,
                demo_equipment
            )

        # Création du compte administrateur initial
        user_count = connection.execute(
            "SELECT COUNT(*) FROM users"
        ).fetchone()[0]

        if user_count == 0:
            admin_username = os.getenv(
                "ADMIN_USERNAME",
                "admin"
            )

            admin_password = os.getenv(
                "ADMIN_PASSWORD",
                "ChangeMe123!"
            )

            password_hash = generate_password_hash(
                admin_password
            )

            connection.execute(
                """
                INSERT INTO users
                (username, password_hash, role)
                VALUES (?, ?, 'admin')
                """,
                (admin_username, password_hash)
            )

            print(
                f"Compte administrateur initial créé : {admin_username}"
            )
