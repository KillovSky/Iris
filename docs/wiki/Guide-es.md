[Português](Home) · [English](Guide-en) · **Español** · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# Guía paso a paso

Íris es un bot de WhatsApp de código abierto, escrito en TypeScript y pensado para grupos. Lo ejecutas en tu computadora, servidor o teléfono Android (Termux).

Node.js 22.13 o superior, npm 10 y Git. Python 3.10 solo se necesita para los scripts de traducción.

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

Instala Node.js y Git desde nodejs.org y git-scm.com, y ejecuta estos comandos en Git Bash.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Instala Termux desde F-Droid. El primer `npm install` puede tardar en un teléfono.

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

En la primera ejecución aparece un código QR en la terminal. En WhatsApp, abre Dispositivos vinculados y escanéalo. Para vincular con un código, usa `"pairingCode": true`.

## Cómo usar el bot

Envía `!help` en un chat para ver las categorías y `!help <comando>` para ver los detalles.

## Panel web

Con el bot en marcha, abre `http://localhost:3000`. Si el panel es accesible desde internet, usa HTTPS y una contraseña fuerte.

## Idioma de las respuestas del bot

El bot responde en portugués de forma predeterminada. Usa `"language": "en-US"` para inglés; para español, genera el catálogo como se explica en la guía. Se pueden generar otros idiomas con el script de traducción. Revisa el resultado antes de usarlo.

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- es-ES --create-missing
```

```json
"language": "es-ES"
```

## Actualizar

```bash
git pull
npm install
npm start
```

## Solución de problemas

- `npm install` falla en `canvas` o `better-sqlite3`: instala un compilador y Python y vuelve a ejecutarlo.
- El puerto 3000 está en uso: cambia `httpPort` en `plugins` → `iris/terminal`.
- El bot no responde: revisa el prefijo y que `config.json` sea un JSON válido.
- El código QR caducó: reinicia con `npm start` o usa un código de vinculación.

## Comunidad

No se da soporte por WhatsApp. Usa [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) o [Issues](https://github.com/KillovSky/Iris/issues).
