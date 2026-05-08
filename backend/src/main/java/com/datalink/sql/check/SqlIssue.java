package com.datalink.sql.check;

public class SqlIssue {
    public enum Level { ERROR, WARNING, SUGGESTION }

    private final String ruleCode;
    private final String ruleName;
    private final Level level;
    private final String message;

    public SqlIssue(String ruleCode, String ruleName, Level level, String message) {
        this.ruleCode = ruleCode;
        this.ruleName = ruleName;
        this.level = level;
        this.message = message;
    }

    public String getRuleCode() { return ruleCode; }
    public String getRuleName() { return ruleName; }
    public Level getLevel() { return level; }
    public String getMessage() { return message; }
}
