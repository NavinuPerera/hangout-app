package com.hangout.backend;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

@Entity
@Table(name = "gift_pools")
public class GiftPool {

    @Id
    private String id;

    @Column(nullable = false, length = 120)
    private String title;

    @Column(nullable = false)
    private String creatorId;

    @Column(nullable = false)
    private String recipientId;

    @Column(nullable = false)
    private long targetCents;

    @ElementCollection
    @CollectionTable(name = "gift_pool_members",
            joinColumns = @JoinColumn(name = "pool_id"))
    @Column(name = "user_id", nullable = false)
    private Set<String> memberIds = new HashSet<>();

    @Column(nullable = false)
    private boolean closed;

    @Column(nullable = false)
    private Instant createdAt;

    protected GiftPool() {}

    public GiftPool(String title, String creatorId, String recipientId,
                    long targetCents, Set<String> memberIds) {
        this.id = UUID.randomUUID().toString();
        this.title = title;
        this.creatorId = creatorId;
        this.recipientId = recipientId;
        this.targetCents = targetCents;
        this.memberIds.addAll(memberIds);
        this.memberIds.add(creatorId);
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getTitle() { return title; }
    public String getCreatorId() { return creatorId; }
    public String getRecipientId() { return recipientId; }
    public long getTargetCents() { return targetCents; }
    public Set<String> getMemberIds() { return Set.copyOf(memberIds); }
    public boolean isClosed() { return closed; }
    public Instant getCreatedAt() { return createdAt; }

    public void setClosed(boolean closed) { this.closed = closed; }
}
