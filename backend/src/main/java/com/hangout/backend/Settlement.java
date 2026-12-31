package com.hangout.backend;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * A record of a real-world payment reported by its payer.
 * Only a recipient-confirmed record changes either person's balance.
 */
@Entity
@Table(name = "settlements", indexes = {
        @Index(name = "idx_settlements_event_status", columnList = "event_id,status"),
        @Index(name = "idx_settlements_payer", columnList = "payer_id"),
        @Index(name = "idx_settlements_recipient", columnList = "recipient_id")
})
public class Settlement {

    public static final String PENDING = "PENDING";
    public static final String CONFIRMED = "CONFIRMED";
    public static final String DISPUTED = "DISPUTED";
    public static final String CANCELLED = "CANCELLED";

    @Id
    private String id;

    @Column(name = "event_id", nullable = false, updatable = false)
    private String eventId;

    @Column(name = "payer_id", nullable = false, updatable = false)
    private String payerId;

    @Column(name = "recipient_id", nullable = false, updatable = false)
    private String recipientId;

    @Column(name = "amount_cents", nullable = false, updatable = false)
    private long amountCents;

    @Column(nullable = false)
    private String status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "resolved_at")
    private Instant resolvedAt;

    protected Settlement() {
        // Required by JPA.
    }

    public Settlement(String eventId, String payerId, String recipientId, long amountCents) {
        if (eventId == null || eventId.isBlank() || payerId == null || payerId.isBlank()
                || recipientId == null || recipientId.isBlank() || payerId.equals(recipientId)
                || amountCents <= 0) {
            throw new IllegalArgumentException("Invalid payment record");
        }
        this.id = UUID.randomUUID().toString();
        this.eventId = eventId;
        this.payerId = payerId;
        this.recipientId = recipientId;
        this.amountCents = amountCents;
        this.status = PENDING;
        this.createdAt = Instant.now();
    }

    public void resolve(String newStatus) {
        if (!PENDING.equals(status)) {
            throw new IllegalStateException("Payment request has already been resolved");
        }
        if (!CONFIRMED.equals(newStatus) && !DISPUTED.equals(newStatus) && !CANCELLED.equals(newStatus)) {
            throw new IllegalArgumentException("Invalid payment status");
        }
        status = newStatus;
        resolvedAt = Instant.now();
    }

    public String getId() { return id; }
    public String getEventId() { return eventId; }
    public String getPayerId() { return payerId; }
    public String getRecipientId() { return recipientId; }
    public long getAmountCents() { return amountCents; }
    public String getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getResolvedAt() { return resolvedAt; }
}
