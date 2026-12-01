"use client";

import { useEffect, useState } from "react";
import type { GatewayModel } from "@/lib/models/catalog";
import { rememberCaps } from "@/lib/model-capabilities";

export interface CatalogPayload {
  source: "live" | "stale" | "snapshot";
  default: string;
  fallbacks: string[];
  models: GatewayModel[];
}

export type CatalogState = { status: "loading" } | { status: "error" } | { status: "ready"; data: CatalogPayload };

let pending: Promise<CatalogPayload> | null = null;

function load(): Promise<CatalogPayload> {
  pending ??= fetch("/api/models", { credentials: "same-origin" })
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<CatalogPayload>;
    })
    .then((data) => {
      // The composer's attachment notice reads capabilities from here.
      for (const m of data.models) rememberCaps(m.id, { images: m.vision, pdfs: m.files });
      return data;
    })
    .catch((e) => {
      pending = null; // retry on the next mount
      throw e;
    });
  return pending;
}

/** The live Gateway model list for the switcher (one request per page load). */
export function useModelCatalog(enabled = true): CatalogState {
  const [state, setState] = useState<CatalogState>({ status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    load().then(
      (data) => alive && setState({ status: "ready", data }),
      () => alive && setState({ status: "error" }),
    );
    return () => {
      alive = false;
    };
  }, [enabled]);
  return state;
}
