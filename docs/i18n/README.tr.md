<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · **Türkçe**

# Projeto Íris

Íris, TypeScript ile yazılmış, gruplar için tasarlanmış açık kaynaklı bir WhatsApp botudur. Kendi bilgisayarınızda, sunucunuzda veya Android telefonunuzda (Termux) çalıştırırsınız.

> Bot varsayılan olarak Portekizce yanıt verir. İngilizce için `"language": "en-US"` kullanın ya da rehberdeki gibi Türkçe kataloğu oluşturun.

## Özellikler

- 136 komut: oyunlar, ekonomi, seviyeler, capsler, çıkartmalar ve araçlar
- Grup yönetimi ve spam koruması
- Parola korumalı web paneli: sohbetler, terminal, günlükler ve ayarlar
- Kod yazmadan, JSON dosyasıyla özel yanıtlar

## Gereksinimler

Node.js 22.13 veya üzeri, npm 10 ve Git. Python 3.10 yalnızca çeviri betikleri için gerekir.

## Kurulum

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
```

## Yapılandırma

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
| `yourName` | Adınız. Web panelinin kullanıcı adı da budur |
| `owner` | Tam yetkili numaralar (ülke kodu ve numara) |
| `secretKey` | Web paneli parolası. Uzun olsun |
| `prefixes` | Komut başlatan karakterler |
| `language` | Bot yanıtlarının dili |

```bash
npm start
```

İlk çalıştırmada terminalde bir QR kod görünür. WhatsApp’ta Bağlı cihazlar’ı açıp okutun. Kodla eşleştirmek için `"pairingCode": true` yapın.

## Botu kullanmak

Kategorileri görmek için sohbete `!help`, ayrıntı için `!help <komut>` yazın.

## Web paneli

Bot çalışırken `http://localhost:3000` adresini açın. Panel internetten erişilebiliyorsa HTTPS ve güçlü bir parola kullanın.

## Adım adım rehber

- [Adım adım rehber (Türkçe)](https://github.com/KillovSky/Iris/wiki/Guide-tr)
- [Tam belgeler (Portekizce)](https://github.com/KillovSky/Iris/wiki)

## Topluluk

WhatsApp üzerinden destek verilmez. [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) veya [Issues](https://github.com/KillovSky/Iris/issues) kullanın.

[MIT lisansı ile dağıtılır.](../../LICENSE)
