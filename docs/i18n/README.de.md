<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · **Deutsch** · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris ist ein quelloffener WhatsApp-Bot, in TypeScript geschrieben und für Gruppenchats gemacht. Du betreibst ihn auf deinem eigenen Rechner, Server oder Android-Handy (Termux).

> Der Bot antwortet standardmäßig auf Portugiesisch. Mit `"language": "en-US"` antwortet er auf Englisch; einen deutschen Katalog erzeugst du wie in der Anleitung beschrieben.

## Funktionen

- 136 Befehle: Spiele, Wirtschaftssystem, Level, Memes, Sticker und Werkzeuge
- Gruppenmoderation und Spamschutz
- Passwortgeschützte Weboberfläche mit Chats, Terminal, Logs und Einstellungen
- Eigene Antworten über eine JSON-Datei, ganz ohne Code

## Voraussetzungen

Node.js 22.13 oder neuer, npm 10 und Git. Python 3.10 wird nur für die Übersetzungsskripte benötigt.

## Installation

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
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

```bash
npm start
```

Beim ersten Start erscheint ein QR-Code im Terminal. Öffne in WhatsApp „Verknüpfte Geräte“ und scanne ihn. Für die Kopplung per Code setze `"pairingCode": true`.

## Den Bot benutzen

Sende `!help` in einem Chat für die Kategorien und `!help <Befehl>` für Details.

## Weboberfläche

Während der Bot läuft, öffne `http://localhost:3000`. Ist die Oberfläche aus dem Internet erreichbar, nutze HTTPS und ein starkes Passwort.

## Schritt-für-Schritt-Anleitung

- [Schritt-für-Schritt-Anleitung (Deutsch)](https://github.com/KillovSky/Iris/wiki/Guide-de)
- [Vollständige Dokumentation (auf Portugiesisch)](https://github.com/KillovSky/Iris/wiki)

## Community

Support gibt es nicht über WhatsApp. Nutze [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) oder die [Issues](https://github.com/KillovSky/Iris/issues).

[Veröffentlicht unter der MIT-Lizenz.](../../LICENSE)
