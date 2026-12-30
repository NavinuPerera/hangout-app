package com.hangout.backend;

import java.util.List;

/**
 * A personal balance for one event. Amounts are integer cents encoded as
 * strings so JavaScript can display them without losing precision.
 * Positive net amounts are owed to the current user; negative amounts
 * are owed by the current user.
 */
public record BalanceResponse(
        String owedToYouCents,
        String youOweCents,
        String netCents,
        List<PersonBalance> balances) {

    public record PersonBalance(
            String userId,
            String name,
            String netCents,
            List<BreakdownItem> breakdown) {
    }

    public record BreakdownItem(
            String expenseId,
            String description,
            String signedCents) {
    }
}
