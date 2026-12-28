package br.maredelinha.pesca;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final int LOCATION = 17;
    private static final int NOTIFICATIONS = 18;
    private static final int MAX_ASSET_PATH_LENGTH = 256;
    private static final Pattern ALLOWED_PATH = Pattern.compile(
        "^/(?:index\\.html|app\\.(?:js|css)|(?:style|guide|leaflet)\\.css|static(?:/[a-zA-Z0-9_-]+(?:\\.[a-zA-Z0-9_-]+)*)+)\\z"
    );

    private static final class PendingGeolocation {
        final String origin;
        final GeolocationPermissions.Callback callback;

        PendingGeolocation(String origin, GeolocationPermissions.Callback callback) {
            this.origin = origin;
            this.callback = callback;
        }
    }

    private WebView web;
    private final List<PendingGeolocation> pendingLocations = new ArrayList<PendingGeolocation>();
    private boolean locationPermissionInFlight = false;
    private boolean notificationPermissionInFlight = false;
    private boolean pendingNotificationPrompt = false;
    private boolean destroyed = false;
    private boolean pageFinished = false;
    private final AtomicReference<String> pendingLaunchAction = new AtomicReference<String>("");

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FishingAlertReceiver.ensureChannel(this);
        if (state == null && isAlertsIntent(getIntent())) {
            pendingLaunchAction.set(FishingAlertReceiver.TAB_ALERTS);
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(6, 19, 31));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request != null ? request.getUrl() : null;
                if (!isLocal(url)) return null;
                String path = url.getPath();
                String encodedPath = url.getEncodedPath();
                if (!isAllowedPath(path) || !isAllowedPath(encodedPath)) {
                    return missing();
                }
                try {
                    String mime = mimeType(path);
                    String encoding = encodingForMime(mime);
                    return new WebResourceResponse(mime, encoding, getAssets().open(path.substring(1)));
                } catch (IOException error) {
                    return missing();
                }
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request != null ? request.getUrl() : null;
                if (url == null) return true;
                if (isLocal(url)) return false;
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(url.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (ActivityNotFoundException ignored) {
                        Toast.makeText(MainActivity.this, "Navegador indisponível.", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (destroyed || view == null || url == null) return;
                if (isLocal(Uri.parse(url))) {
                    pageFinished = true;
                    if (FishingAlertReceiver.TAB_ALERTS.equals(pendingLaunchAction.getAndSet(""))) {
                        view.evaluateJavascript("window.dispatchEvent(new CustomEvent('mare-open-alerts'));", null);
                    }
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback result) {
                if (result == null) return;
                if (!isAllowedOrigin(origin) || destroyed) {
                    result.invoke(origin, false, false);
                    return;
                }
                if (canLocate()) {
                    result.invoke(origin, true, false);
                    return;
                }
                pendingLocations.add(new PendingGeolocation(origin, result));
                if (!locationPermissionInFlight && !notificationPermissionInFlight) {
                    locationPermissionInFlight = true;
                    requestPermissions(new String[]{
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    }, LOCATION);
                }
            }
        });

        web.addJavascriptInterface(new NativeBridge(), "MareAndroid");
        setContentView(web);
        web.loadUrl(ORIGIN + "/index.html");
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (destroyed || !isAlertsIntent(intent)) return;
        if (pageFinished && web != null) {
            pendingLaunchAction.set("");
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('mare-open-alerts'));", null);
        } else {
            pendingLaunchAction.set(FishingAlertReceiver.TAB_ALERTS);
        }
    }

    private boolean canLocate() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void handleNotificationPermissionRequest() {
        if (destroyed || isFinishing() || isDestroyed()) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            dispatchNotificationPermissionStatus();
            return;
        }
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            dispatchNotificationPermissionStatus();
            return;
        }
        if (notificationPermissionInFlight) return;
        if (locationPermissionInFlight) {
            pendingNotificationPrompt = true;
            return;
        }
        notificationPermissionInFlight = true;
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATIONS);
    }

    private void dispatchNotificationPermissionStatus() {
        if (destroyed || isFinishing() || isDestroyed() || web == null) return;
        String status = FishingAlertReceiver.getPermissionStatus(MainActivity.this);
        String safeStatus;
        if ("granted".equals(status) || "denied".equals(status) || "disabled".equals(status)) {
            safeStatus = status;
        } else {
            safeStatus = "disabled";
        }
        web.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('mare-notif-permission',{detail:{status:'" + safeStatus + "'}}));",
            null
        );
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == LOCATION) {
            locationPermissionInFlight = false;
            boolean granted = !destroyed && canLocate();
            List<PendingGeolocation> batch = new ArrayList<PendingGeolocation>(pendingLocations);
            pendingLocations.clear();
            for (PendingGeolocation item : batch) {
                item.callback.invoke(item.origin, granted, false);
            }
            if (pendingNotificationPrompt && !locationPermissionInFlight && !notificationPermissionInFlight && !destroyed) {
                pendingNotificationPrompt = false;
                handleNotificationPermissionRequest();
            }
        } else if (requestCode == NOTIFICATIONS) {
            notificationPermissionInFlight = false;
            dispatchNotificationPermissionStatus();
            if (!pendingLocations.isEmpty() && !locationPermissionInFlight && !notificationPermissionInFlight && !destroyed) {
                if (canLocate()) {
                    List<PendingGeolocation> batch = new ArrayList<PendingGeolocation>(pendingLocations);
                    pendingLocations.clear();
                    for (PendingGeolocation item : batch) {
                        item.callback.invoke(item.origin, true, false);
                    }
                } else {
                    locationPermissionInFlight = true;
                    requestPermissions(new String[]{
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    }, LOCATION);
                }
            }
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (destroyed || isFinishing() || isDestroyed() || web == null) {
            finish();
            return;
        }
        web.evaluateJavascript("!window.dispatchEvent(new Event('mare-back',{cancelable:true}))", handled -> {
            if (!destroyed && !isFinishing() && !isDestroyed() && !"true".equals(handled)) {
                finish();
            }
        });
    }

    @Override protected void onDestroy() {
        destroyed = true;
        locationPermissionInFlight = false;
        notificationPermissionInFlight = false;
        pendingNotificationPrompt = false;
        List<PendingGeolocation> batch = new ArrayList<PendingGeolocation>(pendingLocations);
        pendingLocations.clear();
        for (PendingGeolocation item : batch) {
            item.callback.invoke(item.origin, false, false);
        }
        if (web != null) {
            web.removeJavascriptInterface("MareAndroid");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    public final class NativeBridge {
        NativeBridge() {}

        @JavascriptInterface
        public boolean isSupported() {
            return true;
        }

        @JavascriptInterface
        public int getSdkVersion() {
            return Build.VERSION.SDK_INT;
        }

        @JavascriptInterface
        public String getNotificationPermission() {
            return FishingAlertReceiver.getPermissionStatus(getApplicationContext());
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(MainActivity.this::handleNotificationPermissionRequest);
        }

        @JavascriptInterface
        public boolean scheduleWindowAlert(int id, long triggerAtMillis, String title, String body) {
            return FishingAlertReceiver.schedule(getApplicationContext(), id, triggerAtMillis, title, body);
        }

        @JavascriptInterface
        public boolean cancelWindowAlert(int id) {
            return FishingAlertReceiver.cancel(getApplicationContext(), id);
        }

        @JavascriptInterface
        public void cancelAllWindowAlerts() {
            FishingAlertReceiver.cancelAll(getApplicationContext());
        }

        @JavascriptInterface
        public boolean testNotification(String title, String body) {
            return FishingAlertReceiver.postTestNotification(getApplicationContext(), title, body);
        }

        @JavascriptInterface
        public String consumeLaunchAction() {
            String action = pendingLaunchAction.getAndSet("");
            return action == null ? "" : action;
        }
    }

    private static boolean isAlertsIntent(Intent intent) {
        if (intent == null) return false;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        return FishingAlertReceiver.TAB_ALERTS.equals(intent.getStringExtra(FishingAlertReceiver.EXTRA_OPEN_TAB));
    }

    private static boolean isLocal(Uri url) {
        return url != null && "https".equals(url.getScheme()) && HOST.equals(url.getHost()) && url.getPort() == -1;
    }

    static boolean isAllowedOrigin(String origin) {
        return ORIGIN.equals(origin) || (ORIGIN + "/").equals(origin);
    }

    static boolean isAllowedPath(String path) {
        if (path == null || path.isEmpty() || path.length() > MAX_ASSET_PATH_LENGTH) return false;
        if (path.contains("..") || path.contains("//") || path.indexOf('\\') >= 0 || path.indexOf('\0') >= 0) {
            return false;
        }
        return ALLOWED_PATH.matcher(path).matches();
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    static String mimeType(String path) {
        if (path == null) return "application/octet-stream";
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js")) return "application/javascript";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".txt")) return "text/plain";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        return "application/octet-stream";
    }

    static String encodingForMime(String mime) {
        if (mime == null) return null;
        return (mime.startsWith("text/")
            || "application/javascript".equals(mime)
            || "application/json".equals(mime)
            || "image/svg+xml".equals(mime)) ? "UTF-8" : null;
    }
}
