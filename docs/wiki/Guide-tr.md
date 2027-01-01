[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · **Türkçe**

# Adım adım rehber

Íris, TypeScript ile yazılmış, gruplar için tasarlanmış açık kaynaklı bir WhatsApp botudur. Kendi bilgisayarınızda, sunucunuzda veya Android telefonunuzda (Termux) çalıştırırsınız.

Node.js 22.13 veya üzeri, npm 10 ve Git. Python 3.10 yalnızca çeviri betikleri için gerekir.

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

nodejs.org ve git-scm.com adreslerinden Node.js ile Git’i kurun, sonra bu komutları Git Bash’te çalıştırın.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Termux’u F-Droid’den kurun. İlk `npm install` telefonda uzun sürebilir.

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

İlk çalıştırmada terminalde bir QR kod görünür. WhatsApp’ta Bağlı cihazlar’ı açıp okutun. Kodla eşleştirmek için `"pairingCode": true` yapın.

## Botu kullanmak

Kategorileri görmek için sohbete `!help`, ayrıntı için `!help <komut>` yazın.

## Web paneli

Bot çalışırken `http://localhost:3000` adresini açın. Panel internetten erişilebiliyorsa HTTPS ve güçlü bir parola kullanın.

## Bot yanıtlarının dili

Bot varsayılan olarak Portekizce yanıt verir. İngilizce için `"language": "en-US"` kullanın ya da rehberdeki gibi Türkçe kataloğu oluşturun. Başka diller çeviri betiğiyle üretilebilir. Kullanmadan önce sonucu gözden geçirin.

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- tr-TR --create-missing
```

```json
"language": "tr-TR"
```

## Güncelleme

```bash
git pull
npm install
npm start
```

## Sorun giderme

- `npm install` `canvas` veya `better-sqlite3` adımında başarısız olursa derleyici ve Python kurup yeniden çalıştırın.
- 3000 portu kullanımdaysa `plugins` → `iris/terminal` altındaki `httpPort` değerini değiştirin.
- Bot yanıt vermiyorsa öneki ve `config.json` dosyasının geçerli JSON olduğunu kontrol edin.
- QR kodun süresi dolduysa `npm start` ile yeniden başlatın veya eşleştirme kodu kullanın.

## Topluluk

WhatsApp üzerinden destek verilmez. [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) veya [Issues](https://github.com/KillovSky/Iris/issues) kullanın.
