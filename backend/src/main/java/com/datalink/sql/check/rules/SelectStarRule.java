package com.datalink.sql.check.rules;

import com.datalink.sql.check.SqlIssue;
import com.datalink.sql.check.SqlRule;
import net.sf.jsqlparser.expression.Alias;
import net.sf.jsqlparser.schema.Column;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.select.AllColumns;
import net.sf.jsqlparser.statement.select.PlainSelect;
import net.sf.jsqlparser.statement.select.Select;
import net.sf.jsqlparser.statement.select.SelectItem;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@Component
public class SelectStarRule implements SqlRule {
    @Override public String code() { return "R005"; }
    @Override public String name() { return "select-star"; }
    @Override public SqlIssue.Level level() { return SqlIssue.Level.WARNING; }

    @Override
    public List<SqlIssue> check(Statement stmt, String rawSql) {
        if (!(stmt instanceof Select select)) return Collections.emptyList();
        if (!(select.getSelectBody() instanceof PlainSelect ps)) return Collections.emptyList();
        List<SqlIssue> issues = new ArrayList<>();
        for (SelectItem<?> item : ps.getSelectItems()) {
            if (item.getExpression() instanceof AllColumns) {
                issues.add(new SqlIssue(code(), name(), level(),
                        "SELECT * 未指定字段，可能导致性能问题或泄露敏感字段，建议显式列名"));
                break;
            }
        }
        return issues;
    }
}
