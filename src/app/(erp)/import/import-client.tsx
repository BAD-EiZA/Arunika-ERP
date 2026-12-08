"use client";

import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useDropzone, type FileRejection } from "react-dropzone";
import Papa from "papaparse";
import {
  AppAlert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FilterChips,
  ListPageShell,
  PageHeader,
  Select,
  StatCard,
  Textarea,
} from "@/components/ui";
import { DataTable, type DataColumn } from "@/components/data-table";
import { MutationError } from "@/components/query-state";
import { toast } from "@/components/heroui-kit";
import { apiPost } from "@/lib/api-client";
import {
  autoMap,
  IMPORT_SPECS,
  remapServerErrors,
  templateCsv,
  toCanonicalCsv,
  validateRows,
  type ImportType,
  type Mapping,
  type ValidatedRow,
} from "@/lib/csv-import";
import { cn } from "@/lib/cn";
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  FileUp,
  Upload,
  X,
} from "lucide-react";

const MAX_BYTES = 5 * 1024 * 1024;

type Parsed = {
  source: string;
  headers: string[];
  rows: Array<Record<string, string>>;
  delimiter: string;
  warnings: string[];
};

type RowFilter = "all" | "valid" | "error";

function parseText(text: string, source: string): Parsed {
  const res = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.replace(/^﻿/, "").trim(),
  });
  return {
    source,
    headers: (res.meta.fields ?? []).filter(Boolean),
    rows: res.data,
    delimiter: res.meta.delimiter,
    warnings: res.errors
      .slice(0, 5)
      .map((e) =>
        e.row != null ? `Baris ${e.row + 2}: ${e.message}` : e.message,
      ),
  };
}

