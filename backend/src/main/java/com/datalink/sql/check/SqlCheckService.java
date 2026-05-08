package com.datalink.sql.check;

import net.sf.jsqlparser.JSQLParserException;
import net.sf.jsqlparser.parser.CCJSqlParserUtil;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.Statements;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

@Service
public class SqlCheckService {
    private static final Logger log = LoggerFactory.getLogger(SqlCheckService.class);

    private final List<SqlRule> rules;

    public SqlCheckService(List<SqlRule> rules) {
        this.rules = rules;
    }

    public CheckResult check(String sql) {
        CheckResult result = new CheckResult();
        if (sql == null || sql.isBlank()) {
            result.parseError = "SQL 不能为空";
            return result;
        }
        // EXPLAIN / DESC / SHOW / ANALYZE 是只读分析语句：JSqlParser 对 EXPLAIN UPDATE 等形式
        // 解析支持不全，且这些语句本身不修改数据，跳过规则检测以避免误报。
        String upper = sql.trim().toUpperCase(java.util.Locale.ROOT);
        if (upper.startsWith("EXPLAIN ") || upper.startsWith("EXPLAIN(")
                || upper.startsWith("DESC ") || upper.startsWith("DESCRIBE ")
                || upper.startsWith("SHOW ") || upper.equals("SHOW")
                || upper.startsWith("ANALYZE ")) {
            return result;
        }
        Statements parsed;
        try {
            parsed = CCJSqlParserUtil.parseStatements(sql);
        } catch (JSQLParserException e) {
            result.parseError = "语法解析失败: " + rootCauseMessage(e);
            return result;
        }
        List<SqlIssue> issues = new ArrayList<>();
        for (Statement stmt : parsed.getStatements()) {
            for (SqlRule rule : rules) {
                try {
                    issues.addAll(rule.check(stmt, sql));
                } catch (Exception ex) {
                    log.warn("rule {} threw: {}", rule.code(), ex.toString());
                }
            }
        }
        result.issues = issues;
        result.hasError = issues.stream().anyMatch(i -> i.getLevel() == SqlIssue.Level.ERROR);
        return result;
    }

    private String rootCauseMessage(Throwable t) {
        Throwable cur = t;
        while (cur.getCause() != null && cur.getCause() != cur) cur = cur.getCause();
        return cur.getMessage();
    }

    public static class CheckResult {
        public List<SqlIssue> issues = new ArrayList<>();
        public boolean hasError = false;
        public String parseError;
    }
}
