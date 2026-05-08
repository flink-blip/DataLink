package com.datalink.audit;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {

    @Query("""
            SELECT a FROM AuditLog a
            WHERE (:username IS NULL OR a.username = :username)
              AND (:datasourceId IS NULL OR a.datasourceId = :datasourceId)
              AND (:actionType IS NULL OR a.actionType = :actionType)
              AND (:status IS NULL OR a.status = :status)
              AND (:keyword IS NULL OR a.sqlText LIKE %:keyword%)
              AND (:from IS NULL OR a.createdAt >= :from)
              AND (:to IS NULL OR a.createdAt <= :to)
            ORDER BY a.id DESC
           """)
    Page<AuditLog> search(
            @Param("username") String username,
            @Param("datasourceId") Long datasourceId,
            @Param("actionType") String actionType,
            @Param("status") String status,
            @Param("keyword") String keyword,
            @Param("from") LocalDateTime from,
            @Param("to") LocalDateTime to,
            Pageable pageable);

    /** 分批删除：每次最多 :limit 条，避免单事务锁表过久 */
    @Modifying
    @Transactional
    @Query(value = "DELETE FROM t_audit_log WHERE created_at < :cutoff LIMIT :limit",
           nativeQuery = true)
    int deleteOlderThanLimit(@Param("cutoff") LocalDateTime cutoff,
                             @Param("limit") int limit);
}
