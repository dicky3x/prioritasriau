import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const DATA_PATH = path.resolve(process.cwd(), "data", "programs.json");
const DEBUG_DIR = path.resolve(process.cwd(), "scripts", "debug");
const HEADLESS = process.env.HEADLESS !== "false";
const TIMEOUT_MS = 45000;

async function readCurrentData() {
  const raw = await fs.readFile(DATA_PATH, "utf-8");
  return JSON.parse(raw);
}

async function saveDebug(page, name) {
  await fs.mkdir(DEBUG_DIR, { recursive: true });
  await page.screenshot({ path: path.join(DEBUG_DIR, `${name}.png`), fullPage: true }).catch(() => {});
  const text = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
  await fs.writeFile(path.join(DEBUG_DIR, `${name}.txt`), text.slice(0, 12000), "utf-8").catch(() => {});
}

/**
 * Cari nilai angka terdekat dari leaf element yang cocok dengan labelRegex
 * (menghindari salah ambil dari container luar yang besar).
 */
async function extractCardValue(frameOrPage, labelPattern, valueRegexSource = "[\\d.,]+\\s*[MKTB]?|Rp\\s*[\\d.,]+\\s*[MKTB]?") {
  return await frameOrPage.evaluate(
    ({ patternSource, valSource }) => {
      const labelRe = new RegExp(patternSource, "i");
      const valRe = new RegExp(valSource, "i");

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const matches = [];
      let node;
      while ((node = walker.nextNode())) {
        const txt = (node.nodeValue || "").trim();
        if (txt && txt.length <= 100 && labelRe.test(txt)) {
          matches.push(node.parentElement);
        }
      }

      for (const labelEl of matches) {
        let cur = labelEl;
        for (let depth = 0; depth < 4 && cur; depth++) {
          const lines = (cur.innerText || "")
            .split(/\n+/)
            .map((s) => s.trim())
            .filter(Boolean);

          if (lines.length <= 6) {
            for (const line of lines) {
              if (!labelRe.test(line) && valRe.test(line)) {
                return line;
              }
            }
          }
          cur = cur.parentElement;
        }
      }
      return null;
    },
    { patternSource: labelPattern.source, valSource: valueRegexSource }
  );
}

/**
 * Mencoba memilih opsi pada <select> standar maupun custom dropdown (AntD/Select2/MUI/dll)
 */
async function trySelectOption(frameOrPage, triggerHints, optionText) {
  const selects = frameOrPage.locator("select");
  const selectCount = await selects.count().catch(() => 0);
  for (let i = 0; i < selectCount; i++) {
    const sel = selects.nth(i);
    const txt = await sel.innerText().catch(() => "");
    if (new RegExp(optionText, "i").test(txt)) {
      const ok = await sel
        .selectOption({ label: optionText })
        .then(() => true)
        .catch(async () => {
          const opts = await sel.locator("option").allInnerTexts().catch(() => []);
          const matched = opts.find((o) => new RegExp(optionText, "i").test(o));
          if (!matched) return false;
          return sel.selectOption({ label: matched.trim() }).then(() => true).catch(() => false);
        });
      if (ok) return true;
    }
  }

  for (const hint of triggerHints) {
    const trigger = frameOrPage
      .locator(`button, [role="combobox"], [role="button"], input, .select2-selection, .ant-select-selector`)
      .filter({ hasText: new RegExp(hint, "i") })
      .first();
    if ((await trigger.count().catch(() => 0)) > 0) {
      await trigger.click({ timeout: 3000 }).catch(() => {});
      await frameOrPage.waitForTimeout(600);
      const opt = frameOrPage
        .locator(`[role="option"], li, .ant-select-item-option, .select2-results__option, div`)
        .filter({ hasText: new RegExp(`^\\s*${optionText}\\s*$`, "i") })
        .first();
      if ((await opt.count().catch(() => 0)) > 0) {
        await opt.click({ timeout: 3000 }).catch(() => {});
        return true;
      }
    }
  }
  return false;
}

/**
 * Helper khusus untuk filter Metabase Tapera (popover dengan "Search the list", checkbox, dan tombol "Add filter")
 */
async function selectTaperaPopoverFilter(target, triggerHints, valueText) {
  for (const hint of triggerHints) {
    const trigger = target
      .locator(`button, [role="button"], [role="combobox"], div[class*="filter"], span`)
      .filter({ hasText: new RegExp(`^\\s*${hint}\\b`, "i") })
      .first();

    if ((await trigger.count().catch(() => 0)) === 0) continue;

    await trigger.click({ timeout: 3000 }).catch(() => {});
    await target.waitForTimeout(800);

    const searchInput = target.locator('input[placeholder*="Search" i]').first();
    if ((await searchInput.count().catch(() => 0)) > 0) {
      await searchInput.fill(valueText).catch(() => {});
      await target.waitForTimeout(700);
    }

    const item = target
      .locator('label, [role="checkbox"], li, span')
      .filter({ hasText: new RegExp(`^\\s*${valueText}\\s*$`, "i") })
      .first();
    if ((await item.count().catch(() => 0)) > 0) {
      await item.click({ timeout: 3000 }).catch(() => {});
      await target.waitForTimeout(500);
    }

    const addBtn = target.locator('button:has-text("Add filter")').first();
    if ((await addBtn.count().catch(() => 0)) > 0) {
      await addBtn.click({ timeout: 3000 }).catch(() => {});
      await target.waitForTimeout(3000);
      return true;
    }
  }
  return false;
}

