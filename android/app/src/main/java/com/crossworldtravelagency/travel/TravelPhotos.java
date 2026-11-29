package com.crossworldtravelagency.travel;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

final class TravelPhotos {
    private static final int MAX_DECODE_EDGE = 1600;
    private static final int PROFILE_EDGE = 384;
    private static final int MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

    private TravelPhotos() {}

    static byte[] prepare(ContentResolver resolver, Uri uri, boolean profile) throws IOException {
        Bitmap decoded = decode(resolver, uri);
        try {
            int crop = Math.min(decoded.getWidth(), decoded.getHeight());
            int width = profile ? Math.min(crop, PROFILE_EDGE) : decoded.getWidth();
            int height = profile ? width : decoded.getHeight();
            Bitmap output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            try {
                Canvas canvas = new Canvas(output);
                canvas.drawColor(Color.WHITE);
                float scale = profile ? (float) width / crop : 1f;
                float x = (width - decoded.getWidth() * scale) / 2f;
                float y = (height - decoded.getHeight() * scale) / 2f;
                canvas.drawBitmap(
                    decoded, null,
                    new RectF(x, y, x + decoded.getWidth() * scale, y + decoded.getHeight() * scale),
                    new Paint(Paint.FILTER_BITMAP_FLAG)
                );
                ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
                if (!output.compress(Bitmap.CompressFormat.JPEG, 84, jpeg)) throw new IOException("Could not encode photo");
                if (jpeg.size() > MAX_UPLOAD_BYTES) {
                    jpeg.reset();
                    if (!output.compress(Bitmap.CompressFormat.JPEG, 68, jpeg)) throw new IOException("Could not encode photo");
                }
                if (jpeg.size() > MAX_UPLOAD_BYTES) throw new IOException("Photo exceeds the upload limit");
                return jpeg.toByteArray();
            } finally {
                output.recycle();
            }
        } finally {
            decoded.recycle();
        }
    }

    private static Bitmap decode(ContentResolver resolver, Uri uri) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri), (decoder, header, source) -> {
                int width = header.getSize().getWidth();
                int height = header.getSize().getHeight();
                double scale = Math.min(1d, (double) MAX_DECODE_EDGE / Math.max(width, height));
                decoder.setTargetSize(Math.max(1, (int) (width * scale)), Math.max(1, (int) (height * scale)));
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            });
        }
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream input = open(resolver, uri)) {
            BitmapFactory.decodeStream(input, null, options);
        }
        if (options.outWidth < 1 || options.outHeight < 1) throw new IOException("Unknown image format");
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > MAX_DECODE_EDGE) {
            options.inSampleSize *= 2;
        }
        options.inJustDecodeBounds = false;
        Bitmap decoded;
        try (InputStream input = open(resolver, uri)) {
            decoded = BitmapFactory.decodeStream(input, null, options);
        }
        if (decoded == null) throw new IOException("Could not decode photo");
        Matrix rotation = new Matrix();
        try (InputStream input = open(resolver, uri)) {
            switch (new ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
                case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: rotation.setScale(-1, 1); break;
                case ExifInterface.ORIENTATION_ROTATE_180: rotation.setRotate(180); break;
                case ExifInterface.ORIENTATION_FLIP_VERTICAL: rotation.setScale(1, -1); break;
                case ExifInterface.ORIENTATION_TRANSPOSE: rotation.setRotate(90); rotation.postScale(-1, 1); break;
                case ExifInterface.ORIENTATION_ROTATE_90: rotation.setRotate(90); break;
                case ExifInterface.ORIENTATION_TRANSVERSE: rotation.setRotate(270); rotation.postScale(-1, 1); break;
                case ExifInterface.ORIENTATION_ROTATE_270: rotation.setRotate(270); break;
                default: break;
            }
        } catch (IOException ignored) {
            // Some supported image formats do not contain EXIF metadata.
        }
        if (rotation.isIdentity()) return decoded;
        Bitmap upright = Bitmap.createBitmap(decoded, 0, 0, decoded.getWidth(), decoded.getHeight(), rotation, true);
        if (upright != decoded) decoded.recycle();
        return upright;
    }

    private static InputStream open(ContentResolver resolver, Uri uri) throws IOException {
        InputStream stream = resolver.openInputStream(uri);
        if (stream == null) throw new IOException("Photo source is unavailable");
        return stream;
    }
}
