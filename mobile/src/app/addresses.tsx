import { router } from 'expo-router';

import { AddressRow } from '@/components/address-picker';
import { Button, Card, EmptyState, Screen } from '@/components/ui';
import { useAddresses } from '@/lib/addresses';
import { useT } from '@/lib/i18n';

/** Address book: tap one to edit it, or add a new one on the map. */
export default function AddressesScreen() {
  const t = useT();
  const { addresses, loading, reload } = useAddresses();
  return (
    <Screen tabs={false} onRefresh={reload} refreshing={false}>
      {!loading && addresses.length === 0 ? (
        <EmptyState icon="map" title={t('addr.none')} />
      ) : (
        <Card>
          {addresses.map((a) => (
            <AddressRow
              key={a.id}
              a={a}
              trailing="edit"
              onPress={() => router.push({ pathname: '/address/edit', params: { id: a.id } })}
            />
          ))}
        </Card>
      )}
      <Button title={t('addr.addNew')} icon="add-circle-outline" onPress={() => router.push('/address/edit')} />
    </Screen>
  );
}
