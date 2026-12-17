package kw.edu.glancekit;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** AES-GCM under a non-exportable Android Keystore key, in the directory that is never backed up. */
final class GlanceVault implements GlanceStorage {
    private static final String ALIAS = "glancekit.v1";
    private static final int IV = 12;
    private final AtomicFile file;

    GlanceVault(Context context) {
        file = new AtomicFile(new File(context.getNoBackupFilesDir(), "glancekit.bin"));
    }

    private static SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(ALIAS, null);
        if (existing != null || !create) return existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    @Override
    public String read() {
        try {
            if (!file.getBaseFile().exists()) return null;
            byte[] all = file.readFully();
            SecretKey key = key(false);
            if (key == null || all.length <= IV) return null;
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, all, 0, IV));
            return new String(cipher.doFinal(all, IV, all.length - IV), StandardCharsets.UTF_8);
        } catch (Exception error) {
            return null;
        }
    }

    @Override
    public void write(String text) {
        if (text == null) {
            file.delete();
            return;
        }
        FileOutputStream out = null;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            byte[] sealed = cipher.doFinal(text.getBytes(StandardCharsets.UTF_8));
            out = file.startWrite();
            out.write(cipher.getIV());
            out.write(sealed);
            file.finishWrite(out);
        } catch (Exception error) {
            // A drawer that cannot be written is emptied: an older key or reading must not stay behind.
            if (out != null) file.failWrite(out);
            file.delete();
        }
    }
}
