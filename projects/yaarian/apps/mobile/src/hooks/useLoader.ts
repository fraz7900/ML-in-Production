import { useCallback, useEffect, useRef, useState } from "react";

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
  /** Replace the data locally (a live event or a saved edit). It also clears any earlier load error. */
  set: (next: T | ((current: T | null) => T)) => void;
}

export interface LoaderOptions<T> {
  /**
   * How a fetched snapshot is combined with data a live event already put there while the request was in
   * flight (so a stale GET cannot erase newer state). Default: the snapshot replaces it.
   */
  merge?: (loaded: T, current: T | null) => T;
}

/**
 * Loads on mount and on `reload()`. Only the newest request counts (a superseded response is ignored), and
 * errors become friendly text, never raw bodies.
 */
export function useLoader<T>(load: () => Promise<T>, options: LoaderOptions<T> = {}): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<ApiErrorCode | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const latest = useRef(0);
  const current = useRef<T | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const mergeRef = useRef(options.merge);
  mergeRef.current = options.merge;

  const clearError = useCallback(() => {
    setError(null);
    setErrorCode(null);
  }, []);

  useEffect(() => {
    const request = ++latest.current;
    setLoading(true);
    loadRef.current().then(
      (value) => {
        if (request !== latest.current) return;
        const next = mergeRef.current === undefined ? value : mergeRef.current(value, current.current);
        current.current = next;
        setData(next);
        clearError();
        setLoading(false);
      },
      (failure: unknown) => {
        if (request !== latest.current) return;
        setError(messageFor(failure));
        setErrorCode(failure instanceof ApiError ? failure.code : "internal");
        setLoading(false);
      },
    );
    return () => {
      // A later reload (or unmount) supersedes this request.
      latest.current += 1;
    };
  }, [tick, clearError]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  const set = useCallback(
    (next: T | ((previous: T | null) => T)) => {
      const value = typeof next === "function" ? (next as (previous: T | null) => T)(current.current) : next;
      current.current = value;
      setData(value);
      clearError();
    },
    [clearError],
  );
  return { data, error, errorCode, loading, reload, set };
}
