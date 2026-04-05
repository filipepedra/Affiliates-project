import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import type { CategorizationPhase, SyncStatus, SyncStep } from "@/types/sync";

const RECENT_SUCCESS_THRESHOLD_MS = 60 * 60 * 1000;

function deriveCompletionMarker(
  finishedAt: unknown,
  updatedAt: unknown
): string | null {
  const candidate = finishedAt ?? updatedAt ?? null;
  return typeof candidate === "string" ? candidate : null;
}

export function useSyncJob() {
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  /** Internal: used by SyncJobProvider to detect new completions when jobId is reused. */
  const [completionMarker, setCompletionMarker] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [step, setStep] = useState<SyncStep | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [categorizationPhase, setCategorizationPhase] =
    useState<CategorizationPhase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const hideTimerRef = useRef<NodeJS.Timeout | null>(null);

  const clearPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      setIsVisible(false);
    }, 2000);
  }, [clearHideTimer]);

  const updateVisibility = useCallback(
    (nextStatus: SyncStatus | null) => {
      if (
        nextStatus === "QUEUED" ||
        nextStatus === "PENDING" ||
        nextStatus === "RUNNING"
      ) {
        clearHideTimer();
        setIsVisible(true);
        return;
      }

      if (
        nextStatus === "SUCCESS" ||
        nextStatus === "ERROR" ||
        nextStatus === "CANCELED"
      ) {
        setIsVisible(true);
        scheduleHide();
      }
    },
    [clearHideTimer, scheduleHide]
  );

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
          setMessage(data.message ?? null);
          setCategorizationPhase(data.categorizationPhase ?? null);
          setCompletionMarker(
            deriveCompletionMarker(data.finishedAt, data.updatedAt)
          );
          updateVisibility(data.status ?? null);

          if (
            data.status === "SUCCESS" ||
            data.status === "ERROR" ||
            data.status === "CANCELED"
          ) {
            clearPolling();
          }
        } catch {
          setError("Não foi possível atualizar o status da sincronização.");
          setStatus("ERROR");
          updateVisibility("ERROR");
          clearPolling();
        }
      }, 2000);
    },
    [clearPolling, updateVisibility]
  );

  const start = useCallback(async () => {
    try {
      const res = await axios.post(`/api/open-finance/sync`, {});
      const { jobId: id, status: initialStatus } = res.data;
      setJobId(id);
      setStatus(initialStatus);
      setCompletionMarker(null);
      setProgressPct(0);
      setStep(null);
      setMessage(null);
      setCategorizationPhase(null);
      setError(null);
      updateVisibility(initialStatus ?? null);
      pollStatus(id);
      return id;
    } catch (err) {
      setError("Não foi possível iniciar a sincronização.");
      setStatus("ERROR");
      updateVisibility("ERROR");
      throw err;
    }
  }, [pollStatus, updateVisibility]);

  const bootstrap = useCallback(
    async (enabled: boolean) => {
      if (!enabled) return;

      try {
        const latestResponse = await axios.get(`/api/open-finance/sync/latest`);
        const latestJob = latestResponse.data?.job ?? null;

        if (!latestJob) {
          await start();
          return;
        }

        const latestStatus = latestJob.status as SyncStatus | null;
        const finishedAt = latestJob.finishedAt
          ? new Date(latestJob.finishedAt)
          : null;
        const updatedAt = latestJob.updatedAt
          ? new Date(latestJob.updatedAt)
          : null;
        const successReferenceAt = finishedAt ?? updatedAt ?? null;
        const successReferenceMs = successReferenceAt
          ? successReferenceAt.getTime()
          : null;
        const isRecentSuccess =
          latestStatus === "SUCCESS" &&
          successReferenceMs !== null &&
          Date.now() - successReferenceMs < RECENT_SUCCESS_THRESHOLD_MS;

        setJobId(latestJob.jobId ?? null);
        setStatus(latestStatus);
        setCompletionMarker(
          deriveCompletionMarker(latestJob.finishedAt, latestJob.updatedAt)
        );
        setProgressPct(latestJob.progressPct ?? 0);
        setStep((latestJob.step as SyncStep) ?? null);
        setError(latestJob.error ?? null);
        setMessage(latestJob.message ?? null);
        setCategorizationPhase(latestJob.categorizationPhase ?? null);
        if (
          latestStatus === "QUEUED" ||
          latestStatus === "PENDING" ||
          latestStatus === "RUNNING"
        ) {
          updateVisibility(latestStatus ?? null);
          pollStatus(latestJob.jobId);
          return;
        }

        if (isRecentSuccess) {
          clearHideTimer();
          setIsVisible(false);
          return;
        }

        // Avoid flashing old terminal states before starting a new sync.
        await start();
      } catch (err) {
        console.error("Sync bootstrap failed:", err);
        setError("Não foi possível iniciar a sincronização.");
        setStatus("ERROR");
        updateVisibility("ERROR");
        return;
      }
    },
    [clearHideTimer, pollStatus, start, updateVisibility]
  );

  useEffect(() => {
    return () => {
      clearPolling();
      clearHideTimer();
    };
  }, [clearPolling, clearHideTimer]);

  return {
    jobId,
    status,
    completionMarker,
    progressPct,
    step,
    message,
    categorizationPhase,
    error,
    isRunning:
      status === "QUEUED" || status === "PENDING" || status === "RUNNING",
    isVisible,
    start,
    bootstrap,
  };
}
