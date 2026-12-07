package com.x8bit.bitwarden.data.autofill.model;

import android.os.Parcel;
import android.os.Parcelable;

// Test fixture, never a product APK. A byte-compatible stand-in for Bitwarden's sealed AutofillSaveItem (Kotlin,
// app/.../data/autofill/model/AutofillSaveItem.kt at pinned tag 2026.11.1). Only the Login subclass is reproduced: its
// binary name is AutofillSaveItem$Login, the name the app's parcel reader loads, and its three nullable Strings are
// written in the order username, password, uri (Parcelize writes each String? with writeString, null included).
public abstract class AutofillSaveItem implements Parcelable {

    public static final class Login extends AutofillSaveItem {
        private final String username;
        private final String password;
        private final String uri;

        public Login(String username, String password, String uri) {
            this.username = username;
            this.password = password;
            this.uri = uri;
        }

        @Override
        public int describeContents() {
            return 0;
        }

        @Override
        public void writeToParcel(Parcel dest, int flags) {
            dest.writeString(username);
            dest.writeString(password);
            dest.writeString(uri);
        }

        public static final Parcelable.Creator<Login> CREATOR = new Parcelable.Creator<Login>() {
            @Override
            public Login createFromParcel(Parcel in) {
                return new Login(in.readString(), in.readString(), in.readString());
            }

            @Override
            public Login[] newArray(int size) {
                return new Login[size];
            }
        };
    }
}
