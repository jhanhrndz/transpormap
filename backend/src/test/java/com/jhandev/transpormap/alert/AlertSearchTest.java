package com.jhandev.transpormap.alert;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class AlertSearchTest {
    @Test void validatesBoundsAndRejectsInvertedOrNonFiniteCoordinates() {
        assertDoesNotThrow(() -> new AlertSearch.Bounds(-5,-80,13,-66));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch.Bounds(13,-80,-5,-66));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch.Bounds(-5,-66,13,-80));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch.Bounds(Double.NaN,-80,13,-66));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch.Bounds(-91,-80,13,-66));
    }

    @Test void rejectsTwoGeographicModesAndIdenticalCorridorEndpoints() {
        GeoPoint a=new GeoPoint(10,-74),b=new GeoPoint(11,-75);
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch(null,a,new AlertSearch.Corridor(a,b),null,null,null));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch.Corridor(a,a));
    }

    @Test void rejectsInvalidFiltersButAllowsAllStatusesByDefault() {
        assertDoesNotThrow(() -> new AlertSearch(null,null,null,null,null,null));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch(null,null,null,"invalid",null,null));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch(null,null,null,null,"invalid",null));
        assertThrows(IllegalArgumentException.class,() -> new AlertSearch(null,null,null,null,null,"removed"));
    }
}
