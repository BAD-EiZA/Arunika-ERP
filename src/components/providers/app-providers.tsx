"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "react-aria-components";
import { QueryProvider } from "@/components/providers/query-provider";
import { ToastProvider } from "@/components/heroui-kit";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <I18nProvider locale="id-ID">
      <QueryProvider>
        <ToastProvider placement="bottom end">{children}</ToastProvider>
      </QueryProvider>
    </I18nProvider>
  );
}
