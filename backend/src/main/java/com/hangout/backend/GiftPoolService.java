package com.hangout.backend;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigInteger;
import java.time.Instant;
import java.util.*;

@Service
public class GiftPoolService {

    private final GiftPoolRepository pools;
    private final GiftContributionRepository contributions;
    private final UserRepository users;
    private final JdbcTemplate jdbc;
    private final EntityManager entityManager;

    public GiftPoolService(GiftPoolRepository pools,
                           GiftContributionRepository contributions,
                           UserRepository users, JdbcTemplate jdbc,
                           EntityManager entityManager) {
        this.pools = pools;
        this.contributions = contributions;
        this.users = users;
        this.jdbc = jdbc;
        this.entityManager = entityManager;
    }

    public record CreateRequest(String title, String recipientId,
                                String targetCents, List<String> contributorIds) {}
    public record ContributionRequest(String requestId, String amountCents) {}
    public record MemberView(String id, String name) {}
    public record ContributionView(String id, String contributorId, String contributorName,
                                   String amountCents, String status,
                                   Instant createdAt, Instant resolvedAt) {}
    public record PoolView(String id, String title, String creatorId, String creatorName,
                           String recipientId, String recipientName, String targetCents,
                           String confirmedCents, String pendingCents, boolean closed,
                           Instant createdAt, List<MemberView> members,
                           List<ContributionView> contributions) {}

    @Transactional(readOnly = true)
    public List<PoolView> list(String userId) {
        return pools.findVisiblePools(userId).stream()
                .filter(pool -> canAccess(pool, userId))
                .map(this::view)
                .toList();
    }

    @Transactional
    public PoolView create(String userId, CreateRequest request) {
        if (request == null || request.title() == null ||
                request.title().isBlank() || request.title().trim().length() > 120) {
            throw error(HttpStatus.BAD_REQUEST, "Enter a gift title of 1–120 characters.");
        }
        long target = parseCents(request.targetCents());
        requireFriend(userId, request.recipientId());
        if (request.contributorIds() == null || request.contributorIds().isEmpty() ||
                request.contributorIds().size() > 50) {
            throw error(HttpStatus.BAD_REQUEST, "Choose between 1 and 50 other contributors.");
        }
        Set<String> members = new HashSet<>();
        for (String id : request.contributorIds()) {
            if (Objects.equals(id, request.recipientId())) {
                throw error(HttpStatus.BAD_REQUEST, "The gift recipient cannot be a contributor.");
            }
            requireFriend(userId, id);
            members.add(id);
        }
        GiftPool pool = new GiftPool(request.title().trim(), userId,
                request.recipientId(), target, members);
        return view(pools.save(pool));
    }

