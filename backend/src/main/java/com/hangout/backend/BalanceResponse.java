package com.hangout.backend;

import java.util.List;

/**
 * A personal balance for one or more events. Amounts are integer cents encoded as
 * strings so JavaScript can display them without losing precision.
 * Positive net amounts are owed to the current user; negative amounts
 * are owed by the current user.
 */
public record BalanceResponse(
        String owedToYouCents,
        String youOweCents,
        String netCents,
        List<PersonBalance> balances,
        List<EventSummary> eventSummaries) {

    /** Financial status for the current user, never the entire group. */
    public record EventSummary(
            String eventId,
            String eventName,
            String status,
            String owedToYouCents,
            String youOweCents,
            String netCents,
            int pendingPaymentCount,
            int recordCount) {
    }

    public record PersonBalance(
            String userId,
            String name,
            String netCents,
            List<BreakdownItem> breakdown) {
    }

    public record BreakdownItem(
            String expenseId,
            String eventId,
            String eventName,
            String description,
            String signedCents,
            String kind) {
    }
}
