import { format, minuteLabel } from './data.js';
import { windowLabel } from './guide.js';

export const DEFAULT_ALERT_SETTINGS = {
  notifyEnabled: false,
  notifyLeadMin: 60,
  notifyMinScore: 60,
};

function parseLocalStampToUtcMs(stamp, offsetMinutes = 0) {
  if (typeof stamp !== 'string' || stamp.length < 16) return NaN;
  const iso = `${stamp.slice(0, 16)}:00Z`;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return NaN;
  return parsed - offsetMinutes * 60000;
}

export function buildAlertsSummary(forecast, options = {}) {
  const {
    place = null,
    profile = null,
    liveFailure = {},
    autoProfile = null,
    settings = DEFAULT_ALERT_SETTINGS,
    now = Date.now(),
    zoneOffsetMinutes = 0,
  } = options;

  const minScore = Number.isFinite(settings?.notifyMinScore) ? settings.notifyMinScore : DEFAULT_ALERT_SETTINGS.notifyMinScore;
  const leadMin = Number.isFinite(settings?.notifyLeadMin) ? settings.notifyLeadMin : DEFAULT_ALERT_SETTINGS.notifyLeadMin;

  const hazardsMap = new Map();
  const plan = forecast?.selectedPlan;
  const hazardRows = plan?.hazardTimes || [];
  for (const row of hazardRows) {
    for (const alert of row.hazards || []) {
      const hourLabel = row.time ? row.time.slice(11, 16) : '';
      if (!hazardsMap.has(alert.code)) {
        hazardsMap.set(alert.code, {
          code: alert.code,
          label: alert.label,
          text: alert.text,
          first: hourLabel,
          last: hourLabel,
          count: 1,
        });
      } else {
        const existing = hazardsMap.get(alert.code);
        existing.last = hourLabel;
        existing.count += 1;
      }
    }
  }
  const hazards = [...hazardsMap.values()];

  const windows = [];
  if (plan?.best) windows.push({ ...plan.best, kind: 'best', label: windowLabel(plan.best) });
  if (plan?.alternative) windows.push({ ...plan.alternative, kind: 'alt', label: windowLabel(plan.alternative) });

  const notices = [];
  if (autoProfile === 'river') {
    notices.push({
      id: 'auto-river',
      icon: 'waves',
      title: 'Modo Rio ativado automaticamente',
      text: 'Este ponto fica longe do mar. Exibindo tempo na margem e vazão regional.',
    });
  }
  if (liveFailure?.weather || liveFailure?.marine) {
    notices.push({
      id: 'partial-offline',
      icon: 'circle-alert',
      title: 'Previsão parcial ou salva',
      text: 'Alguns dados online não responderam. Exibindo o cache mais recente disponível.',
    });
  }
  const tideItems = forecast?.tide?.items || [];
  if (tideItems.length && profile?.wave) {
    const tideText = tideItems.slice(0, 4).map((i) => `${minuteLabel(i.minute)} (${i.type === 'high' ? 'alta' : i.type === 'low' ? 'baixa' : 'extremo'} · ${format(i.value, 2)} m)`).join(' · ');
    notices.push({
      id: 'tides-today',
      icon: 'waves',
      title: forecast.tide.official ? 'Marés oficiais do dia' : 'Extremos de maré estimados',
      text: tideText,
    });
  }

  let nextAlarm = null;
  if (place && forecast?.plan) {
    for (const dayPlan of forecast.plan) {
      const candidate = dayPlan?.best;
      if (!candidate || !Number.isFinite(candidate.score) || candidate.score < minScore) continue;
      const startMs = parseLocalStampToUtcMs(candidate.from, zoneOffsetMinutes);
      if (!Number.isFinite(startMs)) continue;
      const triggerAtMillis = startMs - leadMin * 60000;
      if (triggerAtMillis <= now + 30000) continue;
      const fireDate = new Date(triggerAtMillis);
      const fireLabel = `${String(fireDate.getUTCHours()).padStart(2, '0')}:${String(fireDate.getUTCMinutes()).padStart(2, '0')}`;
      const label = windowLabel(candidate);
      nextAlarm = {
        id: 1,
        triggerAtMillis,
        windowLabel: label,
        fireLabel: `${dayPlan.date.slice(8, 10)}/${dayPlan.date.slice(5, 7)} · ${leadMin} min antes`,
        title: `Maré de Linha · ${label} (${candidate.score}%)`,
        body: `Boa janela de pesca prevista em ${place.name}${profile?.label ? ` (${profile.label})` : ''} começando às ${candidate.from.slice(11)}.`,
      };
      break;
    }
  }

  const badgeCount = hazards.length + (hazards.length === 0 && plan?.best ? 1 : 0);
  const badgeTone = hazards.length > 0 ? 'risk' : plan?.best ? 'good' : 'none';
  return {
    hazards,
    windows,
    notices,
    badgeCount,
    badgeTone,
    showDot: badgeCount > 0,
    nextAlarm,
  };
}

