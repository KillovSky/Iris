[Português](Home) · **English** · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# Step-by-step guide

Íris is an open source WhatsApp bot written in TypeScript and built for group chats. You run it on your own computer, server or Android phone (Termux).

Node.js 22.13 or newer, npm 10 and Git. Python 3.10 is only needed for the translation scripts.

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

Install Node.js and Git from nodejs.org and git-scm.com, then run these commands in Git Bash.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Install Termux from F-Droid. The first `npm install` can take a while on a phone.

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
  "language": "en-US"
}
```

| `config.json` | |
|---|---|
| `yourName` | Your name. It is also the web panel username |
| `owner` | Numbers with full access (country code and number) |
| `secretKey` | Web panel password. Use a long one |
| `prefixes` | Characters that start a command |
| `language` | Language of the bot replies |

On the first run a QR code appears in the terminal. In WhatsApp, open Linked devices and scan it. To pair with a code instead, set `"pairingCode": true`.

## Using the bot

Send `!help` in a chat to see the categories, and `!help <command>` for details.

## Web panel

While the bot is running, open `http://localhost:3000`. If the panel is reachable from the internet, use HTTPS and a strong password.

## Language of the bot replies

The bot replies in Portuguese by default. Set `"language": "en-US"` to have it reply in English. Other languages can be generated with the translation script. Review the result before using it.

## Updating

```bash
git pull
npm install
npm start
```

## Troubleshooting

- `npm install` fails on `canvas` or `better-sqlite3`: install a compiler and Python, then run it again.
- Port 3000 is already in use: change `httpPort` under `plugins` → `iris/terminal`.
- The bot does not answer: check the prefix and that `config.json` is valid JSON.
- The QR code expired: restart with `npm start`, or use a pairing code.

## Community

Support is not given over WhatsApp. Use [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) or [Issues](https://github.com/KillovSky/Iris/issues).
