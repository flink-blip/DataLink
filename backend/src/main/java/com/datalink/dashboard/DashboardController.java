package com.datalink.dashboard;

import com.datalink.common.ApiResponse;
import com.datalink.common.AuthContext;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {

    @PersistenceContext
    private EntityManager em;

    @GetMapping("/summary")
    public ApiResponse<Map<String, Object>> summary() {
        // Dashboard 含全平台统计 + 最近被拦截 SQL 文本（其他用户的），仅给 ADMIN / DBA / AUDITOR
        AuthContext.requireAnyRole("ADMIN", "DBA", "AUDITOR");
        Map<String, Object> data = new LinkedHashMap<>();

        LocalDateTime startOfDay = LocalDate.now().atStartOfDay();
        LocalDateTime weekAgo = LocalDateTime.now().minusDays(6).truncatedTo(java.time.temporal.ChronoUnit.DAYS);

        long totalToday = ((Number) em.createQuery(
                "SELECT COUNT(a) FROM AuditLog a WHERE a.createdAt >= :since AND a.actionType = 'EXECUTE'")
                .setParameter("since", startOfDay).getSingleResult()).longValue();

        long blockedToday = ((Number) em.createQuery(
                "SELECT COUNT(a) FROM AuditLog a WHERE a.createdAt >= :since AND a.status = 'BLOCKED'")
                .setParameter("since", startOfDay).getSingleResult()).longValue();

        long failedToday = ((Number) em.createQuery(
                "SELECT COUNT(a) FROM AuditLog a WHERE a.createdAt >= :since AND a.status IN ('FAILED', 'TIMEOUT')")
                .setParameter("since", startOfDay).getSingleResult()).longValue();

        long activeUsers = ((Number) em.createQuery(
                "SELECT COUNT(DISTINCT a.username) FROM AuditLog a WHERE a.createdAt >= :since")
                .setParameter("since", startOfDay).getSingleResult()).longValue();

        long datasourceCount = ((Number) em.createQuery(
                "SELECT COUNT(d) FROM Datasource d WHERE d.deleted = 0").getSingleResult()).longValue();

        long totalLogs = ((Number) em.createQuery("SELECT COUNT(a) FROM AuditLog a").getSingleResult()).longValue();

        Map<String, Object> kpi = new LinkedHashMap<>();
        kpi.put("executionsToday", totalToday);
        kpi.put("blockedToday", blockedToday);
        kpi.put("failedToday", failedToday);
        kpi.put("activeUsers", activeUsers);
        kpi.put("datasourceCount", datasourceCount);
        kpi.put("totalLogs", totalLogs);
        data.put("kpi", kpi);

        // 7-day trend
        @SuppressWarnings("unchecked")
        List<Object[]> dayCounts = em.createNativeQuery(
                "SELECT DATE(created_at) AS d, COUNT(*) AS c, " +
                        "SUM(CASE WHEN status = 'BLOCKED' THEN 1 ELSE 0 END) AS blocked " +
                        "FROM t_audit_log " +
                        "WHERE action_type = 'EXECUTE' AND created_at >= :since " +
                        "GROUP BY DATE(created_at) ORDER BY d ASC")
                .setParameter("since", weekAgo).getResultList();
        List<Map<String, Object>> trend = new ArrayList<>();
        Map<String, long[]> byDay = new HashMap<>();
        for (Object[] row : dayCounts) {
            String day = row[0].toString();
            long total = ((Number) row[1]).longValue();
            long blocked = ((Number) row[2]).longValue();
            byDay.put(day, new long[]{total, blocked});
        }
        for (int i = 6; i >= 0; i--) {
            LocalDate d = LocalDate.now(ZoneId.systemDefault()).minusDays(i);
            String key = d.toString();
            long[] vals = byDay.getOrDefault(key, new long[]{0, 0});
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("date", key);
            point.put("total", vals[0]);
            point.put("blocked", vals[1]);
            trend.add(point);
        }
        data.put("trend", trend);

        // status distribution today
        @SuppressWarnings("unchecked")
        List<Object[]> statusRows = em.createQuery(
                "SELECT a.status, COUNT(a) FROM AuditLog a WHERE a.createdAt >= :since AND a.actionType = 'EXECUTE' " +
                        "GROUP BY a.status")
                .setParameter("since", weekAgo).getResultList();
        List<Map<String, Object>> statusDist = new ArrayList<>();
        for (Object[] row : statusRows) {
            statusDist.add(Map.of("name", row[0], "value", row[1]));
        }
        data.put("statusDistribution", statusDist);

        // top users (last 7 days)
        @SuppressWarnings("unchecked")
        List<Object[]> userRows = em.createQuery(
                "SELECT a.username, COUNT(a) AS c FROM AuditLog a WHERE a.createdAt >= :since " +
                        "GROUP BY a.username ORDER BY c DESC")
                .setParameter("since", weekAgo).setMaxResults(10).getResultList();
        List<Map<String, Object>> topUsers = new ArrayList<>();
        for (Object[] row : userRows) {
            topUsers.add(Map.of("name", row[0], "value", row[1]));
        }
        data.put("topUsers", topUsers);

        // recent blocked (last 5)
        @SuppressWarnings("unchecked")
        List<com.datalink.audit.AuditLog> recentBlocked = em.createQuery(
                "SELECT a FROM AuditLog a WHERE a.status = 'BLOCKED' ORDER BY a.id DESC", com.datalink.audit.AuditLog.class)
                .setMaxResults(5).getResultList();
        data.put("recentBlocked", recentBlocked);

        return ApiResponse.ok(data);
    }
}
