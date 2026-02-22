export type SyncStep =
  | "consents"
  | "resources"
  | "accounts-details"
  | "accounts-balance"
  | "account-transactions"
  | "credit-cards-details"
  | "bills"
  | "credit-cards-limits"
  | "card-transactions"
  | "unified"
  | "categorization-enqueued";

export type SyncStatus =
  | "QUEUED"
  | "PENDING"
  | "RUNNING"
  | "SUCCESS"
  | "ERROR"
  | "CANCELED";

export type CategorizationPhase = "categorizing" | "analyzing";
