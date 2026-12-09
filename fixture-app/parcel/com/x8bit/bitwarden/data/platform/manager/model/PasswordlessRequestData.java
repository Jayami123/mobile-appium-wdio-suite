package com.x8bit.bitwarden.data.platform.manager.model;

import android.os.Parcel;
import android.os.Parcelable;

// Test fixture, never a product APK. A byte-compatible stand-in for Bitwarden's PasswordlessRequestData (a Kotlin
// @Parcelize data class, app/src/main/kotlin/.../data/platform/manager/model/PasswordlessRequestData.kt, read at
// pinned tag 2026.11.1): same fully qualified name, same two String fields in the same order. The receiving app loads
// ITS OWN class by the name written in the parcel and reads the fields in its own order, so this layout is the contract.
// The sender APK never runs this class's code on Bitwarden's side; it only writes the parcel.
public final class PasswordlessRequestData implements Parcelable {
    private final String loginRequestId;
    private final String userId;

    public PasswordlessRequestData(String loginRequestId, String userId) {
        this.loginRequestId = loginRequestId;
        this.userId = userId;
    }

    @Override
    public int describeContents() {
        return 0;
    }

    @Override
    public void writeToParcel(Parcel dest, int flags) {
        dest.writeString(loginRequestId);
        dest.writeString(userId);
    }

    public static final Parcelable.Creator<PasswordlessRequestData> CREATOR =
            new Parcelable.Creator<PasswordlessRequestData>() {
                @Override
                public PasswordlessRequestData createFromParcel(Parcel in) {
                    return new PasswordlessRequestData(in.readString(), in.readString());
                }

                @Override
                public PasswordlessRequestData[] newArray(int size) {
                    return new PasswordlessRequestData[size];
                }
            };
}
