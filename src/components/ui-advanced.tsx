"use client";

/**
 * Richer HeroUI v3 building blocks used by the shared wrappers in ui.tsx:
 * searchable select, date picker, confirm dialog, search field, filter chips,
 * meter, info popover, switch, tag list, number field and fieldset.
 */
import {
  Children,
  Fragment,
  isValidElement,
  useState,
  type ChangeEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { parseDate, type CalendarDate } from "@internationalized/date";
import {
  AlertDialog,
  Button as HeroButton,
  Calendar,
  Checkbox,
  CheckboxGroup,
  ComboBox,
  DateField,
  DatePicker,
  Fieldset,
  Input as HeroInput,
  Kbd as HeroKbd,
  Label as HeroLabel,
  ListBox,
  Meter,
  NumberField,
  Popover,
  SearchField,
  Select as HeroSelect,
  Switch,
  Tag,
  TagGroup,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { Info } from "lucide-react";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ */
/* Select — accepts legacy <option> children                           */
/* ------------------------------------------------------------------ */

type OptionItem = { id: string; label: string; disabled?: boolean };

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function collectOptions(children: ReactNode, out: OptionItem[] = []): OptionItem[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{
      children?: ReactNode;
      value?: string | number;
      disabled?: boolean;
    }>;
    if (el.type === Fragment || el.type === "optgroup") {
      collectOptions(el.props.children, out);
      return;
    }
    if (el.type === "option") {
      const label = textOf(el.props.children);
      const id = el.props.value != null ? String(el.props.value) : label;
      out.push({ id, label: label || "—", disabled: el.props.disabled });
    }
  });
  return out;
}

/** Above this many options the select becomes a searchable ComboBox. */
const SEARCHABLE_THRESHOLD = 8;

export type AppSelectProps = {
  name?: string;
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
  placeholder?: string;
  searchable?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
  id?: string;
};

function fakeChange(name: string | undefined, value: string) {
  const target = { name: name ?? "", value } as HTMLSelectElement;
  return { target, currentTarget: target } as ChangeEvent<HTMLSelectElement>;
}

export function AppSelect({
  name,
  value,
  defaultValue,
  onChange,
  required,
  disabled,
  className,
  children,
  placeholder,
  searchable,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
}: AppSelectProps) {
  const items = collectOptions(children);
  const firstId = items.find((i) => !i.disabled)?.id;
  const controlled = value !== undefined;
  const toKey = (v: AppSelectProps["value"]) =>
    v === undefined ? undefined : Array.isArray(v) ? String(v[0] ?? "") : String(v);

  // Native <select> without defaultValue selects its first option — keep that.
  const initial = toKey(defaultValue) ?? firstId ?? null;
  const label = ariaLabel ?? placeholder ?? name ?? "Pilih";
  const useCombo = searchable ?? items.length > SEARCHABLE_THRESHOLD;
  const disabledKeys = items.filter((i) => i.disabled).map((i) => i.id);

  const handle = (key: string | number | null) => {
    if (key == null) {
      // ComboBox cleared → behave like the empty "<option value=''>" was chosen.
      if (useCombo) onChange?.(fakeChange(name, ""));
      return;
    }
    onChange?.(fakeChange(name, String(key)));
  };

  const renderItems = (list: OptionItem[]) =>
    list.map((item) => (
      <ListBox.Item key={item.id} id={item.id} textValue={item.label}>
        {item.label}
        <ListBox.ItemIndicator />
      </ListBox.Item>
    ));
  const listItems = renderItems(items);

  if (useCombo) {
    // In a searchable box the empty option becomes the placeholder; clearing the
    // input clears the selection (submits "").
    const emptyOption = items.find((i) => i.id === "");
    const comboItems = renderItems(items.filter((i) => i.id !== ""));
    const comboKey = (k: string | null | undefined) => (k ? k : null);
    const comboPlaceholder =
      placeholder ??
      (emptyOption && emptyOption.label !== "—" ? emptyOption.label : undefined) ??
      "Ketik untuk mencari…";
    return (
      <ComboBox
        id={id}
        name={name}
        formValue="key"
        aria-label={label}
        aria-describedby={ariaDescribedBy}
        isRequired={required}
        isDisabled={disabled}
        className={cn("w-full", className)}
        fullWidth
        menuTrigger="focus"
        disabledKeys={disabledKeys}
        {...(controlled
          ? { selectedKey: comboKey(toKey(value)) }
          : { defaultSelectedKey: comboKey(initial) })}
        onSelectionChange={handle}
      >
        <ComboBox.InputGroup>
          <HeroInput placeholder={comboPlaceholder} />
          <ComboBox.Trigger />
        </ComboBox.InputGroup>
        <ComboBox.Popover>
          <ListBox
            renderEmptyState={() => (
              <div className="px-3 py-4 text-center text-sm text-muted">
                Tidak ada hasil
              </div>
            )}
          >
            {comboItems}
          </ListBox>
        </ComboBox.Popover>
      </ComboBox>
    );
  }

  return (
    <HeroSelect
      id={id}
      name={name}
      aria-label={label}
      aria-describedby={ariaDescribedBy}
      isRequired={required}
      isDisabled={disabled}
      placeholder={placeholder ?? "Pilih…"}
      className={cn("w-full", className)}
      fullWidth
      disabledKeys={disabledKeys}
      {...(controlled ? { value: toKey(value) ?? null } : { defaultValue: initial })}
      onChange={(key) => handle(key as string | number | null)}
    >
      <HeroSelect.Trigger>
        <HeroSelect.Value />
        <HeroSelect.Indicator />
      </HeroSelect.Trigger>
      <HeroSelect.Popover>
        <ListBox>{listItems}</ListBox>
      </HeroSelect.Popover>
    </HeroSelect>
  );
}

