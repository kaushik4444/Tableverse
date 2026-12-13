package com.playtableverse.app;

import android.app.AlertDialog;
import android.os.Bundle;
import android.webkit.WebView;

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
        // Refuse WebViews without DOCUMENT_START_SCRIPT: Capacitor's remote-loading fallback drops the
        // site's Content-Security-Policy and Permissions-Policy headers. Fail closed.
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            showUpdateWebViewDialog();
            return;
        }
        super.load();

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null || !detachNativeBridge(webView)) {
            // The bridge could not be removed, so the site must not run with it attached.
            if (webView != null) {
                webView.stopLoading();
                webView.loadUrl("about:blank");
            }
            showUpdateWebViewDialog();
        }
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
     * Without the Capacitor App plugin, Android's default back action closes the app.
     * Go back through the site's own history first, and only leave the app when there is none.
     */
    @Override
    public void onBackPressed() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }
}
