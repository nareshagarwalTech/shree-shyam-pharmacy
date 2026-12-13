import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Icon, IconButton } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { sendChatMessage, useChat } from '@/lib/chat';
import { currentLocale, useT } from '@/lib/i18n';
import type { PickedImage } from '@/lib/prescriptions';
import { useAppSettings } from '@/lib/settings';
import type { ChatMessage } from '@/lib/supabase';
import { openWhatsApp } from '@/lib/whatsapp';

const MAX_PHOTOS = 4;

function sameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

export default function ChatScreen() {
  const t = useT();
  const theme = useTheme();
  const settings = useAppSettings();
  const { session } = useAuth();
  const { order: orderId, orderNo } = useLocalSearchParams<{ order?: string; orderNo?: string }>();
  const { messages, setMessages, photoUrls, loading } = useChat(!!session);
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aboutOrder, setAboutOrder] = useState<string | null>(orderId ?? null);
  const list = useRef<FlatList<ChatMessage>>(null);
  const phone = settings?.store_phone ?? BRAND.pharmacyPhone;

  useEffect(() => {
    if (messages.length > 0) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50);
  }, [messages.length]);

  async function addPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError(t('rec.errPerm'));
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.6,
      allowsMultipleSelection: true,
      selectionLimit: MAX_PHOTOS - photos.length,
    });
    if (res.canceled) return;
    setPhotos((p) => [...p, ...res.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType }))].slice(0, MAX_PHOTOS));
  }

  async function send() {
    const body = text.trim();
    if (!session || (!body && photos.length === 0)) return;
    setSending(true);
    setError(null);
    try {
      const msg = await sendChatMessage(session.user.id, body, photos, aboutOrder);
      setMessages((m) => [...m, msg]);
      setText('');
      setPhotos([]);
      setAboutOrder(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('chat.errSend'));
    } finally {
      setSending(false);
    }
  }

  const time = (iso: string) => new Date(iso).toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit' });
  const day = (iso: string) => new Date(iso).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' });

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: theme.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        {/* Other ways to reach the pharmacy */}
        <View style={[styles.contactBar, { borderColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => Linking.openURL(`tel:+${phone}`)}
            style={[styles.contactBtn, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <Icon name="call" size={16} color={theme.primary} />
            <ThemedText type="smallBold">{t('chat.call')}</ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => openWhatsApp(phone, t('account.waText'))}
            style={[styles.contactBtn, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <Icon name="logo-whatsapp" size={16} color={theme.primary} />
            <ThemedText type="smallBold">{t('chat.whatsapp')}</ThemedText>
          </Pressable>
        </View>

        {loading ? (
          <ActivityIndicator style={{ marginTop: Spacing.four }} />
        ) : (
          <FlatList
            ref={list}
            data={messages}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: Spacing.three, gap: Spacing.two, flexGrow: 1 }}
            ListEmptyComponent={
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                  <Icon name="chatbubbles" size={28} color={theme.primary} />
                </View>
                <ThemedText type="subtitle" style={{ textAlign: 'center' }}>{t('chat.emptyTitle')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
                  {t('chat.emptyBody')}
                </ThemedText>
              </View>
            }
            renderItem={({ item: m, index }) => {
              const mine = m.sender === 'customer';
              const showDay = index === 0 || !sameDay(m.created_at, messages[index - 1].created_at);
              return (
                <View>
                  {showDay ? (
                    <ThemedText type="small" themeColor="textSecondary" style={styles.day}>{day(m.created_at)}</ThemedText>
                  ) : null}
                  <View style={[styles.row, { justifyContent: mine ? 'flex-end' : 'flex-start' }]}>
                    <View
                      style={[
                        styles.bubble,
                        mine
                          ? { backgroundColor: theme.primary, borderBottomRightRadius: 6 }
                          : { backgroundColor: theme.backgroundElement, borderColor: theme.border, borderWidth: 1, borderBottomLeftRadius: 6 },
                      ]}>
                      {!mine ? (
                        <ThemedText type="small" style={{ color: theme.primary, fontFamily: Type.bodyBold }}>
                          {BRAND.pharmacyName}
                        </ThemedText>
                      ) : null}
                      {m.photo_paths.map((p) =>
                        photoUrls[p] ? (
                          <Pressable key={p} onPress={() => Linking.openURL(photoUrls[p])}>
                            <Image source={{ uri: photoUrls[p] }} style={styles.photo} contentFit="cover" />
                          </Pressable>
                        ) : (
                          <View key={p} style={[styles.photo, { backgroundColor: theme.backgroundSelected }]} />
                        ),
                      )}
                      {m.body ? (
                        <ThemedText style={mine ? { color: theme.onPrimary } : undefined}>{m.body}</ThemedText>
                      ) : null}
                      <ThemedText type="small" style={[styles.time, { color: mine ? theme.onPrimary : theme.textSecondary }]}>
                        {time(m.created_at)}
                      </ThemedText>
                    </View>
                  </View>
                </View>
              );
            }}
          />
        )}

        {/* Composer */}
        <View style={[styles.composer, { borderColor: theme.border, backgroundColor: theme.background }]}>
          {aboutOrder ? (
            <View style={[styles.chipRow]}>
              <View style={[styles.aboutChip, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
                <Icon name="receipt-outline" size={14} color={theme.primary} />
                <ThemedText type="small">{t('chat.about', { no: orderNo ?? '' })}</ThemedText>
                <Pressable accessibilityLabel={t('chat.removeAbout')} onPress={() => setAboutOrder(null)}>
                  <Icon name="close" size={14} />
                </Pressable>
              </View>
            </View>
          ) : null}
          {photos.length > 0 ? (
            <View style={styles.chipRow}>
              {photos.map((p, i) => (
                <View key={p.uri}>
                  <Image source={{ uri: p.uri }} style={styles.thumb} />
                  <Pressable
                    accessibilityLabel={t('chat.removePhoto')}
                    onPress={() => setPhotos((ps) => ps.filter((_, j) => j !== i))}
                    style={[styles.thumbX, { backgroundColor: theme.background }]}>
                    <Icon name="close" size={12} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          {error ? <ThemedText type="small" style={{ color: theme.danger }}>{error}</ThemedText> : null}
          <View style={styles.inputRow}>
            <IconButton icon="image-outline" label={t('chat.addPhoto')} onPress={addPhoto} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('chat.placeholder')}
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={2000}
              style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('chat.send')}
              disabled={sending || (!text.trim() && photos.length === 0)}
              onPress={send}
              style={[styles.send, { backgroundColor: theme.primary, opacity: sending || (!text.trim() && photos.length === 0) ? 0.4 : 1 }]}>
              {sending ? <ActivityIndicator color={theme.onPrimary} /> : <Icon name="arrow-up" size={20} color={theme.onPrimary} />}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  contactBar: { flexDirection: 'row', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderBottomWidth: 1 },
  contactBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: Radius.pill, borderWidth: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.two, paddingHorizontal: Spacing.four },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  day: { textAlign: 'center', marginVertical: Spacing.two },
  row: { flexDirection: 'row' },
  bubble: { maxWidth: '80%', borderRadius: Radius.lg, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  photo: { width: 200, height: 200, borderRadius: Radius.sm },
  time: { alignSelf: 'flex-end', fontSize: 11, opacity: 0.8 },
  composer: { borderTopWidth: 1, padding: Spacing.two, gap: Spacing.two },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  aboutChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill, borderWidth: 1 },
  thumb: { width: 56, height: 56, borderRadius: Radius.sm },
  thumbX: { position: 'absolute', top: -6, right: -6, borderRadius: 10, padding: 2 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderRadius: Radius.lg, borderWidth: 1, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, fontFamily: Type.body, fontSize: 15 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
