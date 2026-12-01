package com.jhandev.transpormap.alert.api;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;

public final class PostgresUrlPolicy {
    private PostgresUrlPolicy() {}

    public static void validate(String url) {
        validate(url, false);
    }

    static void validate(String url, boolean composeNetwork) {
        try {
            if (url == null || !url.startsWith("jdbc:postgresql://")) throw new IllegalArgumentException();
            URI uri=URI.create(url.substring(5));
            String host=uri.getHost();
            if (host==null || uri.getRawUserInfo()!=null || uri.getRawFragment()!=null || uri.getPort()>65535
                    || uri.getRawPath()==null || uri.getRawPath().length()<2 || uri.getRawPath().substring(1).contains("/"))
                throw new IllegalArgumentException();
            var options=new HashMap<String,String>();
            if (uri.getRawQuery()!=null) {
                for (String item : uri.getRawQuery().split("&",-1)) {
                    String[] pair=item.split("=",2);
                    if (pair.length!=2) throw new IllegalArgumentException();
                    String name=URLDecoder.decode(pair[0],StandardCharsets.UTF_8);
                    String value=URLDecoder.decode(pair[1],StandardCharsets.UTF_8);
                    if ((!name.equals("sslmode") && !name.equals("sslrootcert") && !name.equals("loggerLevel")) || value.isBlank()
                            || options.putIfAbsent(name,value)!=null) throw new IllegalArgumentException();
                }
            }
            boolean local=host.equalsIgnoreCase("localhost") || host.equals("127.0.0.1") || host.equals("[::1]")
                    || (composeNetwork && host.equals("db") && uri.getPort() == 5432);
            String mode=options.get("sslmode");
            if (!local && !"verify-full".equals(mode)) throw new IllegalArgumentException();
            if (local && mode!=null && !mode.equals("disable") && !mode.equals("verify-full")) throw new IllegalArgumentException();
        } catch (RuntimeException e) { throw new IllegalArgumentException("URL PostgreSQL inválida o TLS insuficiente"); }
    }
}
