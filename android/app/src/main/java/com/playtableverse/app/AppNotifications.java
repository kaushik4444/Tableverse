package com.playtableverse.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.webkit.WebView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.installations.FirebaseInstallations;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.regex.Pattern;

/**
 * Notifications while the app is closed, through Firebase. The page has no access to native code (MainActivity.detachNativeBridge), so it
 * asks by opening tableverse-app://push/status, /on or /off, which never leaves the app, and hears back through the event tv-app-push:
 * { state: "on" | "off" | "blocked" | "failed", id }. The page sends the id to the server (lib/appPush.js). Firebase shows the
 * notifications itself; a tap opens the app with the place to go in the extra "url".
 * Nothing is registered before the player says yes, and a build without google-services.json has no notifications.
 */
@CapacitorPlugin(name = "AppNotifications")
public class AppNotifications extends Plugin {

    static final String SCHEME = "tableverse-app";
    /** Only a place on the home page: "/", or "/#" with a table code, a page or a plan. Any other app could send an extra. */
    static final Pattern PLACE = Pattern.compile("^/(#[A-Za-z0-9=-]{1,60})?$");
    private static final String STORE = "notifications", WANTED = "wanted";

    private ActivityResultLauncher<String> permission;

    static boolean available(Context context) {
        return !FirebaseApp.getApps(context).isEmpty();
    }

    @Override
    public void load() {
        permission = getBridge().registerForActivityResult(new ActivityResultContracts.RequestPermission(), (granted) -> {
            if (granted) register(); else answer("blocked", null);
        });
    }

    /** Called for every address the page opens. Null leaves the address to Capacitor. */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (!SCHEME.equals(url.getScheme())) return null;
        if (available(getContext()) && "push".equals(url.getHost())) {
            String what = url.getLastPathSegment();
            if ("on".equals(what)) turnOn();
            else if ("off".equals(what)) turnOff();
            else if ("status".equals(what)) status();
        }
        return true;
    }

    private SharedPreferences store() {
        return getContext().getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private boolean allowed() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    private void status() {
        if (!store().getBoolean(WANTED, false)) answer("off", null);
        else if (!allowed()) answer("blocked", null);
        else register();
    }

    private void turnOn() {
        channels();
        boolean ask = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED;
        if (ask) permission.launch(Manifest.permission.POST_NOTIFICATIONS);
        else if (!allowed()) answer("blocked", null);
        else register();
    }

    private void register() {
        FirebaseMessaging.getInstance().register().addOnCompleteListener((done) -> {
            if (!done.isSuccessful()) { answer("failed", null); return; }
            FirebaseInstallations.getInstance().getId().addOnCompleteListener((id) -> {
                if (!id.isSuccessful()) { answer("failed", null); return; }
                store().edit().putBoolean(WANTED, true).apply();
                answer("on", id.getResult());
            });
        });
    }

    private void turnOff() {
        store().edit().putBoolean(WANTED, false).apply();
        // the ID goes too, so Google deletes what it holds for this app (the privacy notice says so)
        FirebaseMessaging.getInstance().unregister().addOnCompleteListener((done) ->
            FirebaseInstallations.getInstance().delete().addOnCompleteListener((gone) -> answer("off", null)));
    }

    /** Two channels, so the phone's own settings can silence the reminders alone. The ids are in lib/appPush.js. */
    private void channels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("play", "Your turn and invitations", NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel("reminders", "Daily puzzle, challenges and news", NotificationManager.IMPORTANCE_LOW));
    }

    private void answer(String state, String id) {
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        if (id == null) tellPage(webView, getBridge().getAppUrl(), "state", state);
        else tellPage(webView, getBridge().getAppUrl(), "state", state, "id", id);
    }

    private static boolean onSite(WebView webView, String appUrl) {
        if (webView.getUrl() == null) return false;
        Uri at = Uri.parse(webView.getUrl()), site = Uri.parse(appUrl);
        return site.getScheme() != null && site.getScheme().equals(at.getScheme()) && site.getAuthority() != null && site.getAuthority().equals(at.getAuthority());
    }

    static boolean onHomePage(WebView webView, String appUrl) {
        return onSite(webView, appUrl) && "/".equals(Uri.parse(webView.getUrl()).getPath());
    }

    /** Sends the event to the page, and only to this site's own page. */
    static void tellPage(WebView webView, String appUrl, String... pairs) {
        if (!onSite(webView, appUrl)) return;
        JSONObject detail = new JSONObject();
        try {
            for (int i = 0; i + 1 < pairs.length; i += 2) detail.put(pairs[i], pairs[i + 1]);
        } catch (JSONException impossible) {
            return;
        }
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('tv-app-push', { detail: " + detail + " }))", null);
    }

    /** The place a tapped notification names, as the part after the "/" ("" or "#..."), or null. Reopening the app from the recents is not a tap. */
    static String placeFrom(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        String url = intent.getStringExtra("url");
        return url != null && PLACE.matcher(url).matches() ? url.substring(1) : null;
    }
}
