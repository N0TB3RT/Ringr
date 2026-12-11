package com.ringr.app;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;

/**
 * Registers an exported audio file into MediaStore (Ringtones / Alarms /
 * Notifications collections) and launches the system picker pre-selected.
 *
 * JS call:
 *   RingrTones.setRingtone({
 *     path: "ringtone_abc.mp3",        // relative to app cache dir
 *     fileName: "My Ringtone.mp3",
 *     category: "ringtones"            // | "alarms" | "notifications"
 *   })
 */
@CapacitorPlugin(name = "RingrTones")
public class RingrTonesPlugin extends Plugin {

    @PluginMethod
    public void setRingtone(PluginCall call) {
        String relPath = call.getString("path");
        String fileName = call.getString("fileName", "Ringr Sound.mp3");
        String category = call.getString("category", "ringtones");

        if (relPath == null || relPath.isEmpty()) {
            call.reject("Missing 'path' argument");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No activity available");
            return;
        }

        File src = new File(getContext().getCacheDir(), relPath);
        if (!src.exists()) {
            call.reject("File not found in cache: " + relPath);
            return;
        }

        String mime = guessMime(fileName);
        Uri inserted = insertIntoMediaStore(src, fileName, mime, category);
        if (inserted == null) {
            call.reject("Failed to register audio in MediaStore");
            return;
        }

        // Nudge the media scanner so MIUI/EMUI index the new ringtone immediately
        scanPublicCopy(activity, fileName, mime);

        JSObject ret = new JSObject();
        ret.put("uri", inserted.toString());

        if (isMiui()) {
            // MIUI's ringtone picker is unreliable — open Sound settings instead,
            // the sound is already in the Ringtones collection.
            openSoundSettings(activity);
            ret.put("soundSettingsOpened", true);
        } else {
            launchPicker(activity, inserted, category, fileName);
            ret.put("pickerLaunched", true);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openSoundSettings(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No activity available");
            return;
        }
        openSoundSettings(activity);
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    private void openSoundSettings(Activity activity) {
        Intent intent = new Intent(Settings.ACTION_SOUND_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.startActivity(intent);
    }

    private boolean isMiui() {
        String mfr = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase();
        String brand = Build.BRAND == null ? "" : Build.BRAND.toLowerCase();
        return mfr.contains("xiaomi") || brand.contains("xiaomi")
                || brand.contains("redmi") || brand.contains("poco");
    }

    private void scanPublicCopy(Activity activity, String displayName, String mime) {
        try {
            File publicFile = new File(
                    Environment.getExternalStorageDirectory(),
                    Environment.DIRECTORY_RINGTONES + "/" + displayName);
            if (publicFile.exists()) {
                MediaScannerConnection.scanFile(
                        activity,
                        new String[]{publicFile.getAbsolutePath()},
                        new String[]{mime},
                        null);
            }
        } catch (Exception ignored) {
            // Non-fatal — picker may still work
        }
    }

    private Uri insertIntoMediaStore(File src, String displayName, String mime, String category) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Audio.Media.DISPLAY_NAME, displayName);
        values.put(MediaStore.Audio.Media.MIME_TYPE, mime);
        values.put(MediaStore.Audio.Media.IS_PENDING, 1);

        String relativePath;
        int ringtoneFlag = 0, alarmFlag = 0, notificationFlag = 0;
        switch (category) {
            case "alarms":
                relativePath = Environment.DIRECTORY_ALARMS;
                alarmFlag = 1;
                break;
            case "notifications":
                relativePath = Environment.DIRECTORY_NOTIFICATIONS;
                notificationFlag = 1;
                break;
            default:
                relativePath = Environment.DIRECTORY_RINGTONES;
                ringtoneFlag = 1;
                break;
        }

        values.put(MediaStore.Audio.Media.RELATIVE_PATH, relativePath + "/");
        values.put(MediaStore.Audio.Media.IS_RINGTONE, ringtoneFlag);
        values.put(MediaStore.Audio.Media.IS_ALARM, alarmFlag);
        values.put(MediaStore.Audio.Media.IS_NOTIFICATION, notificationFlag);
        values.put(MediaStore.Audio.Media.IS_MUSIC, 0);
        values.put(MediaStore.Audio.Media.IS_PODCAST, 0);
        values.put(MediaStore.Audio.Media.IS_AUDIOBOOK, 0);

        Uri collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        Uri item = getContext().getContentResolver().insert(collection, values);
        if (item == null) return null;

        try (FileInputStream in = new FileInputStream(src);
             OutputStream out = getContext().getContentResolver().openOutputStream(item)) {
            if (out == null) return null;
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        } catch (Exception e) {
            return null;
        }

        // Mark publishable
        values.clear();
        values.put(MediaStore.Audio.Media.IS_PENDING, 0);
        getContext().getContentResolver().update(item, values, null, null);
        return item;
    }

    private void launchPicker(Activity activity, Uri soundUri, String category, String title) {
        int type;
        switch (category) {
            case "alarms":
                type = RingtoneManager.TYPE_ALARM;
                break;
            case "notifications":
                type = RingtoneManager.TYPE_NOTIFICATION;
                break;
            default:
                type = RingtoneManager.TYPE_RINGTONE;
                break;
        }

        Intent intent = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, type);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Set as " + category);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, soundUri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.startActivity(intent);
    }

    private String guessMime(String name) {
        String lower = name.toLowerCase();
        if (lower.endsWith(".m4r") || lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
        if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".flac")) return "audio/flac";
        return "audio/mpeg";
    }
}
