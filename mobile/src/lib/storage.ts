import AsyncStorage from "@react-native-async-storage/async-storage";
import { DEFAULT_MOBILE_PREFS, type HomeFeedMode, type MobilePrefs } from "../types/api";

const KEYS = {
  serverUrl: "ytrust:server-url",
  prefs: "ytrust:prefs",
  searchHistory: "ytrust:search-history",
  homeMode: "ytrust:home-mode",
  selectedChannels: "ytrust:selected-channels",
} as const;

export async function loadServerUrl(): Promise<string | null> {
  try {
    const value = await AsyncStorage.getItem(KEYS.serverUrl);
    return value?.trim() || null;
  } catch {
    return null;
  }
}

export async function saveServerUrl(url: string | null): Promise<void> {
  try {
    if (!url) await AsyncStorage.removeItem(KEYS.serverUrl);
    else await AsyncStorage.setItem(KEYS.serverUrl, url);
  } catch {
    // ignore storage failures
  }
}

export async function loadPrefs(): Promise<MobilePrefs> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.prefs);
    if (!raw) return DEFAULT_MOBILE_PREFS;
    return { ...DEFAULT_MOBILE_PREFS, ...(JSON.parse(raw) as Partial<MobilePrefs>) };
  } catch {
    return DEFAULT_MOBILE_PREFS;
  }
}

export async function savePrefs(prefs: MobilePrefs): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.prefs, JSON.stringify(prefs));
  } catch {
    // ignore storage failures
  }
}

export async function loadSearchHistory(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.searchHistory);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function saveSearchHistory(items: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.searchHistory, JSON.stringify(items.slice(0, 20)));
  } catch {
    // ignore storage failures
  }
}

export async function loadHomeMode(): Promise<HomeFeedMode> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.homeMode);
    if (raw === "for_you" || raw === "subscriptions" || raw === "selected_channels") return raw;
    return "for_you";
  } catch {
    return "for_you";
  }
}

export async function saveHomeMode(mode: HomeFeedMode): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.homeMode, mode);
  } catch {
    // ignore storage failures
  }
}

export async function loadSelectedChannelIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.selectedChannels);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function saveSelectedChannelIds(ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.selectedChannels, JSON.stringify(ids));
  } catch {
    // ignore storage failures
  }
}
