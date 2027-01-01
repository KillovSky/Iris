<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · **Français** · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris est un bot WhatsApp open source, écrit en TypeScript et conçu pour les groupes. Vous l’exécutez sur votre ordinateur, votre serveur ou un téléphone Android (Termux).

> Le bot répond en portugais par défaut. Utilisez `"language": "en-US"` pour l’anglais, ou générez le catalogue français comme l’explique le guide.

## Fonctionnalités

- 136 commandes : jeux, économie, niveaux, memes, stickers et utilitaires
- Modération de groupe et protection contre le spam
- Panneau web protégé par mot de passe : discussions, terminal, journaux et réglages
- Réponses personnalisées depuis un fichier JSON, sans code

## Prérequis

Node.js 22.13 ou plus récent, npm 10 et Git. Python 3.10 ne sert qu’aux scripts de traduction.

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

```bash
npm start
```

Au premier lancement, un code QR s’affiche dans le terminal. Dans WhatsApp, ouvrez Appareils connectés et scannez-le. Pour associer avec un code, utilisez `"pairingCode": true`.

## Utiliser le bot

Envoyez `!help` dans une discussion pour voir les catégories, et `!help <commande>` pour le détail.

## Panneau web

Quand le bot tourne, ouvrez `http://localhost:3000`. Si le panneau est accessible depuis internet, utilisez HTTPS et un mot de passe robuste.

## Guide pas à pas

- [Guide pas à pas (Français)](https://github.com/KillovSky/Iris/wiki/Guide-fr)
- [Documentation complète (en portugais)](https://github.com/KillovSky/Iris/wiki)

## Communauté

Aucune assistance n’est fournie sur WhatsApp. Utilisez [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) ou les [Issues](https://github.com/KillovSky/Iris/issues).

[Distribué sous licence MIT.](../../LICENSE)
