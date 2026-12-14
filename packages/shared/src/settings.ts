import { db, settings } from "@pulso/db";
import { eq } from "drizzle-orm";
import { SETTINGS_DEFAULTS, type SettingsKey } from "./zod-schemas";

export async function getSetting(key: SettingsKey): Promise<string> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return row?.value ?? SETTINGS_DEFAULTS[key];
}

export async function getSettingsMap(): Promise<Record<SettingsKey, string>> {
  const rows = await db.select().from(settings);
  const map = { ...SETTINGS_DEFAULTS } as Record<SettingsKey, string>;
  for (const row of rows) {
    if (row.key in map) map[row.key as SettingsKey] = row.value;
  }
  return map;
}

export async function setSetting(key: SettingsKey, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}
