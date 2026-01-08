import type { TransactionCategory } from "@prisma/client";

type CategoryDefinitionRuleType = TransactionCategory["sourceType"];

export interface CategorizedTransaction {
  transactionId: string;
  categoryName: string;
  definitionRule: CategoryDefinitionRuleType;
}

export interface CategoryRuleGroup {
  categoryName: string;
  definitionRule: CategoryDefinitionRuleType;
  transactions: CategorizedTransaction[];
  count: number;
}

export interface CategoryGrouping {
  categoryName: string;
  totalTransactions: number;
  ruleGroups: CategoryRuleGroup[];
}

/**
 * Groups transactions by category and definition rule
 * Returns a structured grouping that shows how transactions were categorized
 */
export function groupTransactionsByCategoryAndRule(
  transactions: CategorizedTransaction[]
): CategoryGrouping[] {
  // Create a nested map: category -> definitionRule -> transactions
  const groupingMap = new Map<
    string,
    Map<CategoryDefinitionRuleType, CategorizedTransaction[]>
  >();

  // Group transactions
  transactions.forEach(transaction => {
    if (!groupingMap.has(transaction.categoryName)) {
      groupingMap.set(
        transaction.categoryName,
        new Map<CategoryDefinitionRuleType, CategorizedTransaction[]>()
      );
    }

    const categoryMap = groupingMap.get(transaction.categoryName)!;
    if (!categoryMap.has(transaction.definitionRule)) {
      categoryMap.set(transaction.definitionRule, []);
    }

    categoryMap.get(transaction.definitionRule)!.push(transaction);
  });

  // Convert to structured output
  const result: CategoryGrouping[] = [];

  groupingMap.forEach((ruleMap, categoryName) => {
    const ruleGroups: CategoryRuleGroup[] = [];
    let totalTransactions = 0;

    ruleMap.forEach((transactions, definitionRule) => {
      if (transactions.length > 0) {
        ruleGroups.push({
          categoryName,
          definitionRule,
          transactions,
          count: transactions.length,
        });
        totalTransactions += transactions.length;
      }
    });

    if (totalTransactions > 0) {
      result.push({
        categoryName,
        totalTransactions,
        ruleGroups,
      });
    }
  });

  return result;
}

/**
 * Gets summary statistics for category and rule grouping
 */
export function getCategoryRuleSummary(groupings: CategoryGrouping[]) {
  const summary = {
    totalCategories: groupings.length,
    totalTransactions: 0,
    ruleBreakdown: new Map<CategoryDefinitionRuleType, number>(),
    categoryBreakdown: new Map<string, number>(),
  };

  groupings.forEach(grouping => {
    summary.totalTransactions += grouping.totalTransactions;
    summary.categoryBreakdown.set(
      grouping.categoryName,
      grouping.totalTransactions
    );

    grouping.ruleGroups.forEach(ruleGroup => {
      const currentCount =
        summary.ruleBreakdown.get(ruleGroup.definitionRule) || 0;
      summary.ruleBreakdown.set(
        ruleGroup.definitionRule,
        currentCount + ruleGroup.count
      );
    });
  });

  return summary;
}

/**
 * Formats grouping results for console output
 */
export function formatGroupingResults(groupings: CategoryGrouping[]): string {
  let output = "\n📊 Transaction Grouping Results:\n";
  output += "==================================\n";

  groupings.forEach(grouping => {
    output += `\n📁 Category: ${grouping.categoryName}\n`;

    grouping.ruleGroups.forEach(ruleGroup => {
      output += `  └─ ${ruleGroup.definitionRule}: ${ruleGroup.count} transactions\n`;
    });

    output += `  Total in category: ${grouping.totalTransactions}\n`;
  });

  return output;
}

/**
 * Gets transactions grouped by definition rule only
 * Useful for bulk database operations
 */
export function groupTransactionsByRule(
  transactions: CategorizedTransaction[]
): Map<CategoryDefinitionRuleType, CategorizedTransaction[]> {
  const ruleMap = new Map<
    CategoryDefinitionRuleType,
    CategorizedTransaction[]
  >();

  transactions.forEach(transaction => {
    if (!ruleMap.has(transaction.definitionRule)) {
      ruleMap.set(transaction.definitionRule, []);
    }
    ruleMap.get(transaction.definitionRule)!.push(transaction);
  });

  return ruleMap;
}
