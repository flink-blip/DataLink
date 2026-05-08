package com.datalink.sql.check.rules;

import com.datalink.sql.check.SqlIssue;
import com.datalink.sql.check.SqlRule;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.update.Update;
import org.springframework.stereotype.Component;

import java.util.Collections;
import java.util.List;

@Component
public class NoWhereUpdateRule implements SqlRule {
    @Override public String code() { return "R001"; }
    @Override public String name() { return "no-where-update"; }
    @Override public SqlIssue.Level level() { return SqlIssue.Level.ERROR; }

    @Override
    public List<SqlIssue> check(Statement stmt, String rawSql) {
        if (stmt instanceof Update u && u.getWhere() == null) {
            return List.of(new SqlIssue(code(), name(), level(),
                    "UPDATE 语句缺少 WHERE 子句，将导致全表更新，禁止执行"));
        }
        return Collections.emptyList();
    }
}
