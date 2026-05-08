package com.datalink.common;

public final class AuthContext {
    private static final ThreadLocal<CurrentUser> HOLDER = new ThreadLocal<>();

    public static void set(CurrentUser user) { HOLDER.set(user); }
    public static CurrentUser get() { return HOLDER.get(); }
    public static void clear() { HOLDER.remove(); }

    public static boolean hasRole(String role) {
        CurrentUser cu = HOLDER.get();
        return cu != null && role.equalsIgnoreCase(cu.role());
    }

    public static boolean hasAnyRole(String... roles) {
        CurrentUser cu = HOLDER.get();
        if (cu == null) return false;
        for (String r : roles) if (r.equalsIgnoreCase(cu.role())) return true;
        return false;
    }

    /** 不满足时抛 401（未登录）或 403（角色不够）。 */
    public static void requireAnyRole(String... roles) {
        CurrentUser cu = HOLDER.get();
        if (cu == null) throw new BusinessException(401, "未登录");
        for (String r : roles) if (r.equalsIgnoreCase(cu.role())) return;
        throw new BusinessException(403, "权限不足，需要以下角色之一：" + String.join(" / ", roles));
    }

    public record CurrentUser(String username, String role, String clientIp) {}

    private AuthContext() {}
}