async function scrapeFLPP(context, existing) {
  const page = await context.newPage();
  try {
    console.log("[FLPP] Membuka https://www.tapera.go.id/realisasi/ ...");
    await page.goto("https://www.tapera.go.id/realisasi/", {
      waitUntil: "domcontentloaded",
      timeout: TIMEOUT_MS,
    });

    // Tunggu sampai Metabase iframe selesai "Loading..." (maks 35 detik)
    let metabaseTarget = null;
    const deadline = Date.now() + 35000;
    while (Date.now() < deadline) {
      const candidates = [page, ...page.frames()];
      for (const target of candidates) {
        const ready = await target
          .evaluate(() => {
            const txt = document.body?.innerText || "";
            return /Nominal FLPP|Median Harga Rumah|Kelompok Penghasilan/i.test(txt);
          })
          .catch(() => false);
        if (ready) {
          metabaseTarget = target;
          break;
        }
      }
      if (metabaseTarget) break;
      await page.waitForTimeout(1500);
    }

    if (!metabaseTarget) {
      await saveDebug(page, "flpp");
      throw new Error("Dashboard Metabase FLPP belum selesai loading dalam 35 detik (lihat scripts/debug/flpp.png).");
    }

    await selectTaperaPopoverFilter(metabaseTarget, ["Tahun", "2025", "2026", "Pilih Tahun"], "2026");
    await selectTaperaPopoverFilter(metabaseTarget, ["Provinsi", "Semua Provinsi", "Pilih Provinsi"], "RIAU");

    await metabaseTarget.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    await page.waitForTimeout(3500);

    const unit = await extractCardValue(metabaseTarget, /^Unit$/i);
    const perumahan = await extractCardValue(metabaseTarget, /^Perumahan$/i);
    const nominal = await extractCardValue(metabaseTarget, /Nominal FLPP/i);

    if (!unit && !perumahan && !nominal) {
      await saveDebug(page, "flpp");
      throw new Error("KPI card FLPP tidak ditemukan (screenshot disimpan ke scripts/debug/flpp.png).");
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

    const totalKoperasi = await extractCardValue(page, /^Total Koperasi$/i);
    const memilikiAkun = await extractCardValue(page, /^Koperasi Telah Memiliki Akun$/i);
    const memilikiNpwp = await extractCardValue(page, /^Koperasi Memiliki NPWP$/i);
    const memilikiNib = await extractCardValue(page, /^Koperasi Memiliki NIB$/i);
    const melaksanakanRat = await extractCardValue(page, /Koperasi Telah Melaksanakan RAT/i);

    let volumeTransaksi = await extractCardValue(page, /Volume Transaksi\s*Gabungan/i);
    try {
      const volCard = page.locator("div, article, section").filter({ hasText: /Volume Transaksi\s*Gabungan/i }).last();
      const volValueEl = volCard.locator("text=/Rp\\s*[\\d.,]+/i").first();
      if ((await volValueEl.count()) > 0) {
        await volValueEl.scrollIntoViewIfNeeded();
        await volValueEl.hover();
        await page.waitForTimeout(800);
        const tooltipText = await page.evaluate(() => {
          const tips = Array.from(
            document.querySelectorAll('[role="tooltip"], .tooltip, [data-tippy-root], [class*="tooltip"], [class*="popover"]')
          );
          for (const t of tips) {
            const txt = (t.innerText || "").trim();
            if (/Rp\s*[\d.,]+/i.test(txt)) return txt;
          }
          return null;
        });
        if (tooltipText) {
          volumeTransaksi = tooltipText.replace(/\s+/g, " ").trim();
        }
      }
    } catch {
      // Fallback ke nilai ringkas di card
    }

    let nilaiTransaksi = null;
    try {
      console.log("[KDMP] Membuka https://simkopdes.go.id/pers/transaksi/retail#rekap-provinsi-gabungan ...");
      await page.goto("https://simkopdes.go.id/pers/transaksi/retail#rekap-provinsi-gabungan", {
        waitUntil: "networkidle",
        timeout: TIMEOUT_MS,
      });
      await page.waitForTimeout(3000);

      nilaiTransaksi = await page.evaluate(() => {
        const tables = Array.from(document.querySelectorAll("table"));
        for (const table of tables) {
          const headers = Array.from(table.querySelectorAll("thead th, tr:first-child th")).map((th) =>
            (th.innerText || "").trim()
          );
          const trxIdx = headers.findIndex((h) => /Trx\s*Gabungan/i.test(h));
          if (trxIdx === -1) continue;

          const rows = Array.from(table.querySelectorAll("tbody tr, tr"));
          for (const row of rows) {
            const cells = Array.from(row.querySelectorAll("td, th")).map((c) => (c.innerText || "").trim());
            if (cells.some((c) => /^Riau$/i.test(c) || /\bRiau\b/i.test(c) && !/Kepulauan/i.test(c))) {
              return cells[trxIdx] || null;
            }
          }
        }
        return null;
      });
    } catch (err) {
      console.warn(`[KDMP] Gagal ambil Nilai Transaksi dari rekap-provinsi-gabungan: ${err.message}`);
    }

    if (!totalKoperasi && !memilikiAkun && !memilikiNpwp && !memilikiNib) {
      await saveDebug(page, "kdmp");
      throw new Error("KPI card KDMP tidak terbaca.");
    }

    return {
      ...existing,
      status: "verified",
      lastScrapedAt: new Date().toISOString(),
      metrics: [
        { label: "Total Koperasi", value: totalKoperasi || existing.metrics[0].value, note: "KPI Card: Total Koperasi" },
        { label: "Koperasi Telah Memiliki Akun", value: memilikiAkun || existing.metrics[1].value, note: "KPI Card" },
        { label: "Koperasi Memiliki NPWP", value: memilikiNpwp || existing.metrics[2].value, note: "KPI Card" },
        { label: "Koperasi Memiliki NIB", value: memilikiNib || existing.metrics[3].value, note: "KPI Card" },
        { label: "Volume Transaksi (2026)", value: volumeTransaksi || existing.metrics[4].value, note: "Tooltip Volume Transaksi Gabungan" },
        { label: "Nilai Transaksi (2026)", value: nilaiTransaksi || existing.metrics[5].value, note: "Kolom Trx Gabungan (Rekap Provinsi)" },
        { label: "Koperasi Telah Melaksanakan RAT", value: melaksanakanRat || existing.metrics[6].value, note: "KPI Card" },
      ],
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
    await page.waitForTimeout(3500);

    await trySelectOption(page, ["Provinsi", "Semua Provinsi", "Pilih Provinsi", "Nasional"], "Riau");
    await page.waitForTimeout(3000);

    const total = await extractCardValue(page, /Jumlah Sekolah Rakyat/i);

    const jenjang = await page.evaluate(() => {
      const result = { paud: null, sd: null, smp: null, sma: null };
      const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, p, span, div"));
      const chartTitle = headings.find((el) =>
        /Sekolah Rakyat Berdasarkan Jenjang/i.test((el.innerText || "").trim()) &&
        (el.innerText || "").trim().length < 80
      );

      let container = chartTitle?.parentElement;
      for (let i = 0; i < 3 && container; i++) {
        const text = container.innerText || "";
        if (/PAUD/i.test(text) && /SD/i.test(text) && /SMP/i.test(text) && /SMA/i.test(text)) {
          break;
        }
        container = container.parentElement;
      }

      const scope = container || document.body;
      const fullText = scope.innerText || "";

      const matchVal = (label) => {
        const re1 = new RegExp(`\\b${label}\\b\\s*[:\\n-]*\\s*(\\d+)`, "i");
        const re2 = new RegExp(`(\\d+)\\s*[:\\n-]*\\s*\\b${label}\\b`, "i");
        const m = fullText.match(re1) || fullText.match(re2);
        return m ? m[1] : null;
      };

      result.paud = matchVal("PAUD");
      result.sd = matchVal("SD");
      result.smp = matchVal("SMP");
      result.sma = matchVal("SMA");

      if (!result.paud || !result.sd || !result.smp || !result.sma) {
        const svgTexts = Array.from(scope.querySelectorAll("svg text")).map((t) => (t.textContent || "").trim());
        const joined = svgTexts.join(" | ");
        const svgMatch = (label) => {
          const m = joined.match(new RegExp(`${label}\\D{0,15}(\\d+)|(\\d+)\\D{0,15}${label}`, "i"));
          return m ? m[1] || m[2] : null;
        };
        result.paud = result.paud || svgMatch("PAUD");
        result.sd = result.sd || svgMatch("SD");
        result.smp = result.smp || svgMatch("SMP");
        result.sma = result.sma || svgMatch("SMA");
      }
      return result;
    });

    if (!total && !jenjang.paud && !jenjang.sd && !jenjang.smp && !jenjang.sma) {
      await saveDebug(page, "sekolah-rakyat");
      throw new Error("KPI card/grafik Sekolah Rakyat tidak terbaca (screenshot disimpan ke scripts/debug/sekolah-rakyat.png).");
    }

    return {
      ...existing,
      status: "verified",
      lastScrapedAt: new Date().toISOString(),
      metrics: [
        { label: "Jumlah Sekolah Rakyat", value: total || existing.metrics[0].value, note: "KPI Card Utama" },
        { label: "PAUD", value: jenjang.paud || existing.metrics[1].value, note: "Grafik Jenjang" },
        { label: "SD", value: jenjang.sd || existing.metrics[2].value, note: "Grafik Jenjang" },
        { label: "SMP", value: jenjang.smp || existing.metrics[3].value, note: "Grafik Jenjang" },
        { label: "SMA", value: jenjang.sma || existing.metrics[4].value, note: "Grafik Jenjang" },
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