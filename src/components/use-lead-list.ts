import { useEffect, useState } from "react";

export function useLeadList<T>(url: string, revision: string | number) {
  const [retry, setRetry] = useState(0);
  const [rows, setRows] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setRows(null);
    setFailed(false);
    fetch(url, { signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok || !Array.isArray(body)) throw new Error();
        if (!signal.aborted) setRows(body);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [url, revision, retry]);
  return { rows, failed, reload: () => setRetry((value) => value + 1) };
}
