import hmac
import secrets
from functools import wraps
import sqlite3
from werkzeug.security import generate_password_hash

from flask import (
    Blueprint,
    current_app,
    jsonify,
    request,
    session
)

from werkzeug.security import check_password_hash

from ..db import get_connection

api_bp = Blueprint("api", __name__)


# Vérification de l'authentification
def login_required(function):
    @wraps(function)
    def wrapper(*args, **kwargs):
        if "user_id" not in session:
            return jsonify({"error": "Authentification requise"}), 401

        return function(*args, **kwargs)

    return wrapper


# Vérification des autorisations
def role_required(*allowed_roles):
    def decorator(function):
        @wraps(function)
        def wrapper(*args, **kwargs):
            if "user_id" not in session:
                return jsonify({"error": "Authentification requise"}), 401

            if session.get("role") not in allowed_roles:
                return jsonify({"error": "Accès interdit"}), 403

            return function(*args, **kwargs)

        return wrapper
    return decorator

def csrf_required(function):
    @wraps(function)
    def wrapper(*args, **kwargs):
        token = request.headers.get("X-CSRF-Token", "")
        expected = session.get("csrf_token", "")

        if (
            not token
            or not expected
            or not hmac.compare_digest(token, expected)
        ):
            return jsonify({"error": "Jeton CSRF invalide"}), 403

        return function(*args, **kwargs)

    return wrapper


def log_action(user_id, action, details=None):
    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        db.execute(
            """
            INSERT INTO audit_logs (user_id, action, details)
            VALUES (?, ?, ?)
            """,
            (user_id, action, details)
        )


# CONNEXION
@api_bp.post("/auth/login")
def login():
    data = request.get_json(silent=True) or {}

    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))

    if not username or not password:
        return jsonify({
            "error": "Nom d'utilisateur et mot de passe obligatoires"
        }), 400

    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        user = db.execute(
            """
            SELECT id, username, password_hash, role, is_active
            FROM users
            WHERE username = ?
            """,
            (username,)
        ).fetchone()

    if (
        user is None
        or not user["is_active"]
        or not check_password_hash(user["password_hash"], password)
    ):
        return jsonify({"error": "Identifiants incorrects"}), 401

    session.clear()
    session.permanent = True
    session["user_id"] = user["id"]
    session["username"] = user["username"]
    session["role"] = user["role"]
    session["csrf_token"] = secrets.token_urlsafe(32)

    log_action(user["id"], "LOGIN", "Connexion réussie")

    return jsonify({
        "message": "Connexion réussie",
        "user": {
            "id": user["id"],
            "username": user["username"],
            "role": user["role"]
        },
        "csrf_token": session["csrf_token"]
    })


# INFORMATIONS SUR LA SESSION
@api_bp.get("/auth/me")
@login_required
def current_user():
    return jsonify({
        "id": session["user_id"],
        "username": session["username"],
        "role": session["role"],
        "csrf_token": session["csrf_token"]
    })

# DÉCONNEXION
@api_bp.post("/auth/logout")
@login_required
@csrf_required
def logout():
    user_id = session["user_id"]

    log_action(user_id, "LOGOUT", "Déconnexion")

    session.clear()

    return jsonify({"message": "Déconnexion réussie"})

# ==========================================
# GESTION DES UTILISATEURS
# ==========================================

# 1. Afficher tous les utilisateurs
@api_bp.get("/users")
@role_required("admin")
def list_users():
    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        users = db.execute(
            """
            SELECT id, username, role, is_active, created_at
            FROM users
            ORDER BY id DESC
            """
        ).fetchall()

    return jsonify([dict(user) for user in users])


# 2. Créer un utilisateur
@api_bp.post("/users")
@role_required("admin")
@csrf_required
def create_user():
    data = request.get_json(silent=True) or {}

    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    role = str(data.get("role", "")).strip()

    allowed_roles = ["admin", "technician", "manager", "support"]

    if not username or not password or not role:
        return jsonify({
            "error": "Tous les champs sont obligatoires."
        }), 400

    if len(username) < 3:
        return jsonify({
            "error": "Le nom d'utilisateur doit contenir au moins 3 caractères."
        }), 400

    if len(password) < 8:
        return jsonify({
            "error": "Le mot de passe doit contenir au moins 8 caractères."
        }), 400

    if role not in allowed_roles:
        return jsonify({"error": "Rôle invalide."}), 400

    password_hash = generate_password_hash(password)

    try:
        with get_connection(current_app.config["DATABASE_PATH"]) as db:
            cursor = db.execute(
                """
                INSERT INTO users (username, password_hash, role)
                VALUES (?, ?, ?)
                """,
                (username, password_hash, role)
            )
            user_id = cursor.lastrowid

    except sqlite3.IntegrityError:
        return jsonify({
            "error": "Ce nom d'utilisateur existe déjà."
        }), 409

    log_action(
        session["user_id"],
        "CREATE_USER",
        f"Création du compte : {username}, rôle : {role}"
    )

    return jsonify({
        "message": "Utilisateur créé avec succès.",
        "id": user_id
    }), 201


