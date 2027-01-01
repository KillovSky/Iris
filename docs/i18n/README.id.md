<p align="center">
  <img src="../../.github/Banner.png" width="512" alt="Projeto Íris">
</p>

[Português](../../README.md) · [English](README.en.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · **Bahasa Indonesia** · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [اردو](README.ur.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md)

# Projeto Íris

Íris adalah bot WhatsApp sumber terbuka yang ditulis dengan TypeScript dan dibuat untuk grup. Anda menjalankannya di komputer, server, atau ponsel Android (Termux) milik sendiri.

> Secara bawaan bot membalas dalam bahasa Portugis. Gunakan `"language": "en-US"` untuk bahasa Inggris, atau buat katalog bahasa Indonesia seperti dijelaskan di panduan.

## Fitur

- 136 perintah: game, ekonomi, level, meme, stiker, dan utilitas
- Moderasi grup dan perlindungan dari spam
- Panel web berkata sandi: obrolan, terminal, log, dan pengaturan
- Balasan buatan sendiri lewat berkas JSON, tanpa menulis kode

## Persyaratan

Node.js 22.13 atau lebih baru, npm 10, dan Git. Python 3.10 hanya diperlukan untuk skrip terjemahan.

## Pemasangan

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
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

```bash
npm start
```

Saat pertama dijalankan, kode QR muncul di terminal. Di WhatsApp, buka Perangkat tertaut lalu pindai. Untuk menautkan dengan kode, atur `"pairingCode": true`.

## Menggunakan bot

Kirim `!help` di obrolan untuk melihat kategori, dan `!help <perintah>` untuk rinciannya.

## Panel web

Saat bot berjalan, buka `http://localhost:3000`. Jika panel bisa diakses dari internet, gunakan HTTPS dan kata sandi yang kuat.

## Panduan langkah demi langkah

- [Panduan langkah demi langkah (Bahasa Indonesia)](https://github.com/KillovSky/Iris/wiki/Guide-id)
- [Dokumentasi lengkap (bahasa Portugis)](https://github.com/KillovSky/Iris/wiki)

## Komunitas

Dukungan tidak diberikan lewat WhatsApp. Gunakan [Discord](https://discord.gg/ZtN9UH7XZu), [Telegram](https://t.me/PROJETOIRIS), atau [Issues](https://github.com/KillovSky/Iris/issues).

[Dirilis dengan lisensi MIT.](../../LICENSE)
