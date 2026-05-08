package com.datalink.sql.check.rules;

import com.datalink.sql.check.SqlIssue;
import com.datalink.sql.check.SqlRule;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.delete.Delete;
import org.springframework.stereotype.Component;

import java.util.Collections;
import java.util.List;

@Component
public class NoWhereDeleteRule implements SqlRule {
    @Override public String code() { return "R002"; }
    @Override public String name() { return "no-where-delete"; }
    @Override public SqlIssue.Level level() { return SqlIssue.Level.ERROR; }

    @Override
    public List<SqlIssue> check(Statement stmt, String rawSql) {
        if (stmt instanceof Delete d && d.getWhere() == null) {
            return List.of(new SqlIssue(code(), name(), level(),
                    "DELETE 语句缺少 WHERE 子句，将导致全表删除，禁止执行"));
        }
        return Collections.emptyList();
    }
}
