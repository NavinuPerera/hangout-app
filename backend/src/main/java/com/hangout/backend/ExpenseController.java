package com.hangout.backend;

import jakarta.servlet.http.HttpSession;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/expenses")
@CrossOrigin(
        origins = "http://localhost:5173",
        allowCredentials = "true"
)
public class ExpenseController {

    private static final BigDecimal MAX_AMOUNT =
            new BigDecimal("9999999999.99");

    private final ExpenseRepository expenseRepository;
    private final EventRepository eventRepository;
    private final EventInvitationRepository invitationRepository;
    private final UserRepository userRepository;
    private final ExpenseService expenseService;
    private final SettlementRepository settlementRepository;
    private final EntityManager entityManager;

    public ExpenseController(
            ExpenseRepository expenseRepository,
            EventRepository eventRepository,
            EventInvitationRepository invitationRepository,
            UserRepository userRepository,
            ExpenseService expenseService,
            SettlementRepository settlementRepository,
            EntityManager entityManager) {

        this.expenseRepository = expenseRepository;
        this.eventRepository = eventRepository;
        this.invitationRepository = invitationRepository;
        this.userRepository = userRepository;
        this.expenseService = expenseService;
        this.settlementRepository = settlementRepository;
        this.entityManager = entityManager;
    }

