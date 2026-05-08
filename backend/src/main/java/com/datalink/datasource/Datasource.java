package com.datalink.datasource;

import jakarta.persistence.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "t_datasource")
public class Datasource {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String name;
    @Column(name = "db_type") private String dbType;
    private String host;
    private Integer port;
    private String username;
    @Column(name = "password_encrypted") private String passwordEncrypted;
    @Column(name = "default_db") private String defaultDb;
    @Column(name = "permission_level") private String permissionLevel;
    @Column(name = "ssl_enabled") private Integer sslEnabled;
    @Column(name = "cluster_mode") private Integer clusterMode;
    @Column(name = "env_group") private String envGroup;
    private String remark;
    @Column(name = "created_by") private String createdBy;
    @Column(name = "created_at") private LocalDateTime createdAt;
    @Column(name = "updated_at") private LocalDateTime updatedAt;
    private Integer deleted;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDbType() { return dbType; }
    public void setDbType(String dbType) { this.dbType = dbType; }
    public String getHost() { return host; }
    public void setHost(String host) { this.host = host; }
    public Integer getPort() { return port; }
    public void setPort(Integer port) { this.port = port; }
    public String getUsername() { return username; }
    public void setUsername(String username) { this.username = username; }
    public String getPasswordEncrypted() { return passwordEncrypted; }
    public void setPasswordEncrypted(String passwordEncrypted) { this.passwordEncrypted = passwordEncrypted; }
    public String getDefaultDb() { return defaultDb; }
    public void setDefaultDb(String defaultDb) { this.defaultDb = defaultDb; }
    public String getPermissionLevel() { return permissionLevel; }
    public void setPermissionLevel(String permissionLevel) { this.permissionLevel = permissionLevel; }
    public Integer getSslEnabled() { return sslEnabled; }
    public void setSslEnabled(Integer sslEnabled) { this.sslEnabled = sslEnabled; }
    public Integer getClusterMode() { return clusterMode; }
    public void setClusterMode(Integer clusterMode) { this.clusterMode = clusterMode; }
    public String getEnvGroup() { return envGroup; }
    public void setEnvGroup(String envGroup) { this.envGroup = envGroup; }
    public String getRemark() { return remark; }
    public void setRemark(String remark) { this.remark = remark; }
    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
    public Integer getDeleted() { return deleted; }
    public void setDeleted(Integer deleted) { this.deleted = deleted; }
}
