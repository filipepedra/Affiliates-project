import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";

type SyncStatus = "PENDING" | "RUNNING" | "SUCCESS" | "ERROR" | "CANCELED";

type SyncStep =
  | "consents"
  | "accounts-details"
  | "accounts-balance"
  | "account-transactions"
  | "credit-cards-details"
  | "bills"
  | "credit-cards-limits"
  | "card-transactions"
  | "unified"
  | "categorization-enqueued"
  | null;

export function useSyncJob() {
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [step, setStep] = useState<SyncStep>(null);
  const [error, setError] = useState<string | null>(null);
  const pollingRef = useRef<NodeJS.Timeout | null>(null);

  const clearPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  const pollStatus = useCallback(
    (id: string) => {
      clearPolling();
      pollingRef.current = setInterval(async () => {
        try {
          const res = await axios.get(`/api/open-finance/sync/${id}`);
          const data = res.data;
          setStatus(data.status);
          setProgressPct(data.progressPct ?? 0);
          setStep((data.step as SyncStep) ?? null);
          setError(data.error ?? null);

          if (
            data.status === "SUCCESS" ||
            data.status === "ERROR" ||
            data.status === "CANCELED"
          ) {
            clearPolling();
          }
        } catch (err) {
          setError("Failed to poll sync status");
          clearPolling();
        }
      }, 2000);
    },
    [clearPolling]
  );

  const start = useCallback(async () => {
    try {
      const res = await axios.post(`/api/open-finance/sync`, {});
      const { jobId: id, status: initialStatus } = res.data;
      setJobId(id);
      setStatus(initialStatus);
      setProgressPct(0);
      setStep(null);
      setError(null);
      pollStatus(id);
      return id;
    } catch (err) {
      setError("Failed to start sync");
      throw err;
    }
  }, [pollStatus]);

  useEffect(() => {
    return () => {
      clearPolling();
    };
  }, [clearPolling]);

  return {
    jobId,
    status,
    progressPct,
    step,
    error,
    isRunning: status === "PENDING" || status === "RUNNING",
    start,
  };
}
