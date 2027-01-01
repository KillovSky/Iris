<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · **Русский** · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris — бот для WhatsApp с открытым исходным кодом, написанный на TypeScript и созданный для групповых чатов. Он работает на вашем компьютере, сервере или телефоне Android (Termux).

> По умолчанию бот отвечает на португальском. Для английского укажите `"language": "en-US"`, а русский каталог создайте, как описано в руководстве.

## Возможности

- 136 команд: игры, экономика, уровни, мемы, стикеры и утилиты
- Модерация групп и защита от спама
- Веб-панель с паролем: чаты, терминал, логи и настройки
- Свои ответы из JSON-файла без программирования

## Требования

Node.js 22.13 или новее, npm 10 и Git. Python 3.10 нужен только для скриптов перевода.

## Установка

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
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

```bash
npm start
```

При первом запуске в терминале появится QR-код. В WhatsApp откройте «Связанные устройства» и отсканируйте его. Для привязки по коду укажите `"pairingCode": true`.

## Как пользоваться ботом

Отправьте `!help` в чат, чтобы увидеть категории, и `!help <команда>` — подробности.

## Веб-панель

Пока бот запущен, откройте `http://localhost:3000`. Если панель доступна из интернета, используйте HTTPS и надёжный пароль.

## Пошаговое руководство

- [Пошаговое руководство (Русский)](https://github.com/KillovSky/Iris/wiki/Guide-ru)
- [Полная документация (на португальском)](https://github.com/KillovSky/Iris/wiki)

## Сообщество

Поддержка в WhatsApp не оказывается. Пишите в [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) или [Issues](https://github.com/KillovSky/Iris/issues).

[Распространяется по лицензии MIT.](../../LICENSE)
