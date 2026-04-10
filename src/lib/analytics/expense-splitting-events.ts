export const EXPENSE_SPLITTING_EVENTS = {
  drawerOpened: "expense_splitting_drawer_opened",
  createStarted: "expense_splitting_create_started",
  createSuccess: "expense_splitting_create_success",
  createFailed: "expense_splitting_create_failed",
  voidConfirmed: "expense_splitting_void_confirmed",
  voidSuccess: "expense_splitting_void_success",
  voidFailed: "expense_splitting_void_failed",
  customSplitSet: "expense_splitting_custom_split_set",
} as const;

export const EXPENSE_SPLITTING_PROPERTIES = {
  groupMemberCount: "group_member_count",
  hasExistingSplits: "has_existing_splits",
  selectedCount: "selected_count",
  memberCount: "member_count",
  totalShareBps: "total_share_bps",
  hasZeroShare: "has_zero_share",
  changedMemberCount: "changed_member_count",
  errorKind: "error_kind",
  hadConfirmation: "had_confirmation",
  source: "source",
} as const;