/* ------------------------------------------------------------------ */
/* Date picker — string "YYYY-MM-DD" in and out, submits via `name`     */
/* ------------------------------------------------------------------ */

function toDate(v: unknown): CalendarDate | null {
  if (typeof v !== "string" || !v) return null;
  try {
    return parseDate(v.slice(0, 10));
  } catch {
    return null;
  }
}

export function DateInput({
  name,
  value,
  defaultValue,
  onChange,
  required,
  disabled,
  className,
  min,
  max,
  "aria-label": ariaLabel,
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  min?: string;
  max?: string;
  "aria-label"?: string;
}) {
  const controlled = value !== undefined;
  return (
    <DatePicker
      name={name}
      aria-label={ariaLabel ?? name ?? "Tanggal"}
      isRequired={required}
      isDisabled={disabled}
      className={cn("w-full", className)}
      minValue={toDate(min) ?? undefined}
      maxValue={toDate(max) ?? undefined}
      {...(controlled
        ? { value: toDate(value) }
        : { defaultValue: toDate(defaultValue) })}
      onChange={(d) => {
        const v = d ? d.toString() : "";
        const target = { name: name ?? "", value: v } as HTMLInputElement;
        onChange?.({ target, currentTarget: target } as ChangeEvent<HTMLInputElement>);
      }}
    >
      <DateField.Group fullWidth>
        <DateField.Input>
          {(segment) => <DateField.Segment segment={segment} />}
        </DateField.Input>
        <DateField.Suffix>
          <DatePicker.Trigger>
            <DatePicker.TriggerIndicator />
          </DatePicker.Trigger>
        </DateField.Suffix>
      </DateField.Group>
      <DatePicker.Popover>
        <Calendar aria-label="Pilih tanggal">
          <Calendar.Header>
            <Calendar.YearPickerTrigger>
              <Calendar.YearPickerTriggerHeading />
              <Calendar.YearPickerTriggerIndicator />
            </Calendar.YearPickerTrigger>
            <Calendar.NavButton slot="previous" />
            <Calendar.NavButton slot="next" />
          </Calendar.Header>
          <Calendar.Grid>
            <Calendar.GridHeader>
              {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
            </Calendar.GridHeader>
            <Calendar.GridBody>
              {(date) => <Calendar.Cell date={date} />}
            </Calendar.GridBody>
          </Calendar.Grid>
          <Calendar.YearPickerGrid>
            <Calendar.YearPickerGridBody>
              {({ year }) => <Calendar.YearPickerCell year={year} />}
            </Calendar.YearPickerGridBody>
          </Calendar.YearPickerGrid>
        </Calendar>
      </DatePicker.Popover>
    </DatePicker>
  );
}

/* ------------------------------------------------------------------ */
/* Confirm dialog                                                      */
/* ------------------------------------------------------------------ */

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "warning" | "accent";
};

