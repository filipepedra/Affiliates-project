import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { getAdminUsers } from "@/lib/api";
import { useAdminUserSelection } from "./use-admin-user-selection";

jest.mock("next/navigation", () => ({
  usePathname: jest.fn(),
  useRouter: jest.fn(),
  useSearchParams: jest.fn(),
}));

jest.mock("@/lib/api", () => ({
  getAdminUsers: jest.fn(),
}));

const mockGetAdminUsers = getAdminUsers as jest.Mock;
const replaceMock = jest.fn();

const userOne = {
  id: "user-1",
  email: "one@example.com",
  name: "One",
  monthStartDay: 5,
};

const userTwo = {
  id: "user-2",
  email: "two@example.com",
  name: "Two",
  monthStartDay: 10,
};

const legacyUser = {
  id: "legacy-user",
  email: "legacy@example.com",
  name: "Legacy",
  monthStartDay: 15,
};

let mockSearchParams = new URLSearchParams();

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        retryDelay: 0,
      },
    },
  });

  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};

describe("useAdminUserSelection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = new URLSearchParams();

    (usePathname as jest.Mock).mockReturnValue("/admin/financas");
    (useRouter as jest.Mock).mockReturnValue({ replace: replaceMock });
    (useSearchParams as jest.Mock).mockImplementation(() => ({
      get: (key: string) => mockSearchParams.get(key),
      toString: () => mockSearchParams.toString(),
    }));
  });

  it("fetches the initial admin list with limit 100", async () => {
    mockGetAdminUsers.mockResolvedValueOnce([userOne, userTwo]);

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.users).toHaveLength(2);
    });

    expect(mockGetAdminUsers).toHaveBeenCalledTimes(1);
    expect(mockGetAdminUsers).toHaveBeenCalledWith({
      limit: 100,
      search: undefined,
      userId: undefined,
    });
  });

  it("selects the URL user immediately when it exists in the initial dataset", async () => {
    mockSearchParams = new URLSearchParams("userId=user-2");
    mockGetAdminUsers.mockResolvedValueOnce([userOne, userTwo]);

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.selectedUser?.id).toBe("user-2");
    });

    expect(result.current.selectedUserId).toBe("user-2");
    expect(result.current.isSelectionReady).toBe(true);
    expect(mockGetAdminUsers).toHaveBeenCalledTimes(1);
  });

  it("hydrates and prepends the URL user when it is outside the initial dataset", async () => {
    mockSearchParams = new URLSearchParams("userId=legacy-user");
    mockGetAdminUsers
      .mockResolvedValueOnce([userOne, userTwo])
      .mockResolvedValueOnce([legacyUser]);

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.users[0]?.id).toBe("legacy-user");
    });

    expect(mockGetAdminUsers).toHaveBeenNthCalledWith(1, {
      limit: 100,
      search: undefined,
      userId: undefined,
    });
    expect(mockGetAdminUsers).toHaveBeenNthCalledWith(2, {
      limit: undefined,
      search: undefined,
      userId: "legacy-user",
    });
    expect(result.current.selectedUser?.id).toBe("legacy-user");
    expect(result.current.users.map(user => user.id)).toEqual([
      "legacy-user",
      "user-1",
      "user-2",
    ]);
  });

  it("shows an inline error when the URL user cannot be found", async () => {
    mockSearchParams = new URLSearchParams("userId=missing-user");
    mockGetAdminUsers
      .mockResolvedValueOnce([userOne])
      .mockResolvedValueOnce([]);

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.invalidUrlUserMessage).toBe(
        "Não foi possível encontrar o usuário selecionado na URL."
      );
    });

    expect(result.current.selectedUser).toBeUndefined();
    expect(result.current.isHydratingSelectedUser).toBe(false);
    expect(result.current.isSelectionReady).toBe(true);
  });

  it("updates the userId query param after manual selection", async () => {
    mockSearchParams = new URLSearchParams("tab=overview");
    mockGetAdminUsers.mockResolvedValueOnce([userOne, userTwo]);

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.users).toHaveLength(2);
    });

    act(() => {
      result.current.setSelectedUserId("user-2");
    });

    expect(replaceMock).toHaveBeenCalledWith(
      "/admin/financas?tab=overview&userId=user-2"
    );
  });

  it("searches users by name or email when the admin types in the selector", async () => {
    mockGetAdminUsers
      .mockResolvedValueOnce([userOne, userTwo])
      .mockResolvedValueOnce([legacyUser]);

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.users).toHaveLength(2);
    });

    act(() => {
      result.current.setSearchValue("legacy");
    });

    await waitFor(() => {
      expect(mockGetAdminUsers).toHaveBeenNthCalledWith(2, {
        limit: 100,
        search: "legacy",
        userId: undefined,
      });
    });

    await waitFor(() => {
      expect(result.current.visibleUsers.map(user => user.id)).toEqual([
        "legacy-user",
      ]);
    });
  });
});
