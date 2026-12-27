<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · **Italiano** · [Türkçe](README.tr.md)

# Projeto Íris

Íris è un bot WhatsApp open source, scritto in TypeScript e pensato per i gruppi. Lo esegui sul tuo computer, server o telefono Android (Termux).

> Il bot risponde in portoghese per impostazione predefinita. Usa `"language": "en-US"` per l’inglese, oppure genera il catalogo italiano come spiegato nella guida.

## Funzionalità

- 136 comandi: giochi, economia, livelli, meme, sticker e utilità
- Moderazione dei gruppi e protezione dallo spam
- Pannello web con password: chat, terminale, log e impostazioni
- Risposte personalizzate da un file JSON, senza codice

## Requisiti

Node.js 22.12 o superiore, npm 10 e Git. Python 3.10 serve solo per gli script di traduzione.

## Installazione

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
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

```bash
npm start
```

Al primo avvio nel terminale compare un codice QR. In WhatsApp apri Dispositivi collegati e inquadralo. Per collegare con un codice, imposta `"pairingCode": true`.

## Usare il bot

Invia `!help` in una chat per vedere le categorie e `!help <comando>` per i dettagli.

## Pannello web

Con il bot in esecuzione, apri `http://localhost:3000`. Se il pannello è raggiungibile da internet, usa HTTPS e una password robusta.

## Guida passo passo

- [Guida passo passo (Italiano)](https://github.com/KillovSky/Iris/wiki/Guide-it)
- [Documentazione completa (in portoghese)](https://github.com/KillovSky/Iris/wiki)

## Comunità

Non si offre assistenza su WhatsApp. Usa [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) o le [Issues](https://github.com/KillovSky/Iris/issues).

[Distribuito con licenza MIT.](../../LICENSE)
