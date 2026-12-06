package com.p3fixture;

import android.app.Activity;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;

// Test fixture, never a product APK. A login form built in code (no R, so the package rename needs no resource
// rewrite): a username field and a password field with autofill hints. It is the lookalike target for the autofill
// cases. This class does not claim any web domain.
public class LoginFormActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        LinearLayout root = createRoot();
        root.setOrientation(LinearLayout.VERTICAL);

        EditText username = createField();
        username.setHint("username");
        username.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        username.setAutofillHints(View.AUTOFILL_HINT_USERNAME);
        root.addView(username);

        EditText password = createField();
        password.setHint("password");
        password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        password.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        root.addView(password);

        setContentView(root);
    }

    protected LinearLayout createRoot() {
        return new LinearLayout(this);
    }

    protected EditText createField() {
        return new EditText(this);
    }
}
