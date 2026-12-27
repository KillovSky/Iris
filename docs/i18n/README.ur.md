<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · **اردو** · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

<div dir="rtl">

# Projeto Íris

Íris ایک اوپن سورس واٹس ایپ بوٹ ہے جو TypeScript میں لکھا گیا اور گروپ چیٹ کے لیے بنایا گیا ہے۔ آپ اسے اپنے کمپیوٹر، سرور یا اینڈرائیڈ فون (Termux) پر چلاتے ہیں۔

> بوٹ عام طور پر پرتگالی میں جواب دیتا ہے۔ انگریزی کے لیے `"language": "en-US"` رکھیں، یا گائیڈ کے مطابق اردو کیٹلاگ بنائیں۔

## خصوصیات

- 136 کمانڈز: گیمز، معیشت، لیول، میمز، اسٹیکرز اور مفید ٹولز
- گروپ کی نگرانی اور اسپام سے تحفظ
- پاس ورڈ والا ویب پینل: چیٹس، ٹرمینل، لاگز اور سیٹنگز
- کوڈ لکھے بغیر JSON فائل سے اپنے جوابات

## ضروریات

Node.js 22.12 یا نیا، npm 10 اور Git۔ Python 3.10 صرف ترجمے کے اسکرپٹس کے لیے چاہیے۔

## انسٹالیشن

<div dir="ltr">

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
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

<div dir="ltr">

```bash
npm start
```

</div>

پہلی بار چلانے پر ٹرمینل میں QR کوڈ نظر آتا ہے۔ واٹس ایپ میں Linked devices کھول کر اسے اسکین کریں۔ کوڈ سے جوڑنے کے لیے `"pairingCode": true` رکھیں۔

## بوٹ کا استعمال

زمرے دیکھنے کے لیے چیٹ میں `!help` اور تفصیل کے لیے `!help <کمانڈ>` بھیجیں۔

## ویب پینل

بوٹ چلتے وقت `http://localhost:3000` کھولیں۔ اگر پینل انٹرنیٹ سے قابل رسائی ہو تو HTTPS اور مضبوط پاس ورڈ استعمال کریں۔

## مرحلہ وار گائیڈ

- [مرحلہ وار گائیڈ (اردو)](https://github.com/KillovSky/Iris/wiki/Guide-ur)
- [مکمل دستاویزات (پرتگالی میں)](https://github.com/KillovSky/Iris/wiki)

## کمیونٹی

واٹس ایپ پر مدد فراہم نہیں کی جاتی۔ [Discord](https://discord.gg/ZtN9UH7XZu)، [Telegram](https://t.me/PROJETOIRIS) یا [Issues](https://github.com/KillovSky/Iris/issues) استعمال کریں۔

[MIT لائسنس کے تحت جاری۔](../../LICENSE)

</div>
