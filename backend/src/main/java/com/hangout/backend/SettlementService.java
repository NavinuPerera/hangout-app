package com.hangout.backend;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
public class SettlementService {

    private final SettlementRepository settlementRepository;
    private final EventRepository eventRepository;
    private final EventInvitationRepository invitationRepository;
    private final ExpenseRepository expenseRepository;
    private final UserRepository userRepository;
    private final ExpenseService expenseService;
    private final EntityManager entityManager;

    public SettlementService(
            SettlementRepository settlementRepository,
            EventRepository eventRepository,
            EventInvitationRepository invitationRepository,
            ExpenseRepository expenseRepository,
            UserRepository userRepository,
            ExpenseService expenseService,
            EntityManager entityManager) {
        this.settlementRepository = settlementRepository;
        this.eventRepository = eventRepository;
        this.invitationRepository = invitationRepository;
        this.expenseRepository = expenseRepository;
        this.userRepository = userRepository;
        this.expenseService = expenseService;
        this.entityManager = entityManager;
    }

    /** Record a partial or full payment for one event and one person. */
    @Transactional
    public Settlement recordPayment(
            String payerId, String eventId, String recipientId, String requestedCents) {

        if (eventId == null || eventId.isBlank() || recipientId == null
                || recipientId.isBlank() || payerId.equals(recipientId)) {
            throw error(HttpStatus.BAD_REQUEST, "Choose an event and another person.");
        }

        long amountCents;
        try {
            if (requestedCents == null || !requestedCents.matches("[0-9]{1,19}")) {
                throw new NumberFormatException();
            }
            amountCents = Long.parseLong(requestedCents);
            if (amountCents <= 0) throw new NumberFormatException();
        } catch (NumberFormatException e) {
            throw error(HttpStatus.BAD_REQUEST, "Payment amount must be positive integer cents.");
        }

        // All financial writes and event deletions lock on the same event row.
        // Competing requests cannot both record the same outstanding debt.
        Event event = lockEvent(eventId);
        if (!canAccessEvent(event, payerId)) {
            throw error(HttpStatus.FORBIDDEN, "You do not have access to this event.");
        }
        if (!userRepository.existsById(recipientId)) {
            throw error(HttpStatus.BAD_REQUEST, "The payment recipient no longer exists.");
        }

        for (Settlement pending : settlementRepository.findByEventIdAndStatus(eventId, Settlement.PENDING)) {
            boolean samePair =
                    (payerId.equals(pending.getPayerId()) && recipientId.equals(pending.getRecipientId()))
                    || (payerId.equals(pending.getRecipientId()) && recipientId.equals(pending.getPayerId()));
            if (samePair) {
                throw error(HttpStatus.CONFLICT, "A payment for this person and event is already awaiting confirmation.");
            }
        }

        // Include all previously confirmed payments, not just expense shares.
        BalanceResponse balance = expenseService.calculateBalances(
                payerId,
                expenseRepository.findByEventIdOrderByCreatedAtDesc(eventId),
                Map.of(eventId, eventName(event)));

        long net = balance.balances().stream()
                .filter(person -> recipientId.equals(person.userId()))
                .mapToLong(person -> Long.parseLong(person.netCents()))
                .findFirst().orElse(0L);

        if (net >= 0) {
            throw error(HttpStatus.CONFLICT, "You do not owe this person for this event.");
        }

        // The amount may be smaller than the debt, but never larger.
        // Comparing negative amounts avoids overflow when net is Long.MIN_VALUE.
        if (net > -amountCents) {
            throw error(HttpStatus.CONFLICT,
                    "Payment exceeds your current outstanding balance. Refresh and try again.");
        }

        return settlementRepository.save(new Settlement(eventId, payerId, recipientId, amountCents));
    }

