package com.playtableverse.app;

import android.app.AlertDialog;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.webkit.WebViewFeature;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * Refuse to run on WebViews without DOCUMENT_START_SCRIPT. Capacitor's remote-loading fallback
     * then fetches the site's HTML natively and drops the site's Content-Security-Policy and
     * Permissions-Policy headers. Failing closed is safer than running without them.
     */
    @Override
    protected void load() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            showUpdateWebViewDialog();
            return;
        }
        super.load();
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
