package com.kodaapps.sun;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SunOldScreens.removeOnce(getDataDir());
        registerPlugin(SunSqlitePlugin.class);
        registerPlugin(SunAuthPlugin.class);
        registerPlugin(SunAppInfoPlugin.class);
        registerPlugin(SunDownloadPlugin.class);
        registerPlugin(SunWidgetPlugin.class);
        registerPlugin(SunRemindersPlugin.class);
        registerPlugin(SunBillingPlugin.class);
        registerPlugin(SunPushPlugin.class);
        super.onCreate(savedInstanceState);
        rememberWidgetRoute(getIntent());
        EdgeToEdge.enable(this);
        // BridgeActivity registers no back callback, so without this the hardware back finishes the activity.
        getOnBackPressedDispatcher().addCallback(
                this,
                new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        WebView webView = getBridge() == null ? null : getBridge().getWebView();
                        if (webView == null) {
                            finish();
                            return;
                        }
                        // An open sheet closes first (navigation/sheetBack.ts); sheets are not in the page history.
                        webView.evaluateJavascript(
                                "window.sunHandleBack ? window.sunHandleBack() : false",
                                handled -> {
                                    if (!"true".equals(handled)) goBackOrFinish(webView);
                                });
                    }
                });
    }

    private void goBackOrFinish(WebView webView) {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            finish();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        rememberWidgetRoute(intent);
    }

    /** V11-5: a widget button opened Sun; the web app asks for this route when it shows. */
    private void rememberWidgetRoute(Intent intent) {
        String route = intent == null ? null : intent.getStringExtra(SunWidgetRenderer.EXTRA_ROUTE);
        if (route != null) {
            SunWidgetRenderer.setPendingRoute(this, route);
            intent.removeExtra(SunWidgetRenderer.EXTRA_ROUTE);
        }
    }
}
