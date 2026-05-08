package com.datalink.auth;

import com.datalink.common.AuthContext;
import com.datalink.common.BusinessException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

@Service
public class UserService {
    private static final Set<String> VALID_ROLES = Set.of("ADMIN", "DBA", "DEV", "ANALYST", "OPS", "AUDITOR");
    private static final Set<String> VALID_STATUS = Set.of("ACTIVE", "DISABLED");

    private final UserRepository repo;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();

    public UserService(UserRepository repo) {
        this.repo = repo;
    }

    public List<UserDTO.View> list() {
        requireAdmin();
        return repo.findAll().stream()
                .sorted((a, b) -> Long.compare(a.getId(), b.getId()))
                .map(UserDTO.View::from)
                .toList();
    }

    @Transactional
    public UserDTO.View create(UserDTO.CreateRequest req) {
        requireAdmin();
        validateRole(req.role);
        if (repo.existsByUsername(req.username)) {
            throw new BusinessException(409, "用户名已存在");
        }
        User u = new User();
        u.setUsername(req.username);
        u.setPasswordHash(encoder.encode(req.password));
        u.setRole(req.role.toUpperCase());
        u.setEmail(req.email);
        u.setStatus("ACTIVE");
        u.setCreatedAt(LocalDateTime.now());
        u.setUpdatedAt(LocalDateTime.now());
        repo.save(u);
        return UserDTO.View.from(u);
    }

    @Transactional
    public UserDTO.View update(Long id, UserDTO.UpdateRequest req) {
        requireAdmin();
        User u = repo.findById(id)
                .orElseThrow(() -> new BusinessException(404, "用户不存在"));
        AuthContext.CurrentUser cu = AuthContext.get();

        if (req.role != null && !req.role.isBlank()) {
            validateRole(req.role);
            // 不允许把唯一的 ADMIN 改掉
            if ("ADMIN".equals(u.getRole()) && !"ADMIN".equalsIgnoreCase(req.role)
                    && countActiveAdmins() <= 1) {
                throw new BusinessException(400, "系统至少需要保留 1 个 ADMIN 账号");
            }
            u.setRole(req.role.toUpperCase());
        }
        if (req.email != null) u.setEmail(req.email.isBlank() ? null : req.email);
        if (req.status != null && !req.status.isBlank()) {
            if (!VALID_STATUS.contains(req.status.toUpperCase())) {
                throw new BusinessException(400, "状态只能是 ACTIVE 或 DISABLED");
            }
            // 不允许禁用自己
            if ("DISABLED".equalsIgnoreCase(req.status)
                    && cu != null && u.getUsername().equals(cu.username())) {
                throw new BusinessException(400, "不能禁用当前登录账号");
            }
            // 不允许禁用最后一个 ADMIN
            if ("DISABLED".equalsIgnoreCase(req.status) && "ADMIN".equals(u.getRole())
                    && countActiveAdmins() <= 1) {
                throw new BusinessException(400, "至少保留 1 个 ACTIVE 状态的 ADMIN 账号");
            }
            u.setStatus(req.status.toUpperCase());
        }
        u.setUpdatedAt(LocalDateTime.now());
        repo.save(u);
        return UserDTO.View.from(u);
    }

    @Transactional
    public void delete(Long id) {
        requireAdmin();
        User u = repo.findById(id)
                .orElseThrow(() -> new BusinessException(404, "用户不存在"));
        AuthContext.CurrentUser cu = AuthContext.get();
        if (cu != null && u.getUsername().equals(cu.username())) {
            throw new BusinessException(400, "不能删除当前登录账号");
        }
        if ("ADMIN".equals(u.getRole()) && countActiveAdmins() <= 1) {
            throw new BusinessException(400, "至少保留 1 个 ADMIN 账号");
        }
        repo.delete(u);
    }

    /** Admin 改任意用户密码：oldPassword 不需要。 */
    @Transactional
    public void resetPassword(Long id, UserDTO.ChangePasswordRequest req) {
        requireAdmin();
        User u = repo.findById(id)
                .orElseThrow(() -> new BusinessException(404, "用户不存在"));
        u.setPasswordHash(encoder.encode(req.newPassword));
        u.setUpdatedAt(LocalDateTime.now());
        repo.save(u);
    }

    /** 当前用户改自己密码：必须验证 oldPassword。 */
    @Transactional
    public void changeOwnPassword(UserDTO.ChangePasswordRequest req) {
        AuthContext.CurrentUser cu = AuthContext.get();
        if (cu == null) throw new BusinessException(401, "未登录");
        if (req.oldPassword == null || req.oldPassword.isBlank()) {
            throw new BusinessException(400, "请输入原密码");
        }
        User u = repo.findByUsername(cu.username())
                .orElseThrow(() -> new BusinessException(404, "用户不存在"));
        if (!encoder.matches(req.oldPassword, u.getPasswordHash())) {
            throw new BusinessException(400, "原密码不正确");
        }
        if (encoder.matches(req.newPassword, u.getPasswordHash())) {
            throw new BusinessException(400, "新密码不能与原密码相同");
        }
        u.setPasswordHash(encoder.encode(req.newPassword));
        u.setUpdatedAt(LocalDateTime.now());
        repo.save(u);
    }

    private void requireAdmin() {
        AuthContext.CurrentUser cu = AuthContext.get();
        if (cu == null) throw new BusinessException(401, "未登录");
        if (!"ADMIN".equalsIgnoreCase(cu.role())) {
            throw new BusinessException(403, "仅 ADMIN 角色可执行此操作");
        }
    }

    private void validateRole(String role) {
        if (role == null || !VALID_ROLES.contains(role.toUpperCase())) {
            throw new BusinessException(400, "角色必须是 " + VALID_ROLES);
        }
    }

    private long countActiveAdmins() {
        return repo.findAll().stream()
                .filter(u -> "ADMIN".equals(u.getRole()) && "ACTIVE".equals(u.getStatus()))
                .count();
    }
}
