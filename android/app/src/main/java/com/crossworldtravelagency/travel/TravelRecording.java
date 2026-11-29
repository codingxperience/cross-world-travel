package com.crossworldtravelagency.travel;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

final class TravelRecording {
    private static final int RATE = 16000;
    private static final int MAX_SAMPLES = RATE * 45;
    private static final int MIN_SAMPLES = RATE / 4;
    private final AudioRecord recorder;
    private final Thread reader;
    private final byte[] samples = new byte[MAX_SAMPLES * 2];
    private volatile boolean stopping;
    private int length;
    private boolean failed;
    private boolean released;

    @SuppressLint("MissingPermission") // Checked by the plugin before constructing the recorder.
    TravelRecording() throws IOException {
        int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (min <= 0) throw new IOException("The microphone does not support voice recording");
        recorder = new AudioRecord(
            MediaRecorder.AudioSource.MIC, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
            Math.max(min * 2, RATE / 5)
        );
        try {
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) throw new IOException("Microphone unavailable");
            recorder.startRecording();
            if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IOException("The microphone did not start");
        } catch (IOException | RuntimeException failure) {
            recorder.release();
            throw failure;
        }
        reader = new Thread(this::capture, "CrossWorldVoice");
        reader.start();
    }

    private void capture() {
        short[] buffer = new short[640];
        try {
            while (!stopping && length < samples.length) {
                int count = recorder.read(buffer, 0, Math.min(buffer.length, (samples.length - length) / 2));
                if (count <= 0) {
                    if (!stopping) failed = true;
                    break;
                }
                for (int i = 0; i < count; i++) {
                    samples[length++] = (byte) buffer[i];
                    samples[length++] = (byte) (buffer[i] >>> 8);
                }
            }
        } catch (RuntimeException error) {
            if (!stopping) failed = true;
        } finally {
            synchronized (this) {
                stopRecording();
                recorder.release();
                released = true;
            }
        }
    }

    synchronized void stopRecording() {
        stopping = true;
        if (released) return;
        try {
            if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
        } catch (IllegalStateException ignored) {
            // The capture thread will release an unavailable recorder.
        }
    }

    byte[] finish() throws IOException, InterruptedException {
        stopRecording();
        reader.join(2000);
        if (reader.isAlive() || failed) throw new IOException("The voice note could not be recorded");
        if (length < MIN_SAMPLES * 2) return new byte[0];
        return ByteBuffer.allocate(44 + length)
            .order(ByteOrder.LITTLE_ENDIAN)
            .put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(length + 36)
            .put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16)
            .putShort((short) 1).putShort((short) 1).putInt(RATE).putInt(RATE * 2)
            .putShort((short) 2).putShort((short) 16)
            .put("data".getBytes(StandardCharsets.US_ASCII)).putInt(length)
            .put(samples, 0, length).array();
    }
}
