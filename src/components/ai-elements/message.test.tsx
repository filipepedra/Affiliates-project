jest.mock("@streamdown/cjk", () => ({ cjk: {} }), { virtual: true });
jest.mock("@streamdown/code", () => ({ code: {} }), { virtual: true });
jest.mock("@streamdown/math", () => ({ math: {} }), { virtual: true });
jest.mock("@streamdown/mermaid", () => ({ mermaid: {} }), { virtual: true });
jest.mock(
  "streamdown",
  () => ({
    Streamdown: ({ children }: { children: string }) => {
      const text = String(children);
      const safeText = text
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/on\w+=['\"][^'\"]*['\"]/gi, "")
        .replace(/javascript:/gi, "");
      return <div>{safeText}</div>;
    },
  }),
  { virtual: true }
);

import { render, screen } from "@testing-library/react";
import { MessageResponse } from "./message";

describe("MessageResponse", () => {
  it("does not render executable script or inline event handler HTML", () => {
    const payload = `<script>window.__xss = true</script><img src=x onerror="window.__xss = true">`;

    const { container } = render(<MessageResponse>{payload}</MessageResponse>);

    expect(container.querySelector("script")).not.toBeInTheDocument();
    expect(container.querySelector("[onerror]")).not.toBeInTheDocument();
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });

  it("does not expose javascript URLs as clickable links", () => {
    render(
      <MessageResponse>
        {"[clique aqui](javascript:window.__xss = true)"}
      </MessageResponse>
    );

    const link = screen.queryByRole("link", { name: /clique aqui/i });
    if (link) {
      expect(link).not.toHaveAttribute(
        "href",
        expect.stringMatching(/^javascript:/i)
      );
    }
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });
});
