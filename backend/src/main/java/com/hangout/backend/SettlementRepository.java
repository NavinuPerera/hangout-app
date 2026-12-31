package com.hangout.backend;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface SettlementRepository extends JpaRepository<Settlement, String> {

    List<Settlement> findByEventIdAndStatus(String eventId, String status);

    List<Settlement> findByEventIdInAndStatus(Collection<String> eventIds, String status);

    List<Settlement> findByEventIdInAndStatusIn(Collection<String> eventIds, Collection<String> statuses);

    List<Settlement> findByPayerIdOrRecipientIdOrderByCreatedAtDesc(String payerId, String recipientId);

    boolean existsByEventId(String eventId);

    boolean existsByEventIdAndStatusIn(String eventId, Collection<String> statuses);
}
