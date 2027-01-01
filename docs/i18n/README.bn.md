<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · **বাংলা** · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris একটি ওপেন সোর্স WhatsApp বট, TypeScript-এ লেখা এবং গ্রুপ চ্যাটের জন্য তৈরি। আপনি এটি নিজের কম্পিউটার, সার্ভার বা Android ফোনে (Termux) চালাবেন।

> বট সাধারণত পর্তুগিজ ভাষায় উত্তর দেয়। ইংরেজির জন্য `"language": "en-US"` দিন, অথবা গাইড অনুযায়ী বাংলা ক্যাটালগ তৈরি করুন।

## বৈশিষ্ট্য

- ১৩৬টি কমান্ড: গেম, ইকোনমি, লেভেল, মিম, স্টিকার ও দরকারি টুল
- গ্রুপ নিয়ন্ত্রণ ও স্প্যাম থেকে সুরক্ষা
- পাসওয়ার্ড-সুরক্ষিত ওয়েব প্যানেল: চ্যাট, টার্মিনাল, লগ ও সেটিংস
- কোড না লিখে JSON ফাইল থেকে নিজের উত্তর

## যা লাগবে

Node.js 22.13 বা নতুন, npm 10 এবং Git। Python 3.10 শুধু অনুবাদ স্ক্রিপ্টের জন্য লাগে।

## ইনস্টলেশন

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
```

## কনফিগারেশন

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
| `yourName` | আপনার নাম। এটিই ওয়েব প্যানেলের ইউজারনেম |
| `owner` | পূর্ণ অনুমতিপ্রাপ্ত নম্বর (দেশের কোডসহ) |
| `secretKey` | ওয়েব প্যানেলের পাসওয়ার্ড। লম্বা রাখুন |
| `prefixes` | যে চিহ্ন দিয়ে কমান্ড শুরু হয় |
| `language` | বটের উত্তরের ভাষা |

```bash
npm start
```

প্রথমবার চালালে টার্মিনালে একটি QR কোড দেখা যাবে। WhatsApp-এ Linked devices খুলে স্ক্যান করুন। কোড দিয়ে যুক্ত করতে `"pairingCode": true` দিন।

## বট ব্যবহার

বিভাগ দেখতে চ্যাটে `!help` এবং বিস্তারিত জানতে `!help <কমান্ড>` পাঠান।

## ওয়েব প্যানেল

বট চালু থাকলে `http://localhost:3000` খুলুন। প্যানেল ইন্টারনেট থেকে খোলা গেলে HTTPS ও শক্তিশালী পাসওয়ার্ড ব্যবহার করুন।

## ধাপে ধাপে গাইড

- [ধাপে ধাপে গাইড (বাংলা)](https://github.com/KillovSky/Iris/wiki/Guide-bn)
- [সম্পূর্ণ নথি (পর্তুগিজ ভাষায়)](https://github.com/KillovSky/Iris/wiki)

## কমিউনিটি

WhatsApp-এ সহায়তা দেওয়া হয় না। [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) বা [Issues](https://github.com/KillovSky/Iris/issues) ব্যবহার করুন।

[MIT লাইসেন্সে প্রকাশিত।](../../LICENSE)
