[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · **বাংলা** · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# ধাপে ধাপে গাইড

Íris একটি ওপেন সোর্স WhatsApp বট, TypeScript-এ লেখা এবং গ্রুপ চ্যাটের জন্য তৈরি। আপনি এটি নিজের কম্পিউটার, সার্ভার বা Android ফোনে (Termux) চালাবেন।

Node.js 22.12 বা নতুন, npm 10 এবং Git। Python 3.10 শুধু অনুবাদ স্ক্রিপ্টের জন্য লাগে।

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

nodejs.org ও git-scm.com থেকে Node.js ও Git ইনস্টল করে Git Bash-এ এই কমান্ডগুলো চালান।

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

F-Droid থেকে Termux ইনস্টল করুন। ফোনে প্রথম `npm install` সময় নিতে পারে।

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

প্রথমবার চালালে টার্মিনালে একটি QR কোড দেখা যাবে। WhatsApp-এ Linked devices খুলে স্ক্যান করুন। কোড দিয়ে যুক্ত করতে `"pairingCode": true` দিন।

## বট ব্যবহার

বিভাগ দেখতে চ্যাটে `!help` এবং বিস্তারিত জানতে `!help <কমান্ড>` পাঠান।

## ওয়েব প্যানেল

বট চালু থাকলে `http://localhost:3000` খুলুন। প্যানেল ইন্টারনেট থেকে খোলা গেলে HTTPS ও শক্তিশালী পাসওয়ার্ড ব্যবহার করুন।

## বটের উত্তরের ভাষা

বট সাধারণত পর্তুগিজ ভাষায় উত্তর দেয়। ইংরেজির জন্য `"language": "en-US"` দিন, অথবা গাইড অনুযায়ী বাংলা ক্যাটালগ তৈরি করুন। অনুবাদ স্ক্রিপ্ট দিয়ে অন্য ভাষাও তৈরি করা যায়। ব্যবহারের আগে ফলাফল যাচাই করুন।

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- bn-BD --create-missing
```

```json
"language": "bn-BD"
```

## আপডেট করা

```bash
git pull
npm install
npm start
```

## সমস্যা সমাধান

- `canvas` বা `better-sqlite3`-এ `npm install` ব্যর্থ হলে কম্পাইলার ও Python ইনস্টল করে আবার চালান।
- পোর্ট 3000 ব্যস্ত থাকলে `plugins` → `iris/terminal`-এ `httpPort` বদলান।
- বট উত্তর না দিলে প্রিফিক্স এবং `config.json` সঠিক JSON কি না দেখুন।
- QR কোডের মেয়াদ শেষ হলে `npm start` আবার চালান বা পেয়ারিং কোড ব্যবহার করুন।

## কমিউনিটি

WhatsApp-এ সহায়তা দেওয়া হয় না। [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) বা [Issues](https://github.com/KillovSky/Iris/issues) ব্যবহার করুন।
