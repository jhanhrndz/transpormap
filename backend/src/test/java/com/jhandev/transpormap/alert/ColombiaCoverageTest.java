package com.jhandev.transpormap.alert;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class ColombiaCoverageTest {
    @Test
    void includesMainlandAndSanAndres() {
        assertDoesNotThrow(() -> ColombiaCoverage.requireCovered(new GeoPoint(4.711, -74.072)));
        assertDoesNotThrow(() -> ColombiaCoverage.requireCovered(new GeoPoint(12.551, -81.711)));
    }

    @Test
    void excludesOtherCountriesAndWaterWithinTheBoundingRectangle() {
        assertThrows(ColombiaCoverage.OutsideColombia.class,
                () -> ColombiaCoverage.requireCovered(new GeoPoint(9.93, -84.08)));
        assertThrows(ColombiaCoverage.OutsideColombia.class,
                () -> ColombiaCoverage.requireCovered(new GeoPoint(10.5, -78.5)));
        assertThrows(ColombiaCoverage.OutsideColombia.class,
                () -> ColombiaCoverage.requireCovered(new GeoPoint(-0.18, -78.47)));
    }
}
