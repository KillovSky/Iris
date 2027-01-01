<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · **Español** · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris es un bot de WhatsApp de código abierto, escrito en TypeScript y pensado para grupos. Lo ejecutas en tu computadora, servidor o teléfono Android (Termux).

> El bot responde en portugués de forma predeterminada. Usa `"language": "en-US"` para inglés; para español, genera el catálogo como se explica en la guía.

## Funciones

- 136 comandos: juegos, economía, niveles, memes, stickers y utilidades
- Moderación de grupos y protección contra spam
- Panel web con contraseña: chats, terminal, registros y ajustes
- Respuestas propias desde un archivo JSON, sin programar

## Requisitos

Node.js 22.13 o superior, npm 10 y Git. Python 3.10 solo se necesita para los scripts de traducción.

## Instalación

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
```

## Configuración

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
| `yourName` | Tu nombre. También es el usuario del panel web |
| `owner` | Números con acceso total (código de país y número) |
| `secretKey` | Contraseña del panel web. Usa una larga |
| `prefixes` | Caracteres que inician un comando |
| `language` | Idioma de las respuestas del bot |

```bash
npm start
```

En la primera ejecución aparece un código QR en la terminal. En WhatsApp, abre Dispositivos vinculados y escanéalo. Para vincular con un código, usa `"pairingCode": true`.

## Cómo usar el bot

Envía `!help` en un chat para ver las categorías y `!help <comando>` para ver los detalles.

## Panel web

Con el bot en marcha, abre `http://localhost:3000`. Si el panel es accesible desde internet, usa HTTPS y una contraseña fuerte.

## Guía paso a paso

- [Guía paso a paso (Español)](https://github.com/KillovSky/Iris/wiki/Guide-es)
- [Documentación completa (en portugués)](https://github.com/KillovSky/Iris/wiki)

## Comunidad

No se da soporte por WhatsApp. Usa [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) o [Issues](https://github.com/KillovSky/Iris/issues).

[Publicado bajo la licencia MIT.](../../LICENSE)
