import axios from 'axios';
import posthog from 'posthog-js';

const API_BASE_URL = import.meta.env.VITE_API_URL || '';
const POSTHOG_KEY = (import.meta.env.VITE_POSTHOG_KEY || '').trim();
const POSTHOG_HOST = (import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com').trim();
const GA_ID = (import.meta.env.VITE_GA_MEASUREMENT_ID || '').trim();
const CLARITY_ID = (import.meta.env.VITE_CLARITY_ID || '').trim();

const VISITOR_KEY = 'eletivasufop_visitor_id_v1';
const SESSION_KEY = 'eletivasufop_session_id_v1';

let initialized = false;
let posthogReady = false;

function getOrCreateId(storage: Storage, key: string): string {
  try {
    const existing = storage.getItem(key);
    if (existing) return existing;
    const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    storage.setItem(key, id);
    return id;
  } catch {
    return `anon_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getDeviceType(): 'mobile' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  return window.innerWidth <= 768 ? 'mobile' : 'desktop';
}

export function initAnalytics(): void {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  // 1) PostHog Free Tier (1M eventos/mês, autocapture de cliques, heatmaps e replays anônimos)
  if (POSTHOG_KEY) {
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      person_profiles: 'identified_only',
      capture_pageview: true,
      capture_pageleave: true,
      autocapture: true,
      enable_heatmaps: true,
      session_recording: {
        maskAllInputs: true,
      },
    });
    posthogReady = true;
  }

  // 2) Google Analytics 4 (opcional)
  if (GA_ID) {
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
    document.head.appendChild(s);

    const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
    w.dataLayer = w.dataLayer || [];
    w.gtag = function gtag(...args: unknown[]) {
      w.dataLayer?.push(args);
    };
    w.gtag('js', new Date());
    w.gtag('config', GA_ID, { anonymize_ip: true });
  }

  // 3) Microsoft Clarity (opcional)
  if (CLARITY_ID) {
    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${CLARITY_ID}");`;
    document.head.appendChild(script);
  }
}

export function trackEvent(
  tipo: string,
  detalhes?: { curso?: string; alvo?: string; formato?: string }
): void {
  if (typeof window === 'undefined') return;

  const visitorId = getOrCreateId(localStorage, VISITOR_KEY);
  const sessionId = getOrCreateId(sessionStorage, SESSION_KEY);
  const dispositivo = getDeviceType();

  // Envia para o PostHog (Free Tier)
  if (posthogReady) {
    posthog.capture(tipo, {
      curso: detalhes?.curso || '',
      alvo: detalhes?.alvo || '',
      formato: detalhes?.formato || '',
      dispositivo,
    });
  }

  // Envia para GA4 se configurado
  const w = window as unknown as { gtag?: (...args: unknown[]) => void };
  if (typeof w.gtag === 'function') {
    w.gtag('event', tipo, {
      curso: detalhes?.curso || '',
      alvo: detalhes?.alvo || '',
      formato: detalhes?.formato || '',
      dispositivo,
    });
  }

  // Envia para telemetria própria do backend (alimenta o painel /admin-avaliacoes)
  axios
    .post(`${API_BASE_URL}/api/metricas/evento`, {
      tipo,
      visitor_id: visitorId,
      session_id: sessionId,
      dispositivo,
      curso: detalhes?.curso || '',
      alvo: detalhes?.alvo || '',
      formato: detalhes?.formato || '',
    })
    .catch(() => {
      // Telemetria nunca pode travar a experiência do aluno
    });
}
