"use client";

import { useMemo, useState } from "react";

export interface MetricItem {
  label: string;
  value: string;
  note?: string;
}

export interface ProgramItem {
  id: string;
  name: string;
  category: string;
  status: "verified" | "pending_local_scrape" | string;
  sourceName: string;
  sourceUrl: string;
  secondarySourceUrl?: string;
  filterNote: string;
  lastScrapedAt: string | null;
  metrics: MetricItem[];
}

export interface DashboardData {
  province: string;
  year: number;
  lastUpdated: string;
  programs: ProgramItem[];
}

export default function DashboardClient({ data }: { data: DashboardData }) {
  const [selectedProgram, setSelectedProgram] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const filteredPrograms = useMemo(() => {
    return data.programs.filter((prog) => {
      const matchesTab = selectedProgram === "all" || prog.id === selectedProgram;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return matchesTab;
      const matchesText =
        prog.name.toLowerCase().includes(q) ||
        prog.category.toLowerCase().includes(q) ||
        prog.metrics.some(
          (m) =>
            m.label.toLowerCase().includes(q) ||
            m.value.toLowerCase().includes(q)
        );
      return matchesTab && matchesText;
    });
  }, [data.programs, selectedProgram, searchQuery]);

  const verifiedCount = data.programs.filter((p) => p.status === "verified").length;
  const pendingCount = data.programs.length - verifiedCount;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="mb-8 flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20">
            Provinsi {data.province} · Tahun {data.year}
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Dashboard Program Prioritas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Ringkasan indikator lintas kementerian/lembaga yang disinkronkan lewat{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-mono text-slate-800">
              npm run scrape
            </code>{" "}
            dari jaringan lokal.
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Pembaruan Terakhir
          </p>
          <p className="mt-0.5 text-sm font-semibold text-slate-800">
            {new Date(data.lastUpdated).toLocaleString("id-ID", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </p>
        </div>
      </header>

      {/* Summary Strip */}
      <section className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Program Terdaftar</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{data.programs.length}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs">
          <p className="text-xs font-medium text-emerald-700">Data Terisi &amp; Terverifikasi</p>
          <p className="mt-1 text-2xl font-bold text-emerald-900">{verifiedCount}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 shadow-xs">
          <p className="text-xs font-medium text-amber-700">Menunggu Scrape Lokal</p>
          <p className="mt-1 text-2xl font-bold text-amber-900">{pendingCount}</p>
        </div>
      </section>

      {/* Filter & Search */}
      <section className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSelectedProgram("all")}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              selectedProgram === "all"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
            }`}
          >
            Semua ({data.programs.length})
          </button>
          {data.programs.map((prog) => (
            <button
              key={prog.id}
              onClick={() => setSelectedProgram(prog.id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                selectedProgram === prog.id
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
              }`}
            >
              {prog.name.split(" (")[0]}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari program atau metrik..."
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none sm:w-64"
        />
      </section>

      {/* Program Tables */}
      <div className="space-y-6">
        {filteredPrograms.map((prog) => {
          const isVerified = prog.status === "verified";
          return (
            <article
              key={prog.id}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
            >
              <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold text-slate-900">{prog.name}</h2>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        isVerified
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {isVerified ? "Terverifikasi" : "Perlu Scrape Lokal"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Kategori: {prog.category} · Filter: {prog.filterNote}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <a
                    href={prog.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-blue-600 hover:underline"
                  >
                    Sumber: {prog.sourceName} ↗
                  </a>
                  {prog.secondarySourceUrl && (
                    <a
                      href={prog.secondarySourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-blue-600 hover:underline"
                    >
                      Sumber Tambahan ↗
                    </a>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs uppercase tracking-wider text-slate-500">
                      <th className="px-5 py-3 font-medium">Indikator / KPI</th>
                      <th className="px-5 py-3 font-medium">Nilai</th>
                      <th className="px-5 py-3 font-medium">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {prog.metrics.map((metric, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 font-medium text-slate-800">
                          {metric.label}
                        </td>
                        <td className="px-5 py-3 font-semibold text-slate-900">
                          {metric.value}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-500">
                          {metric.note || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
