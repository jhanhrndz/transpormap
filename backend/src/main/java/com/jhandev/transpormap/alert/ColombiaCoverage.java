package com.jhandev.transpormap.alert;

import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.prep.PreparedGeometry;
import org.locationtech.jts.geom.prep.PreparedGeometryFactory;
import org.locationtech.jts.io.ParseException;
import org.locationtech.jts.io.WKTReader;
import org.springframework.core.io.ClassPathResource;

public final class ColombiaCoverage {
    private static final GeometryFactory GEOMETRY = new GeometryFactory();
    private static final PreparedGeometry LAND = loadBoundary();

    private ColombiaCoverage() {}

    public static void requireCovered(GeoPoint point) {
        if (!LAND.covers(GEOMETRY.createPoint(new Coordinate(point.longitude(), point.latitude())))) {
            throw new OutsideColombia();
        }
    }

    private static PreparedGeometry loadBoundary() {
        var resource = new ClassPathResource("geo/colombia-natural-earth-5.1.2.wkt");
        try (var reader = new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8)) {
            var boundary = new WKTReader(GEOMETRY).read(reader);
            if (boundary.isEmpty() || !boundary.isValid()) {
                throw new IllegalStateException("Límite de Colombia inválido");
            }
            return PreparedGeometryFactory.prepare(boundary);
        } catch (IOException | ParseException error) {
            throw new IllegalStateException("No se pudo leer el límite de Colombia", error);
        }
    }

    public static final class OutsideColombia extends RuntimeException {}
}
