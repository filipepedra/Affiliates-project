"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useId,
  type ReactNode,
} from "react";
import { useParams, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import * as Sentry from "@sentry/nextjs";
import { usePostHog } from "posthog-js/react";
import axios from "axios";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { TitleHeader } from "@/components/title-header";
import { EmptyState } from "@/components/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { Form } from "@/components/ui/form";
import { TransactionTypeToggle } from "@/components/finances/TransactionTypeToggle";
import {
  buildDefaultManualTransactionFormValues,
  buildManualTransactionPayload,
  ManualTransactionFormFields,
  type ManualTransactionFormValues,
  type ManualTransactionSubmitValues,
  manualTransactionResolver,
} from "@/components/manual-transaction-drawer";
import {
  BarChart3,
  CheckCircle,
  Handshake,
  List,
  LogOut,
  PencilLine,
  Receipt,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useGroup } from "@/hooks/use-group";
import { useCurrentUser } from "@/hooks/use-current-user";
import {
  useTransactionSplitIds,
  useTransactionSplitsInfinite,
} from "@/hooks/use-transaction-splits";
import { useCheckpointHistoryFeed } from "@/hooks/use-checkpoint-history-feed";
import { useTransactionSplitBalances } from "@/hooks/use-transaction-split-balances";
import { useTransactionSplitCheckpoint } from "@/hooks/use-transaction-split-checkpoint";
import { useEligibleUnifiedTransactions } from "@/hooks/use-eligible-unified-transactions";
import { useGroupEligibleAddItemExpenseTransactions } from "@/hooks/use-group-eligible-add-item-expense-transactions";
import { useCreateTransactionSplit } from "@/hooks/use-create-transaction-split";
import { useDeleteTransactionSplit } from "@/hooks/use-delete-transaction-split";
import { useDeleteSplitSettlement } from "@/hooks/use-delete-split-settlement";
import { useLeaveGroup } from "@/hooks/use-leave-group";
import { useEligibleSplitSettlementPix } from "@/hooks/use-eligible-split-settlement-pix";
import { useGroupSplitSettlementsWithOptions } from "@/hooks/use-group-split-settlements";
import { useCreateSplitSettlement } from "@/hooks/use-create-split-settlement";
import { useGenerateSplitGroupPixCode } from "@/hooks/use-generate-split-group-pix-code";
import { useSyncJobContext } from "@/contexts/sync-job-context";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn, formatCurrency } from "@/lib/utils";
import { formatBrazilDate } from "@/lib/date-utils";
import { useToast } from "@/hooks/use-toast";
import {
  EXPENSE_SPLITTING_EVENTS,
  EXPENSE_SPLITTING_PROPERTIES,
} from "@/lib/analytics/expense-splitting-events";
import { trackEvent } from "@/lib/analytics";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";
import {
  calculateShareBpsFromWeights,
  TOTAL_BASIS_POINTS,
} from "@/lib/transaction-splits";
import { getGroupIcon } from "@/lib/expense-splitting/group-icons";
import type { SerializedSplitSettlement } from "@/lib/expense-splitting/types";
import type { ManualTransactionCreatePayload } from "@/lib/api";
import type { UnifiedTransactionCreditDebitType } from "@/lib/unified-transactions";
import type { SyncStatus } from "@/types/sync";
import { SettleDrawer, type SettleStep } from "./SettleDrawer";

type ErrorKind = "validation" | "conflict" | "unknown";
type SplitItem = ReturnType<
  typeof useTransactionSplitsInfinite
>["splits"][number];
type GroupFeedItem =
  | {
      kind: "split";
      id: string;
      dateTime: Date;
      split: SplitItem;
    }
  | {
      kind: "settlement";
      id: string;
      dateTime: Date;
      settlement: SerializedSplitSettlement;
    };
const TRANSACTION_HISTORY_DAYS = 90;
const TERMINAL_SYNC_STATUSES: SyncStatus[] = ["SUCCESS", "ERROR", "CANCELED"];
type AddItemDrawerMode = "existing" | "manual";
type ManualTransactionType = ManualTransactionFormValues["type"];

const TOGGLE_VALUE_TO_MANUAL_TYPE: Record<
  UnifiedTransactionCreditDebitType,
  ManualTransactionType
> = {
  DEBITO: "expense",
  CREDITO: "income",
};

function isTerminalSyncStatus(status: SyncStatus | null): status is SyncStatus {
  return Boolean(status && TERMINAL_SYNC_STATUSES.includes(status));
}

function getSyncStartErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const apiError = error.response?.data?.error;
    if (typeof apiError === "string" && apiError.trim().length > 0) {
      return apiError;
    }

    const status = error.response?.status;
    if (status === 429) {
      return "Limite de sincronizações atingido. Tente novamente em alguns minutos";
    }
    if (status === 401 || status === 403) {
      return "Não foi possível iniciar a sincronização. Faça login novamente.";
    }
    if (status === 503) {
      return "Sincronização indisponível no momento. Tente novamente em instantes.";
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return "Não foi possível iniciar a sincronização agora.";
}

function classifyErrorKind({
  code,
  message,
}: {
  code?: string;
  message: string;
}): ErrorKind {
  switch (code) {
    case EXPENSE_SPLIT_ERROR_CODES.splitExists:
    case EXPENSE_SPLIT_ERROR_CODES.settlementExists:
      return "conflict";
    case EXPENSE_SPLIT_ERROR_CODES.transactionNotFound:
    case EXPENSE_SPLIT_ERROR_CODES.groupNotFound:
    case EXPENSE_SPLIT_ERROR_CODES.forbidden:
    case EXPENSE_SPLIT_ERROR_CODES.rateLimit:
    case EXPENSE_SPLIT_ERROR_CODES.ineligibleTransaction:
    case EXPENSE_SPLIT_ERROR_CODES.insufficientMembers:
    case EXPENSE_SPLIT_ERROR_CODES.invalidParticipants:
    case EXPENSE_SPLIT_ERROR_CODES.invalidShareBps:
    case EXPENSE_SPLIT_ERROR_CODES.splitNotFound:
    case EXPENSE_SPLIT_ERROR_CODES.settlementInvalid:
    case EXPENSE_SPLIT_ERROR_CODES.settlementNotFound:
      return "validation";
    default:
      break;
  }

  const normalized = message.toLowerCase();
  if (normalized.includes("já existe") || normalized.includes("existe")) {
    return "conflict";
  }
  if (
    normalized.includes("não encontrado") ||
    normalized.includes("sem permissão") ||
    normalized.includes("precisa") ||
    normalized.includes("inválido") ||
    normalized.includes("obrigatório")
  ) {
    return "validation";
  }
  return "unknown";
}

function getSettlementRegisterErrorMessage(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  if (code === EXPENSE_SPLIT_ERROR_CODES.rateLimit) {
    return "Você atingiu o limite de pagamentos registrados neste grupo. Tente novamente em alguns minutos.";
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return "Erro ao registrar pagamento";
}

function buildGroupFeedItems(
  splits: SplitItem[],
  settlements: SerializedSplitSettlement[]
): GroupFeedItem[] {
  const splitItems = splits.map(split => ({
    kind: "split" as const,
    id: split.id,
    dateTime: new Date(split.unifiedTransaction.transactionDateTime),
    split,
  }));
  const settlementItems = settlements.map(settlement => ({
    kind: "settlement" as const,
    id: settlement.id,
    dateTime: new Date(settlement.transactionDateTime),
    settlement,
  }));

  return [...splitItems, ...settlementItems].sort((a, b) => {
    const timeDiff = b.dateTime.getTime() - a.dateTime.getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return compareStringsAscending(b.id, a.id);
  });
}

function getScrollRoot(
  target: HTMLElement
): Element | Document | null | undefined {
  let current: HTMLElement | null = target.parentElement;
  while (current) {
    const styles = window.getComputedStyle(current);
    const overflowY = styles.overflowY;
    const isScrollable =
      (overflowY === "auto" || overflowY === "scroll") &&
      current.scrollHeight > current.clientHeight;

    if (isScrollable) {
      return current;
    }

    current = current.parentElement;
  }

  return null;
}

function shouldLoadMoreOnViewport({
  target,
  root,
  rootMarginPx,
}: {
  target: HTMLElement;
  root: Element | Document | null | undefined;
  rootMarginPx: number;
}) {
  const targetRect = target.getBoundingClientRect();
  if (root instanceof Element) {
    const rootRect = root.getBoundingClientRect();
    return targetRect.top <= rootRect.bottom + rootMarginPx;
  }

  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  return targetRect.top <= viewportHeight + rootMarginPx;
}

/**
 * Simple hash function for creating non-PII identifiers
 */
async function hashString(str: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(str);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray
      .map(b => b.toString(16).padStart(2, "0"))
      .join("")
      .substring(0, 16);
  }
  // Fallback simple hash for environments without crypto.subtle
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16);
}

function getDisplayName(
  user?: {
    name?: string | null;
    email?: string | null;
  } | null
) {
  return user?.name || user?.email || "Membro";
}

