import android.os.Parcel;
import android.os.Parcelable;

// Test fixture, never a product APK. A byte-compatible stand-in for the R8-renamed class that the release APK
// (com.x8bit.bitwarden-fdroid.apk, pinned) uses for Bitwarden's AutofillSelectionData. The name is read from the release dex
// (classes2.dex, a read-only scan): a Parcelable in the default package with a CREATOR, a constructor of (enum, enum, String),
// fields H and L of two enums whose constants are ACCESSIBILITY/AUTOFILL and CARD/IDENTITY/LOGIN, and M a String. Parcel
// writes the class name it gets from getClass().getName(), so this class must have the release name, ch0, to be read by the
// release app. The sender never reads it back: the release app unmarshals the parcel with its own class.
public final class ch0 implements Parcelable {
    private static final String[] FRAMEWORK = {"ACCESSIBILITY", "AUTOFILL"};
    private static final String[] TYPE = {"CARD", "LOGIN", "IDENTITY"};

    private final String framework;
    private final String type;
    private final String uri;

    /** Enum names as the app's Framework and Type enums spell them. An unknown name or a null name is refused, as in the app. */
    public ch0(String framework, String type, String uri) {
        if (!contains(FRAMEWORK, framework)) throw new IllegalArgumentException("framework");
        if (!contains(TYPE, type)) throw new IllegalArgumentException("type");
        this.framework = framework;
        this.type = type;
        this.uri = uri;
    }

    private static boolean contains(String[] names, String name) {
        if (name == null) return false;
        for (String n : names) {
            if (n.equals(name)) return true;
        }
        return false;
    }

    @Override
    public int describeContents() {
        return 0;
    }

    @Override
    public void writeToParcel(Parcel dest, int flags) {
        dest.writeString(framework);
        dest.writeString(type);
        dest.writeString(uri);
    }
}
