package com.jhandev.transpormap.alert.photo;

import static org.junit.jupiter.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

class PortfolioPhotoSeederTest {
    @Test
    void seedsAtLeastEighteenSampleAlertsWithValidJpegs() throws Exception {
        var samples=PortfolioPhotoSeeder.samples();
        assertTrue(samples.size() >= 18);
        String sql=new ClassPathResource("db/seed/portfolio.sql").getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        for (var sample : samples.entrySet()) {
            assertTrue(sql.contains(sample.getKey().toString()));
            byte[] bytes=new ClassPathResource("db/seed/photos/"+sample.getValue()+".jpg").getContentAsByteArray();
            assertEquals("image/jpeg",PhotoContent.detect(bytes));
            assertDoesNotThrow(() -> PhotoContent.normalize(bytes));
        }
        assertEquals(samples.size(),samples.keySet().stream().distinct().count());
        assertTrue(samples.containsKey(UUID.fromString("22000000-0000-4000-8000-000000000028")));
    }
}
