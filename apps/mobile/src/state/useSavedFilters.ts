import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSavedFilters, type LocationFilters } from '@open-stall/domain';
import { useEffect, useState } from 'react';
import { getDiscoverySession, saveDiscoverySession } from './discoverySession';

const KEY = 'open-stall:device-filters:v1';
let pending = Promise.resolve();
let rememberChoice = false;
let initialized = false;

/** Serialize writes so a delayed save can never undo a later opt-out. */
export function useSavedFilters() {
  const [ready, setReady] = useState(initialized);
  const [remember, setRemember] = useState(rememberChoice);
  const [filters, update] = useState(() => getDiscoverySession().filters);
  const [storageError, setError] = useState(false);
  useEffect(() => {
    if (initialized) return;
    let active = true;
    AsyncStorage.getItem(KEY).then(raw => {
      if (!active) return;
      const saved = parseSavedFilters(raw);
      if (saved) {
        saveDiscoverySession({ filters: saved });
        update(saved);
        setRemember(true);
        rememberChoice = true;
      }
    }).catch(() => { if (active) setError(true); }).finally(() => {
      if (active) { initialized = true; setReady(true); }
    });
    return () => { active = false; };
  }, []);
  function setFilters(next: LocationFilters, persist = remember) {
    update(next);
    saveDiscoverySession({ filters: next });
    setRemember(persist);
    rememberChoice = persist;
    pending = pending.then(() => persist ? AsyncStorage.setItem(KEY, JSON.stringify(next)) : AsyncStorage.removeItem(KEY))
      .then(() => setError(false), () => setError(true));
  }
  return { filters, setFilters, remember, ready, storageError };
}
