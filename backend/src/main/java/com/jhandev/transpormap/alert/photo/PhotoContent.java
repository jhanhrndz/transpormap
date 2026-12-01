package com.jhandev.transpormap.alert.photo;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

final class PhotoContent {
    static final int MAX_BYTES = 5 * 1024 * 1024;
    private static final int MAX_DIMENSION = 5000;
    private static final long MAX_PIXELS = 8_000_000L;

    static final class InvalidPhoto extends RuntimeException {
        InvalidPhoto() { super("La foto debe ser un JPEG válido de hasta 5 MB y dimensiones permitidas."); }
    }

    private PhotoContent() {}

    static byte[] normalize(byte[] input) {
        if (input == null || input.length == 0 || input.length > MAX_BYTES) throw new InvalidPhoto();
        try (ImageInputStream stream = ImageIO.createImageInputStream(new ByteArrayInputStream(input))) {
            if (stream == null) throw new InvalidPhoto();
            Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw new InvalidPhoto();
            ImageReader reader = readers.next();
            try {
                reader.setInput(stream, true, true);
                if (!"JPEG".equalsIgnoreCase(reader.getFormatName())) throw new InvalidPhoto();
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION
                        || (long) width * height > MAX_PIXELS) throw new InvalidPhoto();
                BufferedImage image = reader.read(0);
                if (image == null) throw new InvalidPhoto();
                ByteArrayOutputStream output = new ByteArrayOutputStream(Math.min(input.length, MAX_BYTES));
                if (!ImageIO.write(image, "jpeg", output) || output.size() > MAX_BYTES) throw new InvalidPhoto();
                return output.toByteArray();
            } finally { reader.dispose(); }
        } catch (IOException | IllegalArgumentException e) { throw new InvalidPhoto(); }
    }

    static String detect(byte[] bytes) {
        return bytes != null && bytes.length >= 3 && (bytes[0] & 0xff) == 0xff
                && (bytes[1] & 0xff) == 0xd8 && (bytes[2] & 0xff) == 0xff ? "image/jpeg" : "application/octet-stream";
    }
}
