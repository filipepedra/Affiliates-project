import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import React, { type ReactNode } from "react";

import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerSuccessState,
  DrawerTitle,
} from "@/components/ui/drawer";

jest.mock("vaul", () => {
  const withRef = <T extends HTMLElement>(tag: keyof JSX.IntrinsicElements) => {
    const Component = React.forwardRef<T, React.HTMLAttributes<T>>(
      ({ children, ...props }, ref) =>
        React.createElement(tag, { ...props, ref }, children)
    );
    Component.displayName = `MockVaul${String(tag)}`;
    return Component;
  };

  const mockDrawerRoot = jest.fn(
    ({
      children,
      ...props
    }: {
      children: ReactNode;
      repositionInputs?: boolean;
    }) => (
      <div data-testid="drawer-root-props" data-props={JSON.stringify(props)}>
        {children}
      </div>
    )
  );

  const MockVaulHandle = React.forwardRef<
    HTMLDivElement,
    React.HTMLAttributes<HTMLDivElement>
  >(({ children, ...props }, ref) => (
    <div data-testid="drawer-handle" {...props} ref={ref}>
      {children}
    </div>
  ));
  MockVaulHandle.displayName = "MockVaulHandle";

  const Drawer = {
    Root: mockDrawerRoot,
    Trigger: ({ children }: { children: React.ReactNode }) => (
      <button type="button">{children}</button>
    ),
    Portal: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    Close: ({ children }: { children: React.ReactNode }) => (
      <button>{children}</button>
    ),
    Overlay: withRef<HTMLDivElement>("div"),
    Content: withRef<HTMLDivElement>("div"),
    Handle: MockVaulHandle,
    Title: withRef<HTMLHeadingElement>("h2"),
    Description: withRef<HTMLParagraphElement>("p"),
  };

  return { Drawer };
});

const getMockDrawerRoot = () =>
  jest.requireMock("vaul").Drawer.Root as jest.Mock;