    @GetMapping("/event/{eventId}")
    public ResponseEntity<?> getEventExpenses(
            @PathVariable String eventId,
            HttpSession session) {

        String currentUserId = getUserId(session);

        if (currentUserId == null) {
            return unauthorized();
        }

        Event event = eventRepository.findById(eventId).orElse(null);

        if (event == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Event not found"));
        }

        if (!canAccessEvent(event, currentUserId)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "You do not have access to this event"));
        }

        List<Expense> expenses =
                expenseRepository.findByEventIdOrderByCreatedAtDesc(eventId);

        return ResponseEntity.ok(expenses);
    }

    // Personal net balance and the expense-by-expense breakdown.
    // The user's identity is taken from the server session, not the URL.
    @GetMapping("/event/{eventId}/balances")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getEventBalances(
            @PathVariable String eventId,
            HttpSession session) {

        String currentUserId = getUserId(session);

        if (currentUserId == null) {
            return unauthorized();
        }

        Event event = eventRepository.findById(eventId).orElse(null);

        if (event == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Event not found"));
        }

        if (!canAccessEvent(event, currentUserId)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "You do not have access to this event"));
        }

        List<Expense> expenses =
                expenseRepository.findByEventIdOrderByCreatedAtDesc(eventId);

        return ResponseEntity.ok(
                expenseService.calculateBalances(
                        currentUserId, expenses,
                        Map.of(eventId, eventDisplayName(event))));
    }

    // Aggregate only events the logged-in user hosts or has accepted.
    // Deduplicate event IDs before loading expenses.
    @GetMapping("/balances")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getPersonalBalances(HttpSession session) {

        String currentUserId = getUserId(session);
        if (currentUserId == null) {
            return unauthorized();
        }

        Map<String, Event> accessibleEvents = new LinkedHashMap<>();

        for (Event event : eventRepository.findByOwnerId(currentUserId)) {
            accessibleEvents.put(event.getId(), event);
        }

        Set<String> acceptedEventIds = new HashSet<>();
        for (EventInvitation invitation : invitationRepository.findByReceiverId(currentUserId)) {
            if ("ACCEPTED".equalsIgnoreCase(invitation.getStatus())) {
                acceptedEventIds.add(invitation.getEventId());
            }
        }

        // findAllById skips stale invitations whose events no longer exist.
        for (Event event : eventRepository.findAllById(acceptedEventIds)) {
            accessibleEvents.putIfAbsent(event.getId(), event);
        }

        List<Expense> expenses = new ArrayList<>();
        Map<String, String> eventNames = new HashMap<>();
        for (Event event : accessibleEvents.values()) {
            eventNames.put(event.getId(), eventDisplayName(event));
            expenses.addAll(
                    expenseRepository.findByEventIdOrderByCreatedAtDesc(event.getId()));
        }

        // Net debts with the same person across all accessible events,
        // not just the sum of event-level "you owe" and "you are owed" totals.
        return ResponseEntity.ok(
                expenseService.calculateBalances(currentUserId, expenses, eventNames));
    }

    private String eventDisplayName(Event event) {
        String name = event.getName();
        return name == null || name.isBlank() ? "Unnamed event" : name;
    }

    @PostMapping("/event/{eventId}")
    @Transactional
    public ResponseEntity<?> createExpense(
            @PathVariable String eventId,
            @RequestBody ExpenseRequest request,
            HttpSession session) {

        String currentUserId = getUserId(session);

        if (currentUserId == null) {
            return unauthorized();
        }

        Event event = entityManager.find(Event.class, eventId, LockModeType.PESSIMISTIC_WRITE);

        if (event == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Event not found"));
        }

        if (!canAccessEvent(event, currentUserId)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "You do not have access to this event"));
        }

        String description = request.getDescription();

        if (description == null || description.trim().isEmpty()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Expense description is required"));
        }

        if (description.trim().length() > 255) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Expense description is too long"));
        }

        BigDecimal amount = request.getAmount();

        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0
                || amount.compareTo(MAX_AMOUNT) > 0) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Enter a positive amount up to 9999999999.99"));
        }

        try {
            amount = amount.setScale(2, RoundingMode.UNNECESSARY);
        } catch (ArithmeticException exception) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Expense amount cannot contain fractional cents"));
        }

        String paidByUserId = request.getPaidByUserId();

        if (paidByUserId == null || paidByUserId.isBlank()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "A payer is required"));
        }

        List<String> participantUserIds = request.getParticipantUserIds();

        if (participantUserIds == null || participantUserIds.isEmpty()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "At least one expense participant is required"));
        }

        if (participantUserIds.stream().anyMatch(
                id -> id == null || id.isBlank())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Invalid expense participant"));
        }

        Set<String> eventMemberIds = getEventMemberIds(event);

        if (!eventMemberIds.contains(paidByUserId)) {
            return ResponseEntity.badRequest()
                    .body(Map.of(
                            "error",
                            "The payer must be an accepted member of the event"
                    ));
        }

        Set<String> uniqueParticipantIds = new HashSet<>(participantUserIds);

        if (!eventMemberIds.containsAll(uniqueParticipantIds)) {
            return ResponseEntity.badRequest()
                    .body(Map.of(
                            "error",
                            "All expense participants must be accepted members of the event"
                    ));
        }

        for (String participantId : uniqueParticipantIds) {
            if (!userRepository.existsById(participantId)) {
                return ResponseEntity.badRequest()
                        .body(Map.of("error", "One or more expense participants do not exist"));
            }
        }

        if (!userRepository.existsById(paidByUserId)) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Payer does not exist"));
        }

        List<String> orderedParticipantIds = new ArrayList<>(uniqueParticipantIds);
        orderedParticipantIds.sort(String::compareTo);

        Expense expense = new Expense();

        expense.setEventId(eventId);
        expense.setDescription(description.trim());
        expense.setAmount(amount);
        expense.setPaidByUserId(paidByUserId);
        expense.setParticipantUserIds(orderedParticipantIds);
        expense.prepareNewExpense(currentUserId);

        Expense savedExpense = expenseRepository.save(expense);

        return ResponseEntity.status(HttpStatus.CREATED)
                .body(savedExpense);
    }

    @DeleteMapping("/{expenseId}")
    @Transactional
    public ResponseEntity<?> deleteExpense(
            @PathVariable String expenseId,
            HttpSession session) {

        String currentUserId = getUserId(session);

        if (currentUserId == null) {
            return unauthorized();
        }

        Expense expense =
                expenseRepository.findById(expenseId).orElse(null);

        if (expense == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Expense not found"));
        }

        Event event = entityManager.find(Event.class, expense.getEventId(), LockModeType.PESSIMISTIC_WRITE);

        if (event == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Event not found"));
        }

        if (!canAccessEvent(event, currentUserId)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "You do not have access to this event"));
        }

        boolean isHost =
                currentUserId.equals(event.getOwnerId());

        boolean createdExpense =
                currentUserId.equals(expense.getCreatedByUserId());

        if (!isHost && !createdExpense) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of(
                            "error",
                            "Only the host or expense creator can delete this expense"
                    ));
        }

        // Keep the original accounting intact while a real-world payment
        // is pending or confirmed. New expenses can still be added.
        if (settlementRepository.existsByEventIdAndStatusIn(event.getId(),
                List.of(Settlement.PENDING, Settlement.CONFIRMED))) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "Expenses cannot be deleted while this event has pending or confirmed payments."));
        }

        expenseRepository.delete(expense);

        return ResponseEntity.ok(
                Map.of("message", "Expense deleted successfully")
        );
    }

    private boolean canAccessEvent(Event event, String userId) {

        if (userId.equals(event.getOwnerId())) {
            return true;
        }

        return invitationRepository
                .findByEventIdAndReceiverId(event.getId(), userId)
                .map(invitation -> "ACCEPTED".equalsIgnoreCase(invitation.getStatus()))
                .orElse(false);
    }

    private Set<String> getEventMemberIds(Event event) {

        Set<String> memberIds = new HashSet<>();
        memberIds.add(event.getOwnerId());

        List<EventInvitation> invitations =
                invitationRepository.findByEventId(event.getId());

        for (EventInvitation invitation : invitations) {
            if ("ACCEPTED".equalsIgnoreCase(invitation.getStatus())) {
                memberIds.add(invitation.getReceiverId());
            }
        }

        return memberIds;
    }

    private String getUserId(HttpSession session) {
        return (String) session.getAttribute("userId");
    }

    private ResponseEntity<Map<String, String>> unauthorized() {
        return ResponseEntity
                .status(HttpStatus.UNAUTHORIZED)
                .body(Map.of("error", "Not logged in"));
    }
}
