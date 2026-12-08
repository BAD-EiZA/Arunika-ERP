"use client";

/**
 * CRM pipeline board — dnd-kit multi-column sortable.
 * Mouse: drag anywhere on a card. Touch: press & hold (250ms) then move,
 * so the board still scrolls normally. Keyboard: focus the grip, Space to
 * pick up, arrows to move, Space to drop, Esc to cancel.
 */

import { useRef, useState, type ReactNode } from "react";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Badge } from "@/components/ui";
import { formatIdr } from "@/lib/money";
import { cn } from "@/lib/cn";
import {
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Trophy,
  XCircle,
} from "lucide-react";

export type Opp = {
  id: string;
  title: string;
  stage: string;
  amount: string;
  probability: number;
  status: string;
};

export const STAGES = [
  {
    id: "QUALIFICATION",
    label: "Qualification",
    probability: 20,
    tone: "bg-[#E8F4FC] border-[#BBE1FA] text-[#0F4C75]",
    header: "bg-[#E8F4FC] text-[#0F4C75]",
  },
  {
    id: "PROPOSAL",
    label: "Proposal",
    probability: 45,
    tone: "bg-white border-[#3282B8]/25 text-[#0F4C75]",
    header: "bg-[#d6ebf8] text-[#0F4C75]",
  },
  {
    id: "NEGOTIATION",
    label: "Negotiation",
    probability: 70,
    tone: "bg-white border-[#0F4C75]/20 text-[#0F4C75]",
    header: "bg-[#c5dff0] text-[#0F4C75]",
  },
  {
    id: "WON",
    label: "Won",
    probability: 100,
    tone: "bg-emerald-50 border-emerald-200 text-emerald-900",
    header: "bg-emerald-100 text-emerald-900",
  },
  {
    id: "LOST",
    label: "Lost",
    probability: 0,
    tone: "bg-slate-50 border-slate-200 text-slate-600",
    header: "bg-slate-100 text-slate-700",
  },
] as const;

export type StageId = (typeof STAGES)[number]["id"];
type Stage = (typeof STAGES)[number];
type Columns = Record<StageId, string[]>;

export function isStageId(v: string): v is StageId {
  return STAGES.some((s) => s.id === v);
}

function stageMeta(id: StageId) {
  return STAGES.find((s) => s.id === id)!;
}

