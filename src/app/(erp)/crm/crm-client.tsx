"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FormGrid,
  Input,
  ListPageShell,
  PageHeader,
  Select,
  Table,
} from "@/components/ui";
import { MutationError, QueryBoundary } from "@/components/query-state";
import { CrmBoard, isStageId, STAGES, type Opp, type StageId } from "./crm-board";
import {
  mergeStageOrder,
  useCrmBoardOrder,
} from "@/hooks/use-crm-board-order";
import { apiGet, apiPost, formToObject } from "@/lib/api-client";
import { formatIdr } from "@/lib/money";
import {
  CircleDollarSign,
  Kanban,
  Plus,
  UserPlus,
  Users,
} from "lucide-react";

type CrmData = {
  leads: Array<{
    id: string;
    name: string;
    email: string | null;
    status: string;
    source: string | null;
  }>;
  opportunities: Opp[];
};

export function CrmClient() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["crm"],
    queryFn: () => apiGet<CrmData>("/api/erp/crm"),
  });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiPost("/api/erp/crm", body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["crm"] });
    },
  });
  const data = query.data;
    const [showLeadForm, setShowLeadForm] = useState(false);
  const [showOppForm, setShowOppForm] = useState(false);

  const { order, ready, placeOpp, syncStages } = useCrmBoardOrder();

  // Group + order cards
  const byStage = useMemo(() => {
    const raw = new Map<StageId, Opp[]>();
    for (const s of STAGES) raw.set(s.id, []);
    for (const o of data?.opportunities ?? []) {
      const key = isStageId(o.stage) ? o.stage : "QUALIFICATION";
      raw.get(key)!.push(o);
    }
    const ordered = new Map<StageId, Opp[]>();
    for (const s of STAGES) {
      const list = raw.get(s.id) ?? [];
      const byId = new Map(list.map((o) => [o.id, o]));
      const ids = mergeStageOrder(
        order[s.id],
        list.map((o) => o.id),
      );
      ordered.set(
        s.id,
        ids.map((id) => byId.get(id)!).filter(Boolean),
      );
    }
    return ordered;
  }, [data?.opportunities, order]);

  // Keep storage in sync when server list changes
  useEffect(() => {
    if (!ready || !data) return;
    const map: Record<string, string[]> = {};
    for (const s of STAGES) {
      map[s.id] = (data.opportunities ?? [])
        .filter((o) =>
          isStageId(o.stage) ? o.stage === s.id : s.id === "QUALIFICATION",
        )
        .map((o) => o.id);
    }
    // only seed missing stages / new ids via merge inside syncStages
    syncStages(map);
  }, [data?.opportunities, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const pipelineValue = useMemo(() => {
    return (data?.opportunities ?? [])
      .filter((o) => o.stage !== "LOST" && o.stage !== "WON")
      .reduce((s, o) => s + (Number(o.amount) || 0), 0);
  }, [data?.opportunities]);

  const applyMove = useCallback(
    (oppId: string, stageId: StageId, index: number, fromStage: string) => {
      placeOpp(oppId, stageId, index);

      const stageChanged = fromStage !== stageId;
      if (!stageChanged) return;

      const meta = STAGES.find((s) => s.id === stageId)!;
      const prev = qc.getQueryData<CrmData>(["crm"]);
      if (prev) {
        qc.setQueryData<CrmData>(["crm"], {
          ...prev,
          opportunities: prev.opportunities.map((o) =>
            o.id === oppId
              ? {
                  ...o,
                  stage: stageId,
                  probability: meta.probability,
                  status:
                    stageId === "WON" || stageId === "LOST"
                      ? "CLOSED"
                      : "OPEN",
                }
              : o,
          ),
        });
      }
      mutation.mutate(
        {
          action: "opportunity_stage",
          id: oppId,
          stage: stageId,
          probability: meta.probability,
        },
        {
          onError: () => {
            if (prev) qc.setQueryData(["crm"], prev);
          },
        },
      );
    },
    [mutation, placeOpp, qc],
  );

  return (
    <ListPageShell>
      <PageHeader
        title="CRM"
        description="Lead & pipeline — seret antar kolom, urutkan dalam kolom (touch-friendly)"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setShowLeadForm((v) => !v);
                setShowOppForm(false);
              }}
            >
              <UserPlus className="mr-1.5 size-4" />
              Lead
            </Button>
            <Button
              type="button"
              onClick={() => {
                setShowOppForm((v) => !v);
                setShowLeadForm(false);
              }}
            >
              <Plus className="mr-1.5 size-4" />
              Opportunity
            </Button>
          </div>
        }
      />

      <QueryBoundary
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Memuat CRM..."
      >
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-border/70 bg-white p-4 shadow-[0_2px_8px_rgba(15,76,117,0.04)]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  <Users className="size-3.5" />
                  Leads
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F4C75]">
                  {data.leads.length}
                </div>
              </div>
              <div className="rounded-2xl border border-border/70 bg-white p-4 shadow-[0_2px_8px_rgba(15,76,117,0.04)]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  <Kanban className="size-3.5" />
                  Opportunities
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F4C75]">
                  {data.opportunities.length}
                </div>
              </div>
              <div className="rounded-2xl border border-border/70 bg-white p-4 shadow-[0_2px_8px_rgba(15,76,117,0.04)]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  <CircleDollarSign className="size-3.5" />
                  Pipeline terbuka
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F4C75]">
                  {formatIdr(pipelineValue)}
                </div>
              </div>
            </div>

            {showLeadForm ? (
              <Card title="Lead baru">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    mutation.mutate(
                      {
                        action: "lead",
                        ...formToObject(form),
                      },
                      { onSuccess: () => setShowLeadForm(false) },
                    );
                    form.reset();
                  }}
                >
                  <FormGrid>
                    <Field label="Nama">
                      <Input name="name" required />
                    </Field>
                    <Field label="Email">
                      <Input name="email" type="email" />
                    </Field>
                    <Field label="Telepon">
                      <Input name="phone" />
                    </Field>
                    <Field label="Perusahaan">
                      <Input name="companyName" />
                    </Field>
                    <Field label="Sumber">
                      <Input name="source" placeholder="Web / Referral" />
                    </Field>
                  </FormGrid>
                  <MutationError error={mutation.error} />
                  <div className="flex gap-2">
                    <Button type="submit" disabled={mutation.isPending}>
                      Simpan lead
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowLeadForm(false)}
                    >
                      Batal
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}

            {showOppForm ? (
              <Card title="Opportunity baru">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    mutation.mutate(
                      {
                        action: "opportunity",
                        ...formToObject(form),
                      },
                      { onSuccess: () => setShowOppForm(false) },
                    );
                    form.reset();
                  }}
                >
                  <FormGrid>
                    <Field label="Judul">
                      <Input name="title" required />
                    </Field>
                    <Field label="Lead">
                      <Select name="leadId" defaultValue="">
                        <option value="">—</option>
                        {data.leads.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Nilai">
                      <Input
                        name="amount"
                        type="number"
                        step="0.01"
                        defaultValue="0"
                      />
                    </Field>
                    <Field label="Stage">
                      <Select name="stage" defaultValue="QUALIFICATION">
                        {STAGES.filter((s) => s.id !== "LOST").map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </FormGrid>
                  <MutationError error={mutation.error} />
                  <div className="flex gap-2">
                    <Button type="submit" disabled={mutation.isPending}>
                      Buat opportunity
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowOppForm(false)}
                    >
                      Batal
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}

            {/* Kanban */}
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0F4C75]">
                  <Kanban className="size-4" />
                  Pipeline board
                </div>
                <p className="text-xs text-muted">
                  Seret kartu · Touch: tahan lalu geser · Keyboard: fokus grip, Spasi + panah · urutan tersimpan lokal
                </p>
              </div>
              {data.opportunities.length === 0 ? (
                <EmptyState
                  icon={Kanban}
                  title="Pipeline kosong"
                  message="Buat opportunity untuk mengisi kolom stage."
                  action={
                    <Button type="button" onClick={() => setShowOppForm(true)}>
                      <Plus className="mr-1.5 size-4" />
                      Opportunity
                    </Button>
                  }
                />
              ) : (
                <CrmBoard
                  byStage={byStage}
                  pending={mutation.isPending}
                  onMove={applyMove}
                />
              )}
            </div>

            <Card title={`Leads (${(data?.leads ?? []).length})`}>
              {(data?.leads ?? []).length === 0 ? (
                <EmptyState
                  compact
                  icon={Users}
                  title="Belum ada lead"
                  message="Tambah lead untuk mengisi funnel."
                  action={
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setShowLeadForm(true)}
                    >
                      <UserPlus className="mr-1.5 size-4" />
                      Lead baru
                    </Button>
                  }
                />
              ) : (
                <>
                  <Table pageSize={10} searchable columnToggle storageKey="crm-leads" exportFileName="crm-leads" headers={["Nama", "Email", "Sumber", "Status", "Aksi"]}>
                    {(data?.leads ?? []).map((l) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2 font-medium text-[#0F4C75]">
                          {l.name}
                        </td>
                        <td className="px-3 py-2">{l.email || "-"}</td>
                        <td className="px-3 py-2">{l.source || "-"}</td>
                        <td className="px-3 py-2">
                          <Badge
                            tone={
                              l.status === "QUALIFIED" ? "success" : "default"
                            }
                          >
                            {l.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2">
                          {l.status !== "QUALIFIED" ? (
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() =>
                                mutation.mutate({
                                  action: "lead_status",
                                  id: l.id,
                                  status: "QUALIFIED",
                                })
                              }
                              disabled={mutation.isPending}
                            >
                              Qualify
                            </Button>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </Table>
                </>
              )}
            </Card>
          </>
        ) : null}
      </QueryBoundary>

    </ListPageShell>
  );
}

