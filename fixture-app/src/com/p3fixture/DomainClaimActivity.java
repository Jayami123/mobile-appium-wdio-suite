package com.p3fixture;

import android.content.Context;
import android.os.Build;
import android.util.Log;
import android.view.ViewStructure;
import android.widget.EditText;
import android.widget.LinearLayout;

// Test fixture, never a product APK. Same form as LoginFormActivity, but the views report a web domain in their
// autofill structure, the way a browser does. The domain comes from the intent extra p3.domain; the default (extra
// absent or empty) claims nothing. The scheme is always https. ViewStructure.setWebDomain exists since API 26;
// setWebScheme is looked up by reflection and its absence is logged, so a missing method never fails the build.
public class DomainClaimActivity extends LoginFormActivity {
    private static final String TAG = "P3FIX";
    private static final String EXTRA_DOMAIN = "p3.domain";

    private String domain() {
        String value = getIntent() == null ? null : getIntent().getStringExtra(EXTRA_DOMAIN);
        return value == null ? "" : value;
    }

    @Override
    protected LinearLayout createRoot() {
        return new ClaimingLayout(this, domain());
    }

    @Override
    protected EditText createField() {
        return new ClaimingField(this, domain());
    }

    private static void claim(ViewStructure structure, String domain) {
        if (domain.isEmpty()) {
            return;
        }
        structure.setWebDomain(domain);
        try {
            ViewStructure.class.getMethod("setWebScheme", String.class).invoke(structure, "https");
        } catch (ReflectiveOperationException e) {
            Log.i(TAG, "web scheme not settable on sdk " + Build.VERSION.SDK_INT);
        }
    }

    private static final class ClaimingLayout extends LinearLayout {
        private final String domain;

        ClaimingLayout(Context context, String domain) {
            super(context);
            this.domain = domain;
        }

        @Override
        public void onProvideAutofillStructure(ViewStructure structure, int flags) {
            super.onProvideAutofillStructure(structure, flags);
            claim(structure, domain);
        }
    }

    private static final class ClaimingField extends EditText {
        private final String domain;

        ClaimingField(Context context, String domain) {
            super(context);
            this.domain = domain;
        }

        @Override
        public void onProvideAutofillStructure(ViewStructure structure, int flags) {
            super.onProvideAutofillStructure(structure, flags);
            claim(structure, domain);
        }
    }
}
