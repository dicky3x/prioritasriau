import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const DATA_PATH = path.resolve(process.cwd(), "data", "programs.json");
const HEADLESS = process.env.HEADLESS !== "false";
const TIMEOUT_MS = 45000;

async function readCurrentData() {
  const raw = await fs.readFile(DATA_PATH, "utf-8");
  return JSON.parse(raw);
}

/**
 * Helper: cari teks di sebelah label KPI pada halaman
 */
async function extractMetricByLabel(page, labelRegex) {
  return await page.evaluate((patternSource) => {
    const regex = new RegExp(patternSource, "i");
    const candidates = Array.from(
      document.querySelectorAll("div, section, article, li, td, span, p, h1, h2, h3, h4")
    );
    for (const el of candidates) {
      const text = (el.innerText || "").trim();
      if (!text || text.length > 220) continue;
      if (regex.test(text)) {
        const lines = text
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        // Cari baris angka/rupiah terdekat di dalam card yang sama
        const numLine = lines.find((line) => /[\d.,]+/.test(line) && !regex.test(line));
        if (numLine) return numLine;
        const parentText = (el.parentElement?.innerText || "").trim();
        const parentLines = parentText
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const parentNum = parentLines.find(
          (line) => /[\d.,]+/.test(line) && !regex.test(line)
        );
        if (parentNum) return parentNum;
      }
    }
    return null;
  }, labelRegex.source);
}

async function scrapeFLPP(context, existing) {
  const page = await context.newPage();
  try {
    console.log("[FLPP] Membuka https://www.tapera.go.id/realisasi/ ...");
    await page.goto("https://www.tapera.go.id/realisasi/", {
      waitUntil: "networkidle",
      timeout: TIMEOUT_MS,
    });

    // Pilih filter Tahun 2026 & Provinsi RIAU jika tersedia di select/dropdown
    const selects = page.locator("select");
    const count = await selects.count();
    for (let i = 0; i < count; i++) {
      const sel = selects.nth(i);
      const optionsText = await sel.innerText();
      if (/2026/.test(optionsText)) {
        await sel.selectOption({ label: "2026" }).catch(() => {});
      }
      if (/RIAU/i.test(optionsText)) {
        await sel.selectOption({ label: "RIAU" }).catch(async () => {
          await sel.selectOption({ label: "Riau" }).catch(() => {});
        });
      }
    }
    await page.waitForTimeout(3000);

    const unit = await extractMetricByLabel(page, "^Unit$");
    const perumahan = await extractMetricByLabel(page, "^Perumahan$");
    const nominal = await extractMetricByLabel(page, "Nominal FLPP");

    if (!unit && !perumahan && !nominal) {
      throw new Error("KPI card FLPP tidak ditemukan (cek selector/filter).");
    }

    return {
      ...existing,
      status: "verified",
      lastScrapedAt: new Date().toISOString(),
      metrics: [
        { label: "Unit FLPP (2026)", value: unit || existing.metrics[0].value, note: "KPI Card: Unit" },
        { label: "Realisasi FLPP (2026)", value: unit || existing.metrics[1].value, note: "KPI Card: Unit" },
        { label: "Lokasi Realisasi (Perumahan)", value: perumahan || existing.metrics[2].value, note: "KPI Card: Perumahan" },
        { label: "Nominal FLPP (Rp)", value: nominal || existing.metrics[3].value, note: "KPI Card: Nominal FLPP" },
      ],
    };
  } finally {
    await page.close();
  }
}

async function scrapeKDMP(context, existing) {
  const page = await context.newPage();
  try {
    console.log("[KDMP] Membuka https://simkopdes.go.id/pers/dashboard/district/4 ...");
    await page.goto("https://simkopdes.go.id/pers/dashboard/district/4", {
      waitUntil: "networkidle",
      timeout: TIMEOUT_MS,
    });
    await page.waitForTimeout(3000);

    const labels = [
      ["Total Koperasi", "Total Koperasi"],
      ["Koperasi Telah Memiliki Akun", "Koperasi Telah Memiliki Akun"],
      ["Koperasi Memiliki NPWP", "Koperasi Memiliki NPWP"],
      ["Koperasi Memiliki NIB", "Koperasi Memiliki NIB"],
      ["Volume Transaksi (2026)", "Volume Transaksi \\(2026\\)"],
      ["Nilai Transaksi (2026)", "Nilai Transaksi \\(2026\\)"],
      ["Koperasi Telah Melaksanakan RAT", "Koperasi Telah Melaksanakan RAT"],
    ];

    const updatedMetrics = [];
    let foundAny = false;
    for (let i = 0; i < labels.length; i++) {
      const [label, regexStr] = labels[i];
      const val = await extractMetricByLabel(page, new RegExp(regexStr, "i"));
      if (val) foundAny = true;
      updatedMetrics.push({
        label,
        value: val || existing.metrics[i]?.value || "-",
        note: "KPI Card",
      });
    }

    if (!foundAny) {
      throw new Error("KPI card KDMP tidak terbaca.");
    }

    return {
      ...existing,
      status: "verified",
      lastScrapedAt: new Date().toISOString(),
      metrics: updatedMetrics,
    };
  } finally {
    await page.close();
  }
}

