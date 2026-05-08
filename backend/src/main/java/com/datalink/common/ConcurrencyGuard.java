package com.datalink.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * 平台并发护栏：每个用户 N 路并行 + 平台级总并发上限。
 *
 * 用法：
 *   try (var permit = guard.acquire(username, "execute")) {
 *       // 长时间操作
 *   }
 */
@Component
public class ConcurrencyGuard {
    private static final Logger log = LoggerFactory.getLogger(ConcurrencyGuard.class);

    private final Semaphore globalSem;
    private final int globalLimit;
    private final int perUserLimit;
    private final Map<String, Semaphore> userSems = new ConcurrentHashMap<>();

    public ConcurrencyGuard(@Value("${datalink.query.global-concurrency}") int globalLimit,
                            @Value("${datalink.query.per-user-concurrency}") int perUserLimit) {
        this.globalLimit = globalLimit;
        this.perUserLimit = perUserLimit;
        this.globalSem = new Semaphore(globalLimit, true);
    }

    public Permit acquire(String username, String tag) {
        String key = username == null || username.isBlank() ? "anonymous" : username;
        Semaphore userSem = userSems.computeIfAbsent(key, k -> new Semaphore(perUserLimit, true));

        boolean userAcquired = false;
        boolean globalAcquired = false;
        try {
            userAcquired = userSem.tryAcquire(300, TimeUnit.MILLISECONDS);
            if (!userAcquired) {
                throw new BusinessException(429,
                        String.format("您当前查询并发已达上限（每人 %d 路），请稍后重试", perUserLimit));
            }
            globalAcquired = globalSem.tryAcquire(500, TimeUnit.MILLISECONDS);
            if (!globalAcquired) {
                throw new BusinessException(429,
                        String.format("平台查询并发已满（共 %d 路），请稍后重试", globalLimit));
            }
            log.debug("[{}] permit acquired user={} tag={} (active≈{}/{})",
                    Thread.currentThread().getName(), key, tag,
                    globalLimit - globalSem.availablePermits(), globalLimit);
            return new Permit(userSem, true);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            if (userAcquired) userSem.release();
            if (globalAcquired) globalSem.release();
            throw new BusinessException(500, "并发等待被中断");
        } catch (RuntimeException e) {
            if (userAcquired && !globalAcquired) userSem.release();
            throw e;
        }
    }

    public int activeGlobal() { return globalLimit - globalSem.availablePermits(); }
    public int globalLimit() { return globalLimit; }
    public int activeUsers() { return userSems.size(); }

    public class Permit implements AutoCloseable {
        private final Semaphore userSem;
        private boolean released;

        Permit(Semaphore userSem, boolean global) {
            this.userSem = userSem;
        }

        @Override
        public void close() {
            if (released) return;
            released = true;
            userSem.release();
            globalSem.release();
        }
    }
}
