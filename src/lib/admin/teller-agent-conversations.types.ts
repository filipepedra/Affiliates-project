export const ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE = 50;
export const ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT = 50;
export const ADMIN_TELLER_AGENT_CONVERSATION_MAX_MESSAGE_LIMIT = 200;
export const ADMIN_TELLER_AGENT_PERIOD_DAYS = [7, 30, 90] as const;

export type AdminTellerAgentPeriodDays =
  (typeof ADMIN_TELLER_AGENT_PERIOD_DAYS)[number];

export interface AdminTellerAgentConversationListParams {
  page?: number;
  periodDays?: AdminTellerAgentPeriodDays;
  search?: string;
  userId?: string;
  threadId?: string;
}

export interface AdminTellerAgentConversationListItem {
  threadId: string;
  userId: string;
  userName: string | null;
  userEmail: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  latestActivityAt: string;
  messageCount: number;
  userMessageCount: number;
  lastUserMessagePreview: string | null;
}

export interface AdminTellerAgentConversationDetailParams {
  beforeMessageId?: string;
  limit?: number;
}

export interface AdminTellerAgentConversationDetailPagination {
  limit: number;
  hasMore: boolean;
  nextBeforeMessageId: string | null;
}

export interface AdminTellerAgentConversationDetail {
  threadId: string;
  userId: string;
  userName: string | null;
  userEmail: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AdminTellerAgentConversationMessage[];
  pagination: AdminTellerAgentConversationDetailPagination;
}

export interface AdminTellerAgentRedactedPayloadSummary {
  redacted: true;
  reason: string;
  summary: {
    type: string;
    keys?: string[];
    itemCount?: number;
    stringLength?: number;
  };
}

export type AdminTellerAgentConversationMessagePart =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "reasoning";
      text: string;
      state?: string;
    }
  | {
      type: `tool-${string}`;
      state?: string;
      toolCallId?: string;
      input?: unknown;
      output?: unknown;
      errorText?: string;
    };

export interface AdminTellerAgentConversationMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  parts: AdminTellerAgentConversationMessagePart[];
  createdAt: string;
}

export interface AdminTellerAgentConversationListResult {
  conversations: AdminTellerAgentConversationListItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filters: {
    periodDays: AdminTellerAgentPeriodDays;
    search: string;
    userId: string;
    threadId: string;
  };
}
