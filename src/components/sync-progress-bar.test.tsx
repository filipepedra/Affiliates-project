import React from "react";
import { render, screen } from "@testing-library/react";
import { SyncProgressBar } from "./sync-progress-bar";

let mockShouldReduceMotion = true;

jest.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  motion: new Proxy(
    {},
    {
      get:
        () =>
        ({
          children,
          ...props
        }: React.HTMLAttributes<HTMLDivElement> & {
          initial?: unknown;
          animate?: unknown;
          exit?: unknown;
          transition?: unknown;
        }) => {
          const cleanedProps = { ...props } as Record<string, unknown>;
          delete cleanedProps.initial;
          delete cleanedProps.animate;
          delete cleanedProps.exit;
          delete cleanedProps.transition;
          return React.createElement(
            "div",
            cleanedProps as React.HTMLAttributes<HTMLDivElement>,
            children
          );
        },
    }
  ),
  useReducedMotion: () => mockShouldReduceMotion,
}));

jest.mock("@/components/ui/chart", () => ({
  ChartContainer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("recharts", () => ({
  PolarAngleAxis: () => null,
  RadialBar: () => null,
  RadialBarChart: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

describe("SyncProgressBar labels", () => {
  beforeEach(() => {
    mockShouldReduceMotion = true;
  });

  it("shows macro labels for account and card internal steps", () => {
    const { rerender } = render(
      <SyncProgressBar
        status="RUNNING"
        progressPct={15}
        step="resources"
        error={null}
        message={null}
        categorizationPhase={null}
        isVisible
      />
    );

    expect(
      screen.getAllByText("Sincronizando conexões").length
    ).toBeGreaterThan(
      0
    );
    expect(screen.getByText("15%")).toBeInTheDocument();

    rerender(
      <SyncProgressBar
        status="RUNNING"
        progressPct={27}
        step="accounts-balance"
        error={null}
        message={null}
        categorizationPhase={null}
        isVisible
      />
    );

    expect(screen.getAllByText("Sincronizando contas").length).toBeGreaterThan(
      0
    );
    expect(screen.getByText("27%")).toBeInTheDocument();

    rerender(
      <SyncProgressBar
        status="RUNNING"
        progressPct={45}
        step="bills"
        error={null}
        message={null}
        categorizationPhase={null}
        isVisible
      />
    );

    expect(screen.getAllByText("Sincronizando cartões").length).toBeGreaterThan(
      0
    );
    expect(screen.getByText("45%")).toBeInTheDocument();
  });

  it("shows categorization split labels for unified and second-half categorization", () => {
    const { rerender } = render(
      <SyncProgressBar
        status="RUNNING"
        progressPct={60}
        step="unified"
        error={null}
        message={null}
        categorizationPhase={null}
        isVisible
      />
    );

    expect(
      screen.getAllByText("Categorizando transações").length
    ).toBeGreaterThan(0);
    expect(screen.getByText("60%")).toBeInTheDocument();

    rerender(
      <SyncProgressBar
        status="RUNNING"
        progressPct={91}
        step="categorization-enqueued"
        error={null}
        message="Analisando transações..."
        categorizationPhase="analyzing"
        isVisible
      />
    );

    expect(screen.getAllByText("Analisando transações").length).toBeGreaterThan(
      0
    );
    expect(screen.getByText("91%")).toBeInTheDocument();
  });

  it("shows concluding and queued status labels", () => {
    const { rerender } = render(
      <SyncProgressBar
        status="SUCCESS"
        progressPct={100}
        step="categorization-enqueued"
        error={null}
        message="Sync completed"
        categorizationPhase={null}
        isVisible
      />
    );

    expect(screen.getAllByText("Concluído").length).toBeGreaterThan(0);
    expect(screen.getByText("100%")).toBeInTheDocument();

    rerender(
      <SyncProgressBar
        status="QUEUED"
        progressPct={0}
        step={null}
        error={null}
        message={null}
        categorizationPhase={null}
        isVisible
      />
    );

    expect(screen.getAllByText("Sincronização na fila").length).toBeGreaterThan(
      0
    );
  });

  it("snaps immediately when progress decreases", () => {
    mockShouldReduceMotion = false;
    const rafSpy = jest.spyOn(globalThis, "requestAnimationFrame");
    const { rerender } = render(
      <SyncProgressBar
        status="RUNNING"
        progressPct={100}
        step="categorization-enqueued"
        error={null}
        message={null}
        categorizationPhase="analyzing"
        isVisible
      />
    );

    expect(screen.getByText("100%")).toBeInTheDocument();
    rafSpy.mockClear();

    rerender(
      <SyncProgressBar
        status="RUNNING"
        progressPct={0}
        step="consents"
        error={null}
        message={null}
        categorizationPhase={null}
        isVisible
      />
    );

    expect(screen.getByText("0%")).toBeInTheDocument();
    expect(rafSpy).not.toHaveBeenCalled();
    rafSpy.mockRestore();
  });
});
