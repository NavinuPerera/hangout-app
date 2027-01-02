package com.hangout.backend;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;

public interface GiftPoolRepository extends JpaRepository<GiftPool, String> {

    @Query("""
            select p from GiftPool p
            where :userId member of p.memberIds
              and p.recipientId <> :userId
            order by p.createdAt desc
            """)
    List<GiftPool> findVisiblePools(@Param("userId") String userId);
}
