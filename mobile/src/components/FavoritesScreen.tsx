import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { StopRow } from './Transit';
import { useFavorites } from '@/lib/storage';
import { Radius, useTheme } from '@/lib/theme';

export function FavoritesScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const favorites = useFavorites();

  return (
    <View style={[styles.root, { backgroundColor: theme.bg, paddingTop: insets.top + 10 }]}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 96 }]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Text style={[styles.eyebrow, { color: theme.text2 }]}>TWOJE MIEJSCA</Text>
          <Text style={[styles.title, { color: theme.text }]}>Ulubione</Text>
          <Text style={[styles.sub, { color: theme.text2 }]}>
            Przystanki, do których wracasz najczęściej.
          </Text>
        </View>

        {favorites.length ? (
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            {favorites.map((stop, index) => (
              <StopRow
                key={stop.id}
                stop={stop}
                isLast={index === favorites.length - 1}
                onPress={() =>
                  router.navigate({
                    pathname: '/',
                    params: { stopId: stop.id },
                  })
                }
              />
            ))}
          </View>
        ) : (
          <View style={[styles.empty, { backgroundColor: theme.card }]}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.cardMuted }]}>
              <Icon name="star" size={24} color={theme.text} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>Jeszcze pusto</Text>
            <Text style={[styles.emptyText, { color: theme.text2 }]}>
              Otwórz przystanek na mapie i dotknij gwiazdki, żeby mieć go zawsze pod ręką.
            </Text>
            <Pressable
              onPress={() => router.navigate('/')}
              style={[styles.cta, { backgroundColor: theme.accent }]}>
              <Text style={[styles.ctaText, { color: theme.accentInk }]}>Wróć do mapy</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 18 },
  head: { paddingTop: 8, paddingBottom: 18 },
  eyebrow: { fontSize: 10.5, fontWeight: '600', letterSpacing: 0.9 },
  title: { fontSize: 34, fontWeight: '700', letterSpacing: -0.05, lineHeight: 39, marginTop: 3 },
  sub: { fontSize: 14, lineHeight: 20, marginTop: 6, maxWidth: 300 },
  card: { borderRadius: Radius.card, overflow: 'hidden' },
  empty: { borderRadius: Radius.card, paddingHorizontal: 22, paddingVertical: 34, alignItems: 'center' },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 17, fontWeight: '600', letterSpacing: -0.025 },
  emptyText: { fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 5, marginBottom: 18, maxWidth: 260 },
  cta: { height: 44, paddingHorizontal: 20, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 13.5, fontWeight: '700' },
});
