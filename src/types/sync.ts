export type SyncStep =
  | "consents"
  | "accounts-details"
  | "accounts-balance"
  | "account-transactions"
  | "credit-cards-details"
  | "bills"
  | "credit-cards-limits"
  | "card-transactions"
  | "unified"
  | "categorization-enqueued";

export type CategorizationPhase = "categorizing" | "analyzing";
