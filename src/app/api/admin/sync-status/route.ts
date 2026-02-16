import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { AccessLevel, SyncJobStatus } from "@prisma/client";
import { projectSyncJobForClient } from "@/lib/sync-job-progress";
import {
  readCategorizationRetriesExhausted,
  readCategorizationTotal,
} from "@/lib/sync-job-meta";

export const dynamic = "force-dynamic";

type SyncStatusRequestBody = {
  runId?: string;
  jobIds?: string[];
};

const MAX_JOB_IDS_PER_BATCH = 1000;
const SAFE_ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;

export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();

    if (!clerkUserId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    // Verificar se é admin
    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true, accessLevel: true },
    });

    if (!user || user.accessLevel !== AccessLevel.ADMIN) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = (await request
      .json()
      .catch(() => ({}))) as SyncStatusRequestBody;
    const runId = typeof body.runId === "string" ? body.runId : null;
    const jobIds = Array.isArray(body.jobIds)
      ? body.jobIds.filter(
          (jobId): jobId is string => typeof jobId === "string"
        )
      : [];

    if (
      runId !== null &&
      (runId.length === 0 || runId.length > 128 || !SAFE_ID_PATTERN.test(runId))
    ) {
      return NextResponse.json(
        { error: "Invalid runId format" },
        { status: 400 }
      );
    }

    if (jobIds.length > MAX_JOB_IDS_PER_BATCH) {
      return NextResponse.json(
        {
          error: `jobIds array too large (max ${MAX_JOB_IDS_PER_BATCH})`,
        },
        { status: 400 }
      );
    }

    if (
      jobIds.some(
        jobId =>
          jobId.length === 0 ||
          jobId.length > 128 ||
          !SAFE_ID_PATTERN.test(jobId)
      )
    ) {
      return NextResponse.json(
        { error: "Invalid jobIds format" },
        { status: 400 }
      );
    }

    if (!runId || jobIds.length === 0) {
      return NextResponse.json(
        {
          runId,
          isProcessing: false,
          sync: {
            totalJobs: 0,
            finishedJobs: 0,
            runningJobs: 0,
            failedJobs: 0,
            progressPct: 0,
          },
          categorization: {
            phase: "done",
            totalDiscovered: 0,
            remaining: 0,
            progressPct: 100,
          },
          updatedAt: new Date().toISOString(),
        },
        { status: 200 }
      );
    }

    const jobs = await prisma.syncJob.findMany({
      where: {
        id: {
          in: jobIds,
        },
      },
      select: {
        id: true,
        userId: true,
        status: true,
        step: true,
        progressPct: true,
        message: true,
        meta: true,
        updatedAt: true,
      },
    });

    if (jobs.length === 0) {
      return NextResponse.json(
        {
          runId,
          isProcessing: false,
          sync: {
            totalJobs: 0,
            finishedJobs: 0,
            runningJobs: 0,
            failedJobs: 0,
            progressPct: 0,
          },
          categorization: {
            phase: "done",
            totalDiscovered: 0,
            remaining: 0,
            progressPct: 100,
          },
          updatedAt: new Date().toISOString(),
        },
        { status: 200 }
      );
    }

    const categorizationUserIds = Array.from(
      new Set(
        jobs
          .filter(job => job.step === "categorization-enqueued")
          .map(job => job.userId)
      )
    );

    const remainingByUserId = new Map<string, number>();

    if (categorizationUserIds.length > 0) {
      const groupedRemaining = await prisma.unifiedTransactions.groupBy({
        by: ["userId"],
        where: {
          userId: { in: categorizationUserIds },
          category: null,
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
        _count: {
          _all: true,
        },
      });

      groupedRemaining.forEach(item => {
        remainingByUserId.set(item.userId, item._count._all);
      });
    }

    const remainingByJobId = new Map(
      jobs.map(job => [
        job.id,
        job.step === "categorization-enqueued"
          ? (remainingByUserId.get(job.userId) ?? 0)
          : 0,
      ])
    );

    const projectedJobs = jobs.map(job => {
      const remaining = remainingByJobId.get(job.id) ?? 0;
      const categorizationRetriesExhausted = readCategorizationRetriesExhausted(
        job.meta
      );
      const projected = projectSyncJobForClient({
        job: {
          status: job.status,
          step: job.step,
          progressPct: job.progressPct,
          message: job.message,
          meta: job.meta,
        },
        remainingCategorizationCount: remaining,
      });

      return {
        ...job,
        projected,
        remainingCategorizationCount: remaining,
        categorizationRetriesExhausted,
      };
    });

    const isTerminalStatus = (status: SyncJobStatus) =>
      status === SyncJobStatus.SUCCESS ||
      status === SyncJobStatus.ERROR ||
      status === SyncJobStatus.CANCELED;
    const isRunningStatus = (status: SyncJobStatus) =>
      status === SyncJobStatus.QUEUED ||
      status === SyncJobStatus.PENDING ||
      status === SyncJobStatus.RUNNING;
    const isFailedStatus = (status: SyncJobStatus) =>
      status === SyncJobStatus.ERROR || status === SyncJobStatus.CANCELED;

    const totalJobs = jobIds.length;
    const finishedJobs = projectedJobs.filter(job =>
      isTerminalStatus(job.projected.status)
    ).length;
    const runningJobs = projectedJobs.filter(job =>
      isRunningStatus(job.projected.status)
    ).length;
    const failedJobs = projectedJobs.filter(job =>
      isFailedStatus(job.projected.status)
    ).length;
    const syncProgressPct =
      totalJobs > 0
        ? Math.min(
            100,
            Math.max(0, Math.round((finishedJobs / totalJobs) * 100))
          )
        : 0;

    const totalDiscovered = projectedJobs.reduce((sum, job) => {
      if (job.step !== "categorization-enqueued") return sum;
      return (
        sum +
        (readCategorizationTotal(job.meta) ?? job.remainingCategorizationCount)
      );
    }, 0);

    const remaining = projectedJobs.reduce(
      (sum, job) => sum + job.remainingCategorizationCount,
      0
    );

    const actionableRemaining = projectedJobs.reduce((sum, job) => {
      if (job.projected.status !== SyncJobStatus.RUNNING) return sum;
      if (job.categorizationRetriesExhausted) return sum;
      return sum + job.remainingCategorizationCount;
    }, 0);

    const categorizationPhase: "waiting" | "running" | "done" =
      actionableRemaining > 0
        ? "running"
        : finishedJobs < totalJobs && totalDiscovered === 0
          ? "waiting"
          : "done";

    const categorizationProgressPct =
      totalDiscovered <= 0
        ? categorizationPhase === "done"
          ? 100
          : 0
        : Math.min(
            100,
            Math.max(
              0,
              Math.round(
                ((totalDiscovered - actionableRemaining) / totalDiscovered) *
                  100
              )
            )
          );

    const updatedAtMs = projectedJobs.reduce<number>(
      (max, job) => Math.max(max, job.updatedAt.getTime()),
      0
    );

    return NextResponse.json({
      runId,
      isProcessing:
        finishedJobs < totalJobs ||
        categorizationPhase === "running" ||
        (categorizationPhase === "waiting" && runningJobs > 0),
      sync: {
        totalJobs,
        finishedJobs,
        runningJobs,
        failedJobs,
        progressPct: syncProgressPct,
      },
      categorization: {
        phase: categorizationPhase,
        totalDiscovered,
        remaining,
        progressPct: categorizationProgressPct,
      },
      updatedAt: new Date(updatedAtMs || Date.now()).toISOString(),
    });
  } catch (error) {
    console.error("Error checking admin sync status:", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
