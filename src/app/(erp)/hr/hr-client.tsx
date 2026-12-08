"use client";

import { useMemo, useState } from "react";
import {
  AppSwitch,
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
import {
  AppFieldset,
  AppInputGroup,
  toast,
} from "@/components/heroui-kit";
import { useHrMutation, useHrQuery } from "@/hooks/use-erp-queries";
import { formToObject } from "@/lib/api-client";
import { formatDateId } from "@/lib/dates";
import { formatIdr } from "@/lib/money";
import {
  CalendarDays,
  ClipboardList,
  Plus,
  UserPlus,
  Users,
} from "lucide-react";

type HrData = {
  employees: Array<{
    id: string;
    code: string;
    name: string;
    email: string | null;
    position: string | null;
    baseSalary: string;
    isActive: boolean;
  }>;
  attendance: Array<{
    id: string;
    employeeName: string;
    workDate: string;
    status: string;
  }>;
  leaves: Array<{
    id: string;
    employeeName: string;
    leaveType: string;
    days: string;
    status: string;
    startDate: string;
    endDate: string;
  }>;
};

type FormMode = "none" | "employee" | "attendance" | "leave";

export function HrClient() {
  const query = useHrQuery();
  const mutation = useHrMutation();
  const data = query.data as HrData | undefined;
  const [formMode, setFormMode] = useState<FormMode>("none");
      
  const stats = useMemo(() => {
    const employees = data?.employees ?? [];
    const active = employees.filter((e) => e.isActive).length;
    return {
      employees: employees.length,
      active,
      leaves: data?.leaves.length ?? 0,
      attendance: data?.attendance.length ?? 0,
    };
  }, [data]);

  function toggle(mode: FormMode) {
    setFormMode((m) => (m === mode ? "none" : mode));
  }

  return (
    <ListPageShell>
      <PageHeader
        title="Human Resources"
        description="Karyawan · absensi · cuti"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={formMode === "leave" ? "primary" : "secondary"}
              onClick={() => toggle("leave")}
            >
              <CalendarDays className="mr-1.5 size-4" />
              Cuti
            </Button>
            <Button
              type="button"
              variant={formMode === "attendance" ? "primary" : "secondary"}
              onClick={() => toggle("attendance")}
            >
              <ClipboardList className="mr-1.5 size-4" />
              Absensi
            </Button>
            <Button
              type="button"
              variant={formMode === "employee" ? "secondary" : "primary"}
              onClick={() => toggle("employee")}
            >
              <UserPlus className="mr-1.5 size-4" />
              {formMode === "employee" ? "Tutup" : "Karyawan"}
            </Button>
          </div>
        }
      />
      <QueryBoundary
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Memuat HR..."
      >
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Karyawan"
                value={stats.employees}
                icon={Users}
              />
              <StatCard label="Aktif" value={stats.active} />
              <StatCard
                label="Cuti"
                value={stats.leaves}
                icon={CalendarDays}
              />
              <StatCard
                label="Absensi"
                value={stats.attendance}
                icon={ClipboardList}
              />
            </div>

            <MutationError error={mutation.error} />

            {formMode === "employee" ? (
              <Card title="Tambah karyawan">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    mutation.mutate(
                      {
                        action: "employee",
                        ...formToObject(form),
                      },
                      {
                        onSuccess: () => {
                          form.reset();
                          setFormMode("none");
                          toast.success("Karyawan disimpan");
                        },
                      },
                    );
                  }}
                >
                  <AppFieldset legend="Identitas">
                    <FormGrid>
                      <Field label="Kode">
                        <Input name="code" required />
                      </Field>
                      <Field label="Nama">
                        <Input name="name" required />
                      </Field>
                      <Field label="Email">
                        <Input name="email" type="email" />
                      </Field>
                      <Field label="Posisi">
                        <Input name="position" />
                      </Field>
                    </FormGrid>
                  </AppFieldset>
                  <AppInputGroup
                    label="Gaji pokok"
                    name="baseSalary"
                    prefix="Rp"
                    type="number"
                    defaultValue="0"
                  />
                  <AppSwitch name="isActive" defaultSelected>
                    Karyawan aktif
                  </AppSwitch>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={mutation.isPending}>
                      Simpan
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setFormMode("none")}
                    >
                      Batal
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}

            {formMode === "attendance" ? (
              <Card title="Absensi">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    mutation.mutate(
                      {
                        action: "attendance",
                        ...formToObject(form),
                      },
                      {
                        onSuccess: () => {
                          form.reset();
                          setFormMode("none");
                          toast.success("Absensi dicatat");
                        },
                      },
                    );
                  }}
                >
                  <FormGrid>
                    <Field label="Karyawan">
                      <Select name="employeeId" required>
                        <option value="">Pilih</option>
                        {data.employees.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.code} — {e.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Tanggal">
                      <Input name="workDate" type="date" required />
                    </Field>
                    <Field label="Status">
                      <Select name="status" defaultValue="PRESENT">
                        <option value="PRESENT">Present</option>
                        <option value="ABSENT">Absent</option>
                        <option value="LEAVE">Leave</option>
                      </Select>
                    </Field>
                  </FormGrid>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      variant="secondary"
                      disabled={mutation.isPending}
                    >
                      Catat absensi
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setFormMode("none")}
                    >
                      Batal
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}

            {formMode === "leave" ? (
              <Card title="Ajukan cuti">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    mutation.mutate(
                      {
                        action: "leave",
                        ...formToObject(form),
                      },
                      {
                        onSuccess: () => {
                          form.reset();
                          setFormMode("none");
                        },
                      },
                    );
                  }}
                >
                  <FormGrid>
                    <Field label="Karyawan">
                      <Select name="employeeId" required>
                        {data.employees.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Tipe">
                      <Select name="leaveType" defaultValue="ANNUAL">
                        <option value="ANNUAL">Annual</option>
                        <option value="SICK">Sick</option>
                        <option value="UNPAID">Unpaid</option>
                      </Select>
                    </Field>
                    <Field label="Mulai">
                      <Input name="startDate" type="date" required />
                    </Field>
                    <Field label="Selesai">
                      <Input name="endDate" type="date" required />
                    </Field>
                    <Field label="Hari">
                      <Input
                        name="days"
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        defaultValue="1"
                      />
                    </Field>
                  </FormGrid>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={mutation.isPending}>
                      Ajukan cuti
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setFormMode("none")}
                    >
                      Batal
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}

            <Card title={`Karyawan (${(data?.employees ?? []).length})`}>
              {(data?.employees ?? []).length === 0 ? (
                <EmptyState
                  compact
                  icon={Users}
                  title="Belum ada karyawan"
                  message="Tambah karyawan untuk absensi dan cuti."
                  action={
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setFormMode("employee")}
                    >
                      <Plus className="mr-1.5 size-4" />
                      Karyawan
                    </Button>
                  }
                />
              ) : (
                <>
                  <Table pageSize={20} searchable columnToggle storageKey="hr-employees" exportFileName="hr-employees"
                    headers={["Kode", "Nama", "Posisi", "Gaji", "Status"]}
                  >
                    {(data?.employees ?? []).map((e) => (
                      <tr key={e.id}>
                        <td className="px-3 py-2 font-medium text-[#0F4C75]">
                          {e.code}
                        </td>
                        <td className="px-3 py-2">{e.name}</td>
                        <td className="px-3 py-2">{e.position || "—"}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatIdr(e.baseSalary)}
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={e.isActive ? "success" : "danger"}>
                            {e.isActive ? "Aktif" : "Nonaktif"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </Table>
                </>
              )}
            </Card>

            <div className="grid gap-4 xl:grid-cols-2">
              <Card title={`Cuti (${(data?.leaves ?? []).length})`}>
                {(data?.leaves ?? []).length === 0 ? (
                  <EmptyState
                    compact
                    icon={CalendarDays}
                    title="Belum ada cuti"
                    message="Ajukan cuti untuk karyawan."
                    action={
                      data.employees.length > 0 ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setFormMode("leave")}
                        >
                          Cuti
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <>
                    <Table pageSize={20} searchable columnToggle storageKey="hr-leaves" exportFileName="hr-leaves"
                      headers={[
                        "Karyawan",
                        "Tipe",
                        "Hari",
                        "Status",
                        "Aksi",
                      ]}
                    >
                      {(data?.leaves ?? []).map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2">{l.employeeName}</td>
                          <td className="px-3 py-2">{l.leaveType}</td>
                          <td className="px-3 py-2 tabular-nums">{l.days}</td>
                          <td className="px-3 py-2">
                            <Badge
                              tone={
                                l.status === "APPROVED"
                                  ? "success"
                                  : l.status === "PENDING_APPROVAL"
                                    ? "warning"
                                    : "default"
                              }
                            >
                              {l.status}
                            </Badge>
                          </td>
                          <td className="px-3 py-2">
                            {l.status === "PENDING_APPROVAL" ? (
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() =>
                                  mutation.mutate({
                                    action: "approve_leave",
                                    id: l.id,
                                  })
                                }
                              >
                                Approve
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

              <Card title={`Absensi terbaru (${(data?.attendance ?? []).length})`}>
                {(data?.attendance ?? []).length === 0 ? (
                  <EmptyState
                    compact
                    icon={ClipboardList}
                    title="Belum ada absensi"
                    message="Catat kehadiran harian."
                    action={
                      data.employees.length > 0 ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setFormMode("attendance")}
                        >
                          Absensi
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <>
                    <Table pageSize={20} searchable columnToggle storageKey="hr-attendance" exportFileName="hr-attendance" headers={["Tanggal", "Karyawan", "Status"]}>
                      {(data?.attendance ?? []).map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2">
                            {formatDateId(a.workDate)}
                          </td>
                          <td className="px-3 py-2">{a.employeeName}</td>
                          <td className="px-3 py-2">
                            <Badge>{a.status}</Badge>
                          </td>
                        </tr>
                      ))}
                    </Table>
                  </>
                )}
              </Card>
            </div>
          </>
        ) : null}
      </QueryBoundary>
    </ListPageShell>
  );
}
