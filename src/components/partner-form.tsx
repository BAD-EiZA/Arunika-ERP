"use client";

import { Button, FormGrid } from "@/components/ui";
import { MutationError } from "@/components/query-state";
import { toast } from "@/components/heroui-kit";
import {
  FormText,
  useDiscardGuard,
  useUnsavedChangesWarning,
  useZodForm,
} from "@/components/form-kit";
import {
  emptyPartner,
  partnerSchema,
  toStringRecord,
} from "@/lib/schemas/master-data";

type CreateMutation = {
  mutate: (
    body: Record<string, string>,
    opts?: { onSuccess?: () => void },
  ) => void;
  isPending: boolean;
  error: unknown;
};

/** Create form shared by customers and suppliers (same fields). */
export function PartnerCreateForm({
  mutation,
  entityLabel,
  onDone,
  onCancel,
}: {
  mutation: CreateMutation;
  /** e.g. "Pelanggan" / "Pemasok" — used in the success toast. */
  entityLabel: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const form = useZodForm(partnerSchema, emptyPartner);
  const { control, handleSubmit, reset, formState } = form;
  useUnsavedChangesWarning(formState.isDirty);
  const { guard, dialog } = useDiscardGuard(formState.isDirty);

  const onSubmit = handleSubmit((values) => {
    mutation.mutate(toStringRecord(values), {
      onSuccess: () => {
        toast.success(`${entityLabel} ${values.name} disimpan`);
        reset(emptyPartner);
        onDone();
      },
    });
  });

  return (
    <form className="space-y-3" noValidate onSubmit={onSubmit}>
      <FormGrid>
        <FormText
          control={control}
          name="code"
          label="Kode"
          required
          placeholder="mis. CUST-001"
          hint="Kode unik, dipakai di dokumen dan pencarian cepat."
        />
        <FormText control={control} name="name" label="Nama" required />
        <FormText
          control={control}
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="nama@perusahaan.com"
        />
        <FormText
          control={control}
          name="phone"
          label="Telepon"
          type="tel"
          autoComplete="tel"
          placeholder="0812-xxxx-xxxx"
        />
      </FormGrid>
      <MutationError error={mutation.error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Menyimpan..." : "Simpan"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => guard(onCancel)}>
          Batal
        </Button>
        {formState.isDirty ? (
          <span className="text-xs text-muted">Ada perubahan belum disimpan</span>
        ) : null}
      </div>
      {dialog}
    </form>
  );
}
