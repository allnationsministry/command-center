import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api.ts";
import type { AppState, RecordItem } from "../shared/schema.ts";
import { todayIn } from "../shared/dates.ts";

interface Toast {
  id: number;
  text: string;
  undo?: () => Promise<void>;
  error?: boolean;
}

export interface SheetState {
  collection: string;
  record?: RecordItem;
  initial?: Partial<RecordItem>;
}

interface StoreValue {
  sheet: SheetState | null;
  openRecord: (r: RecordItem) => void;
  newRecord: (collection: string, initial?: Partial<RecordItem>) => void;
  closeSheet: () => void;
  state: AppState | null;
  today: string;
  records: Record<string, RecordItem[]>;
  refresh: () => Promise<void>;
  create: (collection: string, fields: Record<string, unknown>) => Promise<RecordItem>;
  update: (collection: string, id: string, fields: Record<string, unknown>) => Promise<RecordItem>;
  remove: (collection: string, id: string) => Promise<void>;
  complete: (collection: string, id: string, extra?: Record<string, unknown>) => Promise<RecordItem>;
  uncomplete: (collection: string, id: string) => Promise<RecordItem>;
  undoBatch: (batchId: string) => Promise<void>;
  toast: Toast | null;
  notify: (text: string, opts?: { undo?: () => Promise<void>; error?: boolean }) => void;
  dismissToast: () => void;
  updatedFor: (collections: string[]) => string | null;
}

const Ctx = createContext<StoreValue | null>(null);
const EMPTY: Record<string, RecordItem[]> = {};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const s = await api<AppState>("/api/state");
    setState(s);
  }, []);

  useEffect(() => {
    refresh().catch(() => {});
    // Pick up changes made by the outside AI assistant or another device.
    const onFocus = () => document.visibilityState === "visible" && refresh().catch(() => {});
    document.addEventListener("visibilitychange", onFocus);
    const t = window.setInterval(onFocus, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      window.clearInterval(t);
    };
  }, [refresh]);

  const notify = useCallback((text: string, opts: { undo?: () => Promise<void>; error?: boolean } = {}) => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, ...opts });
    toastTimer.current = window.setTimeout(() => setToast(null), opts.undo ? 7000 : 4500);
  }, []);

  const guard = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      try {
        const out = await fn();
        await refresh();
        return out;
      } catch (e) {
        notify((e as Error).message, { error: true });
        throw e;
      }
    },
    [refresh, notify],
  );

  const value = useMemo<StoreValue>(() => {
    const records = state?.records ?? EMPTY;
    return {
      sheet,
      openRecord: (r) => setSheet({ collection: r.collection, record: r }),
      newRecord: (collection, initial) => setSheet({ collection, initial }),
      closeSheet: () => setSheet(null),
      state,
      today: state?.today ?? todayIn(),
      records,
      refresh,
      create: (c, f) => guard(() => api<RecordItem>(`/api/${c}`, { body: f })),
      update: (c, id, f) => guard(() => api<RecordItem>(`/api/${c}/${id}`, { method: "PATCH", body: f })),
      remove: (c, id) =>
        guard(async () => {
          await api(`/api/${c}/${id}`, { method: "DELETE" });
          const last = await api<{ id: number }[]>(`/api/activity?record_id=${id}&limit=1`);
          notify("Deleted", { undo: async () => { await api(`/api/activity/${last[0].id}/undo`, { body: {} }); await refresh(); } });
        }),
      complete: (c, id, extra = {}) => guard(() => api<RecordItem>(`/api/${c}/${id}/complete`, { body: extra })),
      uncomplete: (c, id) => guard(() => api<RecordItem>(`/api/${c}/${id}/uncomplete`, { body: {} })),
      undoBatch: (b) => guard(async () => { await api(`/api/undo/${b}`, { body: {} }); }),
      toast,
      notify,
      dismissToast: () => setToast(null),
      updatedFor: (cols) => {
        let best: string | null = null;
        for (const c of cols) {
          const t = state?.updated[c];
          if (t && (!best || t > best)) best = t;
        }
        return best;
      },
    };
  }, [state, refresh, guard, toast, notify, sheet]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("StoreProvider missing");
  return v;
}
