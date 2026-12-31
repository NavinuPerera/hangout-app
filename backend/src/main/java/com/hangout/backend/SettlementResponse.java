package com.hangout.backend;

import java.time.Instant;

/** Only expose payment records to their two counterparties. */
public record SettlementResponse(
        String id,
        String eventId,
        String eventName,
        String payerId,
        String payerName,
        String recipientId,
        String recipientName,
        boolean incoming,
        String amountCents,
        String status,
        Instant createdAt,
        Instant resolvedAt) {
}
