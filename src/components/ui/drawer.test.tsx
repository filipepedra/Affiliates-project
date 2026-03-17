import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";

import { DrawerContent } from "@/components/ui/drawer";

jest.mock("vaul", () => {
  const React = require("react") as typeof import("react");

  const withRef = <T extends HTMLElement>(tag: keyof JSX.IntrinsicElements) =>
    React.forwardRef<T, React.HTMLAttributes<T>>(
      ({ children, ...props }, ref) =>
        React.createElement(tag, { ...props, ref }, children)
    );

  const Drawer = {
    Root: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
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
    const { container, rerender } = render(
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
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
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
});
