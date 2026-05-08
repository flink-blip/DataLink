package com.datalink.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public class UserDTO {

    public static class CreateRequest {
        @NotBlank
        @Size(min = 3, max = 32)
        public String username;

        @NotBlank
        @Size(min = 8, max = 64, message = "密码至少 8 位")
        public String password;

        @NotBlank
        public String role;            // ADMIN / DBA / DEV / ANALYST / OPS / AUDITOR

        @Email(message = "邮箱格式不正确")
        public String email;
    }

    public static class UpdateRequest {
        public String role;
        public String email;
        public String status;          // ACTIVE / DISABLED
    }

    public static class ChangePasswordRequest {
        public String oldPassword;     // 自助改密时必填；admin 改他人密码可以为空
        @NotBlank
        @Size(min = 8, max = 64, message = "新密码至少 8 位")
        public String newPassword;
    }

    public static class View {
        public Long id;
        public String username;
        public String role;
        public String email;
        public String status;
        public String lastLoginAt;
        public String createdAt;
        public String updatedAt;

        public static View from(User u) {
            View v = new View();
            v.id = u.getId();
            v.username = u.getUsername();
            v.role = u.getRole();
            v.email = u.getEmail();
            v.status = u.getStatus();
            v.lastLoginAt = u.getLastLoginAt() == null ? null : u.getLastLoginAt().toString();
            v.createdAt = u.getCreatedAt() == null ? null : u.getCreatedAt().toString();
            v.updatedAt = u.getUpdatedAt() == null ? null : u.getUpdatedAt().toString();
            return v;
        }
    }
}
