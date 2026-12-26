package com.wawashop.pricecheck;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

/** Hands one item's picture to Google Lens in the phone's own Google app: the owner looks by hand, free of charge. */
@CapacitorPlugin(name = "PhoneLens")
public class PhoneLens extends Plugin {
    /** The Google app carries Lens; the old separate Lens app only forwards to it. */
    private static final String[] APPS = { "com.google.android.googlequicksearchbox", "com.google.ar.lens" };

    @PluginMethod
    public void open(PluginCall call) {
        try {
            File f = new File(getContext().getCacheDir(), "lens.jpg");
            try (FileOutputStream o = new FileOutputStream(f)) { o.write(Base64.decode(call.getString("jpg", ""), Base64.DEFAULT)); }
            Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("", u));
            for (String app : APPS) {
                i.setPackage(app);
                if (i.resolveActivity(getContext().getPackageManager()) != null) { getActivity().startActivity(i); call.resolve(); return; }
            }
            call.reject("NOLENS");
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
}
