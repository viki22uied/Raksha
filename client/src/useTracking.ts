import { useEffect, useState } from 'react';
import { locationAPI } from './api';

const EVERY_MS = 60_000; // the anomaly model expects about one ping a minute

export type TrackingState = 'off' | 'on' | 'blocked';

/** Sends the tourist's location about once a minute while the app is open. */
export function useTracking(enabled: boolean): TrackingState {
  const [state, setState] = useState<TrackingState>('off');

  useEffect(() => {
    if (!enabled || !navigator.geolocation) return;
    const send = () =>
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          locationAPI
            .ping({
              lat: coords.latitude,
              lng: coords.longitude,
              accuracy: coords.accuracy,
              ...(coords.speed !== null && { speed: coords.speed * 3.6 }), // m/s to km/h
            })
            .then(() => setState('on'))
            .catch(() => setState('off'));
        },
        () => setState('blocked'),
        { enableHighAccuracy: true, timeout: 20_000 }
      );
    send();
    const timer = setInterval(send, EVERY_MS);
    return () => clearInterval(timer);
  }, [enabled]);

  return state;
}
