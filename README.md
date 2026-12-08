<div align="center">

# 🔎 SIPD v2 SKPD
### Pemeriksa Sumber Dana, Indikator, dan Rekening

**Ekstensi browser untuk operator SKPD pada SIPD versi 2**  
Merapikan data sebelum pagu dikunci · Dikembangkan oleh **BPKAD Kabupaten Blitar**

---

![Platform](https://img.shields.io/badge/Platform-Chrome%20%7C%20Brave-4285F4?style=flat-square&logo=googlechrome&logoColor=white)
![Manifest](https://img.shields.io/badge/Manifest-V3-0f766e?style=flat-square)
![Language](https://img.shields.io/badge/Language-JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![Mode](https://img.shields.io/badge/Mode-Hanya%20Membaca-2ea44f?style=flat-square)
![Lisensi](https://img.shields.io/badge/Lisensi-1%20Pengguna%20%3D%201%20Lisensi-orange?style=flat-square)

</div>

---

## 📋 Deskripsi

**SIPD v2 SKPD** memeriksa **satu SKPD sekaligus** langsung dari halaman SIPD, lalu menyusun laporan Excel yang menunjukkan **letak kekurangan dan kelebihan** sumber dana, batasan pagu, indikator, dan rekening belanja.

Tool ini dibuat karena SIPD belum punya kontrol bagi operator SKPD untuk mencocokkan pagu dengan **sumber dana** dan **Batasan Pagu Indikatif** yang ditetapkan admin daerah.

> 🔒 **Hanya membaca.** Tidak menulis, mengubah, atau menghapus apa pun di SIPD, dan **tidak mengirim data ke luar**. Seluruh pemrosesan berlangsung di browser pengguna.

---

## ✨ Fitur Utama

| Kelompok | Yang diperiksa |
|----------|----------------|
| 💰 **A. Sumber Dana** | Pagu sub kegiatan vs jumlah pagu sumber dana vs total rincian per sumber dana, per program → kegiatan → sub kegiatan. Rincian pada sumber dana yang tidak terdaftar ikut ditandai |
| 🧱 **B. Batasan Pagu Indikatif** | Total pagu SKPD dan total per sumber dana dibandingkan dengan batasan dari admin daerah |
| 📝 **C. Indikator Belum Diisi** | Capaian program, hasil dan keluaran kegiatan, indikator sub kegiatan |
| 0️⃣ **D. Rekening Bernilai 0** | Volume, harga satuan, atau total bernilai 0; sub kegiatan berpagu yang belum punya rincian |
| 🔄 **E. Pergeseran / Perubahan** | Pagu sub kegiatan sebelum vs sekarang, serta rincian yang berubah atau baru, lengkap dengan selisih |
| 🪪 **Info Sesi** | Nama, NIP, tahun, dan sub-tahap jadwal yang berjalan tampil di panel |

Setiap temuan diberi tingkat **🔴 MERAH** (harus diperbaiki) atau **🟡 KUNING** (perlu dicek).

---

## 🗂️ Sumber Data & Tahap

- **Penganggaran** (RKA / APBD): murni, pergeseran, dan perubahan
- **Renja / RKPD** (Perencanaan → Renja)

Mode pergeseran/perubahan aktif **otomatis** bila data SIPD memuat nilai "sebelum"; di APBD induk tidak ada yang berubah.

---

## 📊 Output Laporan

Tombol **Unduh hasil lengkap (Excel)** menghasilkan `CEK_SKPD_<kode>_<waktu>.xlsx` (atau `CEK_RENJA_…`):

| Sheet | Isi |
|-------|-----|
| 📌 `RINGKASAN` | Identitas SKPD, tahap/jadwal, total pagu, jumlah temuan |
| 📖 `ATURAN` | Daftar kode aturan dan jumlah temuannya |
| 📋 `REKAP_SUB_KEGIATAN` | Satu baris per sub kegiatan beserta status |
| 💰 `SUMBER_DANA` · `REKAP_PROGRAM` · `REKAP_KEGIATAN` | Pagu vs rincian per sumber dana |
| 🧱 `BATASAN_PAGU` | Batasan vs alokasi, total SKPD dan per sumber dana |
| 📝 `INDIKATOR_KOSONG` | Indikator yang belum lengkap |
| 0️⃣ `REKENING_NOL` | Rekening bernilai 0 |
| 🔄 `PERGESERAN_SUB` · `PERGESERAN_RINCIAN` | Perubahan sebelum → sesudah (tahap pergeseran/perubahan) |
| 🚦 `TEMUAN` | Seluruh temuan, merah lebih dulu |

---

## 🚀 Cara Penggunaan

### 1. Pasang Ekstensi
```
1. Buka chrome://extensions  (Brave: brave://extensions)
2. Aktifkan "Developer mode"
3. Klik "Load unpacked", pilih folder ini
```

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
