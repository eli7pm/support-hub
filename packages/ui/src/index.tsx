import { useCallback, useEffect, useRef, useState } from "react";

export { cn } from "cn";
export * from "./kit.tsx";

export type Api = {
  request<T = any>(method: string, path: string, body?: unknown): Promise<T>;
  live?(path: string, onChange: () => void, signal: AbortSignal): Promise<void>;
};
export class ApiError extends Error {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export function httpApi(headers: Record<string, string>, base = ""): Api {
  return {
    async request(method, path, body) {
      const response = await fetch(base + path, { method, headers: { ...headers, ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new ApiError(data.error ?? "Something went wrong. Try again.", data.code);
      return data;
    },
    async live(path, onChange, signal) {
      const response = await fetch(base + path, { headers, signal });
      if (!response.ok || !response.body) throw new ApiError("Live updates aren't available.");
      let buffer = "";
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream()) as any) {
        buffer += chunk;
        const events = buffer.split("\n\n");
        buffer = events.pop()!;
        if (events.some((e) => e.startsWith("event: changed"))) onChange();
      }
    },
  };
}

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: ApiError }>({});
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const run = ++latest.current;
    try {
      const data = await load();
      if (run === latest.current) setState({ data });
    } catch (error) {
      if (run === latest.current) setState((old) => ({ data: old.data, error: error as ApiError }));
    }
  }, deps);
  useEffect(() => { void reload(); return () => { latest.current++; }; }, [reload]);
  return { ...state, reload };
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try { await work(); return true; } catch (error) { setProblem((error as Error).message); return false; } finally { setBusy(false); }
  };
  return { busy, problem, run };
}
