export const EXPENSE_SPLITTING_EVENTS = {
  drawerOpened: "expense_splitting_drawer_opened",
  createStarted: "expense_splitting_create_started",
  createSuccess: "expense_splitting_create_success",
  createFailed: "expense_splitting_create_failed",
  voidConfirmed: "expense_splitting_void_confirmed",
} as const;

export const EXPENSE_SPLITTING_PROPERTIES = {
  groupMemberCount: "group_member_count",
  hasExistingSplits: "has_existing_splits",
  selectedCount: "selected_count",
  errorKind: "error_kind",
  hadConfirmation: "had_confirmation",
} as const;
