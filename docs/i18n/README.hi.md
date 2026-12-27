<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · **हिन्दी** · [Bahasa Indonesia](README.id.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris एक ओपन सोर्स WhatsApp बॉट है, जो TypeScript में लिखा गया है और ग्रुप चैट के लिए बना है। आप इसे अपने कंप्यूटर, सर्वर या Android फ़ोन (Termux) पर चलाते हैं।

> बॉट सामान्य रूप से पुर्तगाली में जवाब देता है। अंग्रेज़ी के लिए `"language": "en-US"` रखें, या गाइड के अनुसार हिन्दी कैटलॉग बनाएँ।

## विशेषताएँ

- 136 कमांड: गेम, इकॉनमी, लेवल, मीम, स्टिकर और उपयोगी टूल
- ग्रुप मॉडरेशन और स्पैम से बचाव
- पासवर्ड वाला वेब पैनल: चैट, टर्मिनल, लॉग और सेटिंग
- JSON फ़ाइल से अपने जवाब, बिना कोड लिखे

## ज़रूरतें

Node.js 22.12 या नया, npm 10 और Git। Python 3.10 सिर्फ़ अनुवाद स्क्रिप्ट के लिए चाहिए।

## इंस्टॉलेशन

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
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

```bash
npm start
```

पहली बार चलाने पर टर्मिनल में QR कोड दिखता है। WhatsApp में Linked devices खोलकर उसे स्कैन करें। कोड से जोड़ने के लिए `"pairingCode": true` रखें।

## बॉट का इस्तेमाल

श्रेणियाँ देखने के लिए चैट में `!help` और विवरण के लिए `!help <कमांड>` भेजें।

## वेब पैनल

बॉट चलते समय `http://localhost:3000` खोलें। अगर पैनल इंटरनेट से खुलता है, तो HTTPS और मज़बूत पासवर्ड इस्तेमाल करें।

## चरण-दर-चरण गाइड

- [चरण-दर-चरण गाइड (हिन्दी)](https://github.com/KillovSky/Iris/wiki/Guide-hi)
- [पूरा दस्तावेज़ (पुर्तगाली में)](https://github.com/KillovSky/Iris/wiki)

## समुदाय

WhatsApp पर सहायता नहीं दी जाती। [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS) या [Issues](https://github.com/KillovSky/Iris/issues) का उपयोग करें।

[MIT लाइसेंस के तहत जारी।](../../LICENSE)
