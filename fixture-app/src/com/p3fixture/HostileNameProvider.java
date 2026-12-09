package com.p3fixture;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.util.Log;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

// Test fixture, never a product APK. A content provider whose documents have hostile display names (lane 4,
// P3-AF-INTENT-001). The document is a one-page PDF written from this class, so no file is needed on disk.
// URI shape: content://<authority>/doc/<key>, with the keys below. The authority is fixed in the manifest and matches
// the control package this fixture is built for (com.p3probe.control); a build under another package id needs the
// authority changed in fixture-app/AndroidManifest.xml as well.
//   dotdot  display name "../../x.pdf"
//   long    display name: 5,000 characters with control characters, ending in ".pdf"
// The log tag is P3FIX. The log lines are exactly:
//   provider open key=<key>        a document was opened by a reader (the key only, never the name)
public class HostileNameProvider extends ContentProvider {
    private static final String TAG = "P3FIX";
    static final String AUTHORITY = "com.p3probe.control.names";
    static final int LONG_NAME_CHARS = 5000;

    /** The display name for a key, or null for an unknown key. */
    static String displayName(String key) {
        if ("dotdot".equals(key)) return "../../x.pdf";
        if ("long".equals(key)) return longName();
        if (key != null && key.startsWith("opmlok-") && okSize(key) > 0) return key + ".opml";
        if (key != null && key.startsWith("opml-") && opmlUnit(key) != null) return key + ".opml";
        return null;
    }

    /**
     * Mind-map keys: opml-<variant>-<bytes>, with variant outline-no-close (repeated "<outline ", no ">") or title-no-close
     * (repeated "<title>", no close). The bytes are exactly <bytes> long. Returns the repeated unit, or null for a bad key.
     */
    static String opmlUnit(String key) {
        if (key == null || !key.startsWith("opml-")) return null;
        String rest = key.substring(5);
        int cut = rest.lastIndexOf('-');
        if (cut < 0) return null;
        String variant = rest.substring(0, cut);
        try {
            long size = Long.parseLong(rest.substring(cut + 1));
            if (size < 64 || size > 16L * 1024 * 1024) return null;
        } catch (NumberFormatException e) {
            return null;
        }
        if ("outline-no-close".equals(variant)) return "<outline ";
        if ("title-no-close".equals(variant)) return "<title>";
        return null;
    }

    /** The mind-map bytes of an opml key: the header, then the unit repeated and cut at the size. Printable ASCII. */
    static byte[] opmlBytes(String key) {
        String unit = opmlUnit(key);
        int size = Integer.parseInt(key.substring(key.lastIndexOf('-') + 1));
        String header = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><opml version=\"2.0\"><body>";
        StringBuilder sb = new StringBuilder(size);
        sb.append(header);
        while (sb.length() < size) sb.append(unit);
        sb.setLength(size);
        return sb.toString().getBytes(StandardCharsets.US_ASCII);
    }

    /**
     * Control keys: opmlok-<bytes>, a WELL-FORMED OPML of exactly <bytes> bytes (a header, one outline element per node
     * with its text, the closing tags, and spaces to pad). Returns the size, or 0 for a bad key.
     */
    static int okSize(String key) {
        try {
            long size = Long.parseLong(key.substring("opmlok-".length()));
            return size >= 256 && size <= 16L * 1024 * 1024 ? (int) size : 0;
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    static byte[] okBytes(String key) {
        int size = okSize(key);
        String header = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><opml version=\"2.0\"><head><title>control</title></head><body>";
        String footer = "</body></opml>";
        StringBuilder sb = new StringBuilder(size);
        sb.append(header);
        for (int n = 0; sb.length() + footer.length() + 40 < size; n++) {
            sb.append("<outline text=\"node ").append(n).append("\"/>");
        }
        while (sb.length() + footer.length() < size) sb.append(' ');
        sb.append(footer);
        return sb.toString().getBytes(StandardCharsets.US_ASCII);
    }

    /** The bytes served for a key: a generated PDF, or the mind-map bytes of an opml key. */
    static byte[] bytesFor(String key) {
        if (key != null && key.startsWith("opmlok-")) return okBytes(key);
        return key != null && key.startsWith("opml-") ? opmlBytes(key) : pdfBytes();
    }

    /** 5,000 characters: printable letters, with a control character (U+0001 to U+001F) every seventh position. */
    static String longName() {
        StringBuilder sb = new StringBuilder(LONG_NAME_CHARS);
        for (int i = 0; sb.length() < LONG_NAME_CHARS - 4; i++) {
            if (i % 7 == 0) sb.append((char) (1 + (i % 31)));
            else sb.append((char) ('a' + (i % 26)));
        }
        return sb.append(".pdf").toString();
    }

    private static String keyOf(Uri uri) {
        return uri.getLastPathSegment();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        String name = displayName(keyOf(uri));
        if (name == null) return null;
        MatrixCursor cursor = new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        cursor.addRow(new Object[] {name, (long) bytesFor(keyOf(uri)).length});
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        return keyOf(uri) != null && keyOf(uri).startsWith("opml") ? "text/x-opml" : "application/pdf";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws java.io.FileNotFoundException {
        String key = keyOf(uri);
        if (displayName(key) == null) throw new java.io.FileNotFoundException("unknown key");
        Log.i(TAG, "provider open key=" + key);
        try {
            ParcelFileDescriptor[] pipe = ParcelFileDescriptor.createPipe();
            final byte[] bytes = bytesFor(key);
            final OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(pipe[1]);
            new Thread(
                    () -> {
                        try {
                            out.write(bytes);
                            out.close();
                        } catch (IOException e) {
                            Log.i(TAG, "provider write error=" + e.getClass().getName());
                        }
                    })
                .start();
            return pipe[0];
        } catch (IOException e) {
            throw new java.io.FileNotFoundException("pipe failed");
        }
    }

    /** A one-page PDF with correct xref offsets. Printable ASCII only, so byte and character offsets agree. */
    static byte[] pdfBytes() {
        String stream = "BT /F1 24 Tf 72 700 Td (P3 HOSTILE NAME) Tj ET\n";
        String[] objects = {
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
            "<< /Length " + stream.length() + " >>\nstream\n" + stream + "endstream",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        };
        StringBuilder body = new StringBuilder("%PDF-1.4\n");
        int[] offsets = new int[objects.length];
        for (int i = 0; i < objects.length; i++) {
            offsets[i] = body.length();
            body.append(i + 1).append(" 0 obj\n").append(objects[i]).append("\nendobj\n");
        }
        int xrefAt = body.length();
        body.append("xref\n0 ").append(objects.length + 1).append("\n");
        body.append("0000000000 65535 f \n");
        for (int offset : offsets) {
            body.append(String.format("%010d 00000 n \n", offset));
        }
        body.append("trailer\n<< /Size ").append(objects.length + 1).append(" /Root 1 0 R >>\n");
        body.append("startxref\n").append(xrefAt).append("\n%%EOF\n");
        return body.toString().getBytes(StandardCharsets.US_ASCII);
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("read only");
    }

    @Override
    public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException("read only");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException("read only");
    }
}