    @Transactional
    public PoolView record(String userId, String poolId, ContributionRequest request) {
        GiftPool pool = lockPool(poolId, userId);
        if (request == null) throw error(HttpStatus.BAD_REQUEST, "Contribution details required.");
        long amount = parseCents(request.amountCents());
        String requestId = validateRequestId(request.requestId());

        // Retry the same submission without creating another contribution.
        // Scope the identifier to this pool and contributor.
        String id = UUID.nameUUIDFromBytes((poolId + ":" + userId + ":" + requestId)
                .getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
        GiftContribution existing = contributions.findById(id).orElse(null);
        if (existing != null) {
            if (!poolId.equals(existing.getPoolId()) || !userId.equals(existing.getContributorId())
                    || amount != existing.getAmountCents()) {
                throw error(HttpStatus.CONFLICT, "Contribution request already used.");
            }
            return view(pool);
        }
        if (pool.isClosed()) throw error(HttpStatus.CONFLICT, "This gift pool is closed.");

        boolean pending = contributions.findByPoolIdOrderByCreatedAtDesc(poolId).stream()
                .anyMatch(c -> userId.equals(c.getContributorId())
                        && GiftContribution.PENDING.equals(c.getStatus()));
        if (pending) throw error(HttpStatus.CONFLICT, "Wait for your pending contribution to be resolved.");

        contributions.save(new GiftContribution(id, poolId, userId, amount));
        return view(pool);
    }

    @Transactional
    public PoolView resolve(String userId, String poolId, String contributionId, String action) {
        GiftPool pool = lockPool(poolId, userId);
        GiftContribution contribution = contributions.findById(contributionId)
                .filter(c -> poolId.equals(c.getPoolId()))
                .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Contribution not found."));
        boolean organizer = userId.equals(pool.getCreatorId());
        String status = switch (action) {
            case "confirm" -> {
                if (!organizer) throw error(HttpStatus.FORBIDDEN, "Only the organizer can confirm receipt.");
                yield GiftContribution.CONFIRMED;
            }
            case "reject" -> {
                if (!organizer) throw error(HttpStatus.FORBIDDEN, "Only the organizer can reject a contribution.");
                yield GiftContribution.REJECTED;
            }
            case "cancel" -> {
                if (!userId.equals(contribution.getContributorId())) {
                    throw error(HttpStatus.FORBIDDEN, "Only the contributor can cancel.");
                }
                yield GiftContribution.CANCELLED;
            }
            default -> throw error(HttpStatus.BAD_REQUEST, "Unknown contribution action.");
        };
        // Retries of already completed identical actions are harmless.
        if (status.equals(contribution.getStatus())) return view(pool);
        if (pool.isClosed() || !GiftContribution.PENDING.equals(contribution.getStatus())) {
            throw error(HttpStatus.CONFLICT, "This contribution can no longer be changed.");
        }
        contribution.resolve(status);
        contributions.save(contribution);
        return view(pool);
    }

    @Transactional
    public PoolView setClosed(String userId, String poolId, boolean closed) {
        GiftPool pool = lockPool(poolId, userId);
        if (!userId.equals(pool.getCreatorId())) {
            throw error(HttpStatus.FORBIDDEN, "Only the organizer can close or reopen the pool.");
        }
        if (closed && contributions.findByPoolIdOrderByCreatedAtDesc(poolId).stream()
                .anyMatch(c -> GiftContribution.PENDING.equals(c.getStatus()))) {
            throw error(HttpStatus.CONFLICT, "Resolve all pending contributions before closing.");
        }
        pool.setClosed(closed);
        return view(pools.save(pool));
    }

    private GiftPool lockPool(String poolId, String userId) {
        if (poolId == null) throw error(HttpStatus.NOT_FOUND, "Gift pool not found.");
        // All contribution and close/reopen writes serialize on the same pool.
        GiftPool pool = entityManager.find(GiftPool.class, poolId, LockModeType.PESSIMISTIC_WRITE);
        if (pool == null || !canAccess(pool, userId)) {
            // Do not disclose existence to the recipient or another outsider.
            throw error(HttpStatus.NOT_FOUND, "Gift pool not found.");
        }
        return pool;
    }

    private boolean canAccess(GiftPool pool, String userId) {
        return userId != null && !userId.equals(pool.getRecipientId())
                && pool.getMemberIds().contains(userId);
    }

    private void requireFriend(String userId, String friendId) {
        if (friendId == null || friendId.isBlank() || friendId.equals(userId)
                || !users.existsById(friendId)) {
            throw error(HttpStatus.BAD_REQUEST, "Choose existing accepted friends.");
        }
        // Reuse the existing friend_requests table and its ACCEPTED status.
        // Parameter binding avoids building SQL from user-provided IDs.
        Long count = jdbc.queryForObject("""
                select count(*) from friend_requests
                where upper(status) = 'ACCEPTED'
                  and ((sender_id = ? and receiver_id = ?)
                    or (sender_id = ? and receiver_id = ?))
                """, Long.class, userId, friendId, friendId, userId);
        if (count == null || count == 0) {
            throw error(HttpStatus.BAD_REQUEST, "Choose existing accepted friends.");
        }
    }

    private static long parseCents(String value) {
        if (value == null || !value.matches("[0-9]{1,12}")) {
            throw error(HttpStatus.BAD_REQUEST, "Enter a positive amount with up to two decimal places.");
        }
        long amount = Long.parseLong(value);
        if (amount <= 0) throw error(HttpStatus.BAD_REQUEST, "The amount must be greater than zero.");
        return amount;
    }

    private static String validateRequestId(String value) {
        try {
            String canonical = UUID.fromString(value).toString();
            if (!canonical.equals(value)) throw new IllegalArgumentException();
            return canonical;
        } catch (RuntimeException exception) {
            throw error(HttpStatus.BAD_REQUEST, "Invalid contribution request ID.");
        }
    }

    private PoolView view(GiftPool pool) {
        Set<String> ids = new HashSet<>(pool.getMemberIds());
        ids.add(pool.getRecipientId());
        Map<String, String> names = new HashMap<>();
        for (User user : users.findAllById(ids)) {
            String name = user.getName();
            names.put(user.getId(), name == null || name.isBlank() ? "Hangout user" : name);
        }
        List<MemberView> members = pool.getMemberIds().stream().sorted()
                .map(id -> new MemberView(id, names.getOrDefault(id, "Former member"))).toList();
        BigInteger confirmed = BigInteger.ZERO;
        BigInteger pending = BigInteger.ZERO;
        List<ContributionView> history = new ArrayList<>();
        for (GiftContribution c : contributions.findByPoolIdOrderByCreatedAtDesc(pool.getId())) {
            BigInteger amount = BigInteger.valueOf(c.getAmountCents());
            if (GiftContribution.CONFIRMED.equals(c.getStatus())) confirmed = confirmed.add(amount);
            if (GiftContribution.PENDING.equals(c.getStatus())) pending = pending.add(amount);
            history.add(new ContributionView(c.getId(), c.getContributorId(),
                    names.getOrDefault(c.getContributorId(), "Former member"),
                    amount.toString(), c.getStatus(), c.getCreatedAt(), c.getResolvedAt()));
        }
        return new PoolView(pool.getId(), pool.getTitle(), pool.getCreatorId(),
                names.getOrDefault(pool.getCreatorId(), "Former member"), pool.getRecipientId(),
                names.getOrDefault(pool.getRecipientId(), "Former member"),
                Long.toString(pool.getTargetCents()), confirmed.toString(), pending.toString(),
                pool.isClosed(), pool.getCreatedAt(), members, history);
    }

    private static GiftException error(HttpStatus status, String message) {
        return new GiftException(status, message);
    }

    public static class GiftException extends RuntimeException {
        private final HttpStatus status;
        public GiftException(HttpStatus status, String message) {
            super(message);
            this.status = status;
        }
        public HttpStatus getStatus() { return status; }
    }
}