export function getNativeBridgeStatus(bridge = globalThis.MareAndroid) {
  if (!bridge || typeof bridge.isSupported !== 'function') {
    return { supported: false, sdk: 0, permission: 'unsupported' };
  }
  try {
    const supported = Boolean(bridge.isSupported());
    if (!supported) return { supported: false, sdk: 0, permission: 'unsupported' };
    const sdk = typeof bridge.getSdkVersion === 'function' ? Number(bridge.getSdkVersion()) || 0 : 0;
    const rawPerm = typeof bridge.getNotificationPermission === 'function' ? String(bridge.getNotificationPermission()) : 'disabled';
    const permission = ['granted', 'denied', 'disabled'].includes(rawPerm) ? rawPerm : 'disabled';
    return { supported: true, sdk, permission };
  } catch {
    return { supported: false, sdk: 0, permission: 'unsupported' };
  }
}

export function requestNativeNotificationPermission(bridge = globalThis.MareAndroid) {
  const status = getNativeBridgeStatus(bridge);
  if (!status.supported || typeof bridge.requestNotificationPermission !== 'function') return false;
  try {
    bridge.requestNotificationPermission();
    return true;
  } catch {
    return false;
  }
}

export function syncNativeNotifications(summary, settings = DEFAULT_ALERT_SETTINGS, bridge = globalThis.MareAndroid) {
  const status = getNativeBridgeStatus(bridge);
  if (!status.supported) return { scheduled: false, reason: 'unsupported' };

  if (!settings?.notifyEnabled) {
    try {
      if (typeof bridge.cancelAllWindowAlerts === 'function') bridge.cancelAllWindowAlerts();
    } catch { /* ignore */ }
    return { scheduled: false, reason: 'disabled' };
  }

  if (status.permission !== 'granted') {
    return { scheduled: false, reason: status.permission };
  }

  const alarm = summary?.nextAlarm;
  if (!alarm) {
    try {
      if (typeof bridge.cancelAllWindowAlerts === 'function') bridge.cancelAllWindowAlerts();
    } catch { /* ignore */ }
    return { scheduled: false, reason: 'no-upcoming-window' };
  }

  try {
    if (typeof bridge.scheduleWindowAlert === 'function') {
      const ok = Boolean(bridge.scheduleWindowAlert(alarm.id, alarm.triggerAtMillis, alarm.title, alarm.body));
      return ok
        ? { scheduled: true, reason: 'scheduled', fireLabel: alarm.fireLabel, windowLabel: alarm.windowLabel }
        : { scheduled: false, reason: 'schedule-failed' };
    }
  } catch {
    return { scheduled: false, reason: 'bridge-error' };
  }
  return { scheduled: false, reason: 'unsupported' };
}

export function sendTestNativeNotification(place, bridge = globalThis.MareAndroid) {
  const status = getNativeBridgeStatus(bridge);
  if (!status.supported || typeof bridge.testNotification !== 'function') return false;
  if (status.permission !== 'granted') return false;
  try {
    const label = place?.name || 'seu ponto';
    return Boolean(bridge.testNotification(
      'Maré de Linha · Teste de alerta',
      `Notificações ativas! Você será avisado antes das melhores janelas em ${label}.`,
    ));
  } catch {
    return false;
  }
}
