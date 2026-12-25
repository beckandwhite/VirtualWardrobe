import {
  Image,
  Text,
  View,
  StyleSheet,
  TouchableOpacity,
  type ImageSourcePropType,
} from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { r, type StoreItem, type AppError } from '@/store';
import { PLACEHOLDER_URIS } from '@/catalog/placeholders';
import { useI18n } from '@/i18n/useI18n';
import { WARDROBE_HREF, studioHref } from '@/navigation/routes';
import { log } from '@/log';

function resolveSource(item: StoreItem): ImageSourcePropType {
  return { uri: PLACEHOLDER_URIS[item.category] };
}

// The two catalog CTAs run one copy procedure; only the success effect differs:
// `add` records the source catalog id and replaces to the wardrobe, `try-on`
// deep-links the studio with the inserted Item's id (#265).
type CopyMode = 'add' | 'try-on';

// Self-contained catalog grid: lists the bundled placeholder store, and lets a
// StoreItem be copied into a real user Item via "add to wardrobe" / "try on".
// M7-2b embeds this beneath the own-clothes section in the Wardrobe tab, so it
// renders as a plain wrap grid — no FlatList / screen wrapper — to compose
// inside the wardrobe's single scroll without nesting virtualized lists.
export default function CatalogSection() {
  const { t } = useI18n();
  const [items, setItems] = useState<StoreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  // Catalog ids already copied this mount. The Added feedback is keyed by the
  // source catalog id — the inserted wardrobe Item gets an unrelated id from
  // another table, so the returned id must never drive this state (#265).
  const [addedIds, setAddedIds] = useState<Set<number>>(() => new Set());
  // A catalog action copies a StoreItem into a real Item before navigating; this
  // in-flight latch drops a double-tap so we never insert twice / stack two screens
  // (the guarded-push target is a fresh id each time, so a time latch is what fits
  // an async copy-then-navigate — #47 double-push).
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    // #115: listStoreItems returns a Result — surface a typed failure (and log it)
    // instead of letting a store error crash the section.
    const res = await r.listStoreItems();
    if (res.ok) {
      setItems(res.value);
      setError(null);
    } else {
      setError(res.error);
      log.error('catalog', 'load failed', res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Both CTAs delegate to this one copy procedure: map the catalog entry onto
  // the same NewItem fields, insert it behind the in-flight latch, then diverge
  // only on success — `add` records the source catalog id for the Added feedback
  // and replaces to the wardrobe; `try-on` deep-links the studio with the
  // inserted Item's id, preselecting it exactly like a wardrobe item. A failed
  // copy surfaces the typed error (not a crash) and does not navigate; the latch
  // always releases in the finally so the user can retry.
  const copyToWardrobe = useCallback(
    async (entry: StoreItem, mode: CopyMode) => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const inserted = await r.insertItem({
          type: entry.category,
          name: entry.name,
          color: entry.color,
          tags: ['catalog'],
          imagePath: entry.imagePaths[0] ?? '',
        });
        if (!inserted.ok) {
          setError(inserted.error);
          log.error('catalog', `${mode} failed`, inserted.error);
          return;
        }
        setError(null);
        if (mode === 'add') {
          setAddedIds((prev) => new Set(prev).add(entry.id));
          router.replace(WARDROBE_HREF);
        } else {
          router.push(studioHref(inserted.value.id));
        }
      } finally {
        inFlight.current = false;
      }
    },
    [],
  );

  const renderCard = useCallback(
    (item: StoreItem) => {
      const isAdded = addedIds.has(item.id);
      return (
        <View style={styles.thumb}>
          <Image
            source={resolveSource(item)}
            style={styles.thumbImg}
            resizeMode="cover"
            fadeDuration={0}
          />
          <Text numberOfLines={1} style={styles.itemName}>
            {item.name}
          </Text>
          <Text style={styles.itemColor}>
            {t(`color.${item.color}`)} · {t(`category.${item.category}`)}
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary]}
              activeOpacity={0.8}
              onPress={() => copyToWardrobe(item, 'try-on')}
            >
              <Text style={styles.btnPrimaryText}>{t('common.tryOn')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.btn,
                styles.btnSecondary,
                isAdded && styles.btnDone,
              ]}
              activeOpacity={0.8}
              disabled={isAdded}
              onPress={() => copyToWardrobe(item, 'add')}
            >
              <Text style={styles.btnSecondaryText}>
                {isAdded ? t('catalog.added') : t('catalog.add')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    },
    [copyToWardrobe, addedIds, t],
  );

  return (
    <View style={styles.section}>
      <Text style={styles.header}>{t('catalog.header')}</Text>
      {error ? (
        <Text style={styles.errorText}>{error.message}</Text>
      ) : items.length === 0 ? (
        <Text style={styles.emptyText}>
          {loading ? t('common.loading') : t('catalog.empty')}
        </Text>
      ) : (
        <View style={styles.grid}>
          {items.map((item) => (
            <View key={String(item.id)} style={styles.cell}>
              {renderCard(item)}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 16 },
  header: { fontSize: 24, fontWeight: '800', marginTop: 8, marginBottom: 10 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 12,
    rowGap: 12,
    paddingBottom: 8,
  },
  cell: { flexBasis: '47%', flexGrow: 1 },
  thumb: {
    height: 210,
    borderRadius: 14,
    backgroundColor: '#eee',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    padding: 10,
  },
  thumbImg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 120,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    backgroundColor: '#f5f5f5',
  },
  itemName: { fontSize: 13, fontWeight: '600', color: '#333' },
  itemColor: { fontSize: 11, color: '#888', textTransform: 'capitalize' },
  actions: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
  },
  btn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnPrimary: { backgroundColor: '#111' },
  btnPrimaryText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  btnSecondary: { backgroundColor: '#f2f2f2' },
  btnSecondaryText: { color: '#333', fontSize: 12, fontWeight: '700' },
  btnDone: { backgroundColor: '#e6f4ea' },
  emptyText: {
    color: '#888',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 40,
  },
  errorText: {
    color: '#cf222e',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 20,
  },
});
