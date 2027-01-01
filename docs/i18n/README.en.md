<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · **English** · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris is an open source WhatsApp bot written in TypeScript and built for group chats. You run it on your own computer, server or Android phone (Termux).

> The bot replies in Portuguese by default. Set `"language": "en-US"` to have it reply in English.

## Features

- 136 commands: games, economy, levels, memes, stickers and utilities
- Group moderation and spam protection
- Password-protected web panel with chats, terminal, logs and settings
- Custom replies from a JSON file, no code needed

## Requirements

Node.js 22.13 or newer, npm 10 and Git. Python 3.10 is only needed for the translation scripts.

## Installation

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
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

```bash
npm start
```

On the first run a QR code appears in the terminal. In WhatsApp, open Linked devices and scan it. To pair with a code instead, set `"pairingCode": true`.

## Using the bot

Send `!help` in a chat to see the categories, and `!help <command>` for details.

## Web panel

While the bot is running, open `http://localhost:3000`. If the panel is reachable from the internet, use HTTPS and a strong password.

## Step-by-step guide

- [Step-by-step guide (English)](https://github.com/KillovSky/Iris/wiki/Guide-en)
- [Full documentation (in Portuguese)](https://github.com/KillovSky/Iris/wiki)

## Community

Support is not given over WhatsApp. Use [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) or [Issues](https://github.com/KillovSky/Iris/issues).

[Released under the MIT license.](../../LICENSE)
