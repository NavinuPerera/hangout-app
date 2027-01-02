package com.hangout.backend;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "gift_contributions", indexes = {
        @Index(name = "gift_contribution_pool_idx", columnList = "pool_id")
})
public class GiftContribution {

    public static final String PENDING = "PENDING";
    public static final String CONFIRMED = "CONFIRMED";
    public static final String REJECTED = "REJECTED";
    public static final String CANCELLED = "CANCELLED";

    @Id
    private String id;

    @Column(name = "pool_id", nullable = false)
    private String poolId;

    @Column(nullable = false)
    private String contributorId;

    @Column(nullable = false)
    private long amountCents;

    @Column(nullable = false)
    private String status;

    @Column(nullable = false)
    private Instant createdAt;

    private Instant resolvedAt;

    protected GiftContribution() {}

    public GiftContribution(String id, String poolId, String contributorId, long amountCents) {
        this.id = id;
        this.poolId = poolId;
        this.contributorId = contributorId;
        this.amountCents = amountCents;
        this.status = PENDING;
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getPoolId() { return poolId; }
    public String getContributorId() { return contributorId; }
    public long getAmountCents() { return amountCents; }
    public String getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getResolvedAt() { return resolvedAt; }

    public void resolve(String status) {
        this.status = status;
        this.resolvedAt = Instant.now();
    }
}
