package com.crossworldtravelagency.travel;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;

@CapacitorPlugin(
    name = "TravelMedia",
    permissions = @Permission(alias = "microphone", strings = Manifest.permission.RECORD_AUDIO)
)
public final class TravelMediaPlugin extends Plugin {
    private TravelRecording recording;

    @PluginMethod
    public void pickPhoto(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                startActivityForResult(call, new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*"), "photoPicked");
                return;
            } catch (ActivityNotFoundException ignored) {
                // Use the system documents picker when the photo picker is unavailable.
            }
        }
        try {
            startActivityForResult(call, intent, "photoPicked");
        } catch (ActivityNotFoundException error) {
            call.reject("The photo picker is unavailable.", "PHOTO_UNAVAILABLE");
        }
    }

    @ActivityCallback
    private void photoPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.resolve();
            return;
        }
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (uri == null || !"content".equals(uri.getScheme())) {
            call.reject("The selected photo is unavailable.", "PHOTO_UNREADABLE");
            return;
        }
        execute(() -> {
            try {
                call.resolve(payload(TravelPhotos.prepare(getContext().getContentResolver(), uri, Boolean.TRUE.equals(call.getBoolean("profile")))));
            } catch (IOException | RuntimeException error) {
                call.reject("The selected photo could not be opened.", "PHOTO_UNREADABLE");
            }
        });
    }

    @PluginMethod
    public synchronized void startVoice(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermission");
            return;
        }
        if (recording != null) {
            call.reject("A recording is already in progress.", "VOICE_BUSY");
            return;
        }
        try {
            recording = new TravelRecording();
            call.resolve();
        } catch (IOException | RuntimeException failure) {
            call.reject("The microphone could not be started.", "VOICE_UNAVAILABLE");
        }
    }

    @PermissionCallback
    private void microphonePermission(PluginCall call) {
        if (call == null) return;
        if (getPermissionState("microphone") == PermissionState.GRANTED) startVoice(call);
        else call.reject("Microphone access was denied.", "MIC_PERMISSION");
    }

    @PluginMethod
    public void finishVoice(PluginCall call) {
        TravelRecording finished = detachRecording();
        if (finished == null) {
            call.reject("The recording is no longer active.", "VOICE_ENDED");
            return;
        }
        try {
            byte[] audio = finished.finish();
            if (audio.length == 0) call.reject("The recording is too short.", "VOICE_SHORT");
            else call.resolve(payload(audio));
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
            call.reject("Recording was interrupted.", "VOICE_ENDED");
        } catch (IOException failure) {
            call.reject("The recording could not be prepared.", "VOICE_UNAVAILABLE");
        }
    }

    @PluginMethod
    public void cancelVoice(PluginCall call) {
        discardRecording();
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        discardRecording();
    }

    @Override
    protected void handleOnDestroy() {
        discardRecording();
    }

    private void discardRecording() {
        TravelRecording active = detachRecording();
        if (active != null) active.stopRecording();
    }

    private synchronized TravelRecording detachRecording() {
        TravelRecording active = recording;
        recording = null;
        return active;
    }

    private JSObject payload(byte[] bytes) {
        JSObject result = new JSObject();
        result.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
        return result;
    }
}
