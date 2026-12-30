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

    public ExpenseService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    public BalanceResponse calculateBalances(
            String currentUserId,
            List<Expense> expenses) {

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
                    addEntry(byPerson, participantId, share, expense);
                } else if (currentUserId.equals(participantId)) {
                    addEntry(byPerson, payerId, -share, expense);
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
                List.copyOf(balances)
        );
    }

    private static long toCents(BigDecimal amount) {
        // Refuse fractional cents instead of silently rounding money.
        return amount.movePointRight(2).longValueExact();
    }

    private static void addEntry(
            Map<String, RunningBalance> byPerson,
            String personId,
            long signedCents,
            Expense expense) {

        RunningBalance balance = byPerson.computeIfAbsent(
                personId, ignored -> new RunningBalance());

        balance.netCents = Math.addExact(balance.netCents, signedCents);
        balance.breakdown.add(new BalanceResponse.BreakdownItem(
                expense.getId(),
                expense.getDescription(),
                Long.toString(signedCents)
        ));
    }

    private static class RunningBalance {
        long netCents;
        final List<BalanceResponse.BreakdownItem> breakdown = new ArrayList<>();
    }
}
