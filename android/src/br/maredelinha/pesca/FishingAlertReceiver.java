package br.maredelinha.pesca;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import java.util.HashSet;
import java.util.Set;

public final class FishingAlertReceiver extends BroadcastReceiver {
    public static final String CHANNEL_ID = "fishing_windows";
    public static final String EXTRA_OPEN_TAB = "open_tab";
    public static final String TAB_ALERTS = "alerts";
    public static final int MIN_ALERT_ID = 1;
    public static final int MAX_ALERT_ID = 999;
    public static final int TEST_NOTIFICATION_ID = 1000;

    private static final String CHANNEL_NAME = "Janelas de pesca";
    private static final String CHANNEL_DESC = "Avisos antes dos melhores horários de pesca e alertas de condições.";
    private static final String PREFS_NAME = "mare_alerts";
    private static final String KEY_IDS = "scheduled_ids";
    private static final String ACTION_PREFIX = "br.maredelinha.pesca.FISHING_ALERT_";
    private static final String EXTRA_ID = "alert_id";
    private static final String EXTRA_TITLE = "alert_title";
    private static final String EXTRA_BODY = "alert_body";
    private static final int ACCENT_COLOR = 0xFF06B6D4;
    private static final int MAX_TITLE_LENGTH = 120;
    private static final int MAX_BODY_LENGTH = 400;
    private static final long MAX_HORIZON_MS = 14L * 24L * 60L * 60L * 1000L;
    private static final String DEFAULT_TITLE = "Maré de Linha — Janela de pesca";
    private static final String DEFAULT_BODY = "Boa janela de pesca se aproximando. Abra o app para ver maré, vento e estratégia.";
    private static final Object LOCK = new Object();

    @Override
    public void onReceive(Context context, Intent intent) {
        Context app = appContext(context);
        if (app == null || intent == null) return;
        String action = intent.getAction();
        if (action == null || !action.startsWith(ACTION_PREFIX)) return;
        int id = intent.getIntExtra(EXTRA_ID, -1);
        if (!isValidAlertId(id) || !(ACTION_PREFIX + id).equals(action)) return;
        synchronized (LOCK) {
            removeTrackedIdLocked(app, id);
        }
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        postNotification(app, id, title, body);
    }

