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
    Streamdown: mockStreamdown,
  }),
  { virtual: true }
);

import { render, waitFor } from "@testing-library/react";
import { Reasoning, ReasoningContent } from "./reasoning";

describe("ReasoningContent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not request the Mermaid plugin for fence-less reasoning", () => {
    render(
      <Reasoning defaultOpen>
        <ReasoningContent>Texto sem diagrama.</ReasoningContent>
      </Reasoning>
    );

    const latestStreamdownProps = mockStreamdown.mock.calls.at(-1)?.[0] as
      | { plugins?: Record<string, unknown> }
      | undefined;

    expect(mockMermaidModuleFactory).not.toHaveBeenCalled();
    expect(latestStreamdownProps?.plugins).not.toHaveProperty("mermaid");
  });

  it("loads the Mermaid plugin when reasoning includes a Mermaid fence", async () => {
    render(
      <Reasoning defaultOpen>
        <ReasoningContent>
          {"```mermaid\ngraph TD\n  A --> B\n```"}
        </ReasoningContent>
      </Reasoning>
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
});
