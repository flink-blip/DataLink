package com.datalink.sql.check;

import net.sf.jsqlparser.statement.Statement;

import java.util.List;

public interface SqlRule {
    String code();
    String name();
    SqlIssue.Level level();
    List<SqlIssue> check(Statement statement, String rawSql);
}
