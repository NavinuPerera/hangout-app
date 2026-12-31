package com.hangout.backend;

import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

@Service
public class ExpenseService {

    private final UserRepository userRepository;
    private final SettlementRepository settlementRepository;

    public ExpenseService(UserRepository userRepository, SettlementRepository settlementRepository) {
        this.userRepository = userRepository;
        this.settlementRepository = settlementRepository;
    }

    public BalanceResponse calculateBalances(
            String currentUserId,
            List<Expense> expenses) {
        return calculateBalances(currentUserId, expenses, Map.of());
    }

    public BalanceResponse calculateBalances(
            String currentUserId,
            List<Expense> expenses,
            Map<String, String> eventNames) {

        // Each person has a separate running balance. Do not transfer debts
        // through third parties: net only the debts between the same two people.
        Map<String, RunningBalance> byPerson = new TreeMap<>();

        for (Expense expense : expenses) {
            String payerId = expense.getPaidByUserId();

            // Exactly the same ordering and leftover-cent rule as App.jsx.
            List<String> participants = expense.getParticipantUserIds()
                    .stream()
                    .distinct()
                    .sorted()
                    .toList();

            if (participants.isEmpty()) {
                throw new IllegalStateException("Expense has no participants");
            }

            long totalCents = toCents(expense.getAmount());

            if (totalCents <= 0) {
                throw new IllegalStateException("Expense amount must be positive");
            }

            long baseShare = totalCents / participants.size();
            long remainder = totalCents % participants.size();

            for (int i = 0; i < participants.size(); i++) {
                String participantId = participants.get(i);
                long share = baseShare + (i < remainder ? 1 : 0);

                // A person's own share never becomes a debt to themselves.
                if (participantId.equals(payerId) || share == 0) {
                    continue;
                }

                if (currentUserId.equals(payerId)) {
                    addEntry(byPerson, participantId, share, expense, eventNames);
                } else if (currentUserId.equals(participantId)) {
                    addEntry(byPerson, payerId, -share, expense, eventNames);
                }
            }
        }

        // Fetch pending and confirmed payments together so an event cannot
        // appear closed because a request changed status between two queries.
        Map<String, Integer> pendingByEvent = new HashMap<>();
        if (!eventNames.isEmpty()) {
            List<Settlement> payments = settlementRepository.findByEventIdInAndStatusIn(
                    eventNames.keySet(), List.of(Settlement.PENDING, Settlement.CONFIRMED));

            for (Settlement payment : payments) {
                boolean sent = currentUserId.equals(payment.getPayerId());
                boolean received = currentUserId.equals(payment.getRecipientId());
                if (!sent && !received) continue;

                if (Settlement.PENDING.equals(payment.getStatus())) {
                    pendingByEvent.merge(payment.getEventId(), 1, Math::addExact);
                    continue;
                }

                if (Settlement.CONFIRMED.equals(payment.getStatus())) {
                    if (sent) {
                        addPayment(byPerson, payment.getRecipientId(), payment.getAmountCents(),
                                payment, "Payment sent", eventNames);
                    } else {
                        addPayment(byPerson, payment.getPayerId(), -payment.getAmountCents(),
                                payment, "Payment received", eventNames);
                    }
                }
            }
        }

        Map<String, String> names = new HashMap<>();

        for (User user : userRepository.findAllById(byPerson.keySet())) {
            String name = user.getName();
            names.put(user.getId(),
                    name == null || name.isBlank() ? "Hangout user" : name);
        }

        long owedToYou = 0;
        long youOwe = 0;
        List<BalanceResponse.PersonBalance> balances = new ArrayList<>();

        for (Map.Entry<String, RunningBalance> entry : byPerson.entrySet()) {
            String personId = entry.getKey();
            RunningBalance balance = entry.getValue();

            if (balance.netCents > 0) {
                owedToYou = Math.addExact(owedToYou, balance.netCents);
            } else if (balance.netCents < 0) {
                youOwe = Math.addExact(youOwe, Math.negateExact(balance.netCents));
            }

            balances.add(new BalanceResponse.PersonBalance(
                    personId,
                    names.getOrDefault(personId, "Former or unknown member"),
                    Long.toString(balance.netCents),
                    List.copyOf(balance.breakdown)
            ));
        }

        balances.sort(Comparator.comparing(BalanceResponse.PersonBalance::name)
                .thenComparing(BalanceResponse.PersonBalance::userId));

        return new BalanceResponse(
                Long.toString(owedToYou),
                Long.toString(youOwe),
                Long.toString(Math.subtractExact(owedToYou, youOwe)),
                List.copyOf(balances),
                buildEventSummaries(eventNames, balances, pendingByEvent)
        );
    }

