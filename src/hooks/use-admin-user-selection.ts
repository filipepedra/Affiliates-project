"use client";

import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SerializedAdminUser } from "@/lib/serializers";
import { useAdminUsers } from "@/hooks/use-admin-users";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

const ADMIN_USER_LIST_LIMIT = 100;
const INVALID_URL_USER_MESSAGE =
  "Não foi possível encontrar o usuário selecionado na URL.";
const URL_USER_LOAD_ERROR_MESSAGE =
  "Não foi possível carregar o usuário selecionado na URL.";

function mergeUsers(
  primaryUsers: SerializedAdminUser[],
  secondaryUsers: SerializedAdminUser[]
) {
  const seenUserIds = new Set<string>();

  return [...primaryUsers, ...secondaryUsers].filter(user => {
    if (seenUserIds.has(user.id)) {
      return false;
    }

    seenUserIds.add(user.id);
    return true;
  });
}

export function matchesUserSearch(
  user: SerializedAdminUser,
  searchValue: string
) {
  const normalizedSearchValue = searchValue.trim().toLocaleLowerCase();
  if (!normalizedSearchValue) {
    return true;
  }

  return [user.email, user.name ?? ""].some(value =>
    value.toLocaleLowerCase().includes(normalizedSearchValue)
  );
}

export function useAdminUserSelection() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedUserId = searchParams.get("userId") || undefined;
  const [searchValue, setSearchValue] = useState("");
  const deferredSearchValue = useDeferredValue(searchValue.trim());
  const debouncedSearchValue = useDebouncedValue(deferredSearchValue, 300);

  const initialUsersQuery = useAdminUsers({ limit: ADMIN_USER_LIST_LIMIT });
  const selectedUserIsInInitialList = initialUsersQuery.users.some(
    user => user.id === selectedUserId
  );
  const shouldHydrateSelectedUser =
    !!selectedUserId &&
    !initialUsersQuery.isLoading &&
    !initialUsersQuery.error &&
    !selectedUserIsInInitialList;
  const hydratedSelectedUserQuery = useAdminUsers({
    enabled: shouldHydrateSelectedUser,
    userId: selectedUserId,
  });

  const users = useMemo(
    () => mergeUsers(hydratedSelectedUserQuery.users, initialUsersQuery.users),
    [hydratedSelectedUserQuery.users, initialUsersQuery.users]
  );
  const selectedUser = useMemo(
    () => users.find(user => user.id === selectedUserId),
    [selectedUserId, users]
  );
  const hasSearchTerm = deferredSearchValue.length > 0;
  const searchedUsersQuery = useAdminUsers({
    enabled: debouncedSearchValue.length > 0,
    search: debouncedSearchValue,
    limit: ADMIN_USER_LIST_LIMIT,
  });
  const visibleUsers = useMemo(() => {
    if (!hasSearchTerm) {
      return users;
    }

    return mergeUsers(
      selectedUser && matchesUserSearch(selectedUser, deferredSearchValue)
        ? [selectedUser]
        : [],
      searchedUsersQuery.users.filter(user =>
        matchesUserSearch(user, deferredSearchValue)
      )
    );
  }, [
    hasSearchTerm,
    deferredSearchValue,
    searchedUsersQuery.users,
    selectedUser,
    users,
  ]);
  const isHydratingSelectedUser =
    !!selectedUserId &&
    (initialUsersQuery.isLoading ||
      (shouldHydrateSelectedUser && hydratedSelectedUserQuery.isLoading));
  const invalidUrlUserMessage =
    hydratedSelectedUserQuery.error
      ? URL_USER_LOAD_ERROR_MESSAGE
      : selectedUserId &&
          !selectedUser &&
          !initialUsersQuery.isLoading &&
          !initialUsersQuery.error &&
          (!shouldHydrateSelectedUser || hydratedSelectedUserQuery.isFetched)
        ? INVALID_URL_USER_MESSAGE
        : undefined;
  const setSelectedUserId = useCallback(
    (nextUserId?: string) => {
      const nextSearchParams = new URLSearchParams(searchParams.toString());

      if (nextUserId) {
        nextSearchParams.set("userId", nextUserId);
      } else {
        nextSearchParams.delete("userId");
      }

      const nextQuery = nextSearchParams.toString();
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname);
    },
    [pathname, router, searchParams]
  );

  return {
    users,
    visibleUsers,
    selectedUserId,
    selectedUser,
    searchValue,
    setSearchValue,
    setSelectedUserId,
    isInitialLoading: initialUsersQuery.isLoading,
    isHydratingSelectedUser,
    isSearchingUsers: hasSearchTerm && searchedUsersQuery.isLoading,
    initialLoadError: initialUsersQuery.error,
    searchError: hasSearchTerm ? searchedUsersQuery.error : null,
    invalidUrlUserMessage,
    isSelectionReady:
      !selectedUserId ||
      !!selectedUser ||
      Boolean(invalidUrlUserMessage) ||
      Boolean(initialUsersQuery.error),
  };
}
