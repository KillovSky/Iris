[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · **Deutsch** · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# Schritt-für-Schritt-Anleitung

Íris ist ein quelloffener WhatsApp-Bot, in TypeScript geschrieben und für Gruppenchats gemacht. Du betreibst ihn auf deinem eigenen Rechner, Server oder Android-Handy (Termux).

Node.js 22.12 oder neuer, npm 10 und Git. Python 3.10 wird nur für die Übersetzungsskripte benötigt.

## Linux (Ubuntu / Debian)

```bash
sudo apt-get update
sudo apt-get install -y git build-essential python3
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
nano databases/config.json
npm start
```

## Windows

Installiere Node.js und Git von nodejs.org und git-scm.com und führe diese Befehle in Git Bash aus.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Installiere Termux über F-Droid. Das erste `npm install` kann auf dem Handy dauern.

```bash
pkg update && pkg upgrade -y
pkg install -y nodejs git python make clang
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
nano databases/config.json
npm start
```

## Docker

```bash
cp databases/config.example.json databases/config.json
cp docs/wiki/docker/docker-compose.example.yml docker-compose.yml
docker compose up -d
docker compose logs -f iris
```

## Konfiguration

```json
{
  "yourName": "Name",
  "owner": ["5511999999999@s.whatsapp.net"],
  "secretKey": "change-this-long-password",
  "prefixes": ["!"],
  "language": "pt-BR"
}
```

| `config.json` | |
|---|---|
| `yourName` | Dein Name, zugleich der Benutzername der Weboberfläche |
| `owner` | Nummern mit vollem Zugriff (Ländervorwahl und Nummer) |
| `secretKey` | Passwort der Weboberfläche. Wähle ein langes |
| `prefixes` | Zeichen, mit denen ein Befehl beginnt |
| `language` | Sprache der Bot-Antworten |

Beim ersten Start erscheint ein QR-Code im Terminal. Öffne in WhatsApp „Verknüpfte Geräte“ und scanne ihn. Für die Kopplung per Code setze `"pairingCode": true`.

## Den Bot benutzen

Sende `!help` in einem Chat für die Kategorien und `!help <Befehl>` für Details.

## Weboberfläche

Während der Bot läuft, öffne `http://localhost:3000`. Ist die Oberfläche aus dem Internet erreichbar, nutze HTTPS und ein starkes Passwort.

## Sprache der Bot-Antworten

Der Bot antwortet standardmäßig auf Portugiesisch. Mit `"language": "en-US"` antwortet er auf Englisch; einen deutschen Katalog erzeugst du wie in der Anleitung beschrieben. Weitere Sprachen lassen sich mit dem Übersetzungsskript erzeugen. Prüfe das Ergebnis vor der Nutzung.

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- de-DE --create-missing
```

```json
"language": "de-DE"
```

## Aktualisieren

```bash
git pull
npm install
npm start
```

## Fehlerbehebung

- `npm install` scheitert an `canvas` oder `better-sqlite3`: Compiler und Python installieren und erneut ausführen.
- Port 3000 ist belegt: `httpPort` unter `plugins` → `iris/terminal` ändern.
- Der Bot antwortet nicht: Präfix prüfen und ob `config.json` gültiges JSON ist.
- Der QR-Code ist abgelaufen: `npm start` neu ausführen oder einen Kopplungscode verwenden.

## Community

Support gibt es nicht über WhatsApp. Nutze [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) oder die [Issues](https://github.com/KillovSky/Iris/issues).
