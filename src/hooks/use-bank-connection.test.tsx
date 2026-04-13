import { renderHook, act, waitFor } from "@testing-library/react";
import { useBankConnection } from "./use-bank-connection";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import axios from "axios";
import { redirectToOpenFinance } from "./bank-connection-redirect";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock("@/hooks/use-toast", () => ({
  toast: jest.fn(),
}));

jest.mock("./bank-connection-redirect", () => ({
  redirectToOpenFinance: jest.fn(),
}));

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={createTestQueryClient()}>
    {children}
  </QueryClientProvider>
);

describe("useBankConnection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("createConsentDirectly correctly calls the server-side /api/consents/create endpoint", async () => {
    const mockResponse = {
      authorizationUrl: "https://example.com/authorize",
      id: "consent-123",
    };

    mockedAxios.post.mockResolvedValueOnce({ data: mockResponse });

    const { result } = renderHook(() => useBankConnection(), { wrapper });

    const connectParams = {
      cpf: "12345678900",
      institution: {
        value: "bank-123",
        label: "Test Bank",
        logo: "https://example.com/logo.png",
      },
      permissions: ["ACCOUNTS_READ", "TRANSACTIONS_READ"],
    };

    await act(async () => {
      result.current.connectBank(connectParams);
    });

    expect(mockedAxios.post).toHaveBeenCalledWith("/api/consents/create", {
      cpf: "12345678900",
      brandId: "bank-123",
      permissions: ["ACCOUNTS_READ", "TRANSACTIONS_READ"],
    });
    expect(redirectToOpenFinance).toHaveBeenCalledWith({
      authorizationUrl: "https://example.com/authorize",
      consentId: "consent-123",
    });
  });

  it("handles errors correctly", async () => {
    const mockError = new Error("Network error");
    mockedAxios.post.mockRejectedValueOnce(mockError);

    const { result } = renderHook(() => useBankConnection(), { wrapper });

    const connectParams = {
      cpf: "12345678900",
      institution: {
        value: "bank-123",
        label: "Test Bank",
      },
      permissions: ["ACCOUNTS_READ"],
    };

    await act(async () => {
      result.current.connectBank(connectParams);
    });

    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description:
        "A conexão com a instituição escolhida está temporariamente indisponível, tente novamente mais tarde.",
    });
    expect(redirectToOpenFinance).not.toHaveBeenCalled();
  });

  it("sets isConnecting correctly during the operation", async () => {
    let resolvePromise:
      | ((value: { data: { authorizationUrl: string; id: string } }) => void)
      | undefined;

    const mockPromise = new Promise<{
      data: { authorizationUrl: string; id: string };
    }>(resolve => {
      resolvePromise = resolve;
    });

    mockedAxios.post.mockReturnValueOnce(mockPromise);

    const { result } = renderHook(() => useBankConnection(), { wrapper });

    expect(result.current.isConnecting).toBe(false);

    const connectParams = {
      cpf: "12345678900",
      institution: {
        value: "bank-123",
        label: "Test Bank",
      },
      permissions: ["ACCOUNTS_READ"],
    };

    await act(async () => {
      result.current.connectBank(connectParams);
    });

    await waitFor(() => {
      expect(result.current.isConnecting).toBe(true);
    });

    await act(async () => {
      resolvePromise!({
        data: {
          authorizationUrl: "https://example.com/authorize",
          id: "consent-123",
        },
      });
    });

    await waitFor(() => {
      expect(result.current.isConnecting).toBe(false);
    });
  });

  it("exposes connectError when an error occurs", async () => {
    const mockError = new Error("Network error");
    mockedAxios.post.mockRejectedValueOnce(mockError);

    const { result } = renderHook(() => useBankConnection(), { wrapper });

    const connectParams = {
      cpf: "12345678900",
      institution: {
        value: "bank-123",
        label: "Test Bank",
      },
      permissions: ["ACCOUNTS_READ"],
    };

    await act(async () => {
      result.current.connectBank(connectParams);
    });

    await waitFor(() => {
      expect(result.current.connectError).toBe(mockError);
    });
  });
});
