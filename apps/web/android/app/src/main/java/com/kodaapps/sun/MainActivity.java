package com.kodaapps.sun;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SunSqlitePlugin.class);
        registerPlugin(SunAuthPlugin.class);
        registerPlugin(SunAppInfoPlugin.class);
        registerPlugin(SunDownloadPlugin.class);
        registerPlugin(SunRemindersPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // BridgeActivity registers no back callback, so without this the hardware back finishes the activity.
        getOnBackPressedDispatcher().addCallback(
                this,
                new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        WebView webView = getBridge() == null ? null : getBridge().getWebView();
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        finish();
                    }
                });
    }
}