export function ConfirmDialog({
  isOpen,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmLabel = "Ya, lanjutkan",
  cancelLabel = "Batal",
  tone = "danger",
}: ConfirmOptions & {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Backdrop>
        <AlertDialog.Container size="sm">
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Icon status={tone} />
              <AlertDialog.Heading>{title}</AlertDialog.Heading>
            </AlertDialog.Header>
            {description ? (
              <AlertDialog.Body>
                <div className="text-sm leading-relaxed text-muted">{description}</div>
              </AlertDialog.Body>
            ) : null}
            <AlertDialog.Footer>
              <HeroButton slot="close" variant="tertiary">
                {cancelLabel}
              </HeroButton>
              <HeroButton
                variant={tone === "danger" ? "danger" : "primary"}
                onPress={() => {
                  onOpenChange(false);
                  onConfirm();
                }}
              >
                {confirmLabel}
              </HeroButton>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}

/* ------------------------------------------------------------------ */
/* Search field                                                        */
/* ------------------------------------------------------------------ */

export function SearchInput({
  value,
  onChange,
  placeholder = "Cari…",
  className,
  "aria-label": ariaLabel,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  autoFocus?: boolean;
}) {
  return (
    <SearchField
      value={value}
      onChange={onChange}
      aria-label={ariaLabel ?? placeholder}
      className={cn("w-full", className)}
      fullWidth
      autoFocus={autoFocus}
    >
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder={placeholder} />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );
}

/* ------------------------------------------------------------------ */
/* Filter chips — single-select ToggleButtonGroup with counts          */
/* ------------------------------------------------------------------ */

export function FilterChips<T extends string>({
  value,
  onChange,
  options,
  "aria-label": ariaLabel = "Filter",
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ id: T; label: string; count?: number }>;
  "aria-label"?: string;
}) {
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-0.5">
      <ToggleButtonGroup
        aria-label={ariaLabel}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={new Set([value])}
        onSelectionChange={(keys) => {
          const next = Array.from(keys)[0];
          if (next != null) onChange(String(next) as T);
        }}
        size="sm"
      >
        {options.map((o) => (
          <ToggleButton key={o.id} id={o.id} className="gap-1.5 whitespace-nowrap">
            {o.label}
            {typeof o.count === "number" ? (
              <span className="rounded-full bg-foreground/[0.07] px-1.5 text-[11px] font-semibold tabular-nums">
                {o.count}
              </span>
            ) : null}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Meter                                                               */
/* ------------------------------------------------------------------ */

export function ProgressMeter({
  label,
  value,
  max = 100,
  color,
  size = "sm",
  valueLabel,
  className,
  inverse,
  "aria-label": ariaLabel,
}: {
  "aria-label"?: string;
  label?: string;
  value: number;
  max?: number;
  color?: "accent" | "success" | "warning" | "danger" | "default";
  size?: "sm" | "md" | "lg";
  valueLabel?: string;
  className?: string;
  /** For usage meters (budget, capacity): high = bad. */
  inverse?: boolean;
}) {
  const safeMax = max > 0 ? max : 1;
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));
  const auto = inverse
    ? pct >= 100
      ? "danger"
      : pct >= 80
        ? "warning"
        : "success"
    : pct >= 100
      ? "success"
      : pct >= 50
        ? "accent"
        : "warning";
  return (
    <Meter
      aria-label={ariaLabel ?? label ?? "Progres"}
      value={Math.min(value, safeMax)}
      maxValue={safeMax}
      valueLabel={valueLabel ?? `${Math.round(pct)}%`}
      color={color ?? auto}
      size={size}
      className={cn("w-full", className)}
    >
      {label ? <HeroLabel className="text-xs text-muted">{label}</HeroLabel> : null}
      <Meter.Output className="text-xs font-medium tabular-nums" />
      <Meter.Track>
        <Meter.Fill />
      </Meter.Track>
    </Meter>
  );
}

/* ------------------------------------------------------------------ */
/* Info popover                                                        */
/* ------------------------------------------------------------------ */

export function InfoHint({
  children,
  title,
  className,
}: {
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <Popover>
      <Popover.Trigger
        aria-label={title ?? "Info"}
        className={cn(
          "inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-muted transition hover:text-[#0F4C75]",
          className,
        )}
      >
        <Info className="size-3.5" />
      </Popover.Trigger>
      <Popover.Content className="max-w-xs">
        <Popover.Dialog>
          {title ? <Popover.Heading className="text-sm font-semibold">{title}</Popover.Heading> : null}
          <div className="text-[13px] leading-relaxed text-muted">{children}</div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/* ------------------------------------------------------------------ */
/* Switch                                                              */
/* ------------------------------------------------------------------ */

export function AppSwitch({
  children,
  name,
  value,
  defaultSelected,
  isSelected,
  onChange,
  isDisabled,
  size = "md",
  "aria-label": ariaLabel,
}: {
  children?: ReactNode;
  name?: string;
  value?: string;
  defaultSelected?: boolean;
  isSelected?: boolean;
  onChange?: (selected: boolean) => void;
  isDisabled?: boolean;
  size?: "sm" | "md" | "lg";
  "aria-label"?: string;
}) {
  return (
    <Switch
      name={name}
      value={value}
      defaultSelected={defaultSelected}
      isSelected={isSelected}
      onChange={onChange}
      isDisabled={isDisabled}
      size={size}
      aria-label={ariaLabel}
    >
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        {children ? <HeroLabel className="text-sm">{children}</HeroLabel> : null}
      </Switch.Content>
    </Switch>
  );
}

/* ------------------------------------------------------------------ */
/* Tags                                                                */
/* ------------------------------------------------------------------ */

export function TagList({
  items,
  onRemove,
  "aria-label": ariaLabel = "Tag",
  size = "sm",
  className,
}: {
  items: Array<{ id: string; label: ReactNode }>;
  onRemove?: (id: string) => void;
  "aria-label"?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <TagGroup
      aria-label={ariaLabel}
      size={size}
      className={className}
      onRemove={
        onRemove
          ? (keys) => {
              keys.forEach((k) => onRemove(String(k)));
            }
          : undefined
      }
    >
      <TagGroup.List>
        {items.map((t) => (
          <Tag key={t.id} id={t.id} textValue={typeof t.label === "string" ? t.label : t.id}>
            {t.label}
          </Tag>
        ))}
      </TagGroup.List>
    </TagGroup>
  );
}

/* ------------------------------------------------------------------ */
/* Number field (qty / price steppers)                                 */
/* ------------------------------------------------------------------ */

export function NumberInput({
  value,
  defaultValue,
  onChange,
  name,
  min,
  max,
  step,
  className,
  "aria-label": ariaLabel,
  currency,
  hideSteppers,
}: {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  name?: string;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  "aria-label"?: string;
  currency?: boolean;
  hideSteppers?: boolean;
}) {
  return (
    <NumberField
      name={name}
      aria-label={ariaLabel ?? name ?? "Angka"}
      value={value === undefined || Number.isNaN(value) ? undefined : value}
      defaultValue={defaultValue}
      onChange={(v) => onChange?.(Number.isNaN(v) ? 0 : v)}
      minValue={min}
      maxValue={max}
      step={step}
      formatOptions={
        currency
          ? { style: "decimal", maximumFractionDigits: 2 }
          : { maximumFractionDigits: 4 }
      }
      className={cn("w-full", className)}
      fullWidth
    >
      <NumberField.Group className={hideSteppers ? "grid-cols-1" : undefined}>
        {hideSteppers ? null : <NumberField.DecrementButton />}
        <NumberField.Input className="w-full min-w-0 flex-1 text-right tabular-nums" />
        {hideSteppers ? null : <NumberField.IncrementButton />}
      </NumberField.Group>
    </NumberField>
  );
}

/* ------------------------------------------------------------------ */
/* Fieldset section                                                    */
/* ------------------------------------------------------------------ */

export function FormSection({
  legend,
  description,
  children,
  className,
}: {
  legend: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Fieldset className={cn("w-full space-y-3", className)}>
      <div>
        <Fieldset.Legend className="text-[13px] font-semibold text-foreground">
          {legend}
        </Fieldset.Legend>
        {description ? <p className="text-xs text-muted">{description}</p> : null}
      </div>
      <Fieldset.Group className="grid gap-3 sm:grid-cols-2">{children}</Fieldset.Group>
    </Fieldset>
  );
}

/* ------------------------------------------------------------------ */
/* Checkbox list (multi-select that submits name=value for each)       */
/* ------------------------------------------------------------------ */

export function CheckboxList({
  name,
  items,
  required,
  defaultValue,
  "aria-label": ariaLabel = "Pilihan",
  className,
}: {
  name: string;
  items: Array<{ id: string; label: ReactNode; description?: ReactNode }>;
  required?: boolean;
  defaultValue?: string[];
  "aria-label"?: string;
  className?: string;
}) {
  return (
    <CheckboxGroup
      name={name}
      isRequired={required}
      defaultValue={defaultValue}
      aria-label={ariaLabel}
      className={cn(
        "max-h-56 space-y-1 overflow-y-auto rounded-[var(--field-radius)] border border-field-border bg-field-background p-2",
        className,
      )}
    >
      {items.map((item) => (
        <Checkbox
          key={item.id}
          value={item.id}
          className="w-full rounded-lg px-2 py-1.5 hover:bg-surface-secondary"
        >
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <span className="text-sm">
              {item.label}
              {item.description ? (
                <span className="block text-xs text-muted">{item.description}</span>
              ) : null}
            </span>
          </Checkbox.Content>
        </Checkbox>
      ))}
    </CheckboxGroup>
  );
}

/* ------------------------------------------------------------------ */
/* Keyboard shortcut                                                   */
/* ------------------------------------------------------------------ */

export function Shortcut({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      {keys.map((k) => (
        <HeroKbd key={k} className="text-[10px]">
          {k}
        </HeroKbd>
      ))}
    </span>
  );
}

/** Hook: imperative confirm for existing onClick handlers. */
export function useConfirm() {
  const [state, setState] = useState<
    (ConfirmOptions & { resolve: () => void }) | null
  >(null);
  const ask = (opts: ConfirmOptions, onConfirm: () => void) =>
    setState({ ...opts, resolve: onConfirm });
  const dialog = state ? (
    <ConfirmDialog
      {...state}
      isOpen
      onOpenChange={(open) => {
        if (!open) setState(null);
      }}
      onConfirm={state.resolve}
    />
  ) : null;
  return { ask, dialog };
}
