package com.hangout.backend;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface GiftContributionRepository extends JpaRepository<GiftContribution, String> {
    List<GiftContribution> findByPoolIdOrderByCreatedAtDesc(String poolId);
}
