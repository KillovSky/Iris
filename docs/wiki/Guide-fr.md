[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · **Français** · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# Guide pas à pas

Íris est un bot WhatsApp open source, écrit en TypeScript et conçu pour les groupes. Vous l’exécutez sur votre ordinateur, votre serveur ou un téléphone Android (Termux).

Node.js 22.12 ou plus récent, npm 10 et Git. Python 3.10 ne sert qu’aux scripts de traduction.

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

Installez Node.js et Git depuis nodejs.org et git-scm.com, puis lancez ces commandes dans Git Bash.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Installez Termux depuis F-Droid. Le premier `npm install` peut être long sur un téléphone.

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

## Configuration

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
| `yourName` | Votre nom. C’est aussi l’identifiant du panneau web |
| `owner` | Numéros avec accès complet (indicatif du pays et numéro) |
| `secretKey` | Mot de passe du panneau web. Choisissez-le long |
| `prefixes` | Caractères qui introduisent une commande |
| `language` | Langue des réponses du bot |

Au premier lancement, un code QR s’affiche dans le terminal. Dans WhatsApp, ouvrez Appareils connectés et scannez-le. Pour associer avec un code, utilisez `"pairingCode": true`.

## Utiliser le bot

Envoyez `!help` dans une discussion pour voir les catégories, et `!help <commande>` pour le détail.

## Panneau web

Quand le bot tourne, ouvrez `http://localhost:3000`. Si le panneau est accessible depuis internet, utilisez HTTPS et un mot de passe robuste.

## Langue des réponses du bot

Le bot répond en portugais par défaut. Utilisez `"language": "en-US"` pour l’anglais, ou générez le catalogue français comme l’explique le guide. D’autres langues peuvent être générées avec le script de traduction. Relisez le résultat avant de l’utiliser.

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- fr-FR --create-missing
```

```json
"language": "fr-FR"
```

## Mise à jour

```bash
git pull
npm install
npm start
```

## Dépannage

- `npm install` échoue sur `canvas` ou `better-sqlite3` : installez un compilateur et Python, puis relancez.
- Le port 3000 est occupé : changez `httpPort` dans `plugins` → `iris/terminal`.
- Le bot ne répond pas : vérifiez le préfixe et la validité du JSON de `config.json`.
- Le code QR a expiré : relancez `npm start` ou utilisez un code d’association.

## Communauté

Aucune assistance n’est fournie sur WhatsApp. Utilisez [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) ou les [Issues](https://github.com/KillovSky/Iris/issues).
