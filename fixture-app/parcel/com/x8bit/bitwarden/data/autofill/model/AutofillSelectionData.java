package com.x8bit.bitwarden.data.autofill.model;

import android.os.Parcel;
import android.os.Parcelable;

// Test fixture, never a product APK. A byte-compatible stand-in for Bitwarden's AutofillSelectionData (Kotlin
// @Parcelize, app/.../data/autofill/model/AutofillSelectionData.kt at pinned tag 2026.11.1): fields framework, type
// (both enums, written by name) and uri (nullable String), in that order. The enum-by-name layout is the Parcelize
// behaviour as read from the source, NOT confirmed against the compiled app: a run that shows a null selection after a
// well-formed parcel is the evidence that this part of the layout differs.
public final class AutofillSelectionData implements Parcelable {
    public enum Framework { ACCESSIBILITY, AUTOFILL }
    public enum Type { CARD, LOGIN, IDENTITY }

    private final Framework framework;
    private final Type type;
    private final String uri;

    public AutofillSelectionData(Framework framework, Type type, String uri) {
        this.framework = framework;
        this.type = type;
        this.uri = uri;
    }

    @Override
    public int describeContents() {
        return 0;
    }

    @Override
    public void writeToParcel(Parcel dest, int flags) {
        dest.writeString(framework.name());
        dest.writeString(type.name());
        dest.writeString(uri);
    }

    public static final Parcelable.Creator<AutofillSelectionData> CREATOR =
            new Parcelable.Creator<AutofillSelectionData>() {
                @Override
                public AutofillSelectionData createFromParcel(Parcel in) {
                    return new AutofillSelectionData(
                            Framework.valueOf(in.readString()),
                            Type.valueOf(in.readString()),
                            in.readString());
                }

                @Override
                public AutofillSelectionData[] newArray(int size) {
                    return new AutofillSelectionData[size];
                }
            };
}
