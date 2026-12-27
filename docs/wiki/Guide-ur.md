[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · **اردو** · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

<div dir="rtl">

# مرحلہ وار گائیڈ

Íris ایک اوپن سورس واٹس ایپ بوٹ ہے جو TypeScript میں لکھا گیا اور گروپ چیٹ کے لیے بنایا گیا ہے۔ آپ اسے اپنے کمپیوٹر، سرور یا اینڈرائیڈ فون (Termux) پر چلاتے ہیں۔

Node.js 22.12 یا نیا، npm 10 اور Git۔ Python 3.10 صرف ترجمے کے اسکرپٹس کے لیے چاہیے۔

## Linux (Ubuntu / Debian)

<div dir="ltr">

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

</div>

## Windows

nodejs.org اور git-scm.com سے Node.js اور Git انسٹال کریں، پھر یہ کمانڈز Git Bash میں چلائیں۔

<div dir="ltr">

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

</div>

## اینڈرائیڈ (Termux)

Termux کو F-Droid سے انسٹال کریں۔ فون پر پہلا `npm install` وقت لے سکتا ہے۔

<div dir="ltr">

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

</div>

## Docker

<div dir="ltr">

```bash
cp databases/config.example.json databases/config.json
cp docs/wiki/docker/docker-compose.example.yml docker-compose.yml
docker compose up -d
docker compose logs -f iris
```

</div>

## ترتیبات

<div dir="ltr">

```json
{
  "yourName": "Name",
  "owner": ["5511999999999@s.whatsapp.net"],
  "secretKey": "change-this-long-password",
  "prefixes": ["!"],
  "language": "pt-BR"
}
```

</div>

| `config.json` | |
|---|---|
| `yourName` | آپ کا نام۔ یہی ویب پینل کا یوزر نیم بھی ہے |
| `owner` | مکمل رسائی والے نمبر (ملک کا کوڈ اور نمبر) |
| `secretKey` | ویب پینل کا پاس ورڈ۔ لمبا رکھیں |
| `prefixes` | کمانڈ شروع کرنے والی علامتیں |
| `language` | بوٹ کے جوابات کی زبان |

پہلی بار چلانے پر ٹرمینل میں QR کوڈ نظر آتا ہے۔ واٹس ایپ میں Linked devices کھول کر اسے اسکین کریں۔ کوڈ سے جوڑنے کے لیے `"pairingCode": true` رکھیں۔

## بوٹ کا استعمال

زمرے دیکھنے کے لیے چیٹ میں `!help` اور تفصیل کے لیے `!help <کمانڈ>` بھیجیں۔

## ویب پینل

بوٹ چلتے وقت `http://localhost:3000` کھولیں۔ اگر پینل انٹرنیٹ سے قابل رسائی ہو تو HTTPS اور مضبوط پاس ورڈ استعمال کریں۔

## بوٹ کے جوابات کی زبان

بوٹ عام طور پر پرتگالی میں جواب دیتا ہے۔ انگریزی کے لیے `"language": "en-US"` رکھیں، یا گائیڈ کے مطابق اردو کیٹلاگ بنائیں۔ دوسری زبانیں ترجمے کے اسکرپٹ سے بنائی جا سکتی ہیں۔ استعمال سے پہلے نتیجہ جانچ لیں۔

<div dir="ltr">

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- ur-PK --create-missing
```

</div>

<div dir="ltr">

```json
"language": "ur-PK"
```

</div>

## اپ ڈیٹ کرنا

<div dir="ltr">

```bash
git pull
npm install
npm start
```

</div>

## مسائل کا حل

- `canvas` یا `better-sqlite3` پر `npm install` ناکام ہو تو کمپائلر اور Python انسٹال کر کے دوبارہ چلائیں۔
- پورٹ 3000 مصروف ہو تو `plugins` ← `iris/terminal` میں `httpPort` بدلیں۔
- بوٹ جواب نہ دے تو پریفکس اور `config.json` کے درست JSON ہونے کی جانچ کریں۔
- QR کوڈ کی مدت ختم ہو جائے تو `npm start` دوبارہ چلائیں یا پیئرنگ کوڈ استعمال کریں۔

## کمیونٹی

واٹس ایپ پر مدد فراہم نہیں کی جاتی۔ [Discord](https://discord.gg/ZtN9UH7XZu)، [Telegram](https://t.me/PROJETOIRIS) یا [Issues](https://github.com/KillovSky/Iris/issues) استعمال کریں۔

</div>
