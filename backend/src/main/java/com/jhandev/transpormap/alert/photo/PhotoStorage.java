package com.jhandev.transpormap.alert.photo;

import java.io.IOException;

interface PhotoStorage {
    String save(byte[] content) throws IOException;
    byte[] read(String key) throws IOException;
    void delete(String key) throws IOException;
}