    /**
     * Net each person's contributions separately within each event. An overall
     * zero is insufficient: owing B $10 while C owes you $10 is still open.
     */
    private static List<BalanceResponse.EventSummary> buildEventSummaries(
            Map<String, String> eventNames,
            List<BalanceResponse.PersonBalance> balances,
            Map<String, Integer> pendingByEvent) {

        Map<String, EventTotals> totalsByEvent = new HashMap<>();
        for (String eventId : eventNames.keySet()) {
            totalsByEvent.put(eventId, new EventTotals());
        }

        for (BalanceResponse.PersonBalance person : balances) {
            Map<String, Long> netByEvent = new HashMap<>();

            for (BalanceResponse.BreakdownItem item : person.breakdown()) {
                EventTotals totals = totalsByEvent.get(item.eventId());
                if (totals == null) continue;
                totals.recordCount = Math.incrementExact(totals.recordCount);

                netByEvent.merge(item.eventId(), Long.parseLong(item.signedCents()), Math::addExact);
            }

            // Sum incoming and outgoing balances only AFTER netting with this
            // particular counterparty within this particular event.
            for (Map.Entry<String, Long> entry : netByEvent.entrySet()) {
                EventTotals totals = totalsByEvent.get(entry.getKey());
                long net = entry.getValue();
                if (net > 0) {
                    totals.owedToYou = Math.addExact(totals.owedToYou, net);
                } else if (net < 0) {
                    totals.youOwe = Math.addExact(totals.youOwe, Math.negateExact(net));
                }
            }
        }

        List<BalanceResponse.EventSummary> result = new ArrayList<>();
        for (Map.Entry<String, EventTotals> entry : totalsByEvent.entrySet()) {
            String eventId = entry.getKey();
            EventTotals totals = entry.getValue();
            int pending = pendingByEvent.getOrDefault(eventId, 0);

            String status;
            if (pending > 0) {
                status = "PENDING_CONFIRMATION";
            } else if (totals.owedToYou > 0 || totals.youOwe > 0) {
                status = "OUTSTANDING";
            } else if (totals.recordCount > 0) {
                status = "CLOSED";
            } else {
                // An event without shared debt activity isn't completed just
                // because its initial balance is zero.
                status = "NO_SHARED_DEBTS";
            }

            result.add(new BalanceResponse.EventSummary(
                    eventId, eventNames.get(eventId), status,
                    Long.toString(totals.owedToYou),
                    Long.toString(totals.youOwe),
                    Long.toString(Math.subtractExact(totals.owedToYou, totals.youOwe)),
                    pending, totals.recordCount));
        }

        result.sort(Comparator.comparing(BalanceResponse.EventSummary::eventName)
                .thenComparing(BalanceResponse.EventSummary::eventId));
        return List.copyOf(result);
    }

    private static class EventTotals {
        long owedToYou;
        long youOwe;
        int recordCount;
    }

    private static long toCents(BigDecimal amount) {
        // Refuse fractional cents instead of silently rounding money.
        return amount.movePointRight(2).longValueExact();
    }

    private static void addEntry(
            Map<String, RunningBalance> byPerson,
            String personId,
            long signedCents,
            Expense expense,
            Map<String, String> eventNames) {

        RunningBalance balance = byPerson.computeIfAbsent(
                personId, ignored -> new RunningBalance());

        balance.netCents = Math.addExact(balance.netCents, signedCents);
        String eventId = expense.getEventId();
        String eventName = eventId == null
                ? "Unknown event"
                : eventNames.getOrDefault(eventId, "Unknown event");

        balance.breakdown.add(new BalanceResponse.BreakdownItem(
                expense.getId(),
                eventId,
                eventName,
                expense.getDescription(),
                Long.toString(signedCents),
                "EXPENSE"
        ));
    }

    private static void addPayment(
            Map<String, RunningBalance> byPerson, String personId, long signedCents,
            Settlement payment, String description, Map<String, String> eventNames) {

        RunningBalance balance = byPerson.computeIfAbsent(personId, ignored -> new RunningBalance());
        balance.netCents = Math.addExact(balance.netCents, signedCents);
        balance.breakdown.add(new BalanceResponse.BreakdownItem(
                "payment:" + payment.getId(),
                payment.getEventId(),
                eventNames.getOrDefault(payment.getEventId(), "Unknown event"),
                description,
                Long.toString(signedCents),
                "PAYMENT"
        ));
    }

    private static class RunningBalance {
        long netCents;
        final List<BalanceResponse.BreakdownItem> breakdown = new ArrayList<>();
    }
}
