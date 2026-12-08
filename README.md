
### 2. Buka SIPD
```
- Login ke https://sipd.kemendagri.go.id
- Klik tombol "SIPD v2 SKPD" di kanan bawah halaman
```

### 3. Aktifkan Lisensi
```
- Panel menampilkan NIP akun yang login
- Kirim NIP itu ke pemilik tool, tempel kunci yang diterima
- Klik "Aktifkan lisensi"
```

### 4. Periksa & Unduh
```
- Pilih sumber (Penganggaran / Renja) dan SKPD
- Klik "CEK sekarang"
- Klik "Unduh hasil lengkap (Excel)"
```

> ℹ️ Setelah memperbarui berkas, **muat ulang ekstensi** di halaman ekstensi lalu segarkan halaman SIPD. Perubahan `manifest.json` hanya terbaca setelah ekstensi dimuat ulang.

Panduan singkat: [CARA_PAKAI.txt](CARA_PAKAI.txt)

---

## 📁 Struktur File

```
sipd-v2-skpd/
├── manifest.json     # Pengaturan ekstensi (Manifest V3)
├── boot.js           # Tombol pembuka panel
├── v2_api.js         # Pembaca API SIPD (GET, paging, pembatasan laju)
├── v2_export.js      # Konteks sesi/jadwal dan utilitas Excel
├── v2_valid.js       # Pemuat hierarki SKPD → program → kegiatan → sub kegiatan
├── skpd_cek.js       # Logika pemeriksaan dan pembuat Excel
├── skpd_ui.js        # Panel pengguna
├── lisensi.js        # Pemeriksa lisensi
├── CARA_PAKAI.txt    # Panduan singkat
└── lib/              # jszip dan xlsx untuk membuat berkas Excel
```

---

## 🔐 Lisensi & Hak Akses

```
Skema      : 1 pengguna = 1 lisensi
Pengikat   : NIP akun SIPD yang login
Penerbit   : Pemilik tool (kunci bertanda tangan digital)
Pemeriksaan: Lokal di browser, tanpa server
```

- Kunci lisensi hanya berlaku untuk **NIP yang tertulis di dalamnya**; login dengan NIP lain meminta kunci lain.
- Alat penerbit kunci dan kunci privat pemilik **tidak termasuk** dalam repositori ini.

> ⚠️ Ide, rancangan, dan kode tool ini adalah **hak cipta pembuatnya**.  
> Penyalinan, penyebaran, atau penggunaan tanpa lisensi dilarang.

---

## ⚠️ Batasan

- Hasil pemeriksaan otomatis **hanya membantu**; keputusan tetap pada operator dan tim anggaran.
- Tool bergantung pada bentuk respons API SIPD v2 saat ini; bila SIPD berubah, sebagian pemeriksaan perlu disesuaikan.
- Pemeriksaan pergeseran/perubahan bergantung pada adanya nilai "sebelum" pada data, dan belum diuji pada seluruh tahap APBD Perubahan maupun Renja.

---

## 👨‍💻 Pengembang

**Badan Pengelolaan Keuangan dan Aset Daerah (BPKAD)**  
Kabupaten Blitar, Jawa Timur

---

<div align="center">

*SIPD v2 SKPD — Data Anggaran Lebih Rapi Sebelum Dikunci*

</div>
