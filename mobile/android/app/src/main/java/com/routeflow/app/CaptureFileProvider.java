package com.routeflow.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * A deliberately tiny, app-private content provider for camera/video output.
 * It avoids MediaStore and storage permissions, so ACTION_IMAGE_CAPTURE can
 * write a full-resolution file on every supported Android version.
 */
public final class CaptureFileProvider extends ContentProvider {
    static final String AUTHORITY = "com.routeflow.app.capture";
    private static final String FOLDER = "captures";

    static File createCaptureFile(Context context, boolean video) throws Exception {
        File folder = new File(context.getCacheDir(), FOLDER);
        if (!folder.exists() && !folder.mkdirs()) {
            throw new Exception("capture folder unavailable");
        }
        File file = new File(
                folder,
                "capture_" + System.currentTimeMillis() + (video ? ".mp4" : ".jpg")
        );
        if (!file.createNewFile()) {
            throw new Exception("capture file unavailable");
        }
        return file;
    }

    static Uri uriFor(File file) {
        return new Uri.Builder()
                .scheme("content")
                .authority(AUTHORITY)
                .appendPath(file.getName())
                .build();
    }

    private File resolve(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || name.contains("/") || name.contains("..")) {
            throw new FileNotFoundException("bad capture name");
        }
        File folder = new File(getContext().getCacheDir(), FOLDER);
        File file = new File(folder, name);
        try {
            String root = folder.getCanonicalPath() + File.separator;
            if (!file.getCanonicalPath().startsWith(root)) {
                throw new FileNotFoundException("outside capture folder");
            }
        } catch (Exception error) {
            throw new FileNotFoundException("bad capture path");
        }
        return file;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        String name = uri.getLastPathSegment();
        return name != null && name.endsWith(".mp4")
                ? "video/mp4"
                : "image/jpeg";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode)
            throws FileNotFoundException {
        File file = resolve(uri);
        if (!file.exists()) {
            try {
                //noinspection ResultOfMethodCallIgnored
                file.createNewFile();
            } catch (Exception error) {
                throw new FileNotFoundException("capture file missing");
            }
        }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public Cursor query(
            Uri uri,
            String[] projection,
            String selection,
            String[] selectionArgs,
            String sortOrder
    ) {
        String[] columns = projection != null
                ? projection
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(columns);
        try {
            File file = resolve(uri);
            Object[] row = new Object[columns.length];
            for (int index = 0; index < columns.length; index += 1) {
                if (OpenableColumns.DISPLAY_NAME.equals(columns[index])) {
                    row[index] = file.getName();
                } else if (OpenableColumns.SIZE.equals(columns[index])) {
                    row[index] = file.length();
                } else {
                    row[index] = null;
                }
            }
            cursor.addRow(row);
        } catch (Exception ignored) {
            // Empty cursor is enough for a missing capture.
        }
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        try {
            File file = resolve(uri);
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            return 1;
        } catch (Exception ignored) {
            return 0;
        }
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        return 0;
    }
}
