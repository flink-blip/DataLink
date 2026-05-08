package com.datalink.auth;

import com.datalink.audit.AuditLogService;
import com.datalink.common.ApiResponse;
import com.datalink.common.AuthContext;
import com.datalink.common.BusinessException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.NotBlank;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final UserStore userStore;
    private final JwtUtil jwtUtil;
    private final AuditLogService auditLogService;

    public AuthController(UserStore userStore, JwtUtil jwtUtil, AuditLogService auditLogService) {
        this.userStore = userStore;
        this.jwtUtil = jwtUtil;
        this.auditLogService = auditLogService;
    }

    @PostMapping("/login")
    public ApiResponse<Map<String, Object>> login(@RequestBody LoginRequest req, HttpServletRequest http) {
        User user = userStore.findByUsername(req.username());
        String ip = clientIp(http);
        if (user == null || !"ACTIVE".equals(user.getStatus())
                || !userStore.verify(req.password(), user.getPasswordHash())) {
            auditLogService.logLogin(req.username(), ip, false, "invalid credentials");
            throw new BusinessException(401, "用户名或密码错误");
        }
        String token = jwtUtil.generate(user.getUsername(), user.getRole());
        userStore.recordLogin(user.getUsername());
        auditLogService.logLogin(user.getUsername(), ip, true, null);
        return ApiResponse.ok(Map.of(
                "token", token,
                "username", user.getUsername(),
                "role", user.getRole()
        ));
    }

    @GetMapping("/me")
    public ApiResponse<Map<String, String>> me() {
        AuthContext.CurrentUser cu = AuthContext.get();
        if (cu == null) throw new BusinessException(401, "未登录");
        return ApiResponse.ok(Map.of("username", cu.username(), "role", cu.role()));
    }

    private String clientIp(HttpServletRequest req) {
        String xff = req.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) return xff.split(",")[0].trim();
        return req.getRemoteAddr();
    }

    public record LoginRequest(@NotBlank String username, @NotBlank String password) {}
}
