package com.playtableverse.app;

import android.app.AlertDialog;
import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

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

        // removeJavascriptInterface takes effect only for documents created after removal, so the site
        // is loaded here, after removal, and never before it.
        webView.loadUrl(getBridge().getAppUrl());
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

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Apps targeting Android 16 (API 36) get predictive back by default: onBackPressed() is then no longer
        // called and KEYCODE_BACK is not dispatched. So back is handled through the dispatcher, which works on
        // every version. Without the Capacitor App plugin, the system default closes the app, so the site's own
        // history is used first, and only then does the system take the back action.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                // No site history: switch this callback off for one dispatch so the system default runs.
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