# 3. Modifier un utilisateur
@api_bp.put("/users/<int:user_id>")
@role_required("admin")
@csrf_required
def update_user(user_id):
    data = request.get_json(silent=True) or {}

    username = str(data.get("username", "")).strip()
    role = str(data.get("role", "")).strip()
    password = str(data.get("password", ""))

    allowed_roles = ["admin", "technician", "manager", "support"]

    if not username or not role:
        return jsonify({
            "error": "Nom d'utilisateur et rôle obligatoires."
        }), 400

    if len(username) < 3:
        return jsonify({
            "error": "Le nom d'utilisateur doit contenir au moins 3 caractères."
        }), 400

    if role not in allowed_roles:
        return jsonify({"error": "Rôle invalide."}), 400

    if password and len(password) < 8:
        return jsonify({
            "error": "Le mot de passe doit contenir au moins 8 caractères."
        }), 400

    if user_id == session["user_id"]:
        with get_connection(current_app.config["DATABASE_PATH"]) as db:
            current = db.execute(
                "SELECT username, role FROM users WHERE id = ?",
                (user_id,)
            ).fetchone()

        if current is None:
            return jsonify({"error": "Utilisateur introuvable."}), 404

        if role != current["role"]:
            return jsonify({
                "error": "Tu ne peux pas modifier ton propre rôle."
            }), 400

    try:
        with get_connection(current_app.config["DATABASE_PATH"]) as db:
            if password:
                db.execute(
                    """
                    UPDATE users
                    SET username = ?, role = ?, password_hash = ?
                    WHERE id = ?
                    """,
                    (
                        username,
                        role,
                        generate_password_hash(password),
                        user_id
                    )
                )
            else:
                db.execute(
                    """
                    UPDATE users
                    SET username = ?, role = ?
                    WHERE id = ?
                    """,
                    (username, role, user_id)
                )

            if db.total_changes == 0:
                return jsonify({
                    "error": "Utilisateur introuvable."
                }), 404

    except sqlite3.IntegrityError:
        return jsonify({
            "error": "Ce nom d'utilisateur existe déjà."
        }), 409

    log_action(
        session["user_id"],
        "UPDATE_USER",
        f"Modification du compte ID : {user_id}"
    )

    return jsonify({
        "message": "Utilisateur modifié avec succès."
    })


# 4. Activer ou désactiver un utilisateur
@api_bp.patch("/users/<int:user_id>/status")
@role_required("admin")
@csrf_required
def change_user_status(user_id):
    data = request.get_json(silent=True) or {}
    is_active = data.get("is_active")

    if is_active not in (True, False, 0, 1):
        return jsonify({
            "error": "Statut invalide."
        }), 400

    is_active = int(is_active)

    if user_id == session["user_id"] and not is_active:
        return jsonify({
            "error": "Tu ne peux pas désactiver ton propre compte."
        }), 400

    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        user = db.execute(
            "SELECT id, username, role, is_active FROM users WHERE id = ?",
            (user_id,)
        ).fetchone()

        if user is None:
            return jsonify({"error": "Utilisateur introuvable."}), 404

        if user["role"] == "admin" and user["is_active"] and not is_active:
            active_admins = db.execute(
                """
                SELECT COUNT(*) FROM users
                WHERE role = 'admin' AND is_active = 1
                """
            ).fetchone()[0]

            if active_admins <= 1:
                return jsonify({
                    "error": "Impossible de désactiver le dernier administrateur actif."
                }), 400

        db.execute(
            "UPDATE users SET is_active = ? WHERE id = ?",
            (is_active, user_id)
        )

    action = "ACTIVATE_USER" if is_active else "DEACTIVATE_USER"

    log_action(
        session["user_id"],
        action,
        f"Compte concerné : {user['username']}"
    )

    return jsonify({
        "message": "Statut de l'utilisateur modifié avec succès."
    })


# 5. Consulter l'historique des actions
@api_bp.get("/audit-logs")
@role_required("admin")
def list_audit_logs():
    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        logs = db.execute(
            """
            SELECT a.id, a.action, a.details, a.created_at,
                   u.username
            FROM audit_logs a
            LEFT JOIN users u ON u.id = a.user_id
            ORDER BY a.id DESC
            LIMIT 100
            """
        ).fetchall()

    return jsonify([dict(log) for log in logs])
