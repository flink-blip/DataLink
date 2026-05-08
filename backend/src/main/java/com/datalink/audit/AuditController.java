package com.datalink.audit;

import com.datalink.common.ApiResponse;
import com.datalink.common.AuthContext;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.Map;

@RestController
@RequestMapping("/api/audit")
public class AuditController {
    private final AuditLogService auditLogService;

    public AuditController(AuditLogService auditLogService) {
        this.auditLogService = auditLogService;
    }

    @GetMapping("/logs")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) String username,
            @RequestParam(required = false) Long datasourceId,
            @RequestParam(required = false) String actionType,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String keyword,
            // 用 OffsetDateTime 接收 ISO 字符串，兼容前端 dayjs.toISOString() 输出的 "...Z" 格式
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        // 非 ADMIN / AUDITOR 强制只能看自己的日志（即使前端传别人的 username 也覆盖掉）
        AuthContext.CurrentUser cu = AuthContext.get();
        if (cu != null && !AuthContext.hasAnyRole("ADMIN", "AUDITOR")) {
            username = cu.username();
        }
        // 转到本地时区的 LocalDateTime（t_audit_log.created_at 没存时区）
        LocalDateTime fromLocal = from == null ? null
                : from.atZoneSameInstant(ZoneId.systemDefault()).toLocalDateTime();
        LocalDateTime toLocal = to == null ? null
                : to.atZoneSameInstant(ZoneId.systemDefault()).toLocalDateTime();
        Page<AuditLog> result = auditLogService.search(
                username, datasourceId, actionType, status, keyword, fromLocal, toLocal,
                PageRequest.of(page, Math.min(size, 200)));
        return ApiResponse.ok(Map.of(
                "items", result.getContent(),
                "total", result.getTotalElements(),
                "page", page,
                "size", size));
    }
}
