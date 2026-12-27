import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { initStore } from '@/store';
import { runCatalogIngest } from '@/catalog';
import { I18nProvider } from '@/i18n/useI18n';
import ErrorBoundary from '@/components/ErrorBoundary';
import { log } from '@/log';
import { initFileLogging } from '@/log/fileSink';

export default function RootLayout() {
  useEffect(() => {
       // #98: persist structured logs to disk (native; no-op on web) before anything can fail.
     initFileLogging();
       // Boot path (single ingestion point, not per-screen mount — M1-4 / D19.6):
       // bring the schema to current, then idempotently ingest the bundled catalog.
       // runCatalogIngest gates on CATALOG_VERSION, so re-launches are a no-op.
       // #240: one bounded INFO milestone per successful launch so the persisted
       // log has a baseline (ingested vs. version-gated skip) to diff failures
       // against. The failure path keeps its single ERROR entry.
     initStore()
       .then(runCatalogIngest)
       .then(
         ({ ingested, skipped, upToDate }) =>
           log.info('boot', 'store ready, catalog ingested', { ingested, skipped, upToDate }),
         (e) => log.error('boot', 'store init / catalog ingest failed', e),
       );
   }, []);

return (
      <I18nProvider>
         <ErrorBoundary>
         <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
             {/* M7-1 retired the M0-4 `onboarding` camera flow: the Me tab is now
                 the sole body-capture surface, so that route is gone.
                 Flat modals (D19.4): full-screen, reached by push/replace.
                 welcome + studio now live inside the (tabs) group as persistent
                 tabs, so they're no longer registered here. */}
             <Stack.Screen name="capture" options={{ presentation: 'modal' }} />
             <Stack.Screen name="item" options={{ presentation: 'modal' }} />
          </Stack>
          </ErrorBoundary>
      </I18nProvider>
   );
}
