import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import React, { type ReactNode } from "react";

import { Drawer, DrawerContent } from "@/components/ui/drawer";

var mockDrawerRoot: jest.Mock;

jest.mock("vaul", () => {
  const withRef = <T extends HTMLElement>(tag: keyof JSX.IntrinsicElements) => {
    const Component = React.forwardRef<T, React.HTMLAttributes<T>>(
      ({ children, ...props }, ref) =>
        React.createElement(tag, { ...props, ref }, children)
    );
    Component.displayName = `MockVaul${String(tag)}`;
    return Component;
  };

  mockDrawerRoot = jest.fn(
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
    Title: withRef<HTMLHeadingElement>("h2"),
    Description: withRef<HTMLParagraphElement>("p"),
  };

  return { Drawer };
});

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

  it("uses the base handle dimensions", () => {
    const { container } = render(
      <DrawerContent>
        <div>Conteúdo</div>
      </DrawerContent>
    );

    const handle = container.querySelector(
      ".h-\\[0\\.3rem\\].w-\\[36px\\]"
    ) as HTMLElement | null;

    expect(handle).not.toBeNull();
    expect(handle).toHaveClass("h-[0.3rem]", "w-[36px]");
  });
});

describe("Drawer root props forwarding", () => {
  beforeEach(() => {
    mockDrawerRoot.mockClear();
  });

  it("forwards repositionInputs as provided", () => {
    render(<Drawer repositionInputs />);
    const firstCallProps = mockDrawerRoot.mock.calls.at(-1)?.[0];
    expect(firstCallProps?.repositionInputs).toBe(true);

    render(<Drawer repositionInputs={false} />);
    const secondCallProps = mockDrawerRoot.mock.calls.at(-1)?.[0];
    expect(secondCallProps?.repositionInputs).toBe(false);
  });
});
