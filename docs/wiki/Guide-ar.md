[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · **العربية** · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

<div dir="rtl">

# دليل خطوة بخطوة

Íris بوت واتساب مفتوح المصدر، مكتوب بلغة TypeScript ومصمم للمجموعات. تشغّله على حاسوبك أو خادمك أو هاتف أندرويد (Termux).

Node.js 22.13 أو أحدث وnpm 10 وGit. يلزم Python 3.10 لسكربتات الترجمة فقط.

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

ثبّت Node.js وGit من nodejs.org وgit-scm.com ثم نفّذ هذه الأوامر في Git Bash.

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

## أندرويد (Termux)

ثبّت Termux من F-Droid. قد يستغرق `npm install` الأول وقتًا على الهاتف.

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

عند التشغيل الأول يظهر رمز QR في الطرفية. في واتساب افتح «الأجهزة المرتبطة» وامسحه. للربط برمز اضبط `"pairingCode": true`.

## استخدام البوت

أرسل `!help` في المحادثة لعرض الأقسام، و`!help <الأمر>` للتفاصيل.

## لوحة الويب

أثناء تشغيل البوت افتح `http://localhost:3000`. إذا كانت اللوحة متاحة من الإنترنت فاستخدم HTTPS وكلمة مرور قوية.

## لغة ردود البوت

يرد البوت بالبرتغالية افتراضيًا. استخدم `"language": "en-US"` للإنجليزية، أو أنشئ ملف اللغة العربية كما يشرح الدليل. يمكن إنشاء لغات أخرى بسكربت الترجمة. راجع النتيجة قبل استخدامها.

<div dir="ltr">

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- ar-SA --create-missing
```

</div>

<div dir="ltr">

```json
"language": "ar-SA"
```

</div>

## التحديث

<div dir="ltr">

```bash
git pull
npm install
npm start
```

</div>

## حل المشكلات

- فشل `npm install` عند `canvas` أو `better-sqlite3`: ثبّت مترجمًا وPython ثم أعد المحاولة.
- المنفذ 3000 مستخدم: غيّر `httpPort` ضمن `plugins` ← `iris/terminal`.
- البوت لا يرد: تحقق من البادئة ومن صحة JSON في `config.json`.
- انتهت صلاحية رمز QR: أعد تشغيل `npm start` أو استخدم رمز الربط.

## المجتمع

لا يُقدَّم الدعم عبر واتساب. استخدم [Discord](https://discord.gg/ZtN9UH7XZu) أو [Telegram](https://t.me/PROJETOIRIS) أو [Issues](https://github.com/KillovSky/Iris/issues).

</div>
