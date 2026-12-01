package com.jhandev.transpormap.alert.persistence;

import java.sql.Types;
import org.hibernate.dialect.PostgreSQLDialect;
import org.hibernate.engine.jdbc.dialect.spi.DialectResolutionInfo;
import org.hibernate.type.SqlTypes;
import org.hibernate.type.descriptor.jdbc.JdbcType;
import org.hibernate.type.descriptor.jdbc.spi.JdbcTypeRegistry;

public class PostgisDialect extends PostgreSQLDialect {
    public PostgisDialect(DialectResolutionInfo information) {
        super(information);
    }

    @Override
    public JdbcType resolveSqlTypeDescriptor(String typeName, int code, int precision, int scale,
            JdbcTypeRegistry registry) {
        // JDBC reports a schema-qualified type name when PostGIS lives outside public.
        int separator = typeName == null ? -1 : typeName.lastIndexOf('.');
        if (code == Types.OTHER && separator >= 0
                && typeName.substring(separator + 1).replace("\"", "").equals("geometry")) {
            return registry.getDescriptor(SqlTypes.GEOMETRY);
        }
        return super.resolveSqlTypeDescriptor(typeName, code, precision, scale, registry);
    }
}
