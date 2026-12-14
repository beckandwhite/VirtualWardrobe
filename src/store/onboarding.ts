import { useEffect, useState } from 'react';
import { initStore } from './db';
import { r } from './repo';
import { log } from '@/log';

// M8 / #115: the repo returns a `Result<T>` instead of throwing, so each read
// branches on `.ok` — a typed `Result` failure (or a store-init crash) is logged
// and degrades to the safe default rather than wedging a user or crashing.

// Read a boolean app setting out of the store as `boolean | null`: `null` while
// the store resolves (a loading state), then the raw value coerced. A read
// failure degrades to `false` so a setting that can't be read never wedges a user
// behind a gate.
function useBoolSetting(key: string, onError: string): boolean | null {
  const [value, setValue] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await initStore();
        const res = await r.getSetting(key);
        if (!alive) return;
        if (!res.ok) {
          log.error('onboarding', onError, res.error);
          setValue(false);
          return;
        }
        setValue(res.value === '1');
      } catch (e) {
        log.error('onboarding', onError, e);
        if (alive) setValue(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, onError]);

  return value;
}

// M7-1 retired the M0-4 `/onboarding` camera flow, so nothing in the app routes
// on `has_onboarded` anymore. The flag is left dormant (still seeded in db.ts and
// written by repo.setOnboarded), so this accessor is kept as a thin reader rather
// than deleted.
export function useOnboarding(): boolean | null {
  return useBoolSetting('has_onboarded', 'useOnboarding failed');
}

// M3-16 first-run orientation flag, kept separate from onboarding so the welcome
// is seen at most once even if the M0-4 flow is bypassed (D44.1).
export function useSeenWelcome(): boolean | null {
  return useBoolSetting('has_seen_welcome', 'useSeenWelcome failed');
}

// The user's body photo, persisted in the generic `app_settings` table and reused
// as the default try-on body in the studio. A plain string setting (not a boolean),
// so it has its own small read hook rather than reusing useBoolSetting.
export const PERSON_PHOTO_KEY = 'person_photo_uri';

// Read the persisted person photo as `string | null`: `null` while the store
// resolves or when unset. `reloadKey` lets a writer (the Me screen) force a re-read
// after it persists a new photo, so the displayed image updates without a remount.
export function usePersonPhoto(reloadKey = 0): string | null {
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await initStore();
        const res = await r.getSetting(PERSON_PHOTO_KEY);
        if (!alive) return;
        if (!res.ok) {
          log.error('onboarding', 'usePersonPhoto failed', res.error);
          setUri(null);
          return;
        }
        setUri(res.value ?? null);
      } catch (e) {
        log.error('onboarding', 'usePersonPhoto failed', e);
        if (alive) setUri(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  return uri;
}

// M7-1 entry gate input: whether a body photo is set, as `boolean | null`. `null`
// while the store resolves (a loading state), then `true`/`false`. Distinct from
// usePersonPhoto (which conflates loading and unset as `null`) because the gate
// must tell "still loading" apart from "no photo yet" to avoid a wrong redirect.
export function usePersonPhotoPresence(): boolean | null {
  const [present, setPresent] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await initStore();
        const res = await r.getSetting(PERSON_PHOTO_KEY);
        if (!alive) return;
        if (!res.ok) {
          log.error('onboarding', 'usePersonPhotoPresence failed', res.error);
          setPresent(false);
          return;
        }
        setPresent(!!res.value);
      } catch (e) {
        log.error('onboarding', 'usePersonPhotoPresence failed', e);
        if (alive) setPresent(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return present;
}
