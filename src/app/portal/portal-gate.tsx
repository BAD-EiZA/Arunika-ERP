"use client";

import { useSyncExternalStore } from "react";

import { PortalView } from "./portal-view";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readToken() {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : "";
}

export function PortalGate() {
  const token = useSyncExternalStore(subscribe, readToken, () => null);
  return token === null ? null : <PortalView key={token} token={token} />;
}