function downloadText(name: string, text: string) {
  const blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportClient() {
  const [type, setType] = useState<ImportType>("products");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [filter, setFilter] = useState<RowFilter>("all");
  const [readError, setReadError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    created: number;
    errors: string[];
  } | null>(null);

  const spec = IMPORT_SPECS[type];

  const load = (p: Parsed) => {
    setParsed(p);
    setMapping(autoMap(p.headers, spec.fields));
    setFilter("all");
    setResult(null);
    setReadError(null);
  };

  const onDrop = (accepted: File[], rejected: FileRejection[]) => {
    if (rejected.length) {
      const code = rejected[0]?.errors[0]?.code;
      setReadError(
        code === "file-too-large"
          ? "File lebih dari 5 MB."
          : code === "file-invalid-type"
            ? "Format harus .csv atau .txt."
            : "File tidak bisa dipakai.",
      );
      return;
    }
    const file = accepted[0];
    if (!file) return;
    file
      .text()
      .then((text) => load(parseText(text, file.name)))
      .catch(() => setReadError("Gagal membaca file."));
  };

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    multiple: false,
    maxSize: MAX_BYTES,
    noClick: true,
    accept: {
      "text/csv": [".csv"],
      "text/plain": [".txt", ".csv"],
      "application/vnd.ms-excel": [".csv"],
    },
  });

  const validated: ValidatedRow[] = useMemo(
    () => (parsed ? validateRows(parsed.rows, mapping, spec.fields) : []),
    [parsed, mapping, spec.fields],
  );
  const validRows = validated.filter((r) => r.errors.length === 0);
  const errorRows = validated.length - validRows.length;
  const missingRequired = spec.fields.filter(
    (f) => f.required && !mapping[f.key],
  );
  const shown =
    filter === "valid"
      ? validRows
      : filter === "error"
        ? validated.filter((r) => r.errors.length > 0)
        : validated;

  const mutation = useMutation({
    mutationFn: (rows: ValidatedRow[]) =>
      apiPost<{ created: number; errors: string[] }>("/api/erp/import", {
        type,
        csv: toCanonicalCsv(rows, spec.fields),
      }),
    onSuccess: (data, rows) => {
      setResult({
        created: data.created,
        errors: remapServerErrors(data.errors, rows),
      });
      if (data.created > 0) {
        toast.success(`${data.created} ${spec.label.toLowerCase()} diimpor`);
      }
    },
  });

  const columns: DataColumn<ValidatedRow>[] = [
    {
      id: "line",
      header: "Baris",
      value: (r) => r.line,
      className: "w-16 tabular-nums text-muted",
    },
    ...spec.fields.map<DataColumn<ValidatedRow>>((f) => ({
      id: f.key,
      header: f.label,
      value: (r) => r.values[f.key],
      align: f.kind === "number" ? "right" : "left",
      cell: (r) =>
        r.values[f.key] ? (
          <span className={f.kind === "number" ? "tabular-nums" : undefined}>
            {r.values[f.key]}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    })),
    {
      id: "status",
      header: "Status",
      value: (r) => (r.errors.length ? r.errors.join("; ") : "OK"),
      cell: (r) =>
        r.errors.length ? (
          <span className="text-xs text-danger">{r.errors.join(" · ")}</span>
        ) : (
          <Badge tone="success">OK</Badge>
        ),
    },
  ];

  return (
    <ListPageShell>
      <PageHeader
        title="Import master CSV"
        description="Seret file CSV, cocokkan kolom, cek per baris, lalu impor"
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Tipe" value={spec.label} icon={FileUp} />
        <StatCard
          label="Siap diimpor"
          value={parsed ? validRows.length : "—"}
          hint={parsed ? `${errorRows} baris bermasalah` : undefined}
          icon={CheckCircle2}
        />
        <StatCard
          label="Hasil terakhir"
          value={
            result
              ? `${result.created} ok${result.errors.length ? ` · ${result.errors.length} gagal` : ""}`
              : "—"
          }
          icon={Upload}
        />
      </div>

      <Card title="1. Pilih tipe & file">
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-60">
              <Field label="Tipe data">
                <Select
                  value={type}
                  onChange={(e) => {
                    const v = e.target.value as ImportType;
                    setType(v);
                    setResult(null);
                    if (parsed) {
                      setMapping(autoMap(parsed.headers, IMPORT_SPECS[v].fields));
                    }
                  }}
                >
                  {(Object.keys(IMPORT_SPECS) as ImportType[]).map((k) => (
                    <option key={k} value={k}>
                      {IMPORT_SPECS[k].label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                downloadText(`template-${type}.csv`, templateCsv(type))
              }
            >
              <Download className="mr-1.5 size-4" />
              Unduh template
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setShowPaste((v) => !v)}
            >
              <ClipboardPaste className="mr-1.5 size-4" />
              {showPaste ? "Tutup tempel teks" : "Tempel teks"}
            </Button>
          </div>

          <div
            {...getRootProps({
              className: cn(
                "flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
                isDragActive
                  ? "border-[#0F4C75] bg-[#E8F4FC]"
                  : "border-border bg-[#f7fafc] hover:border-[#3282B8]/60",
              ),
            })}
          >
            <input {...getInputProps({ "aria-label": "File CSV" })} />
            <FileSpreadsheet
              className={cn(
                "size-10",
                isDragActive ? "text-[#0F4C75]" : "text-muted",
              )}
              aria-hidden
            />
            <p className="text-sm font-medium text-foreground">
              {isDragActive
                ? "Lepas file di sini"
                : "Seret file CSV ke sini"}
            </p>
            <p className="text-xs text-muted">
              .csv / .txt · maks 5 MB · pemisah koma atau titik koma
              terdeteksi otomatis
            </p>
            <Button type="button" size="sm" variant="secondary" onClick={open}>
              Pilih file
            </Button>
          </div>

          {readError ? (
            <AppAlert status="danger" title="File ditolak" description={readError} />
          ) : null}

          {showPaste ? (
            <div className="space-y-2">
              <Field label="Teks CSV (baris pertama = header)">
                <Textarea
                  rows={6}
                  value={pasteText}
                  placeholder={templateCsv(type)}
                  onChange={(e) => setPasteText(e.target.value)}
                />
              </Field>
              <Button
                type="button"
                size="sm"
                disabled={!pasteText.trim()}
                onClick={() => load(parseText(pasteText, "Teks ditempel"))}
              >
                Proses teks
              </Button>
            </div>
          ) : null}

          {parsed ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-white px-3 py-2 text-sm">
              <FileSpreadsheet className="size-4 text-[#0F4C75]" aria-hidden />
              <span className="font-medium">{parsed.source}</span>
              <span className="text-muted">
                · {parsed.rows.length} baris · {parsed.headers.length} kolom ·
                pemisah “{parsed.delimiter === "\t" ? "tab" : parsed.delimiter}”
              </span>
              <button
                type="button"
                aria-label="Hapus file"
                className="ml-auto rounded p-1 text-muted hover:bg-black/5 hover:text-foreground"
                onClick={() => {
                  setParsed(null);
                  setResult(null);
                }}
              >
                <X className="size-4" />
              </button>
            </div>
          ) : null}
          {parsed?.warnings.length ? (
            <AppAlert
              status="warning"
              title="Ada baris yang formatnya tidak rapi"
              description={parsed.warnings.join(" · ")}
            />
          ) : null}
        </div>
      </Card>

      {parsed ? (
        <>
          <Card title="2. Cocokkan kolom">
            <p className="mb-3 text-xs text-muted">
              Kolom dicocokkan otomatis dari nama header. Ubah jika perlu.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {spec.fields.map((f) => (
                <Field
                  key={f.key}
                  label={f.label}
                  required={f.required}
                  error={
                    f.required && !mapping[f.key]
                      ? "Wajib dipetakan"
                      : undefined
                  }
                >
                  <Select
                    aria-label={`Kolom sumber untuk ${f.label}`}
                    value={mapping[f.key] ?? ""}
                    onChange={(e) =>
                      setMapping((m) => ({ ...m, [f.key]: e.target.value }))
                    }
                  >
                    <option value="">— tidak dipakai —</option>
                    {parsed.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
          </Card>

          <Card title="3. Pratinjau & validasi">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <FilterChips
                aria-label="Filter baris"
                value={filter}
                onChange={setFilter}
                options={[
                  { id: "all", label: "Semua", count: validated.length },
                  { id: "valid", label: "Valid", count: validRows.length },
                  { id: "error", label: "Bermasalah", count: errorRows },
                ]}
              />
              <Button
                type="button"
                disabled={
                  mutation.isPending ||
                  validRows.length === 0 ||
                  missingRequired.length > 0
                }
                onClick={() => mutation.mutate(validRows)}
              >
                <Upload className="mr-1.5 size-4" />
                {mutation.isPending
                  ? "Mengimpor..."
                  : `Impor ${validRows.length} baris valid`}
              </Button>
            </div>
            {missingRequired.length ? (
              <div className="mb-3">
                <AppAlert
                  status="warning"
                  title="Kolom wajib belum dipetakan"
                  description={missingRequired.map((f) => f.label).join(", ")}
                />
              </div>
            ) : errorRows > 0 ? (
              <p className="mb-3 text-xs text-muted">
                {errorRows} baris bermasalah akan dilewati. Perbaiki di file
                lalu unggah ulang untuk mengimpornya.
              </p>
            ) : null}
            <DataTable
              aria-label="Pratinjau baris CSV"
              data={shown}
              columns={columns}
              getRowId={(r) => String(r.line)}
              pageSize={20}
              searchable
              emptyMessage="Tidak ada baris untuk filter ini"
            />
            <div className="mt-3">
              <MutationError error={mutation.error} />
            </div>
          </Card>
        </>
      ) : (
        <EmptyState
          compact
          icon={FileUp}
          title="Belum ada file"
          message="Unduh template, isi di Excel/Sheets, simpan sebagai CSV, lalu seret ke kotak di atas."
        />
      )}

      {result ? (
        <Card title="Hasil impor">
          <p className="text-sm font-semibold text-[#0F4C75]">
            Berhasil: {result.created}
          </p>
          {result.errors.length ? (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-danger">
              {result.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted">Tanpa error dari server</p>
          )}
        </Card>
      ) : null}
    </ListPageShell>
  );
}
