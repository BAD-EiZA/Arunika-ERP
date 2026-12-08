"use client";

/**
 * React Hook Form + Zod form kit.
 *
 * - `useZodForm(schema, defaults)` → a typed RHF form with zod validation
 *   (validates on blur, re-validates on change after the first error).
 * - `FormText` / `FormNumber` / `FormSelect` bind the existing HeroUI wrappers
 *   to RHF and show the field's error inline under the input.
 * - `useUnsavedChangesWarning(isDirty)` warns before leaving with unsaved edits.
 */

import { useEffect, useId, type ReactNode } from "react";
import {
  useController,
  useForm,
  type Control,
  type DefaultValues,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Field, Input, NumberInput, Select, useConfirm } from "@/components/ui";

export function useZodForm<S extends z.ZodObject>(
  schema: S,
  defaultValues: DefaultValues<z.input<S>>,
) {
  return useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(schema),
    defaultValues,
    mode: "onTouched",
  });
}

/** Native "leave site?" prompt while the form has unsaved changes. */
export function useUnsavedChangesWarning(isDirty: boolean) {
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);
}

/**
 * Wrap a "close / cancel" action: when the form is dirty, ask before
 * discarding. Render `dialog` somewhere in the tree.
 */
export function useDiscardGuard(isDirty: boolean) {
  const { ask, dialog } = useConfirm();
  const guard = (action: () => void) => {
    if (!isDirty) return action();
    ask(
      {
        title: "Buang perubahan?",
        description: "Isian form belum disimpan dan akan hilang.",
        confirmLabel: "Buang",
        cancelLabel: "Lanjut mengisi",
        tone: "warning",
      },
      action,
    );
  };
  return { guard, dialog };
}

type BaseProps<T extends FieldValues> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- transformed output type varies per schema
  control: Control<T, any, any>;
  name: FieldPath<T>;
  label: string;
  hint?: ReactNode;
  required?: boolean;
};

export function FormText<T extends FieldValues>({
  control,
  name,
  label,
  hint,
  required,
  type,
  placeholder,
  autoComplete,
}: BaseProps<T> & {
  type?: "text" | "email" | "tel" | "date";
  placeholder?: string;
  autoComplete?: string;
}) {
  const { field, fieldState } = useController({ control, name });
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <Field
      label={label}
      hint={hint}
      required={required}
      error={fieldState.error?.message}
      errorId={errorId}
    >
      <Input
        id={id}
        name={field.name}
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        value={(field.value as string | undefined) ?? ""}
        onChange={(e) => field.onChange(e.target.value)}
        onBlur={field.onBlur}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={fieldState.invalid ? errorId : undefined}
      />
    </Field>
  );
}

export function FormNumber<T extends FieldValues>({
  control,
  name,
  label,
  hint,
  required,
  min,
  currency,
  hideSteppers,
}: BaseProps<T> & {
  min?: number;
  currency?: boolean;
  hideSteppers?: boolean;
}) {
  const { field, fieldState } = useController({ control, name });
  return (
    <Field
      label={label}
      hint={hint}
      required={required}
      error={fieldState.error?.message}
    >
      <NumberInput
        name={field.name}
        aria-label={label}
        min={min}
        currency={currency}
        hideSteppers={hideSteppers}
        value={field.value as number | undefined}
        onChange={(v) => {
          field.onChange(v);
          field.onBlur();
        }}
      />
    </Field>
  );
}

export function FormSelect<T extends FieldValues>({
  control,
  name,
  label,
  hint,
  required,
  placeholder,
  searchable,
  children,
}: BaseProps<T> & {
  placeholder?: string;
  searchable?: boolean;
  children: ReactNode;
}) {
  const { field, fieldState } = useController({ control, name });
  return (
    <Field
      label={label}
      hint={hint}
      required={required}
      error={fieldState.error?.message}
    >
      <Select
        name={field.name}
        aria-label={label}
        placeholder={placeholder}
        searchable={searchable}
        value={(field.value as string | undefined) ?? ""}
        onChange={(e) => {
          field.onChange(e.target.value);
          field.onBlur();
        }}
      >
        {children}
      </Select>
    </Field>
  );
}
