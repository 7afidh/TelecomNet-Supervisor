# TelecomNet-Supervisor

Prototype de plateforme web de supervision réseau, réalisé avec Flask, SQLite, HTML, CSS et JavaScript.

## Prérequis
- Windows 10 ou 11
- Python 3.12 recommandé
- Visual Studio Code (facultatif)

## Installation sous Windows

Ouvrir un terminal dans le dossier du projet :

```powershell
py -3.12 -m venv .venv
.venv\Scripts\activate
pip install -r backend\requirements.txt
```

Si la commande `py -3.12` n'existe pas, utiliser `python -m venv .venv`.

## Démarrage

```powershell
cd backend
python run.py
```

Ouvrir ensuite http://127.0.0.1:5000 dans le navigateur.

## API disponibles
- `GET /api/health` : état du serveur
- `GET /api/dashboard` : indicateurs du tableau de bord
- `GET /api/equipment` : liste des équipements
- `POST /api/equipment` : ajout d'un équipement
- `GET /api/incidents` : liste des incidents

## Important
Les équipements et valeurs présents dans cette version sont des données de démonstration. Les adresses du bloc TEST-NET (192.0.2.0/24) sont réservées à la documentation et ne désignent pas des équipements réels. Aucun scan réseau ni aucune action de configuration réelle n'est exécuté.

Cette version n'intègre pas encore l'authentification, SNMP, les notifications ni les automatisations. Ces fonctions seront ajoutées dans les prochaines étapes.
