"use client";

import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SerializedUser } from "@/lib/serializers";
import { useAdminUsers } from "@/hooks/use-admin-users";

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

export function useAdminUserSelection() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedUserId = searchParams.get("userId") || undefined;

  const initialUsersQuery = useAdminUsers({ limit: 100 });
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
    selectedUserId,
    selectedUser,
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
    initialLoadError: initialUsersQuery.error,
    invalidUrlUserMessage,
    isSelectionReady:
      !selectedUserId ||
      !!selectedUser ||
      Boolean(invalidUrlUserMessage) ||
      Boolean(initialUsersQuery.error),
  };
}