export function CrmBoard({
  byStage,
  pending,
  onMove,
}: {
  byStage: Map<StageId, Opp[]>;
  pending: boolean;
  /** index = final position of the card in the target column */
  onMove: (oppId: string, to: StageId, index: number, from: StageId) => void;
}) {
  // Column the dragged card currently sits in (read by the keyboard getter).
  const currentCol = useRef<StageId | null>(null);

  /**
   * Left/Right jump to the neighbouring column — including empty ones, which
   * the default sortable getter can't reach. Up/Down reorder within a column.
   */
  const keyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
    if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
      event.preventDefault();
      const from = currentCol.current;
      const i = from ? STAGES.findIndex((st) => st.id === from) : -1;
      const target = STAGES[i + (event.code === "ArrowRight" ? 1 : -1)];
      const rect = target
        ? args.context.droppableContainers.get(target.id)?.rect.current
        : null;
      if (!rect) return args.currentCoordinates;
      return { x: rect.left + 8, y: rect.top + 8 };
    }
    return sortableKeyboardCoordinates(event, args);
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardCoordinates,
    }),
  );

  const [drag, setDrag] = useState<{
    id: string;
    from: StageId;
    columns: Columns;
  } | null>(null);

  const oppById = new Map<string, Opp>();
  for (const list of byStage.values()) for (const o of list) oppById.set(o.id, o);

  const serverColumns = () =>
    Object.fromEntries(
      STAGES.map((s) => [s.id, (byStage.get(s.id) ?? []).map((o) => o.id)]),
    ) as Columns;

  const columns = drag?.columns ?? serverColumns();

  const findStage = (id: UniqueIdentifier, cols: Columns): StageId | null => {
    const key = String(id);
    if (isStageId(key)) return key;
    return STAGES.find((s) => cols[s.id].includes(key))?.id ?? null;
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    const cols = serverColumns();
    const from = findStage(active.id, cols);
    currentCol.current = from;
    if (from) setDrag({ id: String(active.id), from, columns: cols });
  };

  // Move the card across columns while hovering, so the target column opens a gap.
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!drag || !over) return;
    const fromCol = findStage(active.id, drag.columns);
    const toCol = findStage(over.id, drag.columns);
    if (!fromCol || !toCol || fromCol === toCol) return;
    const id = String(active.id);
    const target = drag.columns[toCol].filter((x) => x !== id);
    const overIndex = target.indexOf(String(over.id));
    const insertAt = overIndex >= 0 ? overIndex : target.length;
    target.splice(insertAt, 0, id);
    currentCol.current = toCol;
    setDrag({
      ...drag,
      columns: {
        ...drag.columns,
        [fromCol]: drag.columns[fromCol].filter((x) => x !== id),
        [toCol]: target,
      },
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const state = drag;
    setDrag(null);
    if (!state || !over) return;
    const id = String(active.id);
    const toCol = findStage(over.id, state.columns);
    if (!toCol) return;
    let list = state.columns[toCol];
    const from = list.indexOf(id);
    const to = list.indexOf(String(over.id));
    if (from >= 0 && to >= 0 && from !== to) list = arrayMove(list, from, to);
    const index = list.indexOf(id);
    if (index < 0) return;
    onMove(id, toCol, index, state.from);
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      `Mengambil ${oppById.get(String(active.id))?.title ?? "kartu"}.`,
    onDragOver: ({ over }) =>
      over
        ? `Di atas ${
            isStageId(String(over.id))
              ? `kolom ${stageMeta(String(over.id) as StageId).label}`
              : (oppById.get(String(over.id))?.title ?? "kartu")
          }.`
        : "Tidak di atas kolom.",
    onDragEnd: ({ active, over }) =>
      over
        ? `${oppById.get(String(active.id))?.title ?? "Kartu"} dilepas.`
        : "Dibatalkan.",
    onDragCancel: () => "Pemindahan dibatalkan.",
  };

  const active = drag ? oppById.get(drag.id) : undefined;
  const activeStage = drag ? findStage(drag.id, drag.columns) : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDrag(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "Tekan spasi untuk mengambil kartu, panah untuk memindah, spasi lagi untuk melepas, Esc untuk batal.",
        },
      }}
    >
      <div className="-mx-1 overflow-x-auto pb-2">
        <div className="flex min-w-max gap-3 px-1">
          {STAGES.map((stage) => {
            const ids = columns[stage.id];
            const cards = ids
              .map((id) => oppById.get(id))
              .filter((o): o is Opp => Boolean(o));
            const total = cards.reduce((s, o) => s + (Number(o.amount) || 0), 0);
            return (
              <Column
                key={stage.id}
                stage={stage}
                count={cards.length}
                total={total}
                isTarget={Boolean(drag) && activeStage === stage.id}
              >
                <SortableContext
                  items={ids}
                  strategy={verticalListSortingStrategy}
                >
                  {cards.map((o) => (
                    <SortableCard
                      key={o.id}
                      opp={o}
                      stage={stage}
                      pending={pending}
                      onMove={(to) =>
                        onMove(
                          o.id,
                          to,
                          (byStage.get(to) ?? []).length,
                          stage.id,
                        )
                      }
                    />
                  ))}
                </SortableContext>
              </Column>
            );
          })}
        </div>
      </div>
      <DragOverlay dropAnimation={{ duration: 180 }}>
        {active && activeStage ? (
          <CardBody
            opp={active}
            stage={stageMeta(activeStage)}
            className="rotate-[1.5deg] cursor-grabbing shadow-xl ring-2 ring-[#0F4C75]/30"
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function Column({
  stage,
  count,
  total,
  isTarget,
  children,
}: {
  stage: Stage;
  count: number;
  total: number;
  isTarget: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const highlight = isOver || isTarget;
  return (
    <section
      aria-label={`Kolom ${stage.label}`}
      className={cn(
        "flex w-[260px] shrink-0 flex-col rounded-2xl border bg-[#f5fafd]/80 transition-colors duration-200",
        highlight
          ? "border-[#0F4C75] bg-[#E8F4FC]/90 ring-2 ring-[#0F4C75]/20"
          : "border-border/60",
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between rounded-t-2xl px-3 py-2.5",
          stage.header,
        )}
      >
        <div>
          <div className="text-xs font-bold uppercase tracking-wide">
            {stage.label}
          </div>
          <div className="text-[11px] opacity-70">{formatIdr(total)}</div>
        </div>
        <span className="rounded-full bg-white/50 px-2 py-0.5 text-xs font-semibold tabular-nums">
          {count}
        </span>
      </div>
      <div
        ref={setNodeRef}
        className="flex min-h-[140px] max-h-[min(60vh,560px)] flex-col gap-2 overflow-y-auto p-2"
      >
        {count === 0 ? (
          <div
            className={cn(
              "rounded-xl border border-dashed px-2 py-8 text-center text-[11px] transition",
              highlight
                ? "border-[#0F4C75] bg-white text-[#0F4C75]"
                : "border-border/70 text-muted",
            )}
          >
            {highlight ? "Lepas di sini" : "Tidak ada kartu"}
          </div>
        ) : null}
        {children}
      </div>
    </section>
  );
}

function SortableCard({
  opp,
  stage,
  pending,
  onMove,
}: {
  opp: Opp;
  stage: Stage;
  pending: boolean;
  onMove: (to: StageId) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: opp.id, disabled: pending });

  const idx = STAGES.findIndex((s) => s.id === stage.id);
  const prev = STAGES[idx - 1];
  const next = STAGES[idx + 1];
  const btn =
    "flex size-8 items-center justify-center rounded-lg border border-current/15 bg-white/60 disabled:opacity-30";

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
      className={cn(
        isDragging && "opacity-40",
        !pending && "cursor-grab active:cursor-grabbing",
      )}
    >
      <CardBody
        opp={opp}
        stage={stage}
        grip={
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            aria-label={`Pindahkan ${opp.title}`}
            className="mt-0.5 rounded p-0.5 opacity-50 outline-none hover:bg-black/5 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[#0F4C75]/40"
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        }
        actions={
          <div
            className="mt-3 flex items-center gap-1"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={!prev || pending}
              title={prev ? `Ke ${prev.label}` : undefined}
              aria-label={prev ? `Pindah ke ${prev.label}` : "Stage pertama"}
              className={btn}
              onClick={() => prev && onMove(prev.id)}
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              disabled={!next || pending}
              title={next ? `Ke ${next.label}` : undefined}
              aria-label={next ? `Pindah ke ${next.label}` : "Stage terakhir"}
              className={btn}
              onClick={() => next && onMove(next.id)}
            >
              <ChevronRight className="size-4" />
            </button>
            <div className="ml-auto flex gap-1">
              {stage.id !== "WON" ? (
                <button
                  type="button"
                  title="Tandai menang"
                  aria-label="Tandai menang"
                  disabled={pending}
                  className="flex size-8 items-center justify-center rounded-lg bg-emerald-600 text-white disabled:opacity-40"
                  onClick={() => onMove("WON")}
                >
                  <Trophy className="size-3.5" />
                </button>
              ) : null}
              {stage.id !== "LOST" ? (
                <button
                  type="button"
                  title="Tandai kalah"
                  aria-label="Tandai kalah"
                  disabled={pending}
                  className="flex size-8 items-center justify-center rounded-lg bg-slate-500 text-white disabled:opacity-40"
                  onClick={() => onMove("LOST")}
                >
                  <XCircle className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        }
      />
    </div>
  );
}

function CardBody({
  opp,
  stage,
  grip,
  actions,
  className,
}: {
  opp: Opp;
  stage: Stage;
  grip?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-white p-3 shadow-sm transition-shadow hover:shadow-md",
        stage.tone,
        className,
      )}
    >
      <div className="flex items-start gap-1.5">
        {grip ?? (
          <span className="mt-0.5 p-0.5 opacity-50">
            <GripVertical className="size-4" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-snug">{opp.title}</div>
          <div className="mt-1.5 text-base font-bold tabular-nums">
            {formatIdr(opp.amount)}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] opacity-70">
            <span>{opp.probability}%</span>
            <Badge tone={opp.status === "CLOSED" ? "success" : "default"}>
              {opp.status}
            </Badge>
          </div>
        </div>
      </div>
      {actions}
    </div>
  );
}