describe("DrawerContent sticky footer", () => {
  it("does not render sticky footer by default", () => {
    render(<DrawerContent>Body</DrawerContent>);

    expect(
      screen.queryByTestId("drawer-sticky-footer")
    ).not.toBeInTheDocument();
  });

  it("renders stickyAction, supports loading/disabled and triggers onClick", () => {
    const onClick = jest.fn();
    const { rerender } = render(
      <DrawerContent
        stickyAction={{
          label: "Salvar",
          onClick,
        }}
      >
        Body
      </DrawerContent>
    );

    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <DrawerContent
        stickyAction={{
          label: "Salvar",
          onClick,
          disabled: true,
          loading: true,
        }}
      >
        Body
      </DrawerContent>
    );

    const action = screen.getByTestId("drawer-sticky-action");
    expect(action).toBeDisabled();
    expect(
      screen.getByTestId("drawer-sticky-action-spinner")
    ).toBeInTheDocument();
    expect(screen.getByText("Carregando...")).toHaveClass("sr-only");
    expect(
      screen.queryByRole("button", {
        name: "Salvar",
      })
    ).not.toBeInTheDocument();
  });

  it("renders stickyFooter custom content with precedence over stickyAction", () => {
    render(
      <DrawerContent
        stickyAction={{
          label: "Salvar",
          onClick: jest.fn(),
        }}
        stickyFooter={
          <div>
            <button type="button">Cancelar</button>
            <button type="button">Aplicar</button>
          </div>
        }
      >
        Body
      </DrawerContent>
    );

    expect(
      screen.getByRole("button", { name: "Cancelar" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeInTheDocument();
    expect(
      screen.queryByTestId("drawer-sticky-action")
    ).not.toBeInTheDocument();
  });

  it("keeps sticky footer container mounted when only stickyFooterAnimationKey is provided", () => {
    render(
      <DrawerContent stickyFooterAnimationKey="step-1">
        <div>Body</div>
      </DrawerContent>
    );

    expect(
      screen.queryByTestId("drawer-sticky-footer")
    ).not.toBeInTheDocument();
    expect(
      document.querySelector(".w-full.shrink-0.overflow-hidden")
    ).toBeInTheDocument();
  });

  it("renders the Vaul handle with the base dimensions", () => {
    render(
      <DrawerContent>
        <div>Conteúdo</div>
      </DrawerContent>
    );

    const handle = screen.getByTestId("drawer-handle");

    expect(handle).toHaveClass(
      "mx-auto",
      "mt-4",
      "rounded-full",
      "bg-zinc-200"
    );
    expect(handle).toHaveStyle({ height: "0.3rem", width: "36px" });
  });
});

describe("Drawer root props forwarding", () => {
  beforeEach(() => {
    getMockDrawerRoot().mockClear();
  });

  it("forwards repositionInputs as provided", () => {
    const mockDrawerRoot = getMockDrawerRoot();

    render(<Drawer repositionInputs />);
    const firstCallProps = mockDrawerRoot.mock.calls.at(-1)?.[0];
    expect(firstCallProps?.repositionInputs).toBe(true);

    render(<Drawer repositionInputs={false} />);
    const secondCallProps = mockDrawerRoot.mock.calls.at(-1)?.[0];
    expect(secondCallProps?.repositionInputs).toBe(false);
  });
});

describe("DrawerContent auto header", () => {
  it("renders title and description when provided via props", () => {
    render(
      <DrawerContent title="Título" description="Descrição">
        Body
      </DrawerContent>
    );

    expect(screen.getByRole("heading", { name: "Título" })).toBeInTheDocument();
    expect(screen.getByText("Descrição")).toBeInTheDocument();
  });

  it("renders description outside DrawerHeader wrapper", () => {
    render(
      <DrawerContent title="Título" description="Descrição">
        Body
      </DrawerContent>
    );

    const title = screen.getByRole("heading", { name: "Título" });
    const header = title.closest("div");
    const description = screen.getByText("Descrição");

    expect(header).not.toBeNull();
    expect(header).not.toContainElement(description);
  });

  it("renders titleIcon inside badge wrapper when title is provided", () => {
    render(
      <DrawerContent
        title="Grupo"
        titleIcon={<span data-testid="drawer-title-icon">I</span>}
      >
        Body
      </DrawerContent>
    );

    const badge = screen.getByTestId("drawer-title-icon").closest("div");
    expect(badge).toHaveAttribute("aria-hidden", "true");
    expect(badge).toHaveClass(
      "h-10",
      "w-10",
      "rounded-full",
      "bg-muted",
      "items-center",
      "justify-center"
    );
  });

  it("warns and ignores titleIcon when title is missing", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    render(
      <DrawerContent
        titleIcon={<span data-testid="icon-without-title">I</span>}
      >
        Body
      </DrawerContent>
    );

    expect(screen.queryByTestId("icon-without-title")).not.toBeInTheDocument();
    expect(warnSpy).toHaveBeenCalledWith(
      "DrawerContent: `titleIcon` was provided without `title`. The icon will be ignored."
    );

    warnSpy.mockRestore();
  });

  it("warns when auto-header props are mixed with manual header", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    render(
      <DrawerContent title="Auto">
        <DrawerHeader>
          <DrawerTitle>Manual</DrawerTitle>
        </DrawerHeader>
      </DrawerContent>
    );

    expect(warnSpy).toHaveBeenCalledWith(
      "DrawerContent: Avoid mixing auto-header props (`title`/`description`) with manual `DrawerHeader` in the same `DrawerContent`."
    );

    warnSpy.mockRestore();
  });
});

describe("DrawerSuccessState", () => {
  it("renders icon, title and description", () => {
    render(
      <DrawerSuccessState
        icon={<span data-testid="success-icon">ok</span>}
        title="Concluido"
        description="A operacao foi concluida."
      />
    );

    expect(screen.getByTestId("success-icon")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Concluido" })
    ).toBeInTheDocument();
    expect(screen.getByText("A operacao foi concluida.")).toBeInTheDocument();
  });

  it("applies wrapper and content class names", () => {
    render(
      <DrawerSuccessState
        icon={<span>ok</span>}
        title="Sucesso"
        description="Tudo certo"
        className="custom-wrapper"
        contentClassName="custom-content"
      />
    );

    expect(screen.getByTestId("drawer-success-state")).toHaveClass(
      "px-6",
      "pt-6",
      "custom-wrapper"
    );

    const content = screen.getByTestId("drawer-success-state-content");
    expect(content).toHaveClass("custom-content");
  });
});
