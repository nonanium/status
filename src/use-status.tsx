import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import type { Snapshot } from "./status";

const source = import.meta.env.DEV
  ? "/status.json"
  : "https://raw.githubusercontent.com/nonanium/status/data/status.json";
// GitHub may start scheduled runs late, so a short gap is normal.
const staleAfter = 60 * 60 * 1000;

type Status = {
  snapshot: Snapshot | null;
  current: boolean;
  failed: boolean;
};

const StatusContext = createContext<Status | null>(null);

export function StatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>({
    snapshot: null,
    current: false,
    failed: false,
  });

  useEffect(() => {
    let stopped = false;
    let loading = false;

    async function load() {
      if (loading || document.hidden) return;
      loading = true;
      let next: Snapshot | null = null;
      try {
        const response = await fetch(source, {
          signal: AbortSignal.timeout(15000),
        });
        if (response.ok) next = (await response.json()) as Snapshot;
      } catch {
        // Keep the last snapshot and try again on the next interval.
      }
      loading = false;
      if (stopped) return;

      setStatus(({ snapshot: previous }) => {
        const snapshot = next ?? previous;
        return {
          snapshot,
          current:
            snapshot !== null &&
            Date.now() - Date.parse(snapshot.generatedAt) < staleAfter,
          failed: !next,
        };
      });
    }

    void load();
    const interval = setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  return <StatusContext value={status}>{children}</StatusContext>;
}

export function useStatus() {
  const status = useContext(StatusContext);
  if (!status) throw new Error("useStatus requires StatusProvider");
  return status;
}
