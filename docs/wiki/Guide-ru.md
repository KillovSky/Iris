[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · **Русский** · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# Пошаговое руководство

Íris — бот для WhatsApp с открытым исходным кодом, написанный на TypeScript и созданный для групповых чатов. Он работает на вашем компьютере, сервере или телефоне Android (Termux).

Node.js 22.13 или новее, npm 10 и Git. Python 3.10 нужен только для скриптов перевода.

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

Установите Node.js и Git с сайтов nodejs.org и git-scm.com и выполните эти команды в Git Bash.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Установите Termux из F-Droid. Первый `npm install` на телефоне может идти долго.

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

## Настройка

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
| `yourName` | Ваше имя. Оно же логин веб-панели |
| `owner` | Номера с полным доступом (код страны и номер) |
| `secretKey` | Пароль веб-панели. Сделайте его длинным |
| `prefixes` | Символы, с которых начинается команда |
| `language` | Язык ответов бота |

При первом запуске в терминале появится QR-код. В WhatsApp откройте «Связанные устройства» и отсканируйте его. Для привязки по коду укажите `"pairingCode": true`.

## Как пользоваться ботом

Отправьте `!help` в чат, чтобы увидеть категории, и `!help <команда>` — подробности.

## Веб-панель

Пока бот запущен, откройте `http://localhost:3000`. Если панель доступна из интернета, используйте HTTPS и надёжный пароль.

## Язык ответов бота

По умолчанию бот отвечает на португальском. Для английского укажите `"language": "en-US"`, а русский каталог создайте, как описано в руководстве. Другие языки можно создать скриптом перевода. Проверьте результат перед использованием.

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- ru-RU --create-missing
```

```json
"language": "ru-RU"
```

## Обновление

```bash
git pull
npm install
npm start
```

## Решение проблем

- `npm install` падает на `canvas` или `better-sqlite3`: установите компилятор и Python и повторите.
- Порт 3000 занят: измените `httpPort` в разделе `plugins` → `iris/terminal`.
- Бот не отвечает: проверьте префикс и что `config.json` — корректный JSON.
- QR-код истёк: перезапустите `npm start` или используйте код привязки.

## Сообщество

Поддержка в WhatsApp не оказывается. Пишите в [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) или [Issues](https://github.com/KillovSky/Iris/issues).