function getInitials(nameOrEmail: string) {
  const cleaned = nameOrEmail.trim();
  if (!cleaned) {
    return "ME";
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatPercent(bps: number) {
  return Math.round(bps / 100).toString();
}

function compareStringsAscending(a: string, b: string) {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function sortUserIdsAscending(userIds: Iterable<string>) {
  return Array.from(userIds).sort(compareStringsAscending);
}

function IdentityValueRow({
  name,
  imageUrl,
  value,
  isSelected = false,
  onClick,
}: {
  name: string;
  imageUrl?: string | null;
  value: string;
  isSelected?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <div
      className={cn(
        "flex min-h-14 items-center gap-5 rounded-xl border bg-white px-6 py-4",
        isSelected ? "border-primary bg-primary/5" : undefined
      )}
    >
      <div className="flex min-w-0 items-center gap-5">
        <Avatar className="h-9 w-9">
          {imageUrl ? <AvatarImage src={imageUrl} alt={name} /> : null}
          <AvatarFallback>{getInitials(name)}</AvatarFallback>
        </Avatar>
        <p className="truncate text-base font-medium">{name}</p>
      </div>
      <p className="ml-auto shrink-0 text-base font-semibold">{value}</p>
    </div>
  );

  if (!onClick) {
    return content;
  }

  return (
    <button type="button" className="w-full text-left" onClick={onClick}>
      {content}
    </button>
  );
}

function TransferPlanRow({
  payerName,
  payerImageUrl,
  recipientName,
  recipientImageUrl,
  amountLabel,
}: {
  payerName: string;
  payerImageUrl?: string | null;
  recipientName: string;
  recipientImageUrl?: string | null;
  amountLabel: string;
}) {
  return (
    <div className="flex min-h-14 items-center gap-5 rounded-xl border bg-white px-6 py-4">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar className="h-9 w-9">
          {payerImageUrl ? (
            <AvatarImage src={payerImageUrl} alt={payerName} />
          ) : null}
          <AvatarFallback>{getInitials(payerName)}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <span className="truncate">{payerName}</span>
          <span className="shrink-0 text-muted-foreground">-&gt;</span>
          <Avatar className="h-9 w-9">
            {recipientImageUrl ? (
              <AvatarImage src={recipientImageUrl} alt={recipientName} />
            ) : null}
            <AvatarFallback>{getInitials(recipientName)}</AvatarFallback>
          </Avatar>
          <span className="truncate">{recipientName}</span>
        </div>
      </div>
      <p className="ml-auto shrink-0 text-base font-semibold">{amountLabel}</p>
    </div>
  );
}

type SplitMember = {
  userId: string;
  user?: {
    name?: string | null;
    email?: string | null;
    imageUrl?: string | null;
  } | null;
};

type SplitMemberRowProps = {
  member: SplitMember;
  shareBps: number;
  isActive: boolean;
  onToggle: (userId: string) => void;
  onShareChange: (userId: string, rawValue: string) => void;
  onShareBlur: (userId: string, rawValue: string) => void;
};

type CheckpointTimelineEntry = {
  checkpointAt: string;
  previousCheckpointAt: string | null;
};

type CheckpointSegment<TItem> = CheckpointTimelineEntry & {
  items: TItem[];
};

function buildCheckpointSegments<TItem extends { dateTime: string | Date }>(
  checkpoints: CheckpointTimelineEntry[],
  items: TItem[]
): {
  currentWindowItems: TItem[];
  checkpointSegments: CheckpointSegment<TItem>[];
} {
  if (checkpoints.length === 0) {
    return {
      currentWindowItems: items,
      checkpointSegments: [],
    };
  }

  const latestCheckpointDate = new Date(checkpoints[0].checkpointAt);
  const currentWindowItems = items
    .filter(item => new Date(item.dateTime) > latestCheckpointDate)
    .sort(
      (left, right) =>
        new Date(right.dateTime).getTime() - new Date(left.dateTime).getTime()
    );

  const checkpointSegments = checkpoints.map(checkpoint => {
    const checkpointDate = new Date(checkpoint.checkpointAt);
    const previousCheckpointDate = checkpoint.previousCheckpointAt
      ? new Date(checkpoint.previousCheckpointAt)
      : null;

    const segmentItems = items
      .filter(item => {
        const itemDate = new Date(item.dateTime);
        if (itemDate > checkpointDate) {
          return false;
        }
        if (previousCheckpointDate && itemDate <= previousCheckpointDate) {
          return false;
        }
        return true;
      })
      .sort(
        (left, right) =>
          new Date(right.dateTime).getTime() - new Date(left.dateTime).getTime()
      );

    return {
      ...checkpoint,
      items: segmentItems,
    };
  });

  return {
    currentWindowItems,
    checkpointSegments,
  };
}

function SplitMemberRow({
  member,
  shareBps,
  isActive,
  onToggle,
  onShareChange,
  onShareBlur,
}: SplitMemberRowProps) {
  const displayName = getDisplayName(member.user);

  return (
    <div className="flex items-center justify-between rounded-xl border bg-white px-3 py-2">
      <div className="flex items-center gap-3">
        <Checkbox
          checked={isActive}
          onCheckedChange={() => onToggle(member.userId)}
          aria-label={`Ativar ${displayName}`}
        />
        <Avatar className="h-9 w-9">
          {member.user?.imageUrl ? (
            <AvatarImage src={member.user.imageUrl} alt={displayName} />
          ) : null}
          <AvatarFallback>{getInitials(displayName)}</AvatarFallback>
        </Avatar>
        <p className="text-sm font-medium">{displayName}</p>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-background pl-2 pr-0 py-1">
          <Input
            value={formatPercent(shareBps)}
            onChange={event => onShareChange(member.userId, event.target.value)}
            onBlur={event => onShareBlur(member.userId, event.target.value)}
            disabled={!isActive}
            inputMode="decimal"
            aria-label={`Percentual de ${displayName}`}
            className="h-7 w-7 border-0 bg-transparent p-0 text-right text-base font-semibold focus-visible:ring-0"
          />
          <span className="text-base font-semibold text-muted-foreground">
            %
          </span>
        </div>
      </div>
    </div>
  );
}

function CheckpointHistorySection({
  groupId,
  checkpoint,
  sectionIndex,
  expanded,
  onExpand,
  onSettled,
  renderSplitCard,
  renderSettlementCard,
}: {
  groupId: string;
  checkpoint: CheckpointTimelineEntry;
  sectionIndex: number;
  expanded: boolean;
  onExpand: () => void;
  onSettled: (sectionIndex: number, checkpointAt: string) => void;
  renderSplitCard: (
    split: SplitItem,
    options?: { animated?: boolean; isLastItem?: boolean; canVoid?: boolean }
  ) => ReactNode;
  renderSettlementCard: (
    settlement: SerializedSplitSettlement,
    options?: { animated?: boolean; canDelete?: boolean }
  ) => ReactNode;
}) {
  const hasNotifiedSettledRef = useRef(false);
  const sectionContentId = useId();
  const { splits, settlements, isLoading, error, refetch } =
    useCheckpointHistoryFeed(groupId, {
      enabled: expanded,
      historyEndAt: checkpoint.checkpointAt,
      historyStartAfter: checkpoint.previousCheckpointAt ?? undefined,
    });
  const historyItems = useMemo(
    () => buildGroupFeedItems(splits, settlements),
    [settlements, splits]
  );

  useEffect(() => {
    if (!expanded) {
      hasNotifiedSettledRef.current = false;
      return;
    }

    if (isLoading || hasNotifiedSettledRef.current) {
      return;
    }

    hasNotifiedSettledRef.current = true;
    onSettled(sectionIndex, checkpoint.checkpointAt);
  }, [checkpoint.checkpointAt, expanded, isLoading, onSettled, sectionIndex]);

  const checkpointDate = new Date(checkpoint.checkpointAt);
  const hasError = Boolean(error);

  return (
    <div className="pt-2 pb-6">
      <div className="flex items-center gap-2 py-6">
        <div className="h-px flex-1 bg-border" />
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
          {`CONTAS ACERTADAS • ${formatBrazilDate(
            checkpointDate,
            "dd MMM"
          ).toUpperCase()}`}
        </p>
        <div className="h-px flex-1 bg-border" />
      </div>
      {!expanded ? (
        <div className="pt-2">
          <Button
            type="button"
            variant="outline"
            className="w-full text-primary"
            onClick={onExpand}
            aria-expanded={expanded}
            aria-controls={sectionContentId}
          >
            Mostrar todos os itens
          </Button>
        </div>
      ) : (
        <div id={sectionContentId} className="grid gap-4 pt-2">
          {hasError ? (
            <div className="rounded-xl border bg-white px-4 py-3 text-center text-sm text-muted-foreground">
              <p>Não foi possível carregar este histórico</p>
              <Button
                type="button"
                variant="ghost"
                className="mt-2 text-primary"
                onClick={() => refetch()}
              >
                Tentar novamente
              </Button>
            </div>
          ) : null}
          {!hasError &&
            historyItems.map(item =>
              item.kind === "split"
                ? renderSplitCard(item.split, {
                    animated: false,
                  })
                : renderSettlementCard(item.settlement, {
                    animated: false,
                  })
            )}
          {!hasError && !isLoading && historyItems.length === 0 ? (
            <div className="rounded-xl border bg-white px-4 py-3 text-center text-sm text-muted-foreground">
              Nenhum item neste checkpoint
            </div>
          ) : null}
          {isLoading ? (
            <div className="flex justify-center py-4">
              <Spinner className="h-8 w-8" aria-label="Carregando histórico" />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function GroupExpensesPage() {
  const params = useParams();
  const router = useRouter();
  const groupId = Array.isArray(params?.groupId)
    ? params.groupId[0]
    : params?.groupId;
  const posthog = usePostHog();
  const { toast } = useToast();

  const {
    group,
    isLoading: isLoadingGroup,
    error: groupError,
    refetch: refetchGroup,
  } = useGroup(groupId);
  const { user: currentUser, isLoading: isLoadingCurrentUser } =
    useCurrentUser();
  const {
    splits: currentSplits,
    isLoading: isLoadingCurrentSplits,
    error: currentSplitsError,
    refetch: refetchCurrentSplits,
    fetchNextPage,
    hasMore,
    isFetchingNextPage,
  } = useTransactionSplitsInfinite(groupId, { view: "active" });
  const {
    balances: splitBalances,
    isLoading: isLoadingSplitBalances,
    error: splitBalancesError,
    refetch: refetchSplitBalances,
  } = useTransactionSplitBalances(groupId);
  const {
    checkpoint,
    isLoading: isLoadingCheckpoint,
    error: checkpointError,
    refetch: refetchCheckpoint,
  } = useTransactionSplitCheckpoint(groupId);
  const {
    settlements,
    isLoading: isLoadingSettlements,
    error: settlementsError,
    refetch: refetchSettlements,
  } = useGroupSplitSettlementsWithOptions(groupId, {
    view: "active",
  });
  const { splitIds } = useTransactionSplitIds(
    groupId,
    TRANSACTION_HISTORY_DAYS
  );

  const [groupActionsDrawerOpen, setGroupActionsDrawerOpen] = useState(false);
  const [groupActionsStep, setGroupActionsStep] = useState<
    "menu" | "confirm-leave" | "select-owner"
  >("menu");
  const [nextOwnerUserId, setNextOwnerUserId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerStep, setDrawerStep] = useState<
    "list" | "confirm-history" | "split" | "success"
  >("list");
  const [lastAddedItemsCount, setLastAddedItemsCount] = useState(0);
  const [drawerTransactionType, setDrawerTransactionType] =
    useState<UnifiedTransactionCreditDebitType>("DEBITO");
  const [drawerMode, setDrawerMode] = useState<AddItemDrawerMode>("existing");
  const [splitEntryMode, setSplitEntryMode] =
    useState<AddItemDrawerMode>("existing");
  const [pendingManualTransaction, setPendingManualTransaction] =
    useState<ManualTransactionCreatePayload | null>(null);
  const [creditTabActivated, setCreditTabActivated] = useState(false);
  const manualTransactionForm = useForm<
    ManualTransactionFormValues,
    undefined,
    ManualTransactionSubmitValues
  >({
    defaultValues: buildDefaultManualTransactionFormValues(),
    resolver: manualTransactionResolver,
  });
  const groupDebitEligibleQuery = useGroupEligibleAddItemExpenseTransactions(
    groupId,
    TRANSACTION_HISTORY_DAYS,
    drawerOpen && drawerTransactionType === "DEBITO",
    {
      includeInstallments: true,
      excludeInternalGroupTransfers: false,
    }
  );
  const creditEligibleQuery = useEligibleUnifiedTransactions(
    TRANSACTION_HISTORY_DAYS,
    "CREDITO",
    drawerOpen && creditTabActivated,
    { groupId, includeInstallments: true }
  );
  const { createSplit, isLoading: isCreating } = useCreateTransactionSplit();
  const { deleteSplit, isLoading: isDeletingSplit } =
    useDeleteTransactionSplit();
  const { deleteSettlement, isLoading: isDeletingSettlement } =
    useDeleteSplitSettlement();
  const { leaveGroup, isLoading: isLeavingGroup } = useLeaveGroup();
  const { createSettlement, isLoading: isCreatingSettlement } =
    useCreateSplitSettlement();
  const {
    generateSplitGroupPixCode,
    isLoading: isGeneratingSplitGroupPixCode,
  } = useGenerateSplitGroupPixCode();
  const syncJob = useSyncJobContext();
  const [settleDrawerOpen, setSettleDrawerOpen] = useState(false);
  const [settleStep, setSettleStep] = useState<SettleStep>("hub");
  const [registerSyncAttempt, setRegisterSyncAttempt] = useState(0);
  const [selectedPayMemberId, setSelectedPayMemberId] = useState<string | null>(
    null
  );
  const [pixKeyType, setPixKeyType] = useState<"cpf" | "email">("cpf");
  const [pixCopyField, setPixCopyField] = useState("");
  const [pixCopyJustConfirmed, setPixCopyJustConfirmed] = useState(false);
  const [selectedSettlementTxIds, setSelectedSettlementTxIds] = useState<
    Set<string>
  >(new Set());
  const [selectedRegisterMemberId, setSelectedRegisterMemberId] = useState<
    string | null
  >(null);
  const [registerBatchSummary, setRegisterBatchSummary] = useState<{
    successCount: number;
    failureCount: number;
  } | null>(null);
  const [visibleEligibleCheckpointCount, setVisibleEligibleCheckpointCount] =
    useState(1);
  const [expandedEligibleCheckpointIds, setExpandedEligibleCheckpointIds] =
    useState<Set<string>>(new Set());
  const [revealingEligibleCheckpointIds, setRevealingEligibleCheckpointIds] =
    useState<Set<string>>(new Set());
  const eligibleRevealTimeoutsRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const drawerCloseResetTimeoutRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const eligibleSettlementQuery = useEligibleSplitSettlementPix(
    groupId,
    settleDrawerOpen && settleStep === "register.list"
  );

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingSplitId, setPendingSplitId] = useState<string | null>(null);
  const [pendingSettlementId, setPendingSettlementId] = useState<string | null>(
    null
  );
  const [removeSplitDrawerStep, setRemoveSplitDrawerStep] = useState<
    "confirm" | "confirm-history" | "success"
  >("confirm");
  const [
    removeSplitRequiresHistoryConfirmation,
    setRemoveSplitRequiresHistoryConfirmation,
  ] = useState(false);
  const [showEmptyState, setShowEmptyState] = useState(false);
  const [hasRenderedSplits, setHasRenderedSplits] = useState(false);
  const [activeUserIds, setActiveUserIds] = useState<Set<string>>(new Set());
  const [shareBpsByUserId, setShareBpsByUserId] = useState<
    Record<string, number>
  >({});
  const prefersReducedMotion = useReducedMotion();
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const hasLoadError = Boolean(
    groupError ||
      currentSplitsError ||
      splitBalancesError ||
      checkpointError ||
      settlementsError
  );
  const lastReportedErrorRef = useRef<string | null>(null);
  const registerTerminalHandledRef = useRef(false);
  const registerSyncStartedAttemptRef = useRef(0);
  const registerListReleasedRef = useRef(false);
  const groupErrorMessage =
    groupError instanceof Error ? groupError.message : String(groupError ?? "");
  const currentSplitsErrorMessage =
    currentSplitsError instanceof Error
      ? currentSplitsError.message
      : String(currentSplitsError ?? "");
  const splitBalancesErrorMessage =
    splitBalancesError instanceof Error
      ? splitBalancesError.message
      : String(splitBalancesError ?? "");
  const checkpointErrorMessage =
    checkpointError instanceof Error
      ? checkpointError.message
      : String(checkpointError ?? "");
  const settlementsErrorMessage =
    settlementsError instanceof Error
      ? settlementsError.message
      : String(settlementsError ?? "");
  const loadErrorSignature = `${groupErrorMessage}::${currentSplitsErrorMessage}::${splitBalancesErrorMessage}::${checkpointErrorMessage}::${settlementsErrorMessage}`;

  useEffect(() => {
    if (!hasLoadError) {
      lastReportedErrorRef.current = null;
      return;
    }
    if (lastReportedErrorRef.current === loadErrorSignature) {
      return;
    }
    lastReportedErrorRef.current = loadErrorSignature;
    Sentry.captureMessage("Expense splitting: load group/splits failed", {
      level: "error",
      extra: {
        groupId,
        groupErrorMessage,
        currentSplitsErrorMessage,
        splitBalancesErrorMessage,
        checkpointErrorMessage,
        settlementsErrorMessage,
      },
    });
  }, [
    hasLoadError,
    loadErrorSignature,
    groupId,
    groupErrorMessage,
    currentSplitsErrorMessage,
    splitBalancesErrorMessage,
    checkpointErrorMessage,
    settlementsErrorMessage,
  ]);

  const activeMembers = useMemo(
    () =>
      (group?.members?.filter(member => member.status === "ACTIVE") ?? []).sort(
        (a, b) => compareStringsAscending(a.userId, b.userId)
      ),
    [group]
  );
  const defaultShareBpsByUserId = useMemo(() => {
    if (activeMembers.length === 0) {
      return {};
    }
    const weights = activeMembers.map(member => member.defaultWeight ?? 1);
    const shares = calculateShareBpsFromWeights(weights);
    return Object.fromEntries(
      activeMembers.map((member, index) => [member.userId, shares[index]])
    );
  }, [activeMembers]);
  const hasMinimumMembers = activeMembers.length >= 2;
  const currentMember = activeMembers.find(
    member => member.userId === currentUser?.id
  );
  const isCurrentUserOwner = currentMember?.role === "OWNER";
  const canCurrentUserVoidSplit = useCallback(
    (split: SplitItem) =>
      Boolean(
        currentUser?.id &&
          (isCurrentUserOwner || split.createdByUserId === currentUser.id)
      ),
    [currentUser?.id, isCurrentUserOwner]
  );
  const canCurrentUserDeleteSettlement = useCallback(
    (settlement: SerializedSplitSettlement) =>
      Boolean(
        currentUser?.id &&
          (isCurrentUserOwner || settlement.createdByUserId === currentUser.id)
      ),
    [currentUser?.id, isCurrentUserOwner]
  );
  const remainingActiveMembers = activeMembers.filter(
    member => member.userId !== currentUser?.id
  );
  const GroupIcon = useMemo(() => getGroupIcon(group?.icon), [group?.icon]);
  const hasSplitBalances = splitBalances.transfers.length > 0;
  const hasOutstandingDebt =
    splitBalances.currentUserPayableTransfers.length > 0;
  const latestCheckpointDate = checkpoint.latestCheckpointAt
    ? new Date(checkpoint.latestCheckpointAt)
    : null;
  const checkpoints = checkpoint.checkpoints ?? [];
  const [visibleCheckpointCount, setVisibleCheckpointCount] = useState(1);
  const [expandedCheckpointIds, setExpandedCheckpointIds] = useState<
    Set<string>
  >(new Set());
  const checkpointTimelineSignature = checkpoints
    .map(item => `${item.checkpointAt}:${item.previousCheckpointAt ?? "null"}`)
    .join("|");
  const hasHistoricalSection =
    Boolean(latestCheckpointDate) && checkpoints.length > 0;
  const visibleCheckpoints = checkpoints.slice(0, visibleCheckpointCount);
  const settledEntries = useMemo(() => {
    if (!currentUser?.id) {
      return [];
    }

    return activeMembers
      .filter(member => member.userId !== currentUser.id)
      .map(member => ({
        userId: member.userId,
        name: getDisplayName(member.user),
        email: member.user?.email ?? null,
        imageUrl: member.user?.imageUrl ?? null,
      }));
  }, [activeMembers, currentUser?.id]);
  const showSettledState =
    splitBalances.transfers.length === 0 &&
    (currentSplits.length > 0 || hasHistoricalSection) &&
    settledEntries.length > 0;

  useEffect(() => {
    setVisibleCheckpointCount(1);
    setExpandedCheckpointIds(new Set());
  }, [checkpointTimelineSignature]);
  const groupFeedItems = useMemo(
    () => buildGroupFeedItems(currentSplits, settlements),
    [currentSplits, settlements]
  );

  const transactionsBySelectedType =
    drawerTransactionType === "DEBITO"
      ? groupDebitEligibleQuery.transactions
      : creditEligibleQuery.transactions;
  const isLoadingEligible =
    drawerTransactionType === "DEBITO"
      ? groupDebitEligibleQuery.isLoading
      : creditEligibleQuery.isLoading;
  const eligibleTransactions = useMemo(
    () => transactionsBySelectedType.filter(tx => !splitIds.has(tx.id)),
    [transactionsBySelectedType, splitIds]
  );
  const {
    currentWindowItems: currentWindowEligibleTransactions,
    checkpointSegments: eligibleCheckpointSegments,
  } = useMemo(
    () => buildCheckpointSegments(checkpoints, eligibleTransactions),
    [checkpoints, eligibleTransactions]
  );
  const visibleEligibleCheckpointSegments = useMemo(
    () => eligibleCheckpointSegments.slice(0, visibleEligibleCheckpointCount),
    [eligibleCheckpointSegments, visibleEligibleCheckpointCount]
  );
  const historicalEligibleTransactionIdSet = useMemo(
    () =>
      new Set(
        eligibleCheckpointSegments.flatMap(segment =>
          segment.items.map(item => item.id)
        )
      ),
    [eligibleCheckpointSegments]
  );
  const historicalSettlementEligibleTransactionIdSet = useMemo(() => {
    if (!latestCheckpointDate) {
      return new Set<string>();
    }

    return new Set(
      eligibleSettlementQuery.transactions
        .filter(
          transaction => new Date(transaction.dateTime) <= latestCheckpointDate
        )
        .map(transaction => transaction.id)
    );
  }, [eligibleSettlementQuery.transactions, latestCheckpointDate]);
  useEffect(() => {
    if (drawerOpen) {
      trackEvent(EXPENSE_SPLITTING_EVENTS.drawerOpened, {
        [EXPENSE_SPLITTING_PROPERTIES.groupMemberCount]: activeMembers.length,
        [EXPENSE_SPLITTING_PROPERTIES.hasExistingSplits]:
          currentSplits.length > 0,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.drawerOpened, {
        [EXPENSE_SPLITTING_PROPERTIES.groupMemberCount]: activeMembers.length,
        [EXPENSE_SPLITTING_PROPERTIES.hasExistingSplits]:
          currentSplits.length > 0,
      });
    }
  }, [drawerOpen, activeMembers.length, currentSplits.length, posthog]);

  useEffect(() => {
    if (drawerOpen) {
      if (drawerCloseResetTimeoutRef.current) {
        clearTimeout(drawerCloseResetTimeoutRef.current);
        drawerCloseResetTimeoutRef.current = null;
      }
      return;
    }

    drawerCloseResetTimeoutRef.current = setTimeout(() => {
      setSelectedIds(new Set());
      setDrawerStep("list");
      setDrawerMode("existing");
      setSplitEntryMode("existing");
      setPendingManualTransaction(null);
      manualTransactionForm.reset(buildDefaultManualTransactionFormValues());
      setDrawerTransactionType("DEBITO");
      setCreditTabActivated(false);
      setActiveUserIds(new Set());
      setShareBpsByUserId({});
      setVisibleEligibleCheckpointCount(1);
      setExpandedEligibleCheckpointIds(new Set());
      setRevealingEligibleCheckpointIds(new Set());
      Object.values(eligibleRevealTimeoutsRef.current).forEach(timeoutId =>
        clearTimeout(timeoutId)
      );
      eligibleRevealTimeoutsRef.current = {};
      drawerCloseResetTimeoutRef.current = null;
    }, 250);

    return () => {
      if (drawerCloseResetTimeoutRef.current) {
        clearTimeout(drawerCloseResetTimeoutRef.current);
        drawerCloseResetTimeoutRef.current = null;
      }
    };
  }, [drawerOpen, manualTransactionForm]);

  useEffect(() => {
    if (drawerStep !== "list") {
      setVisibleEligibleCheckpointCount(1);
      setExpandedEligibleCheckpointIds(new Set());
      setRevealingEligibleCheckpointIds(new Set());
      Object.values(eligibleRevealTimeoutsRef.current).forEach(timeoutId =>
        clearTimeout(timeoutId)
      );
      eligibleRevealTimeoutsRef.current = {};
    }
  }, [drawerStep]);

  useEffect(() => {
    setVisibleEligibleCheckpointCount(1);
    setExpandedEligibleCheckpointIds(new Set());
    setRevealingEligibleCheckpointIds(new Set());
    Object.values(eligibleRevealTimeoutsRef.current).forEach(timeoutId =>
      clearTimeout(timeoutId)
    );
    eligibleRevealTimeoutsRef.current = {};
  }, [checkpointTimelineSignature, drawerTransactionType]);

  useEffect(() => {
    return () => {
      if (drawerCloseResetTimeoutRef.current) {
        clearTimeout(drawerCloseResetTimeoutRef.current);
        drawerCloseResetTimeoutRef.current = null;
      }
      Object.values(eligibleRevealTimeoutsRef.current).forEach(timeoutId =>
        clearTimeout(timeoutId)
      );
      eligibleRevealTimeoutsRef.current = {};
    };
  }, []);

  useEffect(() => {
    if (!groupActionsDrawerOpen) {
      setGroupActionsStep("menu");
      setNextOwnerUserId(null);
    }
  }, [groupActionsDrawerOpen]);

  useEffect(() => {
    if (!settleDrawerOpen) {
      setSettleStep("hub");
      setRegisterSyncAttempt(0);
      registerTerminalHandledRef.current = false;
      registerSyncStartedAttemptRef.current = 0;
      registerListReleasedRef.current = false;
      setSelectedPayMemberId(null);
      setSelectedRegisterMemberId(null);
      setPixKeyType("cpf");
      setPixCopyField("");
      setSelectedSettlementTxIds(new Set());
      setRegisterBatchSummary(null);
    }
  }, [settleDrawerOpen]);

  const openRegisterSettlementFlow = useCallback(() => {
    setSelectedSettlementTxIds(new Set());
    setSelectedRegisterMemberId(null);
    setRegisterBatchSummary(null);
    registerTerminalHandledRef.current = false;
    registerListReleasedRef.current = false;
    setRegisterSyncAttempt(current => current + 1);
    setSettleStep("register.syncing");
  }, []);

  useEffect(() => {
    if (
      !settleDrawerOpen ||
      settleStep !== "register.syncing" ||
      registerSyncAttempt === 0 ||
      registerSyncStartedAttemptRef.current === registerSyncAttempt
    ) {
      return;
    }

    registerTerminalHandledRef.current = false;
    registerSyncStartedAttemptRef.current = registerSyncAttempt;
    let isActive = true;
    void syncJob.start().catch(async error => {
      if (!isActive) {
        return;
      }

      await eligibleSettlementQuery.refetch();
      setSettleStep("register.list");
      toast({
        title: "Não foi possível sincronizar agora",
        description: getSyncStartErrorMessage(error),
        variant: "destructive",
      });
    });

    return () => {
      isActive = false;
    };
  }, [
    registerSyncAttempt,
    settleDrawerOpen,
    settleStep,
    syncJob.jobId,
    syncJob.start,
    syncJob.status,
    toast,
    eligibleSettlementQuery.refetch,
  ]);

  useEffect(() => {
    if (
      !settleDrawerOpen ||
      settleStep !== "register.syncing" ||
      registerListReleasedRef.current
    ) {
      return;
    }

    if (syncJob.step !== "categorization-enqueued") {
      return;
    }

    registerListReleasedRef.current = true;
    void eligibleSettlementQuery.refetch().finally(() => {
      setSettleStep("register.list");
    });
  }, [
    eligibleSettlementQuery.refetch,
    settleDrawerOpen,
    settleStep,
    syncJob.step,
  ]);

  useEffect(() => {
    if (!settleDrawerOpen || settleStep !== "register.syncing") {
      return;
    }
    if (registerTerminalHandledRef.current) {
      return;
    }
    if (!isTerminalSyncStatus(syncJob.status)) {
      return;
    }

    registerTerminalHandledRef.current = true;
    void eligibleSettlementQuery.refetch().finally(() => {
      setSettleStep("register.list");
      if (syncJob.status === "ERROR" || syncJob.status === "CANCELED") {
        toast({
          title: "Sincronização não concluída",
          description:
            "Não conseguimos concluir a sincronização das transações. Você pode tentar novamente.",
          variant: "destructive",
        });
      }
    });
  }, [
    eligibleSettlementQuery.refetch,
    settleDrawerOpen,
    settleStep,
    syncJob.status,
    toast,
  ]);

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    if (drawerTransactionType === "CREDITO") {
      setCreditTabActivated(true);
    }
  }, [drawerOpen, drawerTransactionType]);

  useEffect(() => {
    const nextManualType = TOGGLE_VALUE_TO_MANUAL_TYPE[drawerTransactionType];
    if (manualTransactionForm.getValues("type") === nextManualType) {
      return;
    }

    manualTransactionForm.setValue("type", nextManualType, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: false,
    });
    manualTransactionForm.setValue("category", "", {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: false,
    });
  }, [drawerTransactionType, manualTransactionForm]);

  useEffect(() => {
    if (isLoadingCurrentSplits || isLoadingSettlements) {
      return;
    }
    const hasItems = currentSplits.length > 0 || settlements.length > 0;
    if (hasItems) {
      setHasRenderedSplits(true);
      setShowEmptyState(false);
    } else if (!hasRenderedSplits || prefersReducedMotion) {
      setShowEmptyState(true);
    }
  }, [
    currentSplits.length,
    isLoadingCurrentSplits,
    settlements.length,
    isLoadingSettlements,
    prefersReducedMotion,
    hasRenderedSplits,
  ]);

  useEffect(() => {
    if (!hasMore || isFetchingNextPage) {
      return;
    }
    const target = loadMoreRef.current;
    if (!target) {
      return;
    }
    const rootMarginPx = 250;
    const root = getScrollRoot(target);
    let lastFetchAttemptAt = 0;
    const maybeFetchNextPage = () => {
      if (
        shouldLoadMoreOnViewport({
          target,
          root,
          rootMarginPx,
        })
      ) {
        const now = Date.now();
        if (now - lastFetchAttemptAt < 500) {
          return;
        }
        lastFetchAttemptAt = now;
        fetchNextPage();
      }
    };
    const visualViewport = window.visualViewport;
    const animationFrameIds: number[] = [];
    const timeoutIds: number[] = [];
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            scheduleViewportChecks();
          });
    const scheduleViewportChecks = () => {
      maybeFetchNextPage();

      let remainingAnimationFrames = 3;
      const runAnimationFrameCheck = () => {
        if (remainingAnimationFrames <= 0) {
          return;
        }
        maybeFetchNextPage();
        remainingAnimationFrames -= 1;
        if (remainingAnimationFrames > 0) {
          animationFrameIds.push(
            window.requestAnimationFrame(runAnimationFrameCheck)
          );
        }
      };

      animationFrameIds.push(window.requestAnimationFrame(runAnimationFrameCheck));

      [120, 300].forEach(delayMs => {
        timeoutIds.push(window.setTimeout(maybeFetchNextPage, delayMs));
      });
    };

    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            entries => {
              if (entries.some(entry => entry.isIntersecting)) {
                maybeFetchNextPage();
              }
            },
            {
              root,
              rootMargin: `${rootMarginPx}px`,
            }
          );

    observer?.observe(target);
    window.addEventListener("scroll", maybeFetchNextPage, {
      passive: true,
    });
    document.addEventListener("scroll", maybeFetchNextPage, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", maybeFetchNextPage);
    visualViewport?.addEventListener("resize", maybeFetchNextPage);
    visualViewport?.addEventListener("scroll", maybeFetchNextPage);
    const pollingIntervalId = window.setInterval(maybeFetchNextPage, 400);
    if (root instanceof Element) {
      root.addEventListener("scroll", maybeFetchNextPage, {
        passive: true,
      });
    }
    resizeObserver?.observe(target);
    if (root instanceof Element) {
      resizeObserver?.observe(root);
    } else {
      resizeObserver?.observe(document.documentElement);
      resizeObserver?.observe(document.body);
    }
    scheduleViewportChecks();
    return () => {
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("scroll", maybeFetchNextPage);
      document.removeEventListener("scroll", maybeFetchNextPage, true);
      window.removeEventListener("resize", maybeFetchNextPage);
      visualViewport?.removeEventListener("resize", maybeFetchNextPage);
      visualViewport?.removeEventListener("scroll", maybeFetchNextPage);
      window.clearInterval(pollingIntervalId);
      animationFrameIds.forEach(animationFrameId => {
        window.cancelAnimationFrame(animationFrameId);
      });
      timeoutIds.forEach(timeoutId => {
        window.clearTimeout(timeoutId);
      });
      if (root instanceof Element) {
        root.removeEventListener("scroll", maybeFetchNextPage);
      }
    };
  }, [fetchNextPage, hasMore, isFetchingNextPage]);

  const toggleSelection = (transactionId: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(transactionId)) {
        next.delete(transactionId);
      } else {
        next.add(transactionId);
      }
      return next;
    });
  };

  const toggleDrawerMode = () => {
    setDrawerMode(currentMode => {
      const nextMode = currentMode === "existing" ? "manual" : "existing";
      if (nextMode === "manual") {
        setSelectedIds(new Set());
      }
      return nextMode;
    });
  };

  const totalShareBps = useMemo(() => {
    if (activeUserIds.size === 0) {
      return 0;
    }
    return Array.from(activeUserIds).reduce((sum, userId) => {
      return sum + (shareBpsByUserId[userId] ?? 0);
    }, 0);
  }, [activeUserIds, shareBpsByUserId]);
  const participantsForSplit = useMemo(() => {
    return activeMembers
      .filter(member => activeUserIds.has(member.userId))
      .map(member => ({
        userId: member.userId,
        shareBps: shareBpsByUserId[member.userId] ?? 0,
      }))
      .filter(participant => participant.shareBps > 0);
  }, [activeMembers, activeUserIds, shareBpsByUserId]);
  const currentPayerUserId = currentUser?.id ?? null;
  const splitValidation = useMemo(() => {
    if (!currentPayerUserId) {
      return { isValid: false, message: null };
    }

    if (participantsForSplit.length === 0) {
      return {
        isValid: false,
        message: "Selecione pelo menos 1 participante para dividir.",
      };
    }

    if (totalShareBps !== TOTAL_BASIS_POINTS) {
      return {
        isValid: false,
        message: "A soma dos percentuais precisa ser 100%.",
      };
    }

    if (participantsForSplit.length === 1) {
      const onlyParticipant = participantsForSplit[0];
      if (drawerTransactionType === "CREDITO") {
        return {
          isValid: false,
          message:
            "Transações de crédito precisam de mais de um participante com percentual maior que 0.",
        };
      }

      if (onlyParticipant?.userId === currentPayerUserId) {
        return {
          isValid: false,
          message:
            "Esse split não gera valor a acertar. Selecione outra pessoa ou inclua mais participantes.",
        };
      }
    }

    return { isValid: true, message: null };
  }, [
    currentPayerUserId,
    drawerTransactionType,
    participantsForSplit,
    totalShareBps,
  ]);
  const canConfirmSplit = splitValidation.isValid;
  const splitValidationMessage = splitValidation.message;

  const parsePercentToBps = (rawValue: string) => {
    const cleaned = rawValue.replace("%", "").trim();
    if (!cleaned) {
      return null;
    }
    const normalized = cleaned.replace(",", ".");
    const parsed = Number(normalized);
    if (Number.isNaN(parsed)) {
      return null;
    }
    const clamped = Math.min(Math.max(parsed, 0), 100);
    return Math.round(clamped * 100);
  };

  const startSplitDefinition = useCallback(
    (entryMode: AddItemDrawerMode) => {
      setShareBpsByUserId(defaultShareBpsByUserId);
      setActiveUserIds(new Set(activeMembers.map(member => member.userId)));
      setSplitEntryMode(entryMode);
      setDrawerStep("split");
    },
    [defaultShareBpsByUserId, activeMembers]
  );

  const handleValidManualTransaction = (
    values: ManualTransactionSubmitValues
  ) => {
    const payload = buildManualTransactionPayload(values);
    setPendingManualTransaction(payload);

    const manualTransactionDate = new Date(payload.dateTime);
    if (latestCheckpointDate && manualTransactionDate <= latestCheckpointDate) {
      setSplitEntryMode("manual");
      setDrawerStep("confirm-history");
      return;
    }

    startSplitDefinition("manual");
  };

  const handleProceedToSplit = () => {
    if (!groupId) {
      return;
    }
    if (!hasMinimumMembers) {
      toast({
        title: "Grupo inválido",
        description:
          "Para dividir itens, o grupo precisa ter pelo menos 2 membros ativos.",
        variant: "destructive",
      });
      return;
    }

    if (drawerMode === "manual") {
      void manualTransactionForm.handleSubmit(handleValidManualTransaction)();
      return;
    }

    const selected = Array.from(selectedIds);
    if (selected.length === 0) {
      return;
    }

    const hasHistoricalSelection = selected.some(transactionId =>
      historicalEligibleTransactionIdSet.has(transactionId)
    );
    if (hasHistoricalSelection) {
      setDrawerStep("confirm-history");
      return;
    }

    startSplitDefinition("existing");
  };

  const handleConfirmHistoricalSelection = useCallback(() => {
    startSplitDefinition(splitEntryMode);
  }, [splitEntryMode, startSplitDefinition]);

  const handleBackFromSplit = useCallback(() => {
    setDrawerMode(splitEntryMode);
    setDrawerStep("list");
  }, [splitEntryMode]);

  const applyEvenSplit = useCallback(
    (nextActiveIds: Set<string>) => {
      const activeIds = sortUserIdsAscending(nextActiveIds);
      if (activeIds.length === 0) {
        const nextShares: Record<string, number> = {};
        activeMembers.forEach(member => {
          nextShares[member.userId] = 0;
        });
        setShareBpsByUserId(nextShares);
        return;
      }
      const shares = calculateShareBpsFromWeights(activeIds.map(() => 1));
      const nextShares: Record<string, number> = {};
      activeMembers.forEach(member => {
        const index = activeIds.indexOf(member.userId);
        nextShares[member.userId] = index >= 0 ? shares[index] : 0;
      });
      setShareBpsByUserId(nextShares);
    },
    [activeMembers]
  );

  const handleToggleMember = useCallback(
    (userId: string) => {
      setActiveUserIds(prev => {
        const next = new Set(prev);
        if (next.has(userId)) {
          next.delete(userId);
        } else {
          next.add(userId);
        }
        applyEvenSplit(next);
        return next;
      });
    },
    [applyEvenSplit]
  );

  const handleShareChange = (userId: string, rawValue: string) => {
    const parsed = parsePercentToBps(rawValue);
    setShareBpsByUserId(prev => {
      const next = { ...prev };
      if (parsed === null) {
        next[userId] = 0;
        return next;
      }
      const clamped = Math.min(parsed, TOTAL_BASIS_POINTS);
      const isTwoActive = activeUserIds.size === 2 && activeUserIds.has(userId);
      if (isTwoActive) {
        const [first, second] = Array.from(activeUserIds);
        const otherUserId = first === userId ? second : first;
        next[userId] = clamped;
        next[otherUserId] = Math.max(TOTAL_BASIS_POINTS - clamped, 0);
        return next;
      }
      const remaining = Object.entries(prev).reduce((sum, [id, value]) => {
        if (id === userId || !activeUserIds.has(id)) {
          return sum;
        }
        return sum + value;
      }, 0);
      const maxShare = Math.max(TOTAL_BASIS_POINTS - remaining, 0);
      next[userId] = Math.min(clamped, maxShare);
      return next;
    });
  };

  const handleShareBlur = (userId: string, rawValue: string) => {
    const parsed = parsePercentToBps(rawValue);
    const currentShare = parsed ?? 0;
    if (currentShare !== 0) {
      if (activeUserIds.size === 2 && activeUserIds.has(userId)) {
        const [first, second] = Array.from(activeUserIds);
        const otherUserId = first === userId ? second : first;
        const otherShare = Math.max(TOTAL_BASIS_POINTS - currentShare, 0);
        setShareBpsByUserId(prev => ({
          ...prev,
          [userId]: currentShare,
          [otherUserId]: otherShare,
        }));
      }
      return;
    }
    if (!activeUserIds.has(userId)) {
      return;
    }
    const next = new Set(activeUserIds);
    next.delete(userId);
    setActiveUserIds(next);
    applyEvenSplit(next);
  };

  const handleConfirmSplit = async () => {
    if (!groupId) {
      return;
    }
    const selected = Array.from(selectedIds);
    if (splitEntryMode === "existing" && selected.length === 0) {
      return;
    }
    if (splitEntryMode === "manual" && !pendingManualTransaction) {
      return;
    }
    if (!splitValidation.isValid) {
      if (splitValidation.message) {
        toast({
          title: "Divisão inválida",
          description: splitValidation.message,
          variant: "destructive",
        });
      }
      return;
    }

    const participants = participantsForSplit;
    const selectedCount = splitEntryMode === "manual" ? 1 : selected.length;
    const changedMemberCount = activeMembers.reduce((sum, member) => {
      const currentShare = shareBpsByUserId[member.userId] ?? 0;
      const defaultShare = defaultShareBpsByUserId[member.userId] ?? 0;
      return currentShare !== defaultShare ? sum + 1 : sum;
    }, 0);
    const hasCustomSplit = changedMemberCount > 0;
    const hasZeroShare = activeMembers.some(
      member => (shareBpsByUserId[member.userId] ?? 0) === 0
    );

    if (hasCustomSplit) {
      trackEvent(EXPENSE_SPLITTING_EVENTS.customSplitSet, {
        [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
        [EXPENSE_SPLITTING_PROPERTIES.memberCount]: activeMembers.length,
        [EXPENSE_SPLITTING_PROPERTIES.totalShareBps]: TOTAL_BASIS_POINTS,
        [EXPENSE_SPLITTING_PROPERTIES.hasZeroShare]: hasZeroShare,
        [EXPENSE_SPLITTING_PROPERTIES.changedMemberCount]: changedMemberCount,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.customSplitSet, {
        [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
        [EXPENSE_SPLITTING_PROPERTIES.memberCount]: activeMembers.length,
        [EXPENSE_SPLITTING_PROPERTIES.totalShareBps]: TOTAL_BASIS_POINTS,
        [EXPENSE_SPLITTING_PROPERTIES.hasZeroShare]: hasZeroShare,
        [EXPENSE_SPLITTING_PROPERTIES.changedMemberCount]: changedMemberCount,
      });
    }

    Sentry.addBreadcrumb({
      category: "expense_splitting",
      message: "Split creation started",
      level: "info",
      data: {
        selected_count: selectedCount,
        source: splitEntryMode,
        group_member_count: activeMembers.length,
        existing_splits_count: currentSplits.length,
      },
    });

    trackEvent(EXPENSE_SPLITTING_EVENTS.createStarted, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
      [EXPENSE_SPLITTING_PROPERTIES.source]: splitEntryMode,
    });
    posthog?.capture(EXPENSE_SPLITTING_EVENTS.createStarted, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
      [EXPENSE_SPLITTING_PROPERTIES.source]: splitEntryMode,
    });

    const splitCreationResults = await Promise.allSettled(
      splitEntryMode === "manual"
        ? [
            createSplit({
              source: "manual",
              groupId,
              manualTransaction: pendingManualTransaction!,
              participants,
            }),
          ]
        : selected.map((unifiedTransactionId, index) => {
            Sentry.addBreadcrumb({
              category: "expense_splitting",
              message: "Creating split for selected transaction",
              level: "info",
              data: {
                selected_count: selected.length,
                remaining_count: selected.length - index,
              },
            });
            return createSplit({
              source: "existing",
              unifiedTransactionId,
              groupId,
              participants,
            });
          })
    );
    const firstErrorResult = splitCreationResults.find(
      result => result.status === "rejected"
    );

    if (firstErrorResult?.status === "rejected") {
      const error = firstErrorResult.reason;
      const message =
        error instanceof Error ? error.message : "Erro desconhecido";
      const errorKind = classifyErrorKind({
        code: (error as { code?: string }).code,
        message,
      });

      trackEvent(EXPENSE_SPLITTING_EVENTS.createFailed, {
        [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
        [EXPENSE_SPLITTING_PROPERTIES.source]: splitEntryMode,
        [EXPENSE_SPLITTING_PROPERTIES.errorKind]: errorKind,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.createFailed, {
        [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
        [EXPENSE_SPLITTING_PROPERTIES.source]: splitEntryMode,
        [EXPENSE_SPLITTING_PROPERTIES.errorKind]: errorKind,
      });

      if (errorKind === "unknown") {
        // Add non-PII context for debugging
        Sentry.addBreadcrumb({
          category: "expense_splitting",
          message: "Split creation failed with unknown error",
          level: "error",
          data: {
            selected_count: selectedCount,
            source: splitEntryMode,
            existing_splits_count: currentSplits.length,
          },
        });
        hashString(groupId).then(hashedGroupId => {
          Sentry.captureException(error, {
            tags: {
              action: "create_split",
              group_id_hash: hashedGroupId,
            },
            extra: {
              selected_count: selectedCount,
              source: splitEntryMode,
              total_eligible_transactions: eligibleTransactions.length,
              existing_splits_count: currentSplits.length,
              group_member_count: activeMembers.length,
            },
          });
        });
      }

      toast({
        title: "Não foi possível dividir",
        description: message,
        variant: "destructive",
      });
      return;
    }

    trackEvent(EXPENSE_SPLITTING_EVENTS.createSuccess, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
      [EXPENSE_SPLITTING_PROPERTIES.source]: splitEntryMode,
    });
    posthog?.capture(EXPENSE_SPLITTING_EVENTS.createSuccess, {
      [EXPENSE_SPLITTING_PROPERTIES.selectedCount]: selectedCount,
      [EXPENSE_SPLITTING_PROPERTIES.source]: splitEntryMode,
    });

    setLastAddedItemsCount(selectedCount);
    setSelectedIds(new Set());
    setPendingManualTransaction(null);
    setDrawerStep("success");
  };

  const handleUndoSplit = async (splitId: string) => {
    try {
      Sentry.addBreadcrumb({
        category: "expense_splitting",
        message: "Split void requested",
        level: "info",
        data: {
          existing_splits_count: currentSplits.length,
          group_member_count: activeMembers.length,
        },
      });
      trackEvent(EXPENSE_SPLITTING_EVENTS.voidConfirmed, {
        [EXPENSE_SPLITTING_PROPERTIES.hadConfirmation]: true,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.voidConfirmed, {
        [EXPENSE_SPLITTING_PROPERTIES.hadConfirmation]: true,
      });

      await deleteSplit(splitId);

      trackEvent(EXPENSE_SPLITTING_EVENTS.voidSuccess, {
        [EXPENSE_SPLITTING_PROPERTIES.hadConfirmation]: true,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.voidSuccess, {
        [EXPENSE_SPLITTING_PROPERTIES.hadConfirmation]: true,
      });
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erro desconhecido";
      const errorKind = classifyErrorKind({
        code: (error as { code?: string }).code,
        message,
      });

      Sentry.addBreadcrumb({
        category: "expense_splitting",
        message: "Split void failed",
        level: "error",
        data: {
          error_kind: errorKind,
          existing_splits_count: currentSplits.length,
        },
      });

      trackEvent(EXPENSE_SPLITTING_EVENTS.voidFailed, {
        [EXPENSE_SPLITTING_PROPERTIES.errorKind]: errorKind,
      });
      posthog?.capture(EXPENSE_SPLITTING_EVENTS.voidFailed, {
        [EXPENSE_SPLITTING_PROPERTIES.errorKind]: errorKind,
      });

      if (errorKind === "unknown") {
        // Add non-PII context for debugging
        hashString(groupId).then(hashedGroupId => {
          Sentry.captureException(error, {
            tags: {
              action: "void_split",
              group_id_hash: hashedGroupId,
            },
            extra: {
              existing_splits_count: currentSplits.length,
              group_member_count: activeMembers.length,
            },
          });
        });
      }
      toast({
        title: "Não foi possível desfazer",
        description: message,
        variant: "destructive",
      });
      return false;
    }
  };

  const handleConfirmRemoveSplit = async () => {
    if (!pendingSplitId) {
      return;
    }
    const wasRemoved = await handleUndoSplit(pendingSplitId);
    if (wasRemoved) {
      setRemoveSplitDrawerStep("success");
    }
  };

  const handleRemoveSettlement = async (settlementId: string) => {
    try {
      await deleteSettlement(settlementId);
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erro desconhecido";
      toast({
        title: "Não foi possível remover",
        description: message,
        variant: "destructive",
      });
      return false;
    }
  };

  const handleConfirmRemoveSettlement = async () => {
    if (!pendingSettlementId) {
      return;
    }
    const wasRemoved = await handleRemoveSettlement(pendingSettlementId);
    if (wasRemoved) {
      setRemoveSplitDrawerStep("success");
    }
  };

  const executePendingRemove = async () => {
    if (pendingSettlementId) {
      await handleConfirmRemoveSettlement();
      return;
    }

    await handleConfirmRemoveSplit();
  };

  const handleProceedRemoveConfirmation = async () => {
    if (removeSplitRequiresHistoryConfirmation) {
      setRemoveSplitDrawerStep("confirm-history");
      return;
    }

    await executePendingRemove();
  };

  const handleConfirmHistoricalRemove = async () => {
    await executePendingRemove();
  };

  const handleDrawerTransactionTypeChange = useCallback(
    (value: UnifiedTransactionCreditDebitType) => {
      if (value === drawerTransactionType) {
        return;
      }

      setDrawerTransactionType(value);
      setSelectedIds(new Set());
      setVisibleEligibleCheckpointCount(1);
      setExpandedEligibleCheckpointIds(new Set());
      setRevealingEligibleCheckpointIds(new Set());
      Object.values(eligibleRevealTimeoutsRef.current).forEach(timeoutId =>
        clearTimeout(timeoutId)
      );
      eligibleRevealTimeoutsRef.current = {};
    },
    [drawerTransactionType]
  );

  const handleSettleBack = useCallback(() => {
    setSettleStep(prev => {
      if (prev === "pay.pix") {
        return "pay.selectMember";
      }
      if (
        prev === "pay.selectMember" ||
        prev === "register.syncing" ||
        prev === "register.list"
      ) {
        return "hub";
      }
      if (prev === "register.selectMember") {
        return "register.list";
      }
      if (prev === "register.confirmHistorical") {
        return "register.selectMember";
      }
      if (prev === "register.success") {
        return "register.list";
      }
      return "hub";
    });
  }, []);

  const commitRegisterSettlement = useCallback(async () => {
    if (
      !groupId ||
      !selectedRegisterMemberId ||
      selectedSettlementTxIds.size === 0
    ) {
      return;
    }

    const selectedTransactionIds = Array.from(selectedSettlementTxIds);
    const results = await Promise.allSettled(
      selectedTransactionIds.map(unifiedTransactionId =>
        createSettlement({
          groupId,
          unifiedTransactionId,
          recipientUserId: selectedRegisterMemberId,
        })
      )
    );

    const successfulIds: string[] = [];
    const failedIds: string[] = [];
    const failedUnknownErrors: unknown[] = [];
    let firstFailureReason: unknown = null;

    results.forEach((result, index) => {
      const transactionId = selectedTransactionIds[index];
      if (result.status === "fulfilled") {
        successfulIds.push(transactionId);
        return;
      }

      failedIds.push(transactionId);
      if (!firstFailureReason) {
        firstFailureReason = result.reason;
      }
      const message =
        result.reason instanceof Error
          ? result.reason.message
          : "Erro ao registrar pagamento";
      const errorKind = classifyErrorKind({
        code: (result.reason as { code?: string } | null)?.code,
        message,
      });
      if (errorKind === "unknown") {
        failedUnknownErrors.push(result.reason);
      }
    });

    console.info("[split-settlements] register batch completed", {
      groupId,
      selectedCount: selectedTransactionIds.length,
      successCount: successfulIds.length,
      failureCount: failedIds.length,
    });

    if (failedUnknownErrors.length > 0) {
      Sentry.captureException(failedUnknownErrors[0], {
        tags: { action: "register_settlement_batch" },
        extra: {
          groupId,
          selectedCount: selectedTransactionIds.length,
          successCount: successfulIds.length,
          failureCount: failedIds.length,
        },
      });
    }

    setSelectedSettlementTxIds(new Set(failedIds));
    setRegisterBatchSummary({
      successCount: successfulIds.length,
      failureCount: failedIds.length,
    });

    if (successfulIds.length > 0) {
      setSettleStep("register.success");
      if (failedIds.length > 0) {
        toast({
          title: "Registro parcial concluído",
          description: `${successfulIds.length} ${successfulIds.length === 1 ? "pagamento registrado" : "pagamentos registrados"} e ${failedIds.length} ${failedIds.length === 1 ? "falha" : "falhas"}.`,
          variant: "destructive",
        });
      }
      return;
    }

    if (failedIds.length > 0) {
      toast({
        title: "Não foi possível registrar",
        description: `${failedIds.length} ${failedIds.length === 1 ? "pagamento não pôde ser registrado" : "pagamentos não puderam ser registrados"}. ${getSettlementRegisterErrorMessage(
          firstFailureReason
        )}`,
        variant: "destructive",
      });
      return;
    }

    toast({
      title: "Não foi possível registrar",
      description: "Nenhum pagamento foi registrado",
      variant: "destructive",
    });
  }, [
    createSettlement,
    groupId,
    selectedRegisterMemberId,
    selectedSettlementTxIds,
    toast,
  ]);

  const handleProceedToRegisterMemberSelection = useCallback(() => {
    if (selectedSettlementTxIds.size === 0) {
      return;
    }

    setSelectedRegisterMemberId(null);
    setSettleStep("register.selectMember");
  }, [selectedSettlementTxIds.size]);

  const handleConfirmRegisterMemberSelection = useCallback(async () => {
    if (selectedSettlementTxIds.size === 0 || !selectedRegisterMemberId) {
      return;
    }

    const hasHistoricalSelection = Array.from(selectedSettlementTxIds).some(
      transactionId =>
        historicalSettlementEligibleTransactionIdSet.has(transactionId)
    );

    if (hasHistoricalSelection) {
      setSettleStep("register.confirmHistorical");
      return;
    }

    await commitRegisterSettlement();
  }, [
    commitRegisterSettlement,
    historicalSettlementEligibleTransactionIdSet,
    selectedRegisterMemberId,
    selectedSettlementTxIds,
  ]);

  const handleCopyPixCode = useCallback(() => {
    const copyValue = pixCopyField.trim();
    if (!copyValue) {
      return;
    }
    if (!navigator.clipboard?.writeText) {
      toast({
        title: "Não foi possível copiar o código Pix",
        variant: "destructive",
      });
      return;
    }

    void navigator.clipboard
      .writeText(copyValue)
      .then(() => {
        setPixCopyJustConfirmed(true);
        if (pixCopyFeedbackTimeoutRef.current) {
          clearTimeout(pixCopyFeedbackTimeoutRef.current);
        }
        pixCopyFeedbackTimeoutRef.current = setTimeout(() => {
          setPixCopyJustConfirmed(false);
          pixCopyFeedbackTimeoutRef.current = null;
        }, 1500);
        toast({
          variant: "success",
          title: "Código Pix copiado",
          description: "Cole no app do banco para pagar",
        });
      })
      .catch(() => {
        toast({
          title: "Não foi possível copiar o código Pix",
          variant: "destructive",
        });
      });
  }, [pixCopyField, toast]);

  const handleOpenLeaveFlow = useCallback(() => {
    setGroupActionsStep("confirm-leave");
  }, []);

  const handleLeaveGroup = useCallback(
    async (ownerUserId?: string) => {
      if (!groupId || !currentUser?.id) {
        return;
      }

      try {
        Sentry.addBreadcrumb({
          category: "expense_splitting",
          message: "Group leave requested",
          level: "info",
          data: {
            has_next_owner: Boolean(ownerUserId),
            user_role: isCurrentUserOwner ? "OWNER" : "MEMBER",
            group_member_count: activeMembers.length,
          },
        });

        await leaveGroup({
          groupId,
          userId: currentUser.id,
          nextOwnerUserId: ownerUserId,
        });

        setNextOwnerUserId(null);
        router.replace("/split-group?leaveSuccess=1");
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Erro desconhecido";
        const errorKind = classifyErrorKind({
          code: (error as { code?: string }).code,
          message,
        });

        if (errorKind === "unknown") {
          hashString(groupId).then(hashedGroupId => {
            Sentry.captureException(error, {
              tags: {
                action: ownerUserId
                  ? "transfer_owner_and_leave"
                  : "leave_group",
                group_id_hash: hashedGroupId,
              },
              extra: {
                user_role: isCurrentUserOwner ? "OWNER" : "MEMBER",
                group_member_count: activeMembers.length,
              },
            });
          });
        }

        toast({
          title: "Não foi possível sair do grupo",
          description: message,
          variant: "destructive",
        });
      }
    },
    [
      activeMembers.length,
      currentUser?.id,
      groupId,
      isCurrentUserOwner,
      leaveGroup,
      router,
      toast,
    ]
  );

  const {
    contentTransition,
    exitTransition,
    listItemTransition,
    listItemExitTransition,
    toggleContentTransition,
    toggleContentExitTransition,
  } = useMemo(() => {
    if (prefersReducedMotion) {
      return {
        contentTransition: { duration: 0 },
        exitTransition: { duration: 0 },
        listItemTransition: { duration: 0 },
        listItemExitTransition: { duration: 0 },
        toggleContentTransition: { duration: 0 },
        toggleContentExitTransition: { duration: 0 },
      };
    }

    return {
      contentTransition: { type: "spring", duration: 0.45, bounce: 0.25 },
      exitTransition: { duration: 0.25 },
      listItemTransition: { type: "spring", stiffness: 520, damping: 42 },
      listItemExitTransition: { duration: 0.22, ease: "easeInOut" },
      toggleContentTransition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
      toggleContentExitTransition: { duration: 0.16, ease: [0.4, 0, 1, 1] },
    };
  }, [prefersReducedMotion]);
  const successIcon = (
    <motion.div
      className="relative"
      initial={{
        opacity: 0,
        scale: prefersReducedMotion ? 1 : 0.85,
      }}
      animate={{
        opacity: 1,
        scale: prefersReducedMotion ? 1 : [0.85, 1.08, 1],
        transition: prefersReducedMotion
          ? { duration: 0 }
          : { type: "spring", stiffness: 260, damping: 16, delay: 0.05 },
      }}
    >
      {!prefersReducedMotion && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute -inset-2 rounded-full bg-emerald-500/15"
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{
            opacity: [0, 0.5, 0],
            scale: [0.7, 1.15, 1.25],
            transition: { duration: 0.6, ease: "easeOut" },
          }}
        />
      )}
      <CheckCircle className="relative h-6 w-6 text-emerald-600" aria-hidden />
    </motion.div>
  );
  const balanceIndicatorSkeleton = (
    <div className="space-y-6">
      {Array.from({ length: 1 }).map((_, index) => (
        <div key={`balance-skeleton-${index}`} className="space-y-5 pt-4">
          <div className="flex items-center justify-center gap-2">
            <Skeleton className="h-5 w-5 rounded-full" />
            <Skeleton className="h-4 w-32" />
          </div>
          <div className="flex min-h-14 items-center gap-5 rounded-xl border bg-white px-6 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-full" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="ml-auto h-4 w-16 shrink-0" />
          </div>
        </div>
      ))}
    </div>
  );
  const balanceIndicator = hasSplitBalances ? (
    <div className="space-y-6">
      <div className="space-y-5 pt-4">
        <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Handshake size={18} aria-hidden />
          <span>Saldos pendentes</span>
        </div>
        <div className="space-y-4">
          {splitBalances.transfers.map(transfer => (
            <TransferPlanRow
              key={`${transfer.payerUserId}-${transfer.recipientUserId}`}
              payerName={transfer.payerName}
              payerImageUrl={transfer.payerImageUrl}
              recipientName={transfer.recipientName}
              recipientImageUrl={transfer.recipientImageUrl}
              amountLabel={formatCurrency(transfer.amountCents / 100)}
            />
          ))}
        </div>
      </div>
    </div>
  ) : showSettledState ? (
    <div className="space-y-4 pt-4 pb-3">
      <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Handshake size={18} aria-hidden />
        <span>Vocês estão quites</span>
      </div>
      <div className="space-y-4">
        {settledEntries.map(entry => (
          <div
            key={entry.userId}
            className="flex min-h-14 items-center gap-5 rounded-xl border bg-white px-6 py-4"
          >
            <div className="flex min-w-0 items-center gap-3">
              <Avatar className="h-9 w-9">
                {entry.imageUrl ? (
                  <AvatarImage src={entry.imageUrl} alt={entry.name} />
                ) : null}
                <AvatarFallback>{getInitials(entry.name)}</AvatarFallback>
              </Avatar>
              <p className="text-sm font-medium">{entry.name}</p>
            </div>
            <p className="ml-auto shrink-0 text-sm font-semibold">R$0,00</p>
          </div>
        ))}
      </div>
    </div>
  ) : groupFeedItems.length > 0 ? (
    <div className="rounded-xl border bg-white px-4 py-3 text-center text-sm text-muted-foreground">
      Sem divisões pendentes
    </div>
  ) : null;
  const settleAccountsDivider = (
    <div className="-mx-6 my-7 md:mx-0 md:mt-14">
      <div className="relative flex h-[84px] items-center justify-center">
        <div
          className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#D4D7DE]"
          aria-hidden="true"
        />
      </div>
    </div>
  );
  const settleAccountsButton = (
    <div className="-mx-6 my-7 md:mx-0 md:mt-14">
      <div className="relative flex h-[84px] items-center justify-center">
        <div
          className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#D4D7DE]"
          aria-hidden="true"
        />
        <Button
          type="button"
          variant="default"
          size="lg"
          className="relative z-10 rounded-full text-base font-normal shadow-[0_4px_10px_rgba(46,73,214,0.22)]"
          onClick={() => setSettleDrawerOpen(true)}
          disabled={!hasMinimumMembers}
        >
          Acertar contas
        </Button>
      </div>
    </div>
  );
  const addExpenseButton = (
    <div className="-mx-6 pt-1 md:mx-0">
      <div className="flex justify-center pb-9 md:pb-14">
        <Button
          type="button"
          variant="ghost"
          className="text-primary"
          onClick={() => setDrawerOpen(true)}
          disabled={!hasMinimumMembers}
        >
          + Adicionar item
        </Button>
      </div>
    </div>
  );
  const settleMemberOptions = useMemo(() => {
    const payableUserIds = new Set(
      splitBalances.currentUserPayableTransfers.map(
        transfer => transfer.recipientUserId
      )
    );

    return activeMembers.filter(
      member =>
        member.userId !== currentUser?.id && payableUserIds.has(member.userId)
    );
  }, [
    activeMembers,
    currentUser?.id,
    splitBalances.currentUserPayableTransfers,
  ]);
  const selectedPayMember = useMemo(
    () =>
      settleMemberOptions.find(member => member.userId === selectedPayMemberId),
    [settleMemberOptions, selectedPayMemberId]
  );
  const selectedPayMemberDisplayName = getDisplayName(selectedPayMember?.user);
  const selectedPayMemberOwedAmountCents = useMemo(() => {
    if (!selectedPayMember) {
      return 0;
    }

    return (
      splitBalances.currentUserPayableTransfers.find(
        transfer => transfer.recipientUserId === selectedPayMember.userId
      )?.amountCents ?? 0
    );
  }, [selectedPayMember, splitBalances.currentUserPayableTransfers]);
  const youOweAmountByUserId = useMemo(
    () =>
      new Map(
        splitBalances.currentUserPayableTransfers.map(
          transfer => [transfer.recipientUserId, transfer.amountCents] as const
        )
      ),
    [splitBalances.currentUserPayableTransfers]
  );
  const latestPixGenerationRequestRef = useRef(0);
  const pixCopyFeedbackTimeoutRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);

  useEffect(() => {
    return () => {
      if (pixCopyFeedbackTimeoutRef.current) {
        clearTimeout(pixCopyFeedbackTimeoutRef.current);
        pixCopyFeedbackTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (settleStep !== "pay.selectMember") {
      return;
    }

    if (settleMemberOptions.length === 1) {
      setSelectedPayMemberId(settleMemberOptions[0].userId);
      return;
    }

    if (
      selectedPayMemberId &&
      !settleMemberOptions.some(member => member.userId === selectedPayMemberId)
    ) {
      setSelectedPayMemberId(null);
    }
  }, [selectedPayMemberId, settleMemberOptions, settleStep]);

  useEffect(() => {
    if (settleStep !== "register.selectMember") {
      return;
    }

    if (settleMemberOptions.length === 1) {
      setSelectedRegisterMemberId(settleMemberOptions[0].userId);
      return;
    }

    if (
      selectedRegisterMemberId &&
      !settleMemberOptions.some(
        member => member.userId === selectedRegisterMemberId
      )
    ) {
      setSelectedRegisterMemberId(null);
    }
  }, [selectedRegisterMemberId, settleMemberOptions, settleStep]);

  useEffect(() => {
    if (settleStep !== "pay.pix" || !groupId || !selectedPayMember) {
      return;
    }

    if (selectedPayMemberOwedAmountCents <= 0) {
      setPixCopyField("");
      setPixCopyJustConfirmed(false);
      return;
    }

    const requestId = latestPixGenerationRequestRef.current + 1;
    latestPixGenerationRequestRef.current = requestId;
    setPixCopyField("");
    setPixCopyJustConfirmed(false);

    generateSplitGroupPixCode({
      groupId,
      recipientMemberId: selectedPayMember.id,
      keyType: pixKeyType,
      amountCents: selectedPayMemberOwedAmountCents,
    })
      .then(payload => {
        if (latestPixGenerationRequestRef.current !== requestId) {
          return;
        }
        setPixCopyField(payload.copyPasteCode);
      })
      .catch(error => {
        if (latestPixGenerationRequestRef.current !== requestId) {
          return;
        }

        setPixCopyField("");
        setPixCopyJustConfirmed(false);
        const message =
          error instanceof Error
            ? error.message
            : "Não foi possível gerar o código Pix";
        const status = (error as { status?: number })?.status;
        const code = (error as { code?: string })?.code;
        const isExpectedFailure =
          status === 400 ||
          status === 401 ||
          status === 403 ||
          status === 404 ||
          status === 422;

        if (!isExpectedFailure) {
          hashString(groupId).then(hashedGroupId => {
            Sentry.captureException(error, {
              tags: {
                action: "generate_split_group_pix_code",
                group_id_hash: hashedGroupId,
                key_type: pixKeyType,
                status: String(status ?? "unknown"),
                code: code ?? "unknown",
              },
            });
          });
        }

        toast({
          title: "Não foi possível gerar o código Pix",
          description: message,
          variant: "destructive",
        });
      });
  }, [
    generateSplitGroupPixCode,
    groupId,
    pixKeyType,
    selectedPayMember,
    selectedPayMemberOwedAmountCents,
    settleStep,
    toast,
  ]);

  const drawerStickyAction =
    drawerStep === "list"
      ? {
          label: drawerMode === "manual" ? "Continuar" : "Adicionar",
          onClick: handleProceedToSplit,
          disabled:
            !hasMinimumMembers ||
            (drawerMode === "existing" && selectedIds.size === 0),
        }
      : drawerStep === "split"
        ? {
            label: "Confirmar",
            onClick: handleConfirmSplit,
            disabled:
              (splitEntryMode === "existing" && selectedIds.size === 0) ||
              (splitEntryMode === "manual" && !pendingManualTransaction) ||
              !canConfirmSplit,
            loading: isCreating,
          }
        : undefined;
  const drawerStickyFooter =
    drawerStep === "confirm-history" ? (
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          className="w-full"
          onClick={handleConfirmHistoricalSelection}
        >
          Continuar
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => {
            setDrawerMode(splitEntryMode);
            setDrawerStep("list");
          }}
        >
          Voltar
        </Button>
      </div>
    ) : undefined;
  const removeSplitDrawerOpen =
    pendingSplitId !== null || pendingSettlementId !== null;
  const isRemoving = isDeletingSplit || isDeletingSettlement;
  const pendingRemoveType = pendingSettlementId ? "settlement" : "split";
  const removeEntityLabel =
    pendingRemoveType === "settlement" ? "pagamento" : "item";
  const closeRemoveSplitDrawer = () => {
    setPendingSplitId(null);
    setPendingSettlementId(null);
    setRemoveSplitRequiresHistoryConfirmation(false);
    setRemoveSplitDrawerStep("confirm");
  };
  const removeSplitDrawerStickyFooter =
    removeSplitDrawerStep === "confirm" ? (
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          className="w-full"
          onClick={handleProceedRemoveConfirmation}
          disabled={isRemoving}
        >
          {isRemoving ? (
            <>
              <Spinner size="sm" className="text-white" />
              <span className="sr-only">Carregando...</span>
            </>
          ) : removeSplitRequiresHistoryConfirmation ? (
            "Continuar"
          ) : (
            "Remover"
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={closeRemoveSplitDrawer}
          disabled={isRemoving}
        >
          Cancelar
        </Button>
      </div>
    ) : removeSplitDrawerStep === "confirm-history" ? (
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          className="w-full"
          onClick={handleConfirmHistoricalRemove}
          disabled={isRemoving}
        >
          {isRemoving ? (
            <>
              <Spinner size="sm" className="text-white" />
              <span className="sr-only">Carregando...</span>
            </>
          ) : (
            "Continuar"
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => setRemoveSplitDrawerStep("confirm")}
          disabled={isRemoving}
        >
          Voltar
        </Button>
      </div>
    ) : undefined;
  const renderSplitCard = (
    split: (typeof currentSplits)[number],
    options?: { animated?: boolean; isLastItem?: boolean; canVoid?: boolean }
  ) => {
    const amount =
      split.unifiedTransaction.brazilianAmount ??
      split.unifiedTransaction.amount;
    const date = new Date(split.unifiedTransaction.transactionDateTime);
    const animated = options?.animated ?? false;
    const canVoid = options?.canVoid ?? canCurrentUserVoidSplit(split);

    const content = (
      <Card>
        <button
          type="button"
          className="w-full text-left disabled:cursor-default"
          onClick={() => {
            if (!canVoid) {
              return;
            }
            const requiresHistoryConfirmation = Boolean(
              latestCheckpointDate &&
                date.getTime() <= latestCheckpointDate.getTime()
            );
            setRemoveSplitRequiresHistoryConfirmation(
              requiresHistoryConfirmation
            );
            setRemoveSplitDrawerStep("confirm");
            setPendingSplitId(split.id);
            setPendingSettlementId(null);
          }}
          disabled={isRemoving || !canVoid}
        >
          <CardContent className="space-y-4 py-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-base font-semibold">
                  {split.unifiedTransaction.transactionName}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatBrazilDate(date, "dd 'de' MMM, HH:mm")}
                </p>
              </div>
              <div className="text-right">
                <p className="text-base font-semibold">
                  {formatCurrency(amount)}
                </p>
              </div>
            </div>
            <div className="rounded-lg border">
              {split.participants.map((participant, index) => (
                <div
                  key={participant.id}
                  className={cn(
                    "flex items-center justify-between gap-4 px-3 py-2 text-sm",
                    index > 0 && "border-t"
                  )}
                >
                  <p className="font-medium">
                    {participant.user?.name ||
                      participant.user?.email ||
                      "Membro"}
                  </p>
                  <p className="text-muted-foreground">
                    {formatCurrency(participant.shareAmountCents / 100)}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </button>
      </Card>
    );

    if (!animated) {
      return <div key={split.id}>{content}</div>;
    }

    const isLastItem = options?.isLastItem ?? false;
    return (
      <motion.div
        key={split.id}
        layout
        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 8 }}
        animate={{
          opacity: 1,
          y: 0,
          transition: listItemTransition,
        }}
        exit={
          isLastItem
            ? {
                opacity: 0,
                y: prefersReducedMotion ? 0 : 6,
                scale: prefersReducedMotion ? 1 : 0.985,
                transition: prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.3, ease: "easeOut" },
              }
            : {
                opacity: 0,
                x: prefersReducedMotion ? 0 : 24,
                height: 0,
                marginTop: 0,
                marginBottom: 0,
                transition: listItemExitTransition,
              }
        }
        style={{ overflow: "hidden" }}
      >
        {content}
      </motion.div>
    );
  };

  const renderSettlementCard = (
    settlement: SerializedSplitSettlement,
    options?: { animated?: boolean; canDelete?: boolean }
  ) => {
    const animated = options?.animated ?? false;
    const canDelete =
      options?.canDelete ?? canCurrentUserDeleteSettlement(settlement);
    const settlementDate = new Date(settlement.transactionDateTime);
    const content = (
      <Card className="border-sky-200 bg-sky-50/50">
        <button
          type="button"
          className="w-full text-left disabled:cursor-default"
          onClick={() => {
            if (!canDelete) {
              return;
            }
            const requiresHistoryConfirmation = Boolean(
              latestCheckpointDate &&
                settlementDate.getTime() <= latestCheckpointDate.getTime()
            );
            setRemoveSplitRequiresHistoryConfirmation(
              requiresHistoryConfirmation
            );
            setRemoveSplitDrawerStep("confirm");
            setPendingSplitId(null);
            setPendingSettlementId(settlement.id);
          }}
          disabled={isRemoving || !canDelete}
        >
          <CardContent className="space-y-4 py-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
                  Pagamento registrado
                </p>
                <p className="text-base font-semibold text-sky-900">
                  {settlement.payerName} -&gt; {settlement.recipientName}
                </p>
                <p className="text-sm text-muted-foreground">
                  {settlement.transactionName}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatBrazilDate(
                    new Date(settlement.transactionDateTime),
                    "dd 'de' MMM, HH:mm"
                  )}
                </p>
                {settlement.ignoredAmountCents > 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {formatCurrency(settlement.ignoredAmountCents / 100)}{" "}
                    excedentes não entraram nesta janela
                  </p>
                ) : null}
              </div>
              <p className="text-base font-semibold text-sky-900">
                {formatCurrency(settlement.amountCents / 100)}
              </p>
            </div>
          </CardContent>
        </button>
      </Card>
    );

    if (!animated) {
      return <div key={settlement.id}>{content}</div>;
    }

    return (
      <motion.div
        key={`settlement-${settlement.id}`}
        layout
        initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 8 }}
        animate={{
          opacity: 1,
          y: 0,
          transition: prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.3, ease: "easeOut" },
        }}
        exit={{
          opacity: 0,
          y: prefersReducedMotion ? 0 : -12,
          transition: exitTransition,
        }}
      >
        {content}
      </motion.div>
    );
  };

  const handleExpandCheckpoint = useCallback((checkpointAt: string) => {
    setExpandedCheckpointIds(prev => {
      if (prev.has(checkpointAt)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(checkpointAt);
      return next;
    });
  }, []);

  const handleCheckpointSettled = useCallback(
    (sectionIndex: number, checkpointAt: string) => {
      if (!expandedCheckpointIds.has(checkpointAt)) {
        return;
      }
      setVisibleCheckpointCount(prev => {
        const shouldRevealNext =
          sectionIndex === prev - 1 && prev < checkpoints.length;
        return shouldRevealNext ? prev + 1 : prev;
      });
    },
    [checkpoints.length, expandedCheckpointIds]
  );

  const handleExpandEligibleCheckpoint = useCallback(
    (checkpointAt: string, sectionIndex: number) => {
      if (
        expandedEligibleCheckpointIds.has(checkpointAt) ||
        revealingEligibleCheckpointIds.has(checkpointAt)
      ) {
        return;
      }

      setRevealingEligibleCheckpointIds(prev => {
        const next = new Set(prev);
        next.add(checkpointAt);
        return next;
      });

      const previousTimeout = eligibleRevealTimeoutsRef.current[checkpointAt];
      if (previousTimeout) {
        clearTimeout(previousTimeout);
      }
      eligibleRevealTimeoutsRef.current[checkpointAt] = setTimeout(() => {
        setRevealingEligibleCheckpointIds(prev => {
          if (!prev.has(checkpointAt)) {
            return prev;
          }
          const next = new Set(prev);
          next.delete(checkpointAt);
          return next;
        });
        delete eligibleRevealTimeoutsRef.current[checkpointAt];
      }, 450);

      setExpandedEligibleCheckpointIds(prev => {
        if (prev.has(checkpointAt)) {
          return prev;
        }
        const next = new Set(prev);
        next.add(checkpointAt);
        return next;
      });

      setVisibleEligibleCheckpointCount(prev => {
        const shouldRevealNext =
          sectionIndex === prev - 1 && prev < eligibleCheckpointSegments.length;
        return shouldRevealNext ? prev + 1 : prev;
      });
    },
    [
      eligibleCheckpointSegments.length,
      expandedEligibleCheckpointIds,
      revealingEligibleCheckpointIds,
    ]
  );

  return (
    <Layout>
      <div className="flex flex-wrap items-center justify-between gap-4 pb-16 md:pb-24">
        <TitleHeader
          titleText={group?.name || "Grupo"}
          backButtonFunction={() => router.push("/split-group")}
          menuButtonFunction={() => setGroupActionsDrawerOpen(true)}
          menuButtonAriaLabel="Abrir ações do grupo"
        />
      </div>

      {hasLoadError &&
        !isLoadingGroup &&
        !isLoadingCurrentSplits &&
        !isLoadingSplitBalances &&
        !isLoadingCheckpoint &&
        !isLoadingSettlements && (
          <div className="py-8">
            <EmptyState
              icon={<Receipt className="h-6 w-6 text-muted-foreground" />}
              titleText="Não foi possível carregar os itens"
              bodyText="Tente novamente mais tarde."
              ctaText="Tentar novamente"
              ctaFunction={() => {
                refetchGroup();
                refetchCurrentSplits();
                refetchSplitBalances();
                refetchCheckpoint();
                refetchSettlements();
                refetchCheckpoint();
              }}
            />
          </div>
        )}

      {!hasLoadError &&
        (isLoadingGroup ||
          isLoadingCurrentSplits ||
          isLoadingSplitBalances ||
          isLoadingCheckpoint ||
          isLoadingSettlements) && (
          <>
            {balanceIndicatorSkeleton}
            {settleAccountsDivider}
            {addExpenseButton}
            <div className="grid gap-4">
              {Array.from({ length: 3 }).map((_, index) => (
                <Card key={`split-skeleton-${index}`}>
                  <CardContent className="space-y-4 py-6">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-2">
                        <Skeleton className="h-5 w-44" />
                        <Skeleton className="h-4 w-28" />
                      </div>
                      <Skeleton className="h-5 w-20 shrink-0" />
                    </div>
                    <div className="rounded-lg border">
                      {Array.from({ length: 3 }).map((__, participantIndex) => (
                        <div
                          key={`split-skeleton-row-${index}-${participantIndex}`}
                          className={cn(
                            "flex items-center justify-between gap-4 px-3 py-2",
                            participantIndex > 0 && "border-t"
                          )}
                        >
                          <Skeleton className="h-4 w-28" />
                          <Skeleton className="h-4 w-16" />
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}

      {!hasLoadError &&
        !isLoadingCurrentSplits &&
        !isLoadingSplitBalances &&
        !isLoadingCheckpoint &&
        !isLoadingSettlements && (
          <>
            {isLoadingCurrentUser ? balanceIndicatorSkeleton : balanceIndicator}
            {hasOutstandingDebt
              ? settleAccountsButton
              : hasSplitBalances
                ? settleAccountsDivider
                : null}
            {(currentSplits.length > 0 || hasHistoricalSection) &&
              addExpenseButton}
            <div className="grid gap-4">
              <AnimatePresence
                initial={false}
                onExitComplete={() => {
                  if (groupFeedItems.length === 0 && !prefersReducedMotion) {
                    setShowEmptyState(true);
                  }
                }}
              >
                {groupFeedItems.map((feedItem, index) =>
                  feedItem.kind === "split"
                    ? renderSplitCard(feedItem.split, {
                        animated: true,
                        isLastItem:
                          groupFeedItems.length === 1 ||
                          index === groupFeedItems.length - 1,
                      })
                    : renderSettlementCard(feedItem.settlement, {
                        animated: true,
                      })
                )}
              </AnimatePresence>
            </div>

            {currentSplits.length > 0 && hasMore && (
              <div
                ref={loadMoreRef}
                className="flex justify-center pt-10 pb-6"
                aria-live="polite"
              >
                <Button
                  type="button"
                  variant="outline"
                  className={cn(
                    "min-w-40 gap-2",
                    isFetchingNextPage &&
                      "border-transparent bg-transparent shadow-none hover:bg-transparent hover:text-inherit"
                  )}
                  onClick={() => fetchNextPage()}
                  disabled={isFetchingNextPage}
                >
                  {isFetchingNextPage ? (
                    <>
                      <Spinner
                        className="h-4 w-4 text-current"
                        aria-label="Carregando mais itens"
                      />
                      Carregando mais
                    </>
                  ) : (
                    "Carregar mais"
                  )}
                </Button>
              </div>
            )}

            {hasHistoricalSection
              ? visibleCheckpoints.map((checkpointEntry, index) => (
                  <CheckpointHistorySection
                    key={checkpointEntry.checkpointAt}
                    groupId={groupId as string}
                    checkpoint={checkpointEntry}
                    sectionIndex={index}
                    expanded={expandedCheckpointIds.has(
                      checkpointEntry.checkpointAt
                    )}
                    onExpand={() =>
                      handleExpandCheckpoint(checkpointEntry.checkpointAt)
                    }
                    onSettled={handleCheckpointSettled}
                    renderSplitCard={renderSplitCard}
                    renderSettlementCard={renderSettlementCard}
                  />
                ))
              : null}

            <AnimatePresence initial={false} mode="wait">
              {showEmptyState &&
                groupFeedItems.length === 0 &&
                !hasHistoricalSection && (
                  <motion.div
                    key="splits-empty"
                    className="pt-6"
                    initial={{
                      opacity: 0,
                      y: prefersReducedMotion ? 0 : 6,
                    }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      transition: prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.3, ease: "easeOut" },
                    }}
                    exit={{
                      opacity: 0,
                      y: prefersReducedMotion ? 0 : -12,
                      transition: exitTransition,
                    }}
                  >
                    <EmptyState
                      icon={
                        <Receipt className="h-6 w-6 text-muted-foreground" />
                      }
                      titleText="Nenhum item dividido"
                      bodyText="Adicione itens no grupo para começar a acompanhar as divisões"
                      ctaText="+ Adicionar item"
                      ctaFunction={() => setDrawerOpen(true)}
                      ctaButtonProps={{
                        variant: "ghost",
                        className: "text-primary",
                      }}
                    />
                  </motion.div>
                )}
            </AnimatePresence>

            <Drawer
              open={removeSplitDrawerOpen}
              onOpenChange={open => {
                if (!open) {
                  closeRemoveSplitDrawer();
                }
              }}
            >
              <DrawerContent
                className="max-h-[90vh] overflow-hidden px-0 md:px-0 lg:px-0 after:hidden [&>div:first-child]:shrink-0"
                stickyFooter={removeSplitDrawerStickyFooter}
                stickyFooterAnimationKey={removeSplitDrawerStep}
              >
                <DrawerDescription className="sr-only">
                  Fluxo para remover item ou pagamento do grupo.
                </DrawerDescription>
                <AnimatePresence mode="wait" initial={false}>
                  {removeSplitDrawerStep === "success" ? (
                    <motion.div
                      key="remove-split-success"
                      className="relative px-6 pt-6 pb-8 md:px-[10%] lg:px-[30%]"
                      initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 20 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        transition: contentTransition,
                      }}
                      exit={{
                        opacity: 0,
                        y: prefersReducedMotion ? 0 : -16,
                        transition: exitTransition,
                      }}
                    >
                      <EmptyState
                        icon={successIcon}
                        titleText={
                          pendingRemoveType === "settlement"
                            ? "Pagamento removido"
                            : "Item removido"
                        }
                        bodyText={`O ${removeEntityLabel} foi removido com sucesso.`}
                      />
                    </motion.div>
                  ) : removeSplitDrawerStep === "confirm-history" ? (
                    <motion.div
                      key="remove-split-confirm-history"
                      className="px-6 pb-6 md:px-[10%] lg:px-[30%]"
                      initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 20 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        transition: contentTransition,
                      }}
                      exit={{
                        opacity: 0,
                        y: prefersReducedMotion ? 0 : -16,
                        transition: exitTransition,
                      }}
                    >
                      <DrawerHeader className="px-0 pt-10 pb-4 text-center">
                        <DrawerTitle>Desfazer acerto de contas</DrawerTitle>
                      </DrawerHeader>
                      <p className="pb-2 text-center text-sm text-muted-foreground">
                        {`Você selecionou um ${removeEntityLabel} anterior a um ponto de contas acertadas. Por causa disso, os pontos afetados serão desfeitos. Deseja continuar?`}
                      </p>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="remove-split-confirm"
                      className="px-6 pb-6 md:px-[10%] lg:px-[30%]"
                      initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 20 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        transition: contentTransition,
                      }}
                      exit={{
                        opacity: 0,
                        y: prefersReducedMotion ? 0 : -16,
                        transition: exitTransition,
                      }}
                    >
                      <DrawerHeader className="px-0 pt-10 pb-4 text-center">
                        <DrawerTitle>{`Remover ${removeEntityLabel}`}</DrawerTitle>
                      </DrawerHeader>
                      <p className="pb-2 text-center text-sm text-muted-foreground">
                        {`Tem certeza que deseja remover este ${removeEntityLabel}?`}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </DrawerContent>
            </Drawer>
          </>
        )}

      <Drawer
        open={groupActionsDrawerOpen}
        onOpenChange={setGroupActionsDrawerOpen}
      >
        <DrawerContent className="max-h-[90vh] overflow-hidden px-0 md:px-0 lg:px-0 [&>div:first-child]:shrink-0">
          <DrawerDescription className="sr-only">
            Ações do grupo, incluindo gráfico mensal e saída do grupo.
          </DrawerDescription>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`group-actions-${groupActionsStep}`}
              className="flex max-h-[90vh] flex-col"
              initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 20 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: contentTransition,
              }}
              exit={{
                opacity: 0,
                y: prefersReducedMotion ? 0 : -16,
                transition: exitTransition,
              }}
            >
              <div className="flex-1 overflow-y-auto px-6 pb-0 md:px-[10%] lg:px-[30%]">
                {groupActionsStep === "menu" ? (
                  <>
                    <DrawerHeader className="px-0 pb-16 pt-8">
                      <DrawerTitle className="sr-only">
                        Ações do grupo
                      </DrawerTitle>
                      <div className="flex items-center justify-center gap-3 text-center">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                          <GroupIcon className="h-5 w-5 text-foreground" />
                        </div>
                        <p className="text-lg font-medium">
                          {group?.name || "Grupo"}
                        </p>
                      </div>
                    </DrawerHeader>

                    <div className="mx-auto w-full max-w-md space-y-3">
                      {activeMembers.map(member => {
                        const displayName = getDisplayName(member.user);
                        const memberShare =
                          defaultShareBpsByUserId[member.userId] ?? 0;
                        return (
                          <IdentityValueRow
                            key={member.id}
                            name={displayName}
                            imageUrl={member.user?.imageUrl}
                            value={`${formatPercent(memberShare)}%`}
                          />
                        );
                      })}
                    </div>
                  </>
                ) : groupActionsStep === "confirm-leave" ? (
                  <>
                    <DrawerHeader className="px-0 pb-4 pt-12 text-center">
                      <DrawerTitle>Sair do grupo</DrawerTitle>
                    </DrawerHeader>
                    <p className="mx-auto max-w-md text-center text-sm text-muted-foreground">
                      Tem certeza que deseja sair? Você não verá mais os itens e
                      resumos deste grupo.
                    </p>
                  </>
                ) : groupActionsStep === "select-owner" ? (
                  <>
                    <DrawerHeader className="px-0 pb-4 pt-12 text-center">
                      <DrawerTitle>Defina o dono do grupo</DrawerTitle>
                    </DrawerHeader>
                    <p className="mx-auto max-w-md text-center text-sm text-muted-foreground">
                      Antes de sair, escolha um membro ativo para continuar como
                      dono do grupo.
                    </p>
                    <div className="mx-auto mt-6 w-full max-w-md space-y-3">
                      {remainingActiveMembers.map(member => {
                        const displayName = getDisplayName(member.user);
                        const isSelected = nextOwnerUserId === member.userId;
                        return (
                          <button
                            key={member.id}
                            type="button"
                            onClick={() =>
                              setNextOwnerUserId(current =>
                                current === member.userId ? null : member.userId
                              )
                            }
                            className={cn(
                              "mx-auto flex w-full max-w-md items-center gap-3 rounded-2xl border px-4 py-3 text-left transition",
                              isSelected
                                ? "border-primary bg-primary/5"
                                : "border-border bg-white hover:bg-muted/30"
                            )}
                            aria-pressed={isSelected}
                          >
                            <Avatar className="h-10 w-10">
                              {member.user?.imageUrl ? (
                                <AvatarImage
                                  src={member.user.imageUrl}
                                  alt={displayName}
                                />
                              ) : null}
                              <AvatarFallback>
                                {getInitials(displayName)}
                              </AvatarFallback>
                            </Avatar>
                            <span className="font-medium">{displayName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : null}
              </div>

              <div className="bg-background px-6 pt-12 pb-9 md:px-[10%] lg:px-[30%]">
                {groupActionsStep === "menu" ? (
                  <div className="flex flex-col items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      className="gap-2 px-6 text-primary"
                      onClick={() => {
                        if (!groupId) {
                          return;
                        }
                        setGroupActionsDrawerOpen(false);
                        router.push(`/split-group/${groupId}/monthly-chart`);
                      }}
                    >
                      <BarChart3 className="h-5 w-5" />
                      Gráfico mensal
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="gap-2 px-6 text-primary"
                      onClick={handleOpenLeaveFlow}
                    >
                      <LogOut className="h-5 w-5" />
                      Sair do grupo
                    </Button>
                  </div>
                ) : groupActionsStep === "confirm-leave" ? (
                  <div className="flex flex-col items-center gap-2">
                    <Button
                      type="button"
                      className="w-full max-w-md"
                      onClick={() => {
                        if (
                          isCurrentUserOwner &&
                          remainingActiveMembers.length > 0
                        ) {
                          setGroupActionsStep("select-owner");
                          return;
                        }

                        handleLeaveGroup();
                      }}
                      disabled={isLeavingGroup}
                    >
                      {isLeavingGroup ? (
                        <>
                          <Spinner size="sm" className="text-white" />
                          <span className="sr-only">Saindo do grupo...</span>
                        </>
                      ) : (
                        "Sair"
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full max-w-md"
                      onClick={() => setGroupActionsStep("menu")}
                      disabled={isLeavingGroup}
                    >
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <Button
                      type="button"
                      className="w-full max-w-md"
                      onClick={() =>
                        nextOwnerUserId
                          ? handleLeaveGroup(nextOwnerUserId)
                          : undefined
                      }
                      disabled={!nextOwnerUserId || isLeavingGroup}
                    >
                      {isLeavingGroup ? (
                        <>
                          <Spinner size="sm" className="text-white" />
                          <span className="sr-only">
                            Transferindo dono do grupo e saindo...
                          </span>
                        </>
                      ) : (
                        "Confirmar"
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full max-w-md"
                      onClick={() => setGroupActionsStep("confirm-leave")}
                      disabled={isLeavingGroup}
                    >
                      Voltar
                    </Button>
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </DrawerContent>
      </Drawer>

      <SettleDrawer
        open={settleDrawerOpen}
        onOpenChange={setSettleDrawerOpen}
        settleStep={settleStep}
        setSettleStep={setSettleStep}
        onBack={handleSettleBack}
        onOpenRegisterSettlementFlow={openRegisterSettlementFlow}
        onProceedToRegisterMemberSelection={
          handleProceedToRegisterMemberSelection
        }
        onConfirmRegisterMemberSelection={handleConfirmRegisterMemberSelection}
        onConfirmHistoricalSettlement={commitRegisterSettlement}
        onCopyPixCode={handleCopyPixCode}
        settleMemberOptions={settleMemberOptions}
        selectedPayMemberId={selectedPayMemberId}
        setSelectedPayMemberId={setSelectedPayMemberId}
        selectedPayMemberDisplayName={selectedPayMemberDisplayName}
        youOweAmountByUserId={youOweAmountByUserId}
        pixKeyType={pixKeyType}
        setPixKeyType={setPixKeyType}
        pixCopyField={pixCopyField}
        setPixCopyField={setPixCopyField}
        pixCopyJustConfirmed={pixCopyJustConfirmed}
        isGeneratingSplitGroupPixCode={isGeneratingSplitGroupPixCode}
        eligibleSettlementLoading={eligibleSettlementQuery.isLoading}
        eligibleSettlementTransactions={eligibleSettlementQuery.transactions}
        checkpoints={checkpoint.checkpoints ?? []}
        selectedSettlementTxIds={selectedSettlementTxIds}
        setSelectedSettlementTxIds={setSelectedSettlementTxIds}
        selectedRegisterMemberId={selectedRegisterMemberId}
        setSelectedRegisterMemberId={setSelectedRegisterMemberId}
        isCreatingSettlement={isCreatingSettlement}
        registerBatchSummary={registerBatchSummary}
        successIcon={successIcon}
        IdentityValueRowComponent={IdentityValueRow}
        SelectableTransactionRowComponent={SelectableTransactionRow}
        getDisplayName={getDisplayName}
      />

      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        repositionInputs={false}
      >
        <DrawerContent
          className="max-h-[90vh] overflow-hidden px-0 md:px-0 lg:px-0 after:hidden [&>div:first-child]:shrink-0"
          contentAnimationKey={drawerStep}
          stickyAction={drawerStickyAction}
          stickyFooter={drawerStickyFooter}
          stickyFooterAnimationKey={drawerStep}
        >
          <DrawerDescription className="sr-only">
            Fluxo para adicionar itens e definir divisão entre membros do grupo.
          </DrawerDescription>
          {drawerStep === "success" ? (
            <div className="relative px-6 pt-6 pb-8 md:px-[10%] lg:px-[30%]">
              <EmptyState
                icon={successIcon}
                titleText={
                  lastAddedItemsCount === 1
                    ? "Item adicionado"
                    : "Itens adicionados"
                }
                bodyText={
                  lastAddedItemsCount === 1
                    ? "O item foi adicionado com sucesso."
                    : "Os itens foram adicionados com sucesso."
                }
              />
            </div>
          ) : (
            <div className="flex max-h-[90vh] min-h-0 flex-col">
              <div className="flex-1 overflow-y-auto">
                <div className="px-6 md:px-[10%] lg:px-[30%]">
                  {drawerStep === "list" ? (
                    <>
                      <DrawerHeader className="px-0 pt-10 pb-6 text-center">
                        <div className="relative flex items-center justify-center">
                          <DrawerTitle>Adicionar item</DrawerTitle>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="absolute right-0 h-8 w-8 rounded-full"
                            onClick={toggleDrawerMode}
                            aria-label={
                              drawerMode === "manual"
                                ? "Voltar para lista de transações"
                                : "Adicionar transação manual"
                            }
                          >
                            {drawerMode === "manual" ? (
                              <List className="h-4 w-4" />
                            ) : (
                              <PencilLine className="h-4 w-4" />
                            )}
                          </Button>
                        </div>
                      </DrawerHeader>
                      <div className="pb-6">
                        <TransactionTypeToggle
                          value={drawerTransactionType}
                          onChange={handleDrawerTransactionTypeChange}
                        />
                      </div>
                      {drawerMode === "manual" ? (
                        <Form {...manualTransactionForm}>
                          <form
                            className="space-y-4"
                            noValidate
                            onSubmit={event => {
                              event.preventDefault();
                              void manualTransactionForm.handleSubmit(
                                handleValidManualTransaction
                              )();
                            }}
                          >
                            <ManualTransactionFormFields
                              form={manualTransactionForm}
                              isLoading={isCreating}
                              showTypeToggle={false}
                            />
                          </form>
                        </Form>
                      ) : (
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.div
                            key={`${drawerTransactionType}-${
                              isLoadingEligible
                                ? "loading"
                                : currentWindowEligibleTransactions.length ===
                                      0 &&
                                    eligibleCheckpointSegments.length === 0
                                  ? "empty"
                                  : "list"
                            }`}
                            className="overflow-hidden pb-4"
                            initial={{
                              opacity: 0,
                              y: prefersReducedMotion ? 0 : 10,
                            }}
                            animate={{
                              opacity: 1,
                              y: 0,
                              transition: {
                                opacity: toggleContentTransition,
                                y: toggleContentTransition,
                              },
                            }}
                            exit={{
                              opacity: 0,
                              y: prefersReducedMotion ? 0 : -8,
                              transition: {
                                opacity: toggleContentExitTransition,
                                y: toggleContentExitTransition,
                              },
                            }}
                          >
                            {isLoadingEligible && (
                              <div className="space-y-3">
                                {Array.from({ length: 4 }).map((_, index) => (
                                  <div
                                    key={`eligible-skeleton-${index}`}
                                    className="flex min-h-14 items-center gap-5 rounded-xl border bg-white px-6 py-4"
                                  >
                                    <Skeleton className="h-4 w-4 rounded" />
                                    <div className="min-w-0 flex-1 space-y-2">
                                      <Skeleton className="h-4 w-44 max-w-full" />
                                      <Skeleton className="h-3 w-32 max-w-[70%]" />
                                    </div>
                                    <Skeleton className="h-4 w-20 shrink-0" />
                                  </div>
                                ))}
                              </div>
                            )}
                            {!isLoadingEligible &&
                              currentWindowEligibleTransactions.length === 0 &&
                              eligibleCheckpointSegments.length === 0 && (
                                <EmptyState
                                  icon={
                                    <Receipt className="h-6 w-6 text-muted-foreground" />
                                  }
                                  titleText={
                                    drawerTransactionType === "DEBITO"
                                      ? "Sem gastos para dividir"
                                      : "Sem receitas para dividir"
                                  }
                                  bodyText={
                                    drawerTransactionType === "DEBITO"
                                      ? "Você não tem gastos elegíveis para divisão neste período."
                                      : "Você não tem receitas elegíveis para divisão neste período."
                                  }
                                />
                              )}
                            {!isLoadingEligible &&
                              currentWindowEligibleTransactions.length > 0 && (
                                <div className="space-y-3">
                                  {currentWindowEligibleTransactions.map(
                                    transaction => {
                                      return (
                                        <SelectableTransactionRow
                                          key={transaction.id}
                                          title={transaction.name}
                                          subtitle={formatBrazilDate(
                                            new Date(transaction.dateTime),
                                            "dd 'de' MMM, HH:mm"
                                          )}
                                          amountLabel={formatCurrency(
                                            transaction.amount ?? 0
                                          )}
                                          isSelected={selectedIds.has(
                                            transaction.id
                                          )}
                                          controlType="checkbox"
                                          onToggle={() =>
                                            toggleSelection(transaction.id)
                                          }
                                        />
                                      );
                                    }
                                  )}
                                </div>
                              )}
                            {!isLoadingEligible &&
                              visibleEligibleCheckpointSegments.map(
                                (segment, index) => {
                                  const checkpointDate = new Date(
                                    segment.checkpointAt
                                  );
                                  const expanded =
                                    expandedEligibleCheckpointIds.has(
                                      segment.checkpointAt
                                    );
                                  const isRevealing =
                                    revealingEligibleCheckpointIds.has(
                                      segment.checkpointAt
                                    );

                                  return (
                                    <div
                                      key={`eligible-checkpoint-${segment.checkpointAt}`}
                                      className="pt-2"
                                    >
                                      <div className="flex items-center gap-2 py-6">
                                        <div className="h-px flex-1 bg-border" />
                                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                          {`CONTAS ACERTADAS • ${formatBrazilDate(
                                            checkpointDate,
                                            "dd MMM"
                                          ).toUpperCase()}`}
                                        </p>
                                        <div className="h-px flex-1 bg-border" />
                                      </div>
                                      {!expanded ? (
                                        <div className="pt-2">
                                          <Button
                                            type="button"
                                            variant="outline"
                                            className="w-full text-primary"
                                            onClick={() =>
                                              handleExpandEligibleCheckpoint(
                                                segment.checkpointAt,
                                                index
                                              )
                                            }
                                          >
                                            Mostrar todos os itens
                                          </Button>
                                        </div>
                                      ) : (
                                        <div className="grid gap-3 pt-2">
                                          {isRevealing ? (
                                            <div className="flex justify-center py-2">
                                              <Spinner
                                                className="h-8 w-8"
                                                aria-label="Carregando histórico"
                                              />
                                            </div>
                                          ) : (
                                            <>
                                              {segment.items.map(
                                                transaction => (
                                                  <SelectableTransactionRow
                                                    key={transaction.id}
                                                    title={transaction.name}
                                                    subtitle={formatBrazilDate(
                                                      new Date(
                                                        transaction.dateTime
                                                      ),
                                                      "dd 'de' MMM, HH:mm"
                                                    )}
                                                    amountLabel={formatCurrency(
                                                      transaction.amount ?? 0
                                                    )}
                                                    isSelected={selectedIds.has(
                                                      transaction.id
                                                    )}
                                                    controlType="checkbox"
                                                    onToggle={() =>
                                                      toggleSelection(
                                                        transaction.id
                                                      )
                                                    }
                                                  />
                                                )
                                              )}
                                              {segment.items.length === 0 ? (
                                                <div className="rounded-xl border bg-white px-4 py-3 text-center text-sm text-muted-foreground">
                                                  Nenhum item neste checkpoint
                                                </div>
                                              ) : null}
                                            </>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                }
                              )}
                          </motion.div>
                        </AnimatePresence>
                      )}
                    </>
                  ) : drawerStep === "confirm-history" ? (
                    <>
                      <DrawerHeader className="px-0 pt-10 pb-6 text-center">
                        <DrawerTitle className="text-center">
                          Desfazer acerto de contas
                        </DrawerTitle>
                      </DrawerHeader>
                      <div className="space-y-3 pb-8 text-center text-sm text-muted-foreground">
                        <p>
                          Você selecionou um item anterior a um ponto de contas
                          acertadas. Por causa disso, os pontos afetados serão
                          desfeitos. Deseja continuar?
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <DrawerHeader className="px-0 pt-10 pb-6 text-center">
                        <DrawerTitle className="text-center">
                          Defina como dividir
                        </DrawerTitle>
                      </DrawerHeader>
                      <Button
                        type="button"
                        variant="outline"
                        className="mb-4 w-full"
                        onClick={handleBackFromSplit}
                        disabled={isCreating}
                      >
                        Voltar
                      </Button>
                      <div className="space-y-3 pb-2">
                        {activeMembers.map(member => {
                          const shareBps = shareBpsByUserId[member.userId] ?? 0;
                          const isActive = activeUserIds.has(member.userId);
                          return (
                            <SplitMemberRow
                              key={member.userId}
                              member={member}
                              shareBps={shareBps}
                              isActive={isActive}
                              onToggle={handleToggleMember}
                              onShareChange={handleShareChange}
                              onShareBlur={handleShareBlur}
                            />
                          );
                        })}
                      </div>
                      {!splitValidation.isValid && splitValidationMessage && (
                        <p className="pt-2 text-center text-sm text-destructive">
                          {splitValidationMessage}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </DrawerContent>
      </Drawer>
    </Layout>
  );
}

type SelectableTransactionRowProps = {
  title: string;
  subtitle: string;
  amountLabel: string;
  isSelected: boolean;
  controlType?: "checkbox" | "radio";
  onToggle: () => void;
};

function SelectableTransactionRow({
  title,
  subtitle,
  amountLabel,
  isSelected,
  controlType = "checkbox",
  onToggle,
}: SelectableTransactionRowProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition hover:bg-muted/40",
        isSelected ? "border-primary bg-primary/5" : "bg-white"
      )}
      onClick={onToggle}
      onKeyDown={event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onToggle();
        }
      }}
    >
      {controlType === "checkbox" ? (
        <Checkbox
          checked={isSelected}
          onCheckedChange={onToggle}
          onClick={event => event.stopPropagation()}
        />
      ) : (
        <span
          className={cn(
            "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary",
            isSelected ? "bg-primary/10" : "bg-transparent"
          )}
          aria-hidden="true"
        >
          {isSelected ? (
            <span className="h-2 w-2 rounded-full bg-primary" />
          ) : null}
        </span>
      )}
      <div className="flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <span className="text-sm font-semibold">{amountLabel}</span>
    </div>
  );
}

export default withAuth(GroupExpensesPage);
