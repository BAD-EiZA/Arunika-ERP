"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Popover, Skeleton } from "@heroui/react";
import { Bell, BellOff, CheckCheck } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api-client";
import { cn } from "@/lib/cn";

type NotifData = {
  notifications: Array<{
    id: string;
    type: string;
    title: string;
    message: string;
    readAt: string | null;
    createdAt: string;
  }>;
};

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "baru saja";
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.round(h / 24);
  return `${d} hari lalu`;
}

/** Header bell: unread count badge + popover with the latest notifications. */
export function NotificationBell({ active }: { active?: boolean }) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["notifications"],
    queryFn: () => apiGet<NotifData>("/api/erp/notifications"),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const markRead = useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map((id) => apiPost("/api/erp/notifications", { action: "read", id }))),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const items = query.data?.notifications ?? [];
  const unread = items.filter((n) => !n.readAt);
  const latest = items.slice(0, 6);

  return (
    <Popover>
      <Popover.Trigger
        aria-label={
          unread.length ? `Notifikasi, ${unread.length} belum dibaca` : "Notifikasi"
        }
        className={cn(
          "flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted outline-none transition hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus",
          active && "bg-[#0F4C75]/[0.08] text-[#0F4C75]",
        )}
      >
        <Badge.Anchor>
          <Bell className="size-[18px]" />
          {unread.length > 0 ? (
            <Badge color="danger" size="sm">
              <Badge.Label>{unread.length > 9 ? "9+" : unread.length}</Badge.Label>
            </Badge>
          ) : null}
        </Badge.Anchor>
      </Popover.Trigger>
      <Popover.Content placement="bottom end" className="w-[22rem] max-w-[calc(100vw-2rem)] p-0">
        <Popover.Dialog className="p-0">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <Popover.Heading className="text-sm font-semibold">
              Notifikasi
              {unread.length ? (
                <span className="ml-2 rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-semibold text-danger">
                  {unread.length} baru
                </span>
              ) : null}
            </Popover.Heading>
            {unread.length ? (
              <button
                type="button"
                disabled={markRead.isPending}
                onClick={() => markRead.mutate(unread.map((n) => n.id))}
                className="flex items-center gap-1 text-xs font-medium text-[#1f6fa6] hover:underline disabled:opacity-50"
              >
                <CheckCheck className="size-3.5" />
                Tandai semua dibaca
              </button>
            ) : null}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {query.isLoading ? (
              <div className="space-y-3 p-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="space-y-1.5">
                    <Skeleton className="h-3 w-2/3 rounded" />
                    <Skeleton className="h-3 w-full rounded" />
                  </div>
                ))}
              </div>
            ) : latest.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted">
                <BellOff className="size-6 opacity-60" />
                Belum ada notifikasi
              </div>
            ) : (
              <ul className="divide-y divide-separator">
                {latest.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.readAt) markRead.mutate([n.id]);
                      }}
                      className={cn(
                        "flex w-full gap-3 px-4 py-3 text-left transition hover:bg-surface-secondary",
                        !n.readAt && "bg-[#3282B8]/[0.04]",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-1.5 size-2 shrink-0 rounded-full",
                          n.readAt ? "bg-transparent" : "bg-[#3282B8]",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">
                          {n.title}
                        </span>
                        <span className="line-clamp-2 text-xs text-muted">{n.message}</span>
                        <span className="mt-0.5 block text-[11px] text-muted/80">
                          {timeAgo(n.createdAt)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link
            href="/notifications"
            className="block border-t border-border px-4 py-2.5 text-center text-xs font-medium text-[#1f6fa6] hover:bg-surface-secondary"
          >
            Lihat semua notifikasi
          </Link>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
