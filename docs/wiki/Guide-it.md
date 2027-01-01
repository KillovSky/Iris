[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · **Italiano** · [Türkçe](Guide-tr)

# Guida passo passo

Íris è un bot WhatsApp open source, scritto in TypeScript e pensato per i gruppi. Lo esegui sul tuo computer, server o telefono Android (Termux).

Node.js 22.13 o superiore, npm 10 e Git. Python 3.10 serve solo per gli script di traduzione.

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

Installa Node.js e Git da nodejs.org e git-scm.com, poi esegui questi comandi in Git Bash.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Installa Termux da F-Droid. Il primo `npm install` sul telefono può richiedere tempo.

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

## Configurazione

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
| `yourName` | Il tuo nome. È anche l’utente del pannello web |
| `owner` | Numeri con accesso completo (prefisso internazionale e numero) |
| `secretKey` | Password del pannello web. Sceglila lunga |
| `prefixes` | Caratteri che avviano un comando |
| `language` | Lingua delle risposte del bot |

Al primo avvio nel terminale compare un codice QR. In WhatsApp apri Dispositivi collegati e inquadralo. Per collegare con un codice, imposta `"pairingCode": true`.

## Usare il bot

Invia `!help` in una chat per vedere le categorie e `!help <comando>` per i dettagli.

## Pannello web

Con il bot in esecuzione, apri `http://localhost:3000`. Se il pannello è raggiungibile da internet, usa HTTPS e una password robusta.

## Lingua delle risposte del bot

Il bot risponde in portoghese per impostazione predefinita. Usa `"language": "en-US"` per l’inglese, oppure genera il catalogo italiano come spiegato nella guida. Altre lingue si possono generare con lo script di traduzione. Controlla il risultato prima di usarlo.

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- it-IT --create-missing
```

```json
"language": "it-IT"
```

## Aggiornamento

```bash
git pull
npm install
npm start
```

## Risoluzione dei problemi

- `npm install` fallisce su `canvas` o `better-sqlite3`: installa un compilatore e Python, poi riprova.
- La porta 3000 è occupata: cambia `httpPort` in `plugins` → `iris/terminal`.
- Il bot non risponde: controlla il prefisso e che `config.json` sia un JSON valido.
- Il codice QR è scaduto: riavvia con `npm start` o usa un codice di collegamento.

## Comunità

Non si offre assistenza su WhatsApp. Usa [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) o le [Issues](https://github.com/KillovSky/Iris/issues).