async function scrapeSekolahRakyat(context, existing) {
  const page = await context.newPage();
  try {
    console.log("[Sekolah Rakyat] Membuka https://sekolahrakyat.kemensos.go.id/dashboard ...");
    await page.goto("https://sekolahrakyat.kemensos.go.id/dashboard", {
      waitUntil: "networkidle",
      timeout: TIMEOUT_MS,
    });

    // Coba pilih filter Provinsi Riau
    const selects = page.locator("select");
    const count = await selects.count();
    for (let i = 0; i < count; i++) {
      const text = await selects.nth(i).innerText();
      if (/Riau/i.test(text)) {
        await selects.nth(i).selectOption({ label: "Riau" }).catch(() => {});
      }
    }
    await page.waitForTimeout(3000);

    const total = await extractMetricByLabel(page, "Jumlah Sekolah Rakyat");
    const paud = await extractMetricByLabel(page, "^PAUD$");
    const sd = await extractMetricByLabel(page, "^SD$");
    const smp = await extractMetricByLabel(page, "^SMP$");
    const sma = await extractMetricByLabel(page, "^SMA$");

    if (!total && !paud && !sd && !smp && !sma) {
      throw new Error("KPI card Sekolah Rakyat tidak terbaca.");
    }

    return {
      ...existing,
      status: "verified",
      lastScrapedAt: new Date().toISOString(),
      metrics: [
        { label: "Jumlah Sekolah Rakyat", value: total || existing.metrics[0].value, note: "KPI Card Utama" },
        { label: "PAUD", value: paud || existing.metrics[1].value, note: "Rincian jenjang" },
        { label: "SD", value: sd || existing.metrics[2].value, note: "Rincian jenjang" },
        { label: "SMP", value: smp || existing.metrics[3].value, note: "Rincian jenjang" },
        { label: "SMA", value: sma || existing.metrics[4].value, note: "Rincian jenjang" },
      ],
    };
  } finally {
    await page.close();
  }
}

async function scrapeKetahananPangan(context, existing) {
  const page = await context.newPage();
  try {
    console.log("[Ketahanan Pangan] Membuka tabel BPS...");
    await page.goto(
      "https://www.bps.go.id/id/statistics-table/2/MjUwNiMy/produksi-padi-menurut-provinsi--bulanan---ton-.html",
      { waitUntil: "networkidle", timeout: TIMEOUT_MS }
    );
    await page.waitForTimeout(3000);
    const produksiRiau = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("tr"));
      const riauRow = rows.find((r) => /\bRiau\b/i.test(r.innerText) && !/Kepulauan/i.test(r.innerText));
      if (!riauRow) return null;
      const cells = Array.from(riauRow.querySelectorAll("td, th")).map((c) => c.innerText.trim());
      return cells[cells.length - 1] || null;
    });

    await page.goto(
      "https://www.bps.go.id/id/statistics-table/2/MjUwNCMy/luas-panen-padi-menurut-provinsi--bulanan---hektar-.html",
      { waitUntil: "networkidle", timeout: TIMEOUT_MS }
    );
    await page.waitForTimeout(3000);
    const luasPanenRiau = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("tr"));
      const riauRow = rows.find((r) => /\bRiau\b/i.test(r.innerText) && !/Kepulauan/i.test(r.innerText));
      if (!riauRow) return null;
      const cells = Array.from(riauRow.querySelectorAll("td, th")).map((c) => c.innerText.trim());
      return cells[cells.length - 1] || null;
    });

    if (!produksiRiau && !luasPanenRiau) {
      throw new Error("Baris Riau pada tabel BPS tidak ditemukan.");
    }

    return {
      ...existing,
      status: "verified",
      lastScrapedAt: new Date().toISOString(),
      metrics: [
        {
          label: "Produksi Padi Tahunan (2026)",
          value: produksiRiau ? `${produksiRiau} ton` : existing.metrics[0].value,
          note: "BPS Tahunan terbaru",
        },
        {
          label: "Luas Panen Padi Tahunan (2026)",
          value: luasPanenRiau ? `${luasPanenRiau} ha` : existing.metrics[1].value,
          note: "BPS Tahunan terbaru",
        },
      ],
    };
  } finally {
    await page.close();
  }
}

async function main() {
  const data = await readCurrentData();
  const browser = await chromium.launch({ headless: HEADLESS });
  const context = await browser.newContext({
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
  });

  const scrapers = {
    flpp: scrapeFLPP,
    kdmp: scrapeKDMP,
    "sekolah-rakyat": scrapeSekolahRakyat,
    "ketahanan-pangan": scrapeKetahananPangan,
  };

  for (let i = 0; i < data.programs.length; i++) {
    const prog = data.programs[i];
    const fn = scrapers[prog.id];
    if (!fn) {
      console.log(`[SKIP] ${prog.name} (menggunakan data tersimpan).`);
      continue;
    }
    try {
      data.programs[i] = await fn(context, prog);
      console.log(`[OK] ${prog.name} berhasil diperbarui.`);
    } catch (err) {
      console.warn(`[WARN] ${prog.name} gagal di-scrape: ${err.message}`);
      console.warn(`       Data sebelumnya tetap dipertahankan.`);
    }
  }

  data.lastUpdated = new Date().toISOString();
  await fs.writeFile(DATA_PATH, JSON.stringify(data, null, 2) + "\n", "utf-8");
  await browser.close();
  console.log("\nSelesai. File data/programs.json diperbarui.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
