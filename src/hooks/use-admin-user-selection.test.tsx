import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { getAdminUsers } from "@/lib/api";
import {
  matchesUserSearch,
  useAdminUserSelection,
} from "./use-admin-user-selection";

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

  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  Wrapper.displayName = "AdminUserSelectionTestWrapper";

  return Wrapper;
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

  afterEach(() => {
    jest.useRealTimers();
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

  it("keeps selection ready when the initial list request fails", async () => {
    mockSearchParams = new URLSearchParams("userId=user-2");
    mockGetAdminUsers.mockRejectedValueOnce(new Error("network failed"));

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.initialLoadError).toEqual(expect.any(Error));
    });

    expect(result.current.isSelectionReady).toBe(true);
    expect(result.current.invalidUrlUserMessage).toBeUndefined();
    expect(mockGetAdminUsers).toHaveBeenCalledTimes(1);
  });

  it("shows a dedicated error when URL hydration fails", async () => {
    mockSearchParams = new URLSearchParams("userId=legacy-user");
    mockGetAdminUsers
      .mockResolvedValueOnce([userOne])
      .mockRejectedValueOnce(new Error("timeout"));

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.invalidUrlUserMessage).toBe(
        "Não foi possível carregar o usuário selecionado na URL."
      );
    });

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
    jest.useFakeTimers();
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

    expect(mockGetAdminUsers).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(300);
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

  it("keeps a remote-only selected user available while URL hydration is still loading", async () => {
    jest.useFakeTimers();
    const pendingHydration = new Promise<(typeof legacyUser)[]>(
      () => undefined
    );

    mockGetAdminUsers
      .mockResolvedValueOnce([userOne, userTwo])
      .mockResolvedValueOnce([legacyUser])
      .mockImplementationOnce(() => pendingHydration);

    const { result, rerender } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.users).toHaveLength(2);
    });

    act(() => {
      result.current.setSearchValue("legacy");
    });

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current.visibleUsers.map(user => user.id)).toEqual([
        "legacy-user",
      ]);
    });

    act(() => {
      result.current.setSelectedUserId("legacy-user", legacyUser);
      mockSearchParams = new URLSearchParams("userId=legacy-user");
    });

    rerender();

    expect(result.current.selectedUser?.id).toBe("legacy-user");
    expect(result.current.users.map(user => user.id)).toEqual([
      "legacy-user",
      "user-1",
      "user-2",
    ]);
    expect(result.current.isSelectionReady).toBe(true);

    await waitFor(() => {
      expect(mockGetAdminUsers).toHaveBeenNthCalledWith(3, {
        limit: undefined,
        search: undefined,
        userId: "legacy-user",
      });
    });
  });

  it("keeps the full list visible and suppresses the empty state while search input is still debouncing", async () => {
    jest.useFakeTimers();
    mockGetAdminUsers.mockResolvedValueOnce([userOne, userTwo]);

    const { result } = renderHook(() => useAdminUserSelection(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.users.map(user => user.id)).toEqual([
        "user-1",
        "user-2",
      ]);
    });

    act(() => {
      result.current.setSearchValue("legacy");
    });

    expect(result.current.isSearchingUsers).toBe(true);
    expect(result.current.showSearchEmptyState).toBe(false);
    expect(result.current.visibleUsers.map(user => user.id)).toEqual([
      "user-1",
      "user-2",
    ]);
    expect(mockGetAdminUsers).toHaveBeenCalledTimes(1);
  });
});

describe("matchesUserSearch", () => {
  it("matches email or name and ignores whitespace-only input", () => {
    const user = {
      id: "user-1",
      email: "thomas@example.com",
      name: "Thomas Machado",
      monthStartDay: 10,
    };

    expect(matchesUserSearch(user, "   ")).toBe(true);
    expect(matchesUserSearch(user, "thomas@")).toBe(true);
    expect(matchesUserSearch(user, "machado")).toBe(true);
    expect(matchesUserSearch(user, "legacy")).toBe(false);
  });

  it("handles users without a name", () => {
    const user = {
      id: "user-2",
      email: "noname@example.com",
      name: null,
      monthStartDay: 1,
    };

    expect(matchesUserSearch(user, "noname")).toBe(true);
    expect(matchesUserSearch(user, "thomas")).toBe(false);
  });
});