# DASHBOARD
@api_bp.get("/dashboard")
@login_required
def dashboard():
    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        total = db.execute(
            "SELECT COUNT(*) FROM equipment"
        ).fetchone()[0]

        online = db.execute(
            "SELECT COUNT(*) FROM equipment WHERE status='online'"
        ).fetchone()[0]

        warning = db.execute(
            "SELECT COUNT(*) FROM equipment WHERE status='warning'"
        ).fetchone()[0]

        offline = db.execute(
            "SELECT COUNT(*) FROM equipment WHERE status='offline'"
        ).fetchone()[0]

        incidents = db.execute(
            "SELECT COUNT(*) FROM incidents WHERE status != 'resolved'"
        ).fetchone()[0]

        recent = db.execute(
            """
            SELECT id, name, ip_address, equipment_type, location, status
            FROM equipment
            ORDER BY id DESC LIMIT 8
            """
        ).fetchall()

    return jsonify({
        "equipment_total": total,
        "equipment_online": online,
        "equipment_warning": warning,
        "equipment_offline": offline,
        "open_incidents": incidents,
        "equipment": [dict(row) for row in recent],
        "traffic_demo": [32, 38, 35, 49, 44, 58, 53, 67, 61, 72, 65, 78]
    })


# CONSULTATION DES ÉQUIPEMENTS
@api_bp.get("/equipment")
@login_required
def list_equipment():
    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        rows = db.execute(
            """
            SELECT id, name, ip_address, equipment_type, location, status
            FROM equipment
            ORDER BY id DESC
            """
        ).fetchall()

    return jsonify([dict(row) for row in rows])


# AJOUT D'ÉQUIPEMENT
@api_bp.post("/equipment")
@role_required("admin", "technician")
@csrf_required
def add_equipment():
    data = request.get_json(silent=True) or {}

    required = ["name", "ip_address", "equipment_type", "location"]

    missing = [
        field for field in required
        if not str(data.get(field, "")).strip()
    ]

    if missing:
        return jsonify({
            "error": "Champs obligatoires manquants : " + ", ".join(missing)
        }), 400

    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        cursor = db.execute(
            """
            INSERT INTO equipment
            (name, ip_address, equipment_type, location, status)
            VALUES (?, ?, ?, ?, 'unknown')
            """,
            tuple(data[field].strip() for field in required)
        )

        equipment_id = cursor.lastrowid

    log_action(
        session["user_id"],
        "ADD_EQUIPMENT",
        f"Équipement ajouté : {data['name']}"
    )

    return jsonify({
        "message": "Équipement ajouté",
        "id": equipment_id
    }), 201


# MODIFICATION D'ÉQUIPEMENT
@api_bp.put("/equipment/<int:equipment_id>")
@role_required("admin", "technician")
@csrf_required
def update_equipment(equipment_id):
    data = request.get_json(silent=True) or {}

    required = ["name", "ip_address", "equipment_type", "location"]

    missing = [
        field for field in required
        if not str(data.get(field, "")).strip()
    ]

    if missing:
        return jsonify({
            "error": "Champs obligatoires manquants : " + ", ".join(missing)
        }), 400

    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        equipment = db.execute(
            "SELECT id, name FROM equipment WHERE id = ?",
            (equipment_id,)
        ).fetchone()

        if equipment is None:
            return jsonify({
                "error": "Équipement introuvable."
            }), 404

        db.execute(
            """
            UPDATE equipment
            SET name = ?, ip_address = ?, equipment_type = ?, location = ?
            WHERE id = ?
            """,
            (
                data["name"].strip(),
                data["ip_address"].strip(),
                data["equipment_type"].strip(),
                data["location"].strip(),
                equipment_id
            )
        )

    log_action(
        session["user_id"],
        "UPDATE_EQUIPMENT",
        f"Équipement modifié : {equipment['name']} (ID : {equipment_id})"
    )

    return jsonify({
        "message": "Équipement modifié avec succès."
    })

# SUPPRESSION D'ÉQUIPEMENT
@api_bp.delete("/equipment/<int:equipment_id>")
@role_required("admin")
@csrf_required
def delete_equipment(equipment_id):

    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        equipment = db.execute(
            "SELECT id, name FROM equipment WHERE id = ?",
            (equipment_id,)
        ).fetchone()

        if equipment is None:
            return jsonify({
                "error": "Équipement introuvable."
            }), 404

        db.execute(
            "DELETE FROM equipment WHERE id = ?",
            (equipment_id,)
        )

    log_action(
        session["user_id"],
        "DELETE_EQUIPMENT",
        f"Équipement supprimé : {equipment['name']} (ID : {equipment_id})"
    )

    return jsonify({
        "message": "Équipement supprimé avec succès."
    })

# CONSULTATION DES INCIDENTS 
@api_bp.get("/incidents")
@login_required
def list_incidents():
    with get_connection(current_app.config["DATABASE_PATH"]) as db:
        rows = db.execute(
            """
            SELECT i.id, i.title, i.severity, i.status, i.created_at,
                   e.name AS equipment_name
            FROM incidents i
            LEFT JOIN equipment e ON e.id = i.equipment_id
            ORDER BY i.id DESC LIMIT 20
            """
        ).fetchall()

    return jsonify([dict(row) for row in rows])
