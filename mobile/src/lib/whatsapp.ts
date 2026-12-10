import * as Linking from 'expo-linking';

export function openWhatsApp(phone: string, text: string) {
  return Linking.openURL(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`);
}
