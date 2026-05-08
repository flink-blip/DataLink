package com.datalink.sql.check.rules;

import com.datalink.sql.check.SqlIssue;
import com.datalink.sql.check.SqlRule;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.drop.Drop;
import org.springframework.stereotype.Component;

import java.util.Collections;
import java.util.List;

@Component
public class DropTableRule implements SqlRule {
    @Override public String code() { return "R003"; }
    @Override public String name() { return "drop-table"; }
    @Override public SqlIssue.Level level() { return SqlIssue.Level.ERROR; }

    @Override
    public List<SqlIssue> check(Statement stmt, String rawSql) {
        if (stmt instanceof Drop d) {
            String type = d.getType() == null ? "OBJECT" : d.getType().toUpperCase();
            return List.of(new SqlIssue(code(), name(), level(),
                    "包含 DROP " + type + " 语句，属于高危 DDL，禁止执行"));
        }
        return Collections.emptyList();
    }
}
