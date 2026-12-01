package com.jhandev.transpormap.alert.photo;

import static org.junit.jupiter.api.Assertions.*;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class PhotoContentTest {
    @Test void reencodesActualJpegAndRejectsSpoofedContent() throws Exception {
        var image = new BufferedImage(12, 9, BufferedImage.TYPE_INT_RGB);
        var out = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, "jpeg", out));

        byte[] normalized = PhotoContent.normalize(out.toByteArray());

        assertEquals("image/jpeg", PhotoContent.detect(normalized));
        assertTrue(normalized.length > 0);
        assertThrows(PhotoContent.InvalidPhoto.class, () -> PhotoContent.normalize("not a jpeg".getBytes()));
    }

    @Test void rejectsFilesAboveFiveMegabytesAndExcessiveDimensions() throws Exception {
        assertThrows(PhotoContent.InvalidPhoto.class, () -> PhotoContent.normalize(new byte[5 * 1024 * 1024 + 1]));
        var image = new BufferedImage(5001, 1, BufferedImage.TYPE_INT_RGB);
        var out = new ByteArrayOutputStream();
        ImageIO.write(image, "jpeg", out);
        assertThrows(PhotoContent.InvalidPhoto.class, () -> PhotoContent.normalize(out.toByteArray()));
    }

    @Test void rejectsImagesAboveEightMillionPixels() throws Exception {
        var image = new BufferedImage(3001, 3000, BufferedImage.TYPE_INT_RGB);
        var out = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, "jpeg", out));
        assertThrows(PhotoContent.InvalidPhoto.class, () -> PhotoContent.normalize(out.toByteArray()));
    }
}
