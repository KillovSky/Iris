[Português](Home) · [English](Guide-en) · [Español](Guide-es) · **हिन्दी** · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# चरण-दर-चरण गाइड

Íris एक ओपन सोर्स WhatsApp बॉट है, जो TypeScript में लिखा गया है और ग्रुप चैट के लिए बना है। आप इसे अपने कंप्यूटर, सर्वर या Android फ़ोन (Termux) पर चलाते हैं।

Node.js 22.12 या नया, npm 10 और Git। Python 3.10 सिर्फ़ अनुवाद स्क्रिप्ट के लिए चाहिए।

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

nodejs.org और git-scm.com से Node.js और Git इंस्टॉल करें, फिर ये कमांड Git Bash में चलाएँ।

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Termux को F-Droid से इंस्टॉल करें। फ़ोन पर पहला `npm install` समय ले सकता है।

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

## कॉन्फ़िगरेशन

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
| `yourName` | आपका नाम। यही वेब पैनल का यूज़रनेम भी है |
| `owner` | पूरी पहुँच वाले नंबर (देश कोड और नंबर) |
| `secretKey` | वेब पैनल का पासवर्ड। लंबा रखें |
| `prefixes` | कमांड शुरू करने वाले चिह्न |
| `language` | बॉट के जवाबों की भाषा |

पहली बार चलाने पर टर्मिनल में QR कोड दिखता है। WhatsApp में Linked devices खोलकर उसे स्कैन करें। कोड से जोड़ने के लिए `"pairingCode": true` रखें।

## बॉट का इस्तेमाल

श्रेणियाँ देखने के लिए चैट में `!help` और विवरण के लिए `!help <कमांड>` भेजें।

## वेब पैनल

बॉट चलते समय `http://localhost:3000` खोलें। अगर पैनल इंटरनेट से खुलता है, तो HTTPS और मज़बूत पासवर्ड इस्तेमाल करें।

## बॉट के जवाबों की भाषा

बॉट सामान्य रूप से पुर्तगाली में जवाब देता है। अंग्रेज़ी के लिए `"language": "en-US"` रखें, या गाइड के अनुसार हिन्दी कैटलॉग बनाएँ। दूसरी भाषाएँ अनुवाद स्क्रिप्ट से बनाई जा सकती हैं। इस्तेमाल से पहले नतीजा जाँच लें।

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- hi-IN --create-missing
```

```json
"language": "hi-IN"
```

## अपडेट करना

```bash
git pull
npm install
npm start
```

## समस्या निवारण

- `canvas` या `better-sqlite3` पर `npm install` विफल हो: कंपाइलर और Python इंस्टॉल करके दोबारा चलाएँ।
- पोर्ट 3000 पहले से उपयोग में है: `plugins` → `iris/terminal` में `httpPort` बदलें।
- बॉट जवाब नहीं देता: प्रीफ़िक्स और `config.json` का JSON सही होना जाँचें।
- QR कोड की समय-सीमा खत्म हो गई: `npm start` दोबारा चलाएँ या पेयरिंग कोड इस्तेमाल करें।

## समुदाय

WhatsApp पर सहायता नहीं दी जाती। [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) या [Issues](https://github.com/KillovSky/Iris/issues) का उपयोग करें।
