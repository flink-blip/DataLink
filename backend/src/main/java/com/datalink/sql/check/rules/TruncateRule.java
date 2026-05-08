package com.datalink.sql.check.rules;

import com.datalink.sql.check.SqlIssue;
import com.datalink.sql.check.SqlRule;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.truncate.Truncate;
import org.springframework.stereotype.Component;

import java.util.Collections;
import java.util.List;

@Component
public class TruncateRule implements SqlRule {
    @Override public String code() { return "R004"; }
    @Override public String name() { return "truncate-table"; }
    @Override public SqlIssue.Level level() { return SqlIssue.Level.ERROR; }

    @Override
    public List<SqlIssue> check(Statement stmt, String rawSql) {
        if (stmt instanceof Truncate) {
            return List.of(new SqlIssue(code(), name(), level(),
                    "TRUNCATE 语句会清空整张表且不可回滚，禁止执行"));
        }
        return Collections.emptyList();
    }
}
