package com.playtableverse.app;

import android.app.AlertDialog;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * The JavaScript object Capacitor's message handler publishes to pages. Capacitor uses this name
     * for its native bridge, and every built-in plugin (CapacitorHttp, CapacitorCookies, WebView) is
     * reachable through it. Tableverse's website uses no native plugin, so the object is removed.
     * The name is checked against Capacitor's source by tests/android-config.test.js.
     */
    static final String BRIDGE_OBJECT_NAME = "androidBridge";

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
     * Removes the page-visible native bridge on both paths Capacitor may use: the WebMessageListener
     * (modern WebViews, restricted to the site's origin) and the JavaScript interface (fallback).
     * Returns false if removal throws, so the caller can fail closed.
     */
    private boolean detachNativeBridge(WebView webView) {
        try {
            WebViewCompat.removeWebMessageListener(webView, BRIDGE_OBJECT_NAME);
            webView.removeJavascriptInterface(BRIDGE_OBJECT_NAME);
            return true;
        } catch (RuntimeException ex) {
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
