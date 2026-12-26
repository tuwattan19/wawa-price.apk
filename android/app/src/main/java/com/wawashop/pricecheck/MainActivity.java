package com.wawashop.pricecheck;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PhoneLens.class);
        super.onCreate(savedInstanceState);
        // Back walks item -> table -> home inside the app; only on the first screen does it leave the app (still running).
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript("!!(window.wawaBack && window.wawaBack())", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
            }
        });
    }
}
