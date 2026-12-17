import { useCallback, useEffect, useState } from "react";

import { ApiError, type ApiErrorCode } from "../api/errors";
import { errorText } from "../viewmodel/errorText";

export function messageFor(error: unknown): string {
  return error instanceof ApiError ? errorText(error.code) : errorText("internal");
}

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  /** The API error code behind `error` (e.g. `not_found`), or null. */
  errorCode: ApiErrorCode | null;
  loading: boolean;
  reload: () => void;
  /** Replace the data locally (e.g. after a live event). */
  set: (next: T | ((current: T | null) => T)) => void;
}

/** Loads once on mount and on `reload()`; errors become friendly text, never raw bodies. */
export function useLoader<T>(load: () => Promise<T>): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<ApiErrorCode | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load().then(
      (value) => {
        if (cancelled) return;
        setData(value);
        setError(null);
        setErrorCode(null);
        setLoading(false);
      },
      (failure: unknown) => {
        if (cancelled) return;
        setError(messageFor(failure));
        setErrorCode(failure instanceof ApiError ? failure.code : "internal");
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
    // `load` is recreated every render on purpose: reloads are driven by `tick` only.
  }, [tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  const set = useCallback((next: T | ((current: T | null) => T)) => {
    setData((current) => (typeof next === "function" ? (next as (c: T | null) => T)(current) : next));
  }, []);
  return { data, error, errorCode, loading, reload, set };
}
