import { cookies } from "next/headers";
import {
  UI_PREFS_COOKIE_NAME,
  parseUiPreferencesCookie,
  getScopedUiPreference,
  type ScopedUiPreferences,
  type UiPreferencesStore,
} from "./ui-preferences";

export async function getServerUiPreferences(): Promise<UiPreferencesStore> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(UI_PREFS_COOKIE_NAME)?.value;
    return parseUiPreferencesCookie(raw);
  } catch {
    return {};
  }
}

export async function getServerScopedPreference<K extends keyof ScopedUiPreferences>(
  scopeKey: string,
  key: K
): Promise<ScopedUiPreferences[K]> {
  const store = await getServerUiPreferences();
  return getScopedUiPreference(store, scopeKey, key);
}
