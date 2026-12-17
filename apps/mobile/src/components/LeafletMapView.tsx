import { useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { FASTGO_PICKUP_LOCATION, type Bike, type NavigationRoute, type Station } from '@fastgo/shared';

interface LeafletMapViewProps {
  bikes: Bike[];
  stations: Station[];
  route: NavigationRoute | null;
  selectedBikeId: string | null;
  onSelectBike: (bikeId: string) => void;
}

export function LeafletMapView({
  bikes,
  stations,
  route,
  selectedBikeId,
  onSelectBike,
}: LeafletMapViewProps) {
  const html = useMemo(() => {
    const payload = JSON.stringify({
      bikes: bikes.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        category: b.category,
        status: b.status,
        lat: b.lat,
        lng: b.lng,
      })),
      stations: stations.map((s) => ({
        id: s.id,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        radiusMeters: s.radiusMeters,
        availableCount: s.availableCount ?? 0,
      })),
      routeCoords: route?.coordinates ?? [],
      selectedBikeId,
      center: [FASTGO_PICKUP_LOCATION.lat, FASTGO_PICKUP_LOCATION.lng],
    });

    return `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #F3F6FA; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const data = ${payload};
    const map = L.map('map').setView(data.center, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);

    data.stations.forEach((s) => {
      L.circle([s.lat, s.lng], { radius: s.radiusMeters, color: '#FFC928', weight: 1, fillOpacity: 0.08 }).addTo(map);
      L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div style="padding:2px 7px;border-radius:99px;background:#101B33;color:#FFC928;border:1.5px solid #FFC928;font-size:11px;font-weight:700;">P ' + s.availableCount + '</div>',
          iconSize: [40, 22], iconAnchor: [20, 11]
        })
      }).bindPopup(s.name).addTo(map);
    });

    data.bikes.forEach((b) => {
      const color = b.status !== 'available' ? '#94a3b8' : '#FFC928';
      const letter = b.category === 'motorbike' ? 'M' : (b.category === 'ebike' ? 'E' : 'B');
      const ring = b.id === data.selectedBikeId ? '3px solid #FFC928' : '2px solid #101B33';
      const marker = L.marker([b.lat, b.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div style="width:26px;height:26px;border-radius:99px;background:' + color + ';color:#101B33;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;border:' + ring + ';">' + letter + '</div>',
          iconSize: [26, 26], iconAnchor: [13, 13]
        })
      }).addTo(map);
      marker.on('click', () => {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'selectBike', bikeId: b.id }));
        }
      });
    });

    if (data.routeCoords.length > 0) {
      const poly = L.polyline(data.routeCoords, { color: '#38bdf8', weight: 5 }).addTo(map);
      map.fitBounds(poly.getBounds(), { padding: [30, 30] });
    }
  </script>
</body>
</html>`;
  }, [bikes, stations, route, selectedBikeId]);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.container}>
        <iframe
          title="FastGo Mobile Map"
          srcDoc={html}
          style={{ width: '100%', height: '100%', border: 'none' }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <WebView
        originWhitelist={['*']}
        source={{ html }}
        onMessage={(event) => {
          try {
            const msg = JSON.parse(event.nativeEvent.data) as { type?: string; bikeId?: string };
            if (msg.type === 'selectBike' && msg.bikeId) {
              onSelectBike(msg.bikeId);
            }
          } catch {
            // ignore malformed messages
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 280,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#D8E0EB',
    backgroundColor: '#F3F6FA',
  },
});
