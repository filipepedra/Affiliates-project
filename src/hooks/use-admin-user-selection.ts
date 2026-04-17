"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SerializedUser } from "@/lib/serializers";
import { useAdminUsers } from "@/hooks/use-admin-users";

const ADMIN_USER_LIST_LIMIT = 100;
const INVALID_URL_USER_MESSAGE =
  "Não foi possível encontrar o usuário selecionado na URL.";

function mergeUsers(
  primaryUsers: SerializedUser[],
  secondaryUsers: SerializedUser[]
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

function matchesUserSearch(user: SerializedUser, searchValue: string) {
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
  const isSearchingUsers = deferredSearchValue.length > 0;
  const searchedUsersQuery = useAdminUsers({
    enabled: isSearchingUsers,
    search: deferredSearchValue,
    limit: ADMIN_USER_LIST_LIMIT,
  });
  const visibleUsers = useMemo(() => {
    if (!isSearchingUsers) {
      return users;
    }

    return mergeUsers(
      selectedUser && matchesUserSearch(selectedUser, deferredSearchValue)
        ? [selectedUser]
        : [],
      searchedUsersQuery.users
    );
  }, [
    deferredSearchValue,
    isSearchingUsers,
    searchedUsersQuery.users,
    selectedUser,
    users,
  ]);
  const isHydratingSelectedUser =
    !!selectedUserId &&
    (initialUsersQuery.isLoading ||
      (shouldHydrateSelectedUser && hydratedSelectedUserQuery.isLoading));
  const invalidUrlUserMessage =
    selectedUserId &&
    !selectedUser &&
    !initialUsersQuery.isLoading &&
    !initialUsersQuery.error &&
    (!shouldHydrateSelectedUser || hydratedSelectedUserQuery.isFetched)
      ? INVALID_URL_USER_MESSAGE
      : undefined;

  return {
    users,
    visibleUsers,
    selectedUserId,
    selectedUser,
    searchValue,
    setSearchValue,
    setSelectedUserId: (nextUserId?: string) => {
      const nextSearchParams = new URLSearchParams(searchParams.toString());

      if (nextUserId) {
        nextSearchParams.set("userId", nextUserId);
      } else {
        nextSearchParams.delete("userId");
      }

      const nextQuery = nextSearchParams.toString();
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname);
    },
    isInitialLoading: initialUsersQuery.isLoading,
    isHydratingSelectedUser,
    isSearchingUsers: isSearchingUsers && searchedUsersQuery.isLoading,
    initialLoadError: initialUsersQuery.error,
    searchError: isSearchingUsers ? searchedUsersQuery.error : null,
    invalidUrlUserMessage,
    isSelectionReady:
      !selectedUserId ||
      !!selectedUser ||
      Boolean(invalidUrlUserMessage) ||
      Boolean(initialUsersQuery.error),
  };
}
