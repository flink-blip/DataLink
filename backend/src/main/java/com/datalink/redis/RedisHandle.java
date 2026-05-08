package com.datalink.redis;

/**
 * Redis 连接句柄：屏蔽 standalone 与 cluster 的类型差异。
 * <p>
 * - {@link #syncCommands} 是 Lettuce 的同步命令对象
 *   * standalone: {@code RedisCommands<String, String>}
 *   * cluster:    {@code RedisAdvancedClusterCommands<String, String>}
 *   两者都实现了 RedisStringCommands / RedisHashCommands / RedisListCommands / ... 等细粒度接口
 *   所以业务代码可以 cast 到对应的细粒度接口然后调方法。
 */
public final class RedisHandle {
    private final Object syncCommands;
    private final boolean cluster;

    public RedisHandle(Object syncCommands, boolean cluster) {
        this.syncCommands = syncCommands;
        this.cluster = cluster;
    }

    public Object syncCommands() { return syncCommands; }
    public boolean isCluster() { return cluster; }
}
