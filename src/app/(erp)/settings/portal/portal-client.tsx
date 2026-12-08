"use client";

import { useMemo, useState } from "react";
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
  StatCard,
  Table,
} from "@/components/ui";
import { MutationError, QueryBoundary } from "@/components/query-state";
import { apiGet, apiPost, formToObject } from "@/lib/api-client";
import { formatDateTimeId } from "@/lib/dates";
import { KeyRound, Plus, Users } from "lucide-react";

type PortalData = {
  tokens: Array<{
    id: string;
    portalType: string;
    partnerId: string;
    partnerEmail: string;
    expiresAt: string;
    isActive: boolean;
  }>;
};

export function PortalSettingsClient() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["portal-tokens"],
    queryFn: () => apiGet<PortalData>("/api/erp/portal"),
  });
  const [issuedLink, setIssuedLink] = useState("");
  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (body: Record<string, unknown>) =>
      apiPost<{ token: { portalUrl: string } }>("/api/erp/portal", body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-tokens"] });
    },
  });
  const [showCreate, setShowCreate] = useState(false);
  const tokens = query.data?.tokens ?? [];
  
  const stats = useMemo(() => {
    const active = tokens.filter((t) => t.isActive).length;
    const customers = tokens.filter((t) => t.portalType === "CUSTOMER").length;
    return {
      total: tokens.length,
      active,
      customers,
      suppliers: tokens.length - customers,
    };
  }, [tokens]);

  return (
    <ListPageShell>
      <PageHeader
        title="Portal token"
        description="Akses customer / supplier portal"
        actions={
          <Button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            variant={showCreate ? "secondary" : "primary"}
          >
            <Plus className="mr-1.5 size-4" />
            {showCreate ? "Tutup form" : "Buat token"}
          </Button>
        }
      />

      {showCreate ? (
        <Card title="Buat token">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const { daysValid, ...fields } = formToObject(form);
              setIssuedLink("");
              mutation.mutate({ ...fields, daysValid: daysValid ? Number(daysValid) : undefined }, {
                onSuccess: ({ token }) => {
                  setIssuedLink(new URL(token.portalUrl, window.location.origin).href);
                  form.reset();
                  setShowCreate(false);
                  mutation.reset();
                },
              });
            }}
          >
            <FormGrid>
              <Field label="Tipe">
                <Select name="portalType" defaultValue="CUSTOMER">
                  <option value="CUSTOMER">Customer</option>
                  <option value="SUPPLIER">Supplier</option>
                </Select>
              </Field>
              <Field label="Partner ID">
                <Input
                  name="partnerId"
                  required
                  placeholder="customerId/supplierId"
                />
              </Field>
              <Field label="Email">
                <Input name="partnerEmail" type="email" required />
              </Field>
              <Field label="Berlaku (hari)">
                <Input name="daysValid" type="number" min={1} max={90} defaultValue="30" />
              </Field>
            </FormGrid>
            <MutationError error={mutation.error} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={mutation.isPending}>
                Generate token
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowCreate(false)}
              >
                Batal
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {issuedLink ? (
        <Card title="Tautan portal baru">
          <p className="mb-2 text-sm">Salin sekarang. Tautan ini tidak bisa ditampilkan lagi.</p>
          <Field label="Tautan akses mitra"><Input readOnly value={issuedLink} /></Field>
          <Button type="button" variant="secondary" onClick={() => setIssuedLink("")}>Sembunyikan</Button>
        </Card>
      ) : null}

      <QueryBoundary
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Memuat token portal..."
      >
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Token" value={stats.total} icon={KeyRound} />
            <StatCard label="Aktif" value={stats.active} />
            <StatCard
              label="Customer"
              value={stats.customers}
              icon={Users}
            />
            <StatCard label="Supplier" value={stats.suppliers} />
          </div>

          <Card title={`Token aktif (${tokens.length})`}>
            {tokens.length === 0 ? (
              <EmptyState
                compact
                icon={KeyRound}
                title="Belum ada token"
                message="Generate token untuk mitra customer atau supplier."
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setShowCreate(true)}
                  >
                    <Plus className="mr-1.5 size-4" />
                    Buat token
                  </Button>
                }
              />
            ) : (
              <>
                <Table pageSize={20} searchable columnToggle storageKey="portal-tokens" exportFileName="portal-tokens"
                  headers={["Tipe", "Email", "Exp", "Status"]}
                >
                  {tokens.map((t) => (
                    <tr key={t.id}>
                      <td className="px-3 py-2">
                        <Badge>{t.portalType}</Badge>
                      </td>
                      <td className="px-3 py-2 font-medium text-[#0F4C75]">
                        {t.partnerEmail}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted">
                        {formatDateTimeId(t.expiresAt)}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={t.isActive ? "success" : "danger"}>
                          {t.isActive ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </Table>
              </>
            )}
          </Card>
        </>
      </QueryBoundary>
    </ListPageShell>
  );
}
