from app import create_app

app = create_app()

if __name__ == "__main__":
    # Accessible uniquement depuis la machine locale pour cette version de développement.
    app.run(host="127.0.0.1", port=5000, debug=True)
