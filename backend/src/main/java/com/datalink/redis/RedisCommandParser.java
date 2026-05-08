package com.datalink.redis;

import com.datalink.common.BusinessException;

import java.util.ArrayList;
import java.util.List;

/** Tokenize redis-cli style command lines: 支持双引号 / 单引号包裹值，含空格的 value 不会被拆开。 */
public final class RedisCommandParser {

    public static List<String> tokenize(String input) {
        if (input == null) throw new BusinessException("命令为空");
        String src = input.trim();
        if (src.isEmpty()) throw new BusinessException("命令为空");

        List<String> tokens = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        char quote = 0;
        boolean escape = false;

        for (int i = 0; i < src.length(); i++) {
            char c = src.charAt(i);
            if (escape) { cur.append(c); escape = false; continue; }
            if (c == '\\' && quote != 0) { escape = true; continue; }
            if (quote != 0) {
                if (c == quote) { quote = 0; }
                else cur.append(c);
                continue;
            }
            if (c == '"' || c == '\'') { quote = c; continue; }
            if (Character.isWhitespace(c)) {
                if (cur.length() > 0) { tokens.add(cur.toString()); cur.setLength(0); }
                continue;
            }
            cur.append(c);
        }
        if (quote != 0) throw new BusinessException("引号未闭合");
        if (cur.length() > 0) tokens.add(cur.toString());
        if (tokens.isEmpty()) throw new BusinessException("命令为空");
        return tokens;
    }

    private RedisCommandParser() {}
}
