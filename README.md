# Dashboard Program Prioritas — Provinsi Riau (2026)

Website Next.js + Tailwind CSS siap *deploy* ke Vercel yang menyatukan data 5 program prioritas di Provinsi Riau dalam satu halaman:
1. **Program FLPP** (BP Tapera)
2. **KDMP** (Simkopdes Kemenkop)
3. **Sekolah Rakyat** (Kemensos RI)
4. **Revitalisasi Sekolah** (Kemendikdasmen Verval & Looker Studio — sudah terisi)
5. **Ketahanan Pangan** (BPS RI — sudah terisi)

## 1. Instalasi Lokal
```bash
npm install
npx playwright install chromium
```

## 2. Tarik Data Terbaru dari IP Indonesia (`npm run scrape`)
Jalankan perintah berikut dari laptop/PC kamu di Indonesia:
```bash
npm run scrape
```
Jika ada portal yang memblokir mode *headless*, jalankan dengan jendela browser terlihat:
```bash
HEADLESS=false npm run scrape
```
Hasilnya otomatis tersimpan ke `data/programs.json` (data lama tidak akan tertimpa jika salah satu portal gagal diakses).

## 3. Preview Lokal
```bash
npm run dev
```
Buka `http://localhost:3000`.

## 4. Deploy ke Vercel
1. *Push* folder proyek ini ke repositori GitHub milikmu.
2. Masuk ke [vercel.com](https://vercel.com), pilih **Add New Project**, lalu impor repositori tersebut.
3. Klik **Deploy** (tidak perlu pengaturan tambahan).
4. Setiap kali kamu menjalankan `npm run scrape` lalu `git push`, Vercel otomatis memperbarui website.
