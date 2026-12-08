import type { Expense, ExpenseSplit } from './types';

export interface MemberNetBalance {
  memberId: string;
  netMinor: number; // > 0 means owed money (creditor); < 0 means owes money (debtor)
}

export interface SimplifiedTransfer {
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
}

/**
 * Computes raw unsimplified pairwise debt edges across all expenses before debt simplification
 * (useful to visualize how circular and multi-hop debts collapse).
 * Note: Self-shares (payer splitting with themselves) are never added as self-debts.
 */
export function computeRawPairwiseDebts(
  expenses: Expense[],
  splitsByExpense: Map<string, ExpenseSplit[]>
): SimplifiedTransfer[] {
  const edgeTotals = new Map<string, number>();

  for (const exp of expenses) {
    if (exp.deleted_at) continue;
    const splits = splitsByExpense.get(exp.id) ?? [];
    for (const sp of splits) {
      if (sp.is_active === false || sp.share_minor <= 0) continue;
      // Same person pays and is part of the split: never owes themselves
      if (sp.member_id === exp.paid_by_member_id) continue;
      const key = `${sp.member_id}::${exp.paid_by_member_id}`;
      edgeTotals.set(key, (edgeTotals.get(key) ?? 0) + sp.share_minor);
    }
  }

  const list: SimplifiedTransfer[] = [];
  for (const [key, amountMinor] of edgeTotals.entries()) {
    if (amountMinor <= 0) continue;
    const [fromMemberId, toMemberId] = key.split('::');
    list.push({ fromMemberId, toMemberId, amountMinor });
  }
  return list.sort((a, b) => b.amountMinor - a.amountMinor);
}

/**
 * Greedy creditor-debtor settlement for a set of balances summing to 0.
 * Produces at most `k - 1` transfers for `k` non-zero balances.
 */
function settleGreedy(items: MemberNetBalance[]): SimplifiedTransfer[] {
  const debtors = items
    .filter((x) => x.netMinor < 0)
    .map((x) => ({ memberId: x.memberId, owe: -x.netMinor }))
    .sort((a, b) => b.owe - a.owe || a.memberId.localeCompare(b.memberId));

  const creditors = items
    .filter((x) => x.netMinor > 0)
    .map((x) => ({ memberId: x.memberId, owed: x.netMinor }))
    .sort((a, b) => b.owed - a.owed || a.memberId.localeCompare(b.memberId));

  const transfers: SimplifiedTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const amount = Math.min(d.owe, c.owed);

    if (amount > 0) {
      transfers.push({
        fromMemberId: d.memberId,
        toMemberId: c.memberId,
        amountMinor: amount,
      });
    }

    d.owe -= amount;
    c.owed -= amount;
    if (d.owe === 0) i += 1;
    if (c.owed === 0) j += 1;
  }

  return transfers;
}

/**
 * Finds the theoretically minimum number of transactions to settle all debts.
 * - Cancels circular debts (A -> B -> C -> A) to 0 transactions when net balances cancel.
 * - Matches exact offsetting pairs first.
 * - For remaining non-zero balances up to 12 people, uses exact DP partitioning into
 *   the maximum number of zero-sum subgroups (giving `N - maxGroups` minimum transfers).
 * - For larger groups (> 12 non-zero), uses greedy max-creditor/max-debtor matching.
 */
export function simplifyDebts(balances: MemberNetBalance[]): SimplifiedTransfer[] {
  const nonZero = balances
    .filter((b) => b.netMinor !== 0)
    .map((b) => ({ ...b }))
    .sort((a, b) => a.netMinor - b.netMinor || a.memberId.localeCompare(b.memberId));

  if (nonZero.length === 0) return [];

  const totalSum = nonZero.reduce((acc, b) => acc + b.netMinor, 0);
  if (totalSum !== 0) {
    throw new Error(`Cannot simplify unbalanced ledger: net sum is ${totalSum}`);
  }

  const transfers: SimplifiedTransfer[] = [];

  // Phase 1: Immediately settle exact opposite pairs (A: -X, B: +X -> 1 transfer)
  const remaining: MemberNetBalance[] = [];
  const used = new Set<number>();

  for (let i = 0; i < nonZero.length; i++) {
    if (used.has(i) || nonZero[i].netMinor >= 0) continue;
    for (let j = nonZero.length - 1; j >= 0; j--) {
      if (used.has(j) || nonZero[j].netMinor <= 0) continue;
      if (nonZero[i].netMinor + nonZero[j].netMinor === 0) {
        used.add(i);
        used.add(j);
        transfers.push({
          fromMemberId: nonZero[i].memberId,
          toMemberId: nonZero[j].memberId,
          amountMinor: nonZero[j].netMinor,
        });
        break;
      }
    }
  }

  for (let i = 0; i < nonZero.length; i++) {
    if (!used.has(i)) remaining.push(nonZero[i]);
  }

  if (remaining.length === 0) {
    return transfers.sort((a, b) => b.amountMinor - a.amountMinor);
  }

  // Phase 2: Exact zero-sum subset decomposition for M <= 12 (guaranteed minimal transaction count)
  if (remaining.length <= 12) {
    const m = remaining.length;
    const totalMask = (1 << m) - 1;
    const subsetSum = new Int32Array(1 << m);
    // Use standard JS Array since amounts in paise can exceed 32-bit int
    const sums = new Array<number>(1 << m).fill(0);
    for (let mask = 1; mask <= totalMask; mask++) {
      const lsb = mask & -mask;
      const bit = Math.clz32(lsb) ^ 31;
      sums[mask] = sums[mask ^ lsb] + remaining[bit].netMinor;
    }

    const zeroMasks: number[] = [];
    for (let mask = 1; mask <= totalMask; mask++) {
      if (sums[mask] === 0) zeroMasks.push(mask);
    }

    const dp = new Int16Array(1 << m).fill(-1);
    const choice = new Int32Array(1 << m).fill(0);
    dp[0] = 0;

    for (let mask = 1; mask <= totalMask; mask++) {
      if (sums[mask] !== 0) continue;
      // Iterate non-empty zero-sum submasks
      let best = 1;
      let bestSub = mask;
      for (let sub = (mask - 1) & mask; sub > 0; sub = (sub - 1) & mask) {
        if (sums[sub] !== 0) continue;
        const rest = mask ^ sub;
        if (dp[rest] > 0 && dp[sub] > 0) {
          const cand = dp[sub] + dp[rest];
          if (cand > best) {
            best = cand;
            bestSub = sub;
          }
        }
      }
      dp[mask] = best;
      choice[mask] = bestSub;
    }
    void subsetSum;
    void zeroMasks;

    const groups: MemberNetBalance[][] = [];
    const extractGroups = (mask: number) => {
      if (mask === 0) return;
      const sub = choice[mask];
      if (sub === mask || sub === 0) {
        const grp: MemberNetBalance[] = [];
        for (let b = 0; b < m; b++) {
          if (mask & (1 << b)) grp.push(remaining[b]);
        }
        groups.push(grp);
        return;
      }
      extractGroups(sub);
      extractGroups(mask ^ sub);
    };

    extractGroups(totalMask);
    for (const grp of groups) {
      transfers.push(...settleGreedy(grp));
    }
  } else {
    transfers.push(...settleGreedy(remaining));
  }

  return transfers.sort(
    (a, b) =>
      b.amountMinor - a.amountMinor ||
      a.fromMemberId.localeCompare(b.fromMemberId) ||
      a.toMemberId.localeCompare(b.toMemberId)
  );
}