    /** Only the recipient may confirm/dispute; only the payer may cancel. */
    @Transactional
    public void resolvePayment(String currentUserId, String settlementId, String action) {
        Settlement settlement = settlementRepository.findById(settlementId)
                .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Payment not found."));

        String targetStatus;
        switch (action) {
            case "confirm" -> targetStatus = Settlement.CONFIRMED;
            case "dispute" -> targetStatus = Settlement.DISPUTED;
            case "cancel" -> targetStatus = Settlement.CANCELLED;
            default -> throw error(HttpStatus.BAD_REQUEST, "Unknown payment action.");
        }

        String authorizedUserId = Settlement.CANCELLED.equals(targetStatus)
                ? settlement.getPayerId() : settlement.getRecipientId();
        if (!currentUserId.equals(authorizedUserId)) {
            throw error(HttpStatus.FORBIDDEN, "You cannot perform this action.");
        }

        lockEvent(settlement.getEventId());

        // Re-read after acquiring the event lock to avoid resolving a stale
        // PENDING object when another request has already confirmed/cancelled.
        entityManager.refresh(settlement, LockModeType.PESSIMISTIC_WRITE);

        if (!Settlement.PENDING.equals(settlement.getStatus())) {
            throw error(HttpStatus.CONFLICT, "This payment has already been resolved.");
        }

        // Confirmation records receipt of the actual reported amount.
        // New expenses added meanwhile stay outstanding (or create a refund
        // balance if the direction of the debt changed).
        settlement.resolve(targetStatus);
        settlementRepository.save(settlement);
    }

    @Transactional(readOnly = true)
    public List<SettlementResponse> getActivity(String currentUserId) {
        List<Settlement> payments = settlementRepository
                .findByPayerIdOrRecipientIdOrderByCreatedAtDesc(currentUserId, currentUserId);

        Set<String> userIds = new HashSet<>();
        Set<String> eventIds = new HashSet<>();
        for (Settlement payment : payments) {
            userIds.add(payment.getPayerId());
            userIds.add(payment.getRecipientId());
            eventIds.add(payment.getEventId());
        }

        Map<String, String> userNames = new HashMap<>();
        for (User user : userRepository.findAllById(userIds)) {
            String name = user.getName();
            userNames.put(user.getId(), name == null || name.isBlank() ? "Hangout user" : name);
        }

        Map<String, String> eventNames = new HashMap<>();
        for (Event event : eventRepository.findAllById(eventIds)) {
            eventNames.put(event.getId(), eventName(event));
        }

        List<SettlementResponse> result = new ArrayList<>();
        for (Settlement payment : payments) {
            result.add(new SettlementResponse(
                    payment.getId(), payment.getEventId(),
                    eventNames.getOrDefault(payment.getEventId(), "Former event"),
                    payment.getPayerId(), userNames.getOrDefault(payment.getPayerId(), "Former member"),
                    payment.getRecipientId(), userNames.getOrDefault(payment.getRecipientId(), "Former member"),
                    currentUserId.equals(payment.getRecipientId()),
                    Long.toString(payment.getAmountCents()), payment.getStatus(),
                    payment.getCreatedAt(), payment.getResolvedAt()));
        }
        return result;
    }

    private Event lockEvent(String eventId) {
        Event event = entityManager.find(Event.class, eventId, LockModeType.PESSIMISTIC_WRITE);
        if (event == null) throw error(HttpStatus.NOT_FOUND, "Event not found.");
        return event;
    }

    private boolean canAccessEvent(Event event, String userId) {
        return userId.equals(event.getOwnerId())
                || invitationRepository.findByEventIdAndReceiverId(event.getId(), userId)
                  .map(invitation -> "ACCEPTED".equalsIgnoreCase(invitation.getStatus()))
                  .orElse(false);
    }

    private static String eventName(Event event) {
        String name = event.getName();
        return name == null || name.isBlank() ? "Unnamed event" : name;
    }

    private static PaymentException error(HttpStatus status, String message) {
        return new PaymentException(status, message);
    }

    public static class PaymentException extends RuntimeException {
        private final HttpStatus status;
        public PaymentException(HttpStatus status, String message) {
            super(message);
            this.status = status;
        }
        public HttpStatus getStatus() { return status; }
    }
}
