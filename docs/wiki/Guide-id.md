[Português](Home) · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · **Bahasa Indonesia** · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

# Panduan langkah demi langkah

Íris adalah bot WhatsApp sumber terbuka yang ditulis dengan TypeScript dan dibuat untuk grup. Anda menjalankannya di komputer, server, atau ponsel Android (Termux) milik sendiri.

Node.js 22.13 atau lebih baru, npm 10, dan Git. Python 3.10 hanya diperlukan untuk skrip terjemahan.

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

Pasang Node.js dan Git dari nodejs.org dan git-scm.com, lalu jalankan perintah ini di Git Bash.

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
notepad databases/config.json
npm start
```

## Android (Termux)

Pasang Termux dari F-Droid. `npm install` pertama bisa lama di ponsel.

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

## Konfigurasi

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
| `yourName` | Nama Anda. Dipakai juga sebagai nama pengguna panel web |
| `owner` | Nomor dengan akses penuh (kode negara dan nomor) |
| `secretKey` | Kata sandi panel web. Buat yang panjang |
| `prefixes` | Karakter pembuka perintah |
| `language` | Bahasa balasan bot |

Saat pertama dijalankan, kode QR muncul di terminal. Di WhatsApp, buka Perangkat tertaut lalu pindai. Untuk menautkan dengan kode, atur `"pairingCode": true`.

## Menggunakan bot

Kirim `!help` di obrolan untuk melihat kategori, dan `!help <perintah>` untuk rinciannya.

## Panel web

Saat bot berjalan, buka `http://localhost:3000`. Jika panel bisa diakses dari internet, gunakan HTTPS dan kata sandi yang kuat.

## Bahasa balasan bot

Secara bawaan bot membalas dalam bahasa Portugis. Gunakan `"language": "en-US"` untuk bahasa Inggris, atau buat katalog bahasa Indonesia seperti dijelaskan di panduan. Bahasa lain dapat dibuat dengan skrip terjemahan. Periksa hasilnya sebelum dipakai.

```bash
pip install -r scripts/i18n/requirements.txt
npm run i18n:translate -- id-ID --create-missing
```

```json
"language": "id-ID"
```

## Memperbarui

```bash
git pull
npm install
npm start
```

## Pemecahan masalah

- `npm install` gagal pada `canvas` atau `better-sqlite3`: pasang kompiler dan Python, lalu ulangi.
- Port 3000 sedang dipakai: ubah `httpPort` di `plugins` → `iris/terminal`.
- Bot tidak menjawab: periksa prefiks dan pastikan `config.json` adalah JSON yang valid.
- Kode QR kedaluwarsa: jalankan ulang `npm start`, atau gunakan kode penautan.

## Komunitas

Dukungan tidak diberikan lewat WhatsApp. Gunakan [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS), atau [Issues](https://github.com/KillovSky/Iris/issues).
