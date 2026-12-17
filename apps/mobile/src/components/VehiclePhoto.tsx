import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View, type ImageStyle } from 'react-native';
import type { Bike } from '@fastgo/shared';

interface VehiclePhotoProps {
  bike: Bike;
  style: ImageStyle;
}

export function VehiclePhoto({ bike, style }: VehiclePhotoProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [bike.imageUrl]);
  const sourceUrl = bike.imageSourceUrl;
  return (
    <View>
      <Image
        style={style}
        source={failed || !bike.imageUrl || bike.imageUrl.startsWith('/')
          ? require('../../assets/fastgo-logo.jpeg')
          : { uri: bike.imageUrl }}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setFailed(true);
          setLoaded(false);
        }}
        accessibilityLabel={bike.name}
      />
      {loaded && !failed && bike.imageAttribution && sourceUrl && (
        <Pressable
          accessibilityRole="link"
          onPress={() => {
            void Linking.openURL(sourceUrl).catch((error: unknown) => {
              console.error('Could not open vehicle image attribution:', error);
            });
          }}
        >
          <Text style={styles.attribution}>
            Photo: {bike.imageAttribution} · {bike.imageLicense}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  attribution: {
    color: '#64748B',
    fontSize: 10,
    marginTop: 4,
  },
});
