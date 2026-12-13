'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppOrderWithFiles } from '@/lib/supabase';

const SOUND_KEY = 'onlineOrders.sound';

/** A short two-note chime from the Web Audio API (no sound file to ship). */
export function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = now + i * 0.18;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    // Audio is a nice-to-have; the on-screen alert still shows.
  }
}

export type NotifyState = 'unsupported' | 'default' | 'granted' | 'denied';

/**
 * Watches the order list for orders that arrive while the page is open and
 * alerts staff: a chime (can be muted), a desktop notification when allowed,
 * and a count in the browser tab title. Orders already there on first load
 * don't alert.
 */
export function useNewOrderAlerts(orders: AppOrderWithFiles[], loaded: boolean, onOpen: (id: string) => void) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const [sound, setSoundState] = useState(true);
  const [notify, setNotify] = useState<NotifyState>('unsupported');

  useEffect(() => {
    // Read browser-only settings after mount (not during server render).
    /* eslint-disable react-hooks/set-state-in-effect */
    setSoundState(localStorage.getItem(SOUND_KEY) !== 'off');
    setNotify(typeof Notification === 'undefined' ? 'unsupported' : (Notification.permission as NotifyState));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const setSound = useCallback((on: boolean) => {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
    setSoundState(on);
    if (on) chime();
  }, []);

  const askNotify = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    setNotify((await Notification.requestPermission()) as NotifyState);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const ids = orders.map((o) => o.id);
    if (seen.current == null) {
      seen.current = new Set(ids);
      return;
    }
    const arrived = orders.filter((o) => !seen.current!.has(o.id) && o.status === 'placed');
    ids.forEach((id) => seen.current!.add(id));
    if (arrived.length === 0) return;

     
    setFresh((prev) => [...arrived.map((o) => o.id), ...prev]);
    if (sound) chime();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const o of arrived.slice(0, 3)) {
        const n = new Notification(`New app order #${o.order_no}`, {
          body: `${o.contact_name ?? 'Customer'} · ${o.fulfilment === 'delivery' ? 'Home delivery' : 'Store pickup'}`,
          tag: `order-${o.id}`,
        });
        n.onclick = () => {
          window.focus();
          onOpen(o.id);
          n.close();
        };
      }
    }
  }, [orders, loaded, sound, onOpen]);

  // "(2) New orders" in the tab title until they are looked at.
  useEffect(() => {
    const base = 'Online Orders';
    document.title = fresh.length > 0 ? `(${fresh.length}) New order${fresh.length === 1 ? '' : 's'} · ${base}` : base;
  }, [fresh]);

  const markSeen = useCallback((id: string) => setFresh((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev)), []);

  return { fresh, markSeen, sound, setSound, notify, askNotify };
}
