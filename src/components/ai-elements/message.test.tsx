const mockMermaidPlugin = { name: "mermaid" };
const mockMermaidModuleFactory = jest.fn(() => ({
  mermaid: mockMermaidPlugin,
}));
const mockStreamdown = jest.fn(({ children }: { children: string }) => (
  <div>{children}</div>
));

jest.mock("@streamdown/cjk", () => ({ cjk: {} }), { virtual: true });
jest.mock("@streamdown/code", () => ({ code: {} }), { virtual: true });
jest.mock("@streamdown/math", () => ({ math: {} }), { virtual: true });
jest.mock("@streamdown/mermaid", () => mockMermaidModuleFactory(), {
  virtual: true,
});
jest.mock(
  "streamdown",
  () => ({
    defaultUrlTransform: (url: string) => url,
    Streamdown: mockStreamdown,
  }),
  { virtual: true }
);

import { render, screen, waitFor } from "@testing-library/react";
import { MessageResponse } from "./message";

describe("MessageResponse", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not request the Mermaid plugin for fence-less content", () => {
    render(<MessageResponse>Texto sem diagrama.</MessageResponse>);

    const latestStreamdownProps = mockStreamdown.mock.calls.at(-1)?.[0] as
      | { plugins?: Record<string, unknown> }
      | undefined;

    expect(mockMermaidModuleFactory).not.toHaveBeenCalled();
    expect(latestStreamdownProps?.plugins).not.toHaveProperty("mermaid");
  });

  it("loads the Mermaid plugin when a Mermaid fence appears", async () => {
    render(
      <MessageResponse>
        {"```mermaid\ngraph TD\n  A --> B\n```"}
      </MessageResponse>
    );

    await waitFor(() => {
      expect(mockMermaidModuleFactory).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(
        mockStreamdown.mock.calls.some(call => {
          const props = call[0] as { plugins?: Record<string, unknown> };
          return props.plugins?.mermaid === mockMermaidPlugin;
        })
      ).toBe(true);
    });
  });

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
