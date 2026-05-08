package com.datalink.datasource;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public class DatasourceDTO {
    public static class CreateRequest {
        @NotBlank public String name;
        @NotBlank public String dbType;
        @NotBlank public String host;
        @NotNull  public Integer port;
        public String username;                  // Redis 可空；MySQL/PG 由 Service 层校验
        public String password;                  // Redis 可空（无密码场景）；MySQL/PG 由 Service 层校验
        public String defaultDb;
        public String permissionLevel;
        public Boolean sslEnabled;
        public Boolean clusterMode;              // Redis 集群模式
        public String envGroup;
        public String remark;
    }

    public static class UpdateRequest {
        @NotBlank public String name;
        @NotBlank public String dbType;
        @NotBlank public String host;
        @NotNull  public Integer port;
        public String username;
        public String password;          // optional; if blank, keep existing
        public String defaultDb;
        public String permissionLevel;
        public Boolean sslEnabled;
        public Boolean clusterMode;
        public String envGroup;
        public String remark;
    }

    public static class View {
        public Long id;
        public String name;
        public String dbType;
        public String host;
        public Integer port;
        public String username;
        public String defaultDb;
        public String permissionLevel;
        public Boolean sslEnabled;
        public Boolean clusterMode;
        public String envGroup;
        public String remark;
        public String createdBy;
        public String createdAt;

        public static View from(Datasource d) {
            View v = new View();
            v.id = d.getId();
            v.name = d.getName();
            v.dbType = d.getDbType();
            v.host = d.getHost();
            v.port = d.getPort();
            v.username = d.getUsername();
            v.defaultDb = d.getDefaultDb();
            v.permissionLevel = d.getPermissionLevel();
            v.sslEnabled = d.getSslEnabled() != null && d.getSslEnabled() == 1;
            v.clusterMode = d.getClusterMode() != null && d.getClusterMode() == 1;
            v.envGroup = d.getEnvGroup();
            v.remark = d.getRemark();
            v.createdBy = d.getCreatedBy();
            v.createdAt = d.getCreatedAt() == null ? null : d.getCreatedAt().toString();
            return v;
        }
    }

    public static class TestResult {
        public boolean success;
        public Long latencyMs;
        public String message;

        public TestResult(boolean success, Long latencyMs, String message) {
            this.success = success;
            this.latencyMs = latencyMs;
            this.message = message;
        }
    }
}
