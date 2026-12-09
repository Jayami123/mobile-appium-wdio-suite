/**
 * Reads the package's notification records from a `dumpsys notification --noredact` dump (pure; no device). A record starts at
 * `NotificationRecord(` and carries `pkg=<package>`. The lock-screen version is the record's `publicVersion`, when it has one.
 * Only what the dump states is read; nothing is inferred. The raw dump is saved by the case next to these values.
 */

export interface ReminderRecord {
  /** The record's own text (its title, text and the public version when present). */
  readonly text: string;
  /** `visibility=<value>` from the record, when the dump states it. */
  readonly visibility: string | undefined;
  readonly hasPublicVersion: boolean;
  /** The text of the public version, empty when there is none. */
  readonly publicText: string;
  /** The public version's `android.title`, when the dump states it. */
  readonly publicTitle: string | undefined;
}

/** The package's records, in dump order. */
export function reminderRecords(dump: string, pkg: string): ReminderRecord[] {
  const sections = dump
    .split("NotificationRecord(")
    .slice(1)
    .map((s) => `NotificationRecord(${s}`);
  return sections
    .filter((section) => section.includes(`pkg=${pkg}`))
    .map((section): ReminderRecord => {
      // The lock-screen version is the record's publicNotification block (its own extras); the header's publicVersion says it exists.
      const at = section.indexOf("publicNotification=");
      const publicText = at < 0 ? "" : section.slice(at);
      const visibility = /(?:visibility|mVisibility)=(-?\w+)/.exec(section)?.[1];
      // `android.title=String (Reminder)` or `android.title=Reminder`, in the public version only.
      const titleMatch = /android\.title=(?:String \()?([^\n)]+)/.exec(publicText);
      return {
        text: section,
        visibility,
        hasPublicVersion: /publicVersion=Notification\(/.test(section),
        publicText,
        publicTitle: titleMatch?.[1]?.trim(),
      };
    });
}
