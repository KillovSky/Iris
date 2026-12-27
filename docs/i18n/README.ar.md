<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · **العربية** · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

<div dir="rtl">

# Projeto Íris

Íris بوت واتساب مفتوح المصدر، مكتوب بلغة TypeScript ومصمم للمجموعات. تشغّله على حاسوبك أو خادمك أو هاتف أندرويد (Termux).

> يرد البوت بالبرتغالية افتراضيًا. استخدم `"language": "en-US"` للإنجليزية، أو أنشئ ملف اللغة العربية كما يشرح الدليل.

## المزايا

- 136 أمرًا: ألعاب واقتصاد ومستويات وميمز وملصقات وأدوات
- إدارة المجموعات والحماية من الرسائل المزعجة
- لوحة ويب محمية بكلمة مرور: المحادثات والطرفية والسجلات والإعدادات
- ردود خاصة من ملف JSON دون برمجة

## المتطلبات

Node.js 22.12 أو أحدث وnpm 10 وGit. يلزم Python 3.10 لسكربتات الترجمة فقط.

## التثبيت

<div dir="ltr">

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
```

</div>

## الإعدادات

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
| `yourName` | اسمك، وهو أيضًا اسم المستخدم للوحة الويب |
| `owner` | الأرقام ذات الصلاحية الكاملة (رمز الدولة والرقم) |
| `secretKey` | كلمة مرور لوحة الويب. اجعلها طويلة |
| `prefixes` | الرموز التي يبدأ بها الأمر |
| `language` | لغة ردود البوت |

<div dir="ltr">

```bash
npm start
```

</div>

عند التشغيل الأول يظهر رمز QR في الطرفية. في واتساب افتح «الأجهزة المرتبطة» وامسحه. للربط برمز اضبط `"pairingCode": true`.

## استخدام البوت

أرسل `!help` في المحادثة لعرض الأقسام، و`!help <الأمر>` للتفاصيل.

## لوحة الويب

أثناء تشغيل البوت افتح `http://localhost:3000`. إذا كانت اللوحة متاحة من الإنترنت فاستخدم HTTPS وكلمة مرور قوية.

## دليل خطوة بخطوة

- [دليل خطوة بخطوة (العربية)](https://github.com/KillovSky/Iris/wiki/Guide-ar)
- [التوثيق الكامل (بالبرتغالية)](https://github.com/KillovSky/Iris/wiki)

## المجتمع

لا يُقدَّم الدعم عبر واتساب. استخدم [Discord](https://discord.gg/ZtN9UH7XZu) أو [Telegram](https://t.me/PROJETOIRIS) أو [Issues](https://github.com/KillovSky/Iris/issues).

[منشور برخصة MIT.](../../LICENSE)

</div>