    public static void ensureChannel(Context ctx) {
        Context app = appContext(ctx);
        if (app == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription(CHANNEL_DESC);
        channel.enableVibration(true);
        channel.enableLights(true);
        channel.setLightColor(ACCENT_COLOR);
        nm.createNotificationChannel(channel);
    }

    public static String getPermissionStatus(Context ctx) {
        Context app = appContext(ctx);
        if (app == null) return "disabled";
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return "disabled";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return "denied";
        }
        if (!nm.areNotificationsEnabled()) {
            return "disabled";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = nm.getNotificationChannel(CHANNEL_ID);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                return "disabled";
            }
        }
        return "granted";
    }

    public static boolean canPostNotifications(Context ctx) {
        return "granted".equals(getPermissionStatus(ctx));
    }

    public static boolean postTestNotification(Context ctx, String title, String body) {
        return postNotification(ctx, TEST_NOTIFICATION_ID, title, body);
    }

    public static boolean postNotification(Context ctx, int id, String title, String body) {
        Context app = appContext(ctx);
        if (app == null || !isValidNotificationId(id)) return false;
        if (!canPostNotifications(app)) return false;
        ensureChannel(app);
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;

        String safeTitle = sanitizeTitle(title);
        String safeBody = sanitizeBody(body);

        Intent tapIntent = new Intent(app, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        tapIntent.putExtra(EXTRA_OPEN_TAB, TAB_ALERTS);
        PendingIntent contentIntent = PendingIntent.getActivity(
            app, id, tapIntent, PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag()
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(app, CHANNEL_ID)
            : createLegacyBuilder(app);

        Notification notification = builder
            .setSmallIcon(R.drawable.ic_stat_fish)
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setStyle(new Notification.BigTextStyle().bigText(safeBody))
            .setColor(ACCENT_COLOR)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setWhen(System.currentTimeMillis())
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build();

        try {
            nm.notify(id, notification);
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }

    public static boolean schedule(Context ctx, int id, long triggerAtMillis, String title, String body) {
        Context app = appContext(ctx);
        if (app == null || !isValidAlertId(id)) return false;
        if (!isValidTriggerTime(triggerAtMillis, System.currentTimeMillis())) return false;
        if (!canPostNotifications(app)) return false;
        ensureChannel(app);
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;

        String safeTitle = sanitizeTitle(title);
        String safeBody = sanitizeBody(body);

        synchronized (LOCK) {
            Intent intent = buildAlarmIntent(app, id);
            intent.putExtra(EXTRA_ID, id);
            intent.putExtra(EXTRA_TITLE, safeTitle);
            intent.putExtra(EXTRA_BODY, safeBody);
            PendingIntent pi = PendingIntent.getBroadcast(
                app, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag()
            );
            if (pi == null) return false;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
                }
            } catch (SecurityException firstError) {
                try {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
                } catch (SecurityException fallbackError) {
                    pi.cancel();
                    return false;
                }
            }
            addTrackedIdLocked(app, id);
            return true;
        }
    }

    public static boolean cancel(Context ctx, int id) {
        Context app = appContext(ctx);
        if (app == null || !isValidAlertId(id)) return false;
        synchronized (LOCK) {
            cancelAlarmAndNotificationLocked(app, id);
            removeTrackedIdLocked(app, id);
            return true;
        }
    }

    public static void cancelAll(Context ctx) {
        Context app = appContext(ctx);
        if (app == null) return;
        synchronized (LOCK) {
            SharedPreferences prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            Set<String> existing = prefs.getStringSet(KEY_IDS, null);
            if (existing != null) {
                Set<String> copy = new HashSet<String>(existing);
                for (String raw : copy) {
                    if (raw == null) continue;
                    try {
                        int id = Integer.parseInt(raw);
                        if (isValidAlertId(id)) {
                            cancelAlarmAndNotificationLocked(app, id);
                        }
                    } catch (NumberFormatException ignored) {
                        // Ignore corrupted preference entry.
                    }
                }
            }
            NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(TEST_NOTIFICATION_ID);
            }
            prefs.edit().remove(KEY_IDS).apply();
        }
    }

    static boolean isValidAlertId(int id) {
        return id >= MIN_ALERT_ID && id <= MAX_ALERT_ID;
    }

    static boolean isValidNotificationId(int id) {
        return isValidAlertId(id) || id == TEST_NOTIFICATION_ID;
    }

    static boolean isValidTriggerTime(long triggerAtMillis, long nowMillis) {
        if (triggerAtMillis <= nowMillis) return false;
        if (nowMillis > Long.MAX_VALUE - MAX_HORIZON_MS) return true;
        return triggerAtMillis <= nowMillis + MAX_HORIZON_MS;
    }

    static String sanitizeTitle(String title) {
        return sanitizeText(title, MAX_TITLE_LENGTH, DEFAULT_TITLE, false);
    }

    static String sanitizeBody(String body) {
        return sanitizeText(body, MAX_BODY_LENGTH, DEFAULT_BODY, true);
    }

    private static String sanitizeText(String raw, int maxLen, String fallback, boolean allowNewlines) {
        if (raw == null) return fallback;
        StringBuilder sb = new StringBuilder(Math.min(raw.length(), maxLen + 2));
        boolean lastWasSpace = false;
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (sb.length() == 0 && (c <= 0x20 || c == 0x7F)) {
                continue;
            }
            if (c == '\r' || c == '\n') {
                if (allowNewlines) {
                    if (c == '\r' && i + 1 < raw.length() && raw.charAt(i + 1) == '\n') {
                        i++;
                    }
                    sb.append('\n');
                    lastWasSpace = false;
                } else if (!lastWasSpace) {
                    sb.append(' ');
                    lastWasSpace = true;
                }
            } else if (c == '\t') {
                if (!lastWasSpace) {
                    sb.append(' ');
                    lastWasSpace = true;
                }
            } else if (c < 0x20 || c == 0x7F) {
                continue;
            } else {
                sb.append(c);
                lastWasSpace = (c == ' ');
            }
            if (sb.length() > maxLen) {
                break;
            }
        }
        String cleaned = sb.toString().trim();
        if (cleaned.isEmpty()) return fallback;
        if (cleaned.length() <= maxLen) return cleaned;
        int cut = maxLen;
        if (Character.isHighSurrogate(cleaned.charAt(cut - 1))) {
            cut--;
        }
        String truncated = cleaned.substring(0, cut).trim();
        return truncated.isEmpty() ? fallback : truncated;
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder createLegacyBuilder(Context ctx) {
        return new Notification.Builder(ctx)
            .setPriority(Notification.PRIORITY_DEFAULT)
            .setDefaults(Notification.DEFAULT_ALL);
    }

    private static Context appContext(Context ctx) {
        if (ctx == null) return null;
        Context app = ctx.getApplicationContext();
        return app != null ? app : ctx;
    }

    private static int immutableFlag() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
    }

    private static Intent buildAlarmIntent(Context app, int id) {
        Intent intent = new Intent(app, FishingAlertReceiver.class);
        intent.setAction(ACTION_PREFIX + id);
        return intent;
    }

    private static void cancelAlarmAndNotificationLocked(Context app, int id) {
        PendingIntent pi = PendingIntent.getBroadcast(
            app, id, buildAlarmIntent(app, id), PendingIntent.FLAG_NO_CREATE | immutableFlag()
        );
        if (pi != null) {
            AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                am.cancel(pi);
            }
            pi.cancel();
        }
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(id);
        }
    }

    private static void addTrackedIdLocked(Context app, int id) {
        SharedPreferences prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> existing = prefs.getStringSet(KEY_IDS, null);
        Set<String> copy = existing == null ? new HashSet<String>() : new HashSet<String>(existing);
        copy.add(Integer.toString(id));
        prefs.edit().putStringSet(KEY_IDS, copy).apply();
    }

    private static void removeTrackedIdLocked(Context app, int id) {
        SharedPreferences prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> existing = prefs.getStringSet(KEY_IDS, null);
        if (existing == null || existing.isEmpty()) return;
        Set<String> copy = new HashSet<String>(existing);
        if (!copy.remove(Integer.toString(id))) return;
        if (copy.isEmpty()) {
            prefs.edit().remove(KEY_IDS).apply();
        } else {
            prefs.edit().putStringSet(KEY_IDS, copy).apply();
        }
    }
}
