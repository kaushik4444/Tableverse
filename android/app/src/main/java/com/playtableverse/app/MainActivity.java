package com.playtableverse.app;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup.MarginLayoutParams;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.BridgeActivity;

import java.util.regex.Pattern;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppNotifications.class); // native only: the page cannot call plugins (detachNativeBridge)
        super.onCreate(savedInstanceState);
    }

    /** Google sign-in returns from the system browser as a verified App Link: https://<site>/api/auth/google/app-return?t=<ticket>. */
    static final String APP_RETURN_PATH = "/api/auth/google/app-return";
    /** The server's tickets are 43-character base64url strings; anything else is ignored. */
    static final Pattern TICKET = Pattern.compile("^[A-Za-z0-9_-]{20,128}$");

    /** Invitations and shared games: https://<site>/play/<game>#<table code>. */
    static final Pattern INVITE_PATH = Pattern.compile("^/play/[a-z0-9]{1,40}/?$");
    static final Pattern INVITE_CODE = Pattern.compile("^[A-Za-z0-9]{1,12}$");
    /** The baize of the app, behind the status bar and the navigation bar. */
    static final int GROUND = Color.rgb(0x2D, 0x5A, 0x47);

    /**
     * Capacitor's page-visible JavaScript objects. "androidBridge" is the message bridge (a
     * WebMessageListener, or a JavascriptInterface on the fallback path). The other two are
     * JavascriptInterfaces added by the CapacitorHttp and CapacitorCookies plugins at registration;
     * their @JavascriptInterface methods (for example CapacitorCookies.setCookie) are callable from any
     * page script. Tableverse's website uses none of them, so all three are removed after load.
     * tests/android-config.test.js checks this list against Capacitor's source.
     */
    static final String BRIDGE_OBJECT_NAME = "androidBridge";
    static final String[] PAGE_VISIBLE_INTERFACES = {
        BRIDGE_OBJECT_NAME,
        "CapacitorHttpAndroidInterface",
        "CapacitorCookiesAndroidInterface",
    };

    @Override
    protected void load() {
        registerBackHandling();

        // Fail closed unless both features are present. DOCUMENT_START_SCRIPT: without it Capacitor's
        // remote-loading fallback drops the site's CSP and Permissions-Policy headers. WEB_MESSAGE_LISTENER:
        // without it Capacitor falls back to a JavascriptInterface, which is injected into every frame,
        // including cross-origin iframes, and cannot be restricted to the site's origin.
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
                || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            showUpdateWebViewDialog();
            return;
        }

        // Capacitor's Bridge constructor calls webView.loadUrl(appUrl) inside super.load(). Cancel that
        // navigation before any document commits, so no page script runs with the bridge attached.
        super.load();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            showUpdateWebViewDialog();
            return;
        }
        webView.stopLoading();
        keepInsideSystemBars(webView);

        // Debuggable builds only (Android Studio debug APKs): let Chrome DevTools inspect the WebView, so
        // the bridge-isolation checks in docs/mobile/ANDROID_BUILD.md can run. Release builds keep it off.
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        if (!detachNativeBridge(webView)) {
            // The bridge could not be removed, so the site must not run with it attached.
            webView.loadUrl("about:blank");
            showUpdateWebViewDialog();
            return;
        }

        if (AppNotifications.available(this)) {
            // tells the site that this app can turn notifications on (public/plans.js)
            webView.getSettings().setUserAgentString(webView.getSettings().getUserAgentString() + " TableversePush");
        }

        // removeJavascriptInterface takes effect only for documents created after removal, so the site
        // is loaded here, after removal, and never before it. A sign-in ticket that launched the app is
        // redeemed on the site's own origin instead of loading the home page.
        String start = startUrl(getIntent());
        webView.loadUrl(start != null ? start : getBridge().getAppUrl());
    }

    /** The app was already running when the browser returned with a sign-in ticket, or when an invitation was tapped. */
    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        String note = webView != null ? AppNotifications.placeFrom(intent) : null;
        if (note != null && AppNotifications.onHomePage(webView, getBridge().getAppUrl())) {
            AppNotifications.tellPage(webView, getBridge().getAppUrl(), "open", note); // no reload, so a running game goes on
            return;
        }
        String url = webView != null ? startUrl(intent) : null;
        if (url != null) {
            webView.loadUrl(url);
        }
    }

    /** The page an App Link or a tapped notification asks for. Null for anything else, so the home page opens. */
    private String startUrl(Intent intent) {
        String appUrl = getBridge().getAppUrl();
        String note = AppNotifications.placeFrom(intent);
        if (note != null) return Uri.parse(appUrl).buildUpon().path("/").build().toString() + note;
        String ticket = ticketFrom(intent, appUrl);
        return ticket != null ? ticketUrl(ticket) : inviteFrom(intent, appUrl);
    }

    /** The invitation page on this site, rebuilt from a game id and a table code only, or null when the link is not one. */
    static String inviteFrom(Intent intent, String appUrl) {
        if (intent == null || appUrl == null) return null;
        Uri data = intent.getData();
        Uri app = Uri.parse(appUrl);
        if (data == null || app.getHost() == null || !"https".equals(data.getScheme()) || !app.getHost().equalsIgnoreCase(data.getHost())) return null;
        if (data.getPath() == null || !INVITE_PATH.matcher(data.getPath()).matches()) return null;
        String code = data.getFragment();
        Uri.Builder url = new Uri.Builder().scheme(app.getScheme()).authority(app.getAuthority()).path(data.getPath());
        if (code != null && INVITE_CODE.matcher(code).matches()) url.fragment(code);
        return url.build().toString();
    }

    /**
     * From Android 15 an app always draws behind the system bars, and adjustResize no longer makes room for the keyboard. The page keeps
     * clear of the bars, the camera cutout and the keyboard, and the app's own green shows behind them. Older versions do this themselves.
     */
    private void keepInsideSystemBars(WebView webView) {
        getWindow().getDecorView().setBackgroundColor(GROUND);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, windowInsets) -> {
            Insets room = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            MarginLayoutParams layout = (MarginLayoutParams) view.getLayoutParams();
            layout.setMargins(room.left, room.top, room.right, room.bottom);
            view.setLayoutParams(layout);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    /**
     * Returns the ticket from an App Link to this site's app-return page, or null when there is none, the host is not the site's,
     * or the ticket is malformed. Android opens only verified links here, and the server still checks the ticket against this
     * browser's own cookie before it signs anyone in.
     */
    static String ticketFrom(Intent intent, String appUrl) {
        if (intent == null || appUrl == null) return null;
        Uri data = intent.getData();
        String site = Uri.parse(appUrl).getHost();
        if (data == null || site == null || !"https".equals(data.getScheme())) return null;
        if (!site.equalsIgnoreCase(data.getHost()) || !APP_RETURN_PATH.equals(data.getPath())) return null;
        String ticket = data.getQueryParameter("t");
        return ticket != null && TICKET.matcher(ticket).matches() ? ticket : null;
    }

    /** The site's ticket endpoint on the same origin as the app, so the WebView keeps the session cookie. */
    private String ticketUrl(String ticket) {
        Uri app = Uri.parse(getBridge().getAppUrl());
        return new Uri.Builder()
            .scheme(app.getScheme())
            .authority(app.getAuthority())
            .path("/api/auth/google/ticket")
            .appendQueryParameter("t", ticket)
            .build()
            .toString();
    }

    /**
     * Removes every page-visible native object: the bridge WebMessageListener (modern WebViews,
     * restricted to the site's origin), the bridge JavaScript interface (fallback), and the two plugin
     * JavaScript interfaces, which exist on both paths.
     * Returns false if removal throws, so the caller can fail closed.
     */
    private boolean detachNativeBridge(WebView webView) {
        try {
            // removeWebMessageListener is @RequiresFeature(WEB_MESSAGE_LISTENER); calling it on a WebView
            // without that feature is not allowed. Without the feature, Capacitor used the fallback path.
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                WebViewCompat.removeWebMessageListener(webView, BRIDGE_OBJECT_NAME);
            }
            for (String name : PAGE_VISIBLE_INTERFACES) {
                webView.removeJavascriptInterface(name);
            }
            return true;
        } catch (RuntimeException | LinkageError ex) {
            // LinkageError covers a library that lacks the method at runtime (NoSuchMethodError).
            return false;
        }
    }

    private void showUpdateWebViewDialog() {
        new AlertDialog.Builder(this)
            .setTitle("Update required")
            .setMessage("Tableverse needs an updated Android System WebView to run securely. "
                + "Update it from Google Play, then open the app again.")
            .setCancelable(false)
            .setPositiveButton("Close", (dialog, which) -> finish())
            .show();
    }

    /**
     * Without the Capacitor App plugin, Android's default back action closes the app, so back goes
     * through the site's own history first. For apps targeting Android 16 (API 36) the predictive back
     * system animations are on by default and onBackPressed() is no longer called, so the handling is
     * an OnBackPressedCallback (which also works on older Android versions).
     */
    private void registerBackHandling() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                // No site history left: run the normal back action (it leaves the app) with this callback off.
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
