package com.jhandev.transpormap.alert;

import java.util.Set;

public record AlertSearch(Bounds bounds, GeoPoint center, Corridor corridor, String category, String severity, String status, int radiusMeters) {
    public static final Bounds WORLD = new Bounds(-90, -180, 90, 180);
    public static final int DEFAULT_RADIUS_METERS = 20_000;
    public AlertSearch(Bounds bounds, GeoPoint center, Corridor corridor, String category, String severity, String status) {
        this(bounds, center, corridor, category, severity, status, DEFAULT_RADIUS_METERS);
    }
    private static final Set<String> CATEGORIES=Set.of("poor_road","full_closure","partial_closure","accident","landslide_flood","roadworks","freight_restriction");
    private static final Set<String> SEVERITIES=Set.of("low","medium","high","unknown");
    private static final Set<String> STATUSES=Set.of("active","expired","closed");
    public AlertSearch {
        if (center!=null && corridor!=null) throw new IllegalArgumentException("Seleccione cercanía o corredor");
        if (radiusMeters<1 || radiusMeters>100_000) throw new IllegalArgumentException("Radio inválido");
        if (category!=null && !CATEGORIES.contains(category)) throw new IllegalArgumentException("Categoría inválida");
        if (severity!=null && !SEVERITIES.contains(severity)) throw new IllegalArgumentException("Severidad inválida");
        if (status!=null && !STATUSES.contains(status)) throw new IllegalArgumentException("Estado inválido");
    }
    public record Bounds(double south,double west,double north,double east) {
        public Bounds {
            if (!Double.isFinite(south) || !Double.isFinite(west) || !Double.isFinite(north) || !Double.isFinite(east)
                    || south < -90 || north > 90 || west < -180 || east > 180 || south >= north || west >= east) {
                throw new IllegalArgumentException("Límites del mapa inválidos");
            }
        }
    }
    public record Corridor(GeoPoint start,GeoPoint end) {
        public Corridor {
            if (start==null || end==null || start.equals(end)) throw new IllegalArgumentException("Corredor inválido");
        }
    }
}
