import { Router } from 'express';
import { haversineDistanceKm, type NavigationRoute, type NavigationStep } from '@fastgo/shared';

export function createNavigationRouter(): Router {
  const router = Router();

  router.get('/route', async (req, res) => {
    const fromLat = Number(req.query.fromLat);
    const fromLng = Number(req.query.fromLng);
    const toLat = Number(req.query.toLat);
    const toLng = Number(req.query.toLng);
    const profile = req.query.profile === 'driving' ? 'driving' : 'cycling';

    if (
      !Number.isFinite(fromLat) ||
      !Number.isFinite(fromLng) ||
      !Number.isFinite(toLat) ||
      !Number.isFinite(toLng)
    ) {
      res.status(400).json({ error: 'Valid fromLat, fromLng, toLat, toLng are required' });
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const url = `https://router.project-osrm.org/route/v1/${profile}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&steps=true`;
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (resp.ok) {
        const data = (await resp.json()) as {
          code?: string;
          routes?: Array<{
            distance: number;
            duration: number;
            geometry: { coordinates: [number, number][] };
            legs: Array<{
              steps: Array<{
                distance: number;
                duration: number;
                name: string;
                maneuver: {
                  type: string;
                  modifier?: string;
                  location: [number, number];
                };
              }>;
            }>;
          }>;
        };

        const route = data.routes?.[0];
        if (data.code === 'Ok' && route) {
          const coordinates: [number, number][] = route.geometry.coordinates.map(
            ([lng, lat]) => [lat, lng],
          );
          const steps: NavigationStep[] = (route.legs?.[0]?.steps ?? []).map((s) => {
            const mod = s.maneuver.modifier ? ` ${s.maneuver.modifier}` : '';
            const road = s.name ? ` onto ${s.name}` : '';
            const instruction =
              s.maneuver.type === 'depart'
                ? `Start${road}`
                : s.maneuver.type === 'arrive'
                  ? 'Arrive at destination'
                  : `${capitalize(s.maneuver.type)}${mod}${road}`;
            return {
              instruction,
              distanceMeters: Math.round(s.distance),
              durationSeconds: Math.round(s.duration),
              maneuverType: s.maneuver.type,
              lat: s.maneuver.location[1],
              lng: s.maneuver.location[0],
            };
          });

          const result: NavigationRoute = {
            distanceMeters: Math.round(route.distance),
            durationSeconds: Math.round(route.duration),
            coordinates,
            steps,
            source: 'osrm',
          };
          res.json(result);
          return;
        }
      }
    } catch {
      // Fall through to deterministic local fallback route
    }

    const fallback = buildFallbackRoute(fromLat, fromLng, toLat, toLng, profile);
    res.json(fallback);
  });

  return router;
}

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1).replaceAll('_', ' ');
}

function buildFallbackRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  profile: 'cycling' | 'driving',
): NavigationRoute {
  const straightKm = haversineDistanceKm(fromLat, fromLng, toLat, toLng);
  const distanceMeters = Math.max(100, Math.round(straightKm * 1250));
  const speedMetersPerSec = profile === 'driving' ? 8.5 : 4.5;
  const durationSeconds = Math.max(30, Math.round(distanceMeters / speedMetersPerSec));

  const midLat = (fromLat + toLat) / 2 + (toLng - fromLng) * 0.08;
  const midLng = (fromLng + toLng) / 2 - (toLat - fromLat) * 0.08;

  return {
    distanceMeters,
    durationSeconds,
    coordinates: [
      [fromLat, fromLng],
      [midLat, midLng],
      [toLat, toLng],
    ],
    steps: [
      {
        instruction: 'Depart toward main corridor',
        distanceMeters: Math.round(distanceMeters * 0.45),
        durationSeconds: Math.round(durationSeconds * 0.45),
        maneuverType: 'depart',
        lat: fromLat,
        lng: fromLng,
      },
      {
        instruction: 'Continue along recommended bikeway',
        distanceMeters: Math.round(distanceMeters * 0.55),
        durationSeconds: Math.round(durationSeconds * 0.55),
        maneuverType: 'turn',
        lat: midLat,
        lng: midLng,
      },
      {
        instruction: 'Arrive at destination hub',
        distanceMeters: 0,
        durationSeconds: 0,
        maneuverType: 'arrive',
        lat: toLat,
        lng: toLng,
      },
    ],
    source: 'fallback',
  };
}
