package com.crossworldtravelagency.travel;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TravelMediaPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
