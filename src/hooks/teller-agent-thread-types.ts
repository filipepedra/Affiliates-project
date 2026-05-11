export type TellerThread = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  metadata?: {
    active?: boolean;
    lastUserMessageAt?: string;
    selectedAt?: string;
    origin?: string;
  };
};
