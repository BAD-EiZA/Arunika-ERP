"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from "recharts";
import { formatIdr } from "@/lib/money";

/**
 * Categorical palette (validated with the dataviz validator, light surface):
 * fixed order, never cycled by rank. Slots 2–5 sit below 3:1 vs white, so
 * every chart pairs color with a visible legend/value list + tooltip.
 */
const SERIES = [
  "#257de0", // blue
  "#f47230", // orange
  "#00b894", // aqua
  "#f2a600", // yellow
  "#ee7fac", // magenta
  "#008a17", // green
  "#6a4ce2", // violet
  "#ec4647", // red
] as const;
type TipProps = TooltipContentProps<TooltipValueType, string | number>;
const OTHER = "#9ca3af";
const GRID = "#e5e7eb";
const AXIS_TEXT = "#6b7280";

type Point = { label: string; value: number };

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

function shortMonth(ym: string) {
  const [y, m] = ym.split("-");
  const name = MONTHS[Number(m) - 1];
  return name ? `${name} ${y?.slice(2) ?? ""}`.trim() : ym;
}

const compact = new Intl.NumberFormat("id-ID", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function TooltipCard({
  title,
  rows,
}: {
  title: string;
  rows: Array<{ color: string; label: string; value: string }>;
}) {
  return (
    <div className="min-w-40 rounded-lg border border-border bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1.5 font-semibold text-foreground">{title}</p>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted">
              <span
                className="size-2.5 rounded-sm"
                style={{ background: r.color }}
              />
              {r.label}
            </span>
            <span className="font-medium tabular-nums text-foreground">
              {r.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LegendRow({
  items,
}: {
  items: Array<{ color: string; label: string }>;
}) {
  return (
    <ul className="mb-3 flex flex-wrap gap-4 text-[11px] font-medium text-muted">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-sm"
            style={{ background: i.color }}
          />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export function GroupedBarChart({
  labels,
  seriesA,
  seriesB,
  aLabel = "Penjualan",
  bLabel = "Pembelian",
}: {
  labels: string[];
  seriesA: number[];
  seriesB: number[];
  aLabel?: string;
  bLabel?: string;
}) {
  const data = labels.map((label, i) => ({
    label,
    a: seriesA[i] ?? 0,
    b: seriesB[i] ?? 0,
  }));
  const colorA = SERIES[0];
  const colorB = SERIES[1];

  const renderTooltip = ({
    active,
    payload,
    label,
  }: TipProps) => {
    if (!active || !payload?.length) return null;
    const row = payload[0]?.payload as { a: number; b: number };
    return (
      <TooltipCard
        title={shortMonth(String(label))}
        rows={[
          { color: colorA, label: aLabel, value: formatIdr(row.a) },
          { color: colorB, label: bLabel, value: formatIdr(row.b) },
          {
            color: "transparent",
            label: "Selisih",
            value: formatIdr(row.a - row.b),
          },
        ]}
      />
    );
  };

  return (
    <figure>
      <LegendRow
        items={[
          { color: colorA, label: aLabel },
          { color: colorB, label: bLabel },
        ]}
      />
      <div
        className="h-56 w-full"
        role="img"
        aria-label={`${aLabel} dan ${bLabel} per bulan`}
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 520, height: 224 }}
        >
          <BarChart data={data} barGap={2} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
            <XAxis
              dataKey="label"
              tickFormatter={shortMonth}
              tickLine={false}
              axisLine={{ stroke: GRID }}
              tick={{ fill: AXIS_TEXT, fontSize: 11 }}
            />
            <YAxis
              width={48}
              tickFormatter={(v: number) => compact.format(v)}
              tickLine={false}
              axisLine={false}
              tick={{ fill: AXIS_TEXT, fontSize: 11 }}
            />
            <Tooltip
              cursor={{ fill: "rgba(15, 76, 117, 0.06)" }}
              content={renderTooltip}
            />
            <Bar
              dataKey="a"
              name={aLabel}
              fill={colorA}
              radius={[4, 4, 0, 0]}
              maxBarSize={22}
            />
            <Bar
              dataKey="b"
              name={bLabel}
              fill={colorB}
              radius={[4, 4, 0, 0]}
              maxBarSize={22}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** >8 categories fold into "Lainnya" — never generate a 9th hue. */
function foldOther(items: Point[]) {
  if (items.length <= SERIES.length) return items;
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, SERIES.length - 1);
  const rest = sorted.slice(SERIES.length - 1);
  return [
    ...head,
    { label: "Lainnya", value: rest.reduce((a, b) => a + b.value, 0) },
  ];
}

export function DonutChart({
  items,
  centerLabel,
  centerValue,
}: {
  items: Point[];
  centerLabel?: string;
  centerValue?: string;
}) {
  const data = foldOther(items).map((item, i) => ({
    ...item,
    color: item.label === "Lainnya" ? OTHER : SERIES[i % SERIES.length],
  }));
  const total = data.reduce((a, b) => a + b.value, 0) || 1;
  const pct = (v: number) =>
    `${((v / total) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`;

  const renderTooltip = ({
    active,
    payload,
  }: TipProps) => {
    if (!active || !payload?.length) return null;
    const seg = payload[0]?.payload as (typeof data)[number];
    return (
      <TooltipCard
        title={seg.label}
        rows={[
          {
            color: seg.color,
            label: "Jumlah",
            value: `${seg.value.toLocaleString("id-ID")} (${pct(seg.value)})`,
          },
        ]}
      />
    );
  };

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div
        className="size-40 shrink-0"
        role="img"
        aria-label={`Komposisi ${centerLabel ?? ""}: ${data
          .map((d) => `${d.label} ${d.value}`)
          .join(", ")}`}
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 160, height: 160 }}
        >
          <PieChart>
            <Tooltip content={renderTooltip} />
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius="62%"
              outerRadius="96%"
              stroke="#ffffff"
              strokeWidth={2}
              startAngle={90}
              endAngle={-270}
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={d.label} fill={d.color} />
              ))}
              <Label
                position="center"
                content={({ viewBox }) => {
                  const vb = viewBox as { cx?: number; cy?: number } | undefined;
                  const cx = vb?.cx ?? 0;
                  const cy = vb?.cy ?? 0;
                  return (
                    <text x={cx} y={cy} textAnchor="middle">
                      <tspan
                        x={cx}
                        dy={centerLabel ? -2 : 5}
                        fontSize={18}
                        fontWeight={700}
                        fill="#0F4C75"
                      >
                        {centerValue ?? total}
                      </tspan>
                      {centerLabel ? (
                        <tspan x={cx} dy={16} fontSize={11} fill={AXIS_TEXT}>
                          {centerLabel}
                        </tspan>
                      ) : null}
                    </text>
                  );
                }}
              />
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full space-y-1.5 text-xs">
        {data.map((seg) => (
          <li
            key={seg.label}
            className="flex items-center justify-between gap-2 rounded-lg bg-[#f7fafc] px-2.5 py-1.5"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: seg.color }}
              />
              <span className="truncate text-muted">{seg.label}</span>
            </span>
            <span className="flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-foreground">{seg.value}</span>
              <span className="text-[11px] text-muted">{pct(seg.value)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ranked single-series bars: one hue (identity = the measure, not the rank). */
export function HorizontalBarChart({
  items,
  format = "idr",
}: {
  items: Array<{ label: string; value: number; sub?: string }>;
  format?: "idr" | "number";
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted">Belum ada data</p>;
  }
  const fmt = (v: number) =>
    format === "idr" ? formatIdr(v) : v.toLocaleString("id-ID");
  const data = items.map((i) => ({ ...i, name: i.label }));

  const renderTooltip = ({
    active,
    payload,
  }: TipProps) => {
    if (!active || !payload?.length) return null;
    const row = payload[0]?.payload as (typeof data)[number];
    return (
      <TooltipCard
        title={row.label}
        rows={[
          { color: SERIES[0], label: "Nilai", value: fmt(row.value) },
          ...(row.sub
            ? [{ color: "transparent", label: "Detail", value: row.sub }]
            : []),
        ]}
      />
    );
  };

  return (
    <div
      className="w-full"
      style={{ height: Math.max(120, data.length * 40) }}
      role="img"
      aria-label={data.map((d) => `${d.label} ${fmt(d.value)}`).join(", ")}
    >
      <ResponsiveContainer
        width="100%"
        height="100%"
        initialDimension={{ width: 360, height: Math.max(120, data.length * 40) }}
      >
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 0, right: 8, bottom: 0, left: 0 }}
          barCategoryGap="30%"
        >
          <CartesianGrid horizontal={false} stroke={GRID} strokeDasharray="3 4" />
          <XAxis
            type="number"
            tickFormatter={(v: number) =>
              format === "idr" ? compact.format(v) : String(v)
            }
            tickLine={false}
            axisLine={false}
            tick={{ fill: AXIS_TEXT, fontSize: 11 }}
          />
          <YAxis
            type="category"
            dataKey="label"
            width={110}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#374151", fontSize: 11 }}
            tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
          />
          <Tooltip
            cursor={{ fill: "rgba(15, 76, 117, 0.06)" }}
            content={renderTooltip}
          />
          <Bar
            dataKey="value"
            fill={SERIES[0]}
            radius={[0, 4, 4, 0]}
            maxBarSize={16}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ArApCompare({ ar, ap }: { ar: number; ap: number }) {
  const max = Math.max(1, ar, ap);
  const rows = [
    { label: "Piutang (AR)", value: ar, color: SERIES[0] },
    { label: "Utang (AP)", value: ap, color: SERIES[1] },
  ];
  const net = ar - ap;
  return (
    <div className="space-y-5">
      {rows.map((r) => (
        <div key={r.label} title={`${r.label}: ${formatIdr(r.value)}`}>
          <div className="mb-1.5 flex justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <span
                className="size-2.5 rounded-sm"
                style={{ background: r.color }}
              />
              {r.label}
            </span>
            <span className="tabular-nums font-medium text-muted">
              {formatIdr(r.value)}
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-[#eef2f6]">
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{
                width: `${Math.max(r.value > 0 ? 2 : 0, (r.value / max) * 100)}%`,
                background: r.color,
              }}
            />
          </div>
        </div>
      ))}
      <div className="rounded-xl border border-[#0F4C75]/10 bg-[#E8F4FC]/60 px-3.5 py-2.5 text-xs text-muted">
        Net{" "}
        <span className="font-semibold text-foreground">{formatIdr(net)}</span>{" "}
        <span className="text-muted/80">
          (AR − AP{net >= 0 ? ", posisi kas aman" : ", utang lebih besar"})
        </span>
      </div>
    </div>
  );
}
