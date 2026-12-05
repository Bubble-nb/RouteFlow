package com.routeflow.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import com.liquidglass.LiquidGlassTabIndicator;
import com.routeflow.footprint.FootprintCardView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {

    private static final int REQUEST_FILE = 1001;
    private static final int REQUEST_LOCATION = 1002;
    private static final int REQUEST_CAPTURE = 1003;
    private static final int COLOR_DARK_BG = 0xFF101216;
    private static final int COLOR_LIGHT_BG = 0xFFF5F6F8;
    /** Match the web launch surface so the native frame hands off invisibly. */
    private static final int COLOR_LAUNCH_LIGHT = 0xFFFFFFFF;
    private static final int COLOR_LAUNCH_DARK = 0xFF0B0B0C;
    private static final String NATIVE_PREFS = "routeflow_native";

    private boolean readNativeTheme() {
        SharedPreferences prefs = getSharedPreferences(NATIVE_PREFS, MODE_PRIVATE);
        if (prefs.contains("dark")) {
            return prefs.getBoolean("dark", false);
        }
        int mode = getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private void saveNativeTheme(boolean dark) {
        getSharedPreferences(NATIVE_PREFS, MODE_PRIVATE)
                .edit()
                .putBoolean("dark", dark)
                .apply();
    }

    private void applySystemBars(boolean dark) {
        int bg = dark ? COLOR_DARK_BG : COLOR_LIGHT_BG;
        getWindow().setBackgroundDrawable(new ColorDrawable(bg));
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(bg);
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= 23) {
            flags = dark
                    ? flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                    : flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            flags = dark
                    ? flags & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                    : flags | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
    }

    private WebView webView;
    private FrameLayout rootLayout;
    private LiquidGlassTabIndicator glassIndicator;
    private NativeTabLabelsView glassLabels;
    private FootprintCardView footprintCard;
    private final Runnable refreshGlassBackdrop = this::captureGlassBackdrop;
    private boolean glassDark;
    private int glassLeft;
    private int glassTop;
    private int glassWidth;
    private int glassHeight;
    private int glassLayerTop;
    private int glassLayerHeight;
    private int glassIconCenterY;
    private int glassLabelBaseline;
    private int glassLabelsTopPad;
    private int glassTabIndex = -1;
    private int glassTabCount = 5;
    private boolean glassTabAnimate;
    private boolean glassIndicatorEnabled = true;
    private ValueCallback<Uri[]> filePathCallback;
    private Uri pendingCaptureUri;
    private File pendingCaptureFile;
    private GeolocationPermissions.Callback geolocationCallback;
    private String geolocationOrigin;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        boolean nativeDark = readNativeTheme();
        applySystemBars(nativeDark);
        // Match the handwritten launch surface. The stored theme avoids a
        // white flash in dark mode, and no launcher icon is shown on Android 12+.
        int nativeBg = nativeDark ? COLOR_LAUNCH_DARK : COLOR_LAUNCH_LIGHT;
        getWindow().setBackgroundDrawable(new ColorDrawable(nativeBg));

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(nativeBg);
        webView = new WebView(this);
        webView.setBackgroundColor(nativeBg);
        rootLayout.addView(
                webView,
                new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                )
        );

        // The profile footprint card is a native Canvas/GLES component from the
        // supplied Routeflow source. It sits above the WebView so the day/night
        // globe is the real native effect, but below the tab glass.
        footprintCard = new FootprintCardView(this);
        footprintCard.setVisibility(View.GONE);
        footprintCard.setLayoutParams(new FrameLayout.LayoutParams(0, 0));
        rootLayout.addView(footprintCard);
        webView.addJavascriptInterface(new FootprintBridge(), "RouteFlowFootprint");

        glassIndicator = new LiquidGlassTabIndicator(this);
        glassIndicator.setVisibility(View.GONE);
        glassIndicator.setIndicatorHeightDp(62f);
        glassIndicator.setCenterExclusionDp(28f);
        glassIndicator.setRefraction(0.85f);
        glassIndicator.setLayoutParams(
                new FrameLayout.LayoutParams(0, 0)
        );
        rootLayout.addView(glassIndicator);

        glassLabels = new NativeTabLabelsView(this);
        glassLabels.setVisibility(View.GONE);
        glassLabels.setLayoutParams(
                new FrameLayout.LayoutParams(0, 0)
        );
        rootLayout.addView(glassLabels);
        webView.addJavascriptInterface(new GlassBridge(), "RouteFlowGlass");
        webView.addJavascriptInterface(new DownloadBridge(), "RouteFlowDownload");
        webView.addJavascriptInterface(new HapticBridge(), "RouteFlowHaptics");
        setContentView(rootLayout);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(
                settings.getUserAgentString() + " RouteFlowAPK/1.0"
        );

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                // A full page load replaces the React tree without running its
                // unmount cleanup, so an old native footprint card could stay
                // frozen above the new page. The Profile bridge re-shows it.
                if (footprintCard != null) {
                    footprintCard.setVisibility(View.GONE);
                    footprintCard.setRenderingActive(false);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin,
                    GeolocationPermissions.Callback callback
            ) {
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                    return;
                }
                geolocationOrigin = origin;
                geolocationCallback = callback;
                requestPermissions(
                        new String[]{
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                        },
                        REQUEST_LOCATION
                );
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                String[] acceptTypes = params.getAcceptTypes();
                ArrayList<String> mimeTypes = new ArrayList<>();
                if (acceptTypes != null) {
                    for (String accept : acceptTypes) {
                        if (accept == null) continue;
                        for (String part : accept.split(",")) {
                            String value = part.trim();
                            if (value.contains("/")) mimeTypes.add(value);
                        }
                    }
                }
                boolean acceptsVideo = false;
                boolean acceptsImage = false;
                boolean cameraMarker = false;
                for (String mime : mimeTypes) {
                    if (mime.startsWith("video/")) acceptsVideo = true;
                    if (mime.startsWith("image/")) acceptsImage = true;
                    if (mime.endsWith("/x-routeflow-camera")) cameraMarker = true;
                }

                // <input type="file" capture> asks the WebView for the camera.
                // ACTION_GET_CONTENT ignores capture, so use the system camera
                // directly with an app-private CaptureFileProvider URI. Some
                // WebView builds do not report isCaptureEnabled(), so the
                // RouteFlow page adds an accept marker as a deterministic
                // fallback. This also avoids the camera/files chooser screen.
                if (params.isCaptureEnabled() || cameraMarker) {
                    boolean video = acceptsVideo && !acceptsImage;
                    Uri output = createCaptureUri(video);
                    if (output != null) {
                        Intent capture = new Intent(
                                video
                                        ? MediaStore.ACTION_VIDEO_CAPTURE
                                        : MediaStore.ACTION_IMAGE_CAPTURE
                        );
                        capture.putExtra(MediaStore.EXTRA_OUTPUT, output);
                        capture.addFlags(
                                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                                        | Intent.FLAG_GRANT_READ_URI_PERMISSION
                        );
                        if (video) {
                            capture.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1);
                            capture.putExtra(MediaStore.EXTRA_DURATION_LIMIT, 120);
                        }
                        if (capture.resolveActivity(getPackageManager()) != null) {
                            try {
                                pendingCaptureUri = output;
                                startActivityForResult(capture, REQUEST_CAPTURE);
                                return true;
                            } catch (Exception ignored) {
                                pendingCaptureUri = null;
                            }
                        }
                    }
                }

                String type = "image/*";
                if (!mimeTypes.isEmpty()) {
                    boolean onlyImages = acceptsImage && !acceptsVideo;
                    boolean onlyVideos = acceptsVideo && !acceptsImage;
                    if (onlyImages) {
                        type = "image/*";
                    } else if (onlyVideos) {
                        type = "video/*";
                    } else {
                        type = "*/*";
                    }
                }

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(type);
                if (!mimeTypes.isEmpty() && "*/*".equals(type)) {
                    intent.putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            mimeTypes.toArray(new String[0])
                    );
                }
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }

                try {
                    startActivityForResult(
                            Intent.createChooser(
                                    intent,
                                    acceptsVideo ? "选择照片或视频" : "选择照片"
                            ),
                            REQUEST_FILE
                    );
                    return true;
                } catch (Exception error) {
                    filePathCallback = null;
                    Toast.makeText(
                            MainActivity.this,
                            "无法打开相册",
                            Toast.LENGTH_SHORT
                    ).show();
                    return false;
                }
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(BuildConfig.SERVER_URL);
        }
    }

    private Uri createCaptureUri(boolean video) {
        try {
            File file = CaptureFileProvider.createCaptureFile(this, video);
            pendingCaptureFile = file;
            return CaptureFileProvider.uriFor(file);
        } catch (Exception error) {
            pendingCaptureFile = null;
            return null;
        }
    }

    /**
     * Light haptics for taps and direct interactions. A short direct vibration
     * is used because some WebViews silently ignore performHapticFeedback when
     * the keyboard-touch channel is disabled, which made the feature feel dead
     * on several phones.
     */
    private final class HapticBridge {
        @JavascriptInterface
        public void play(String kind) {
            runOnUiThread(() -> {
                Vibrator vibrator;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager manager =
                            (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    vibrator = manager == null ? null : manager.getDefaultVibrator();
                } else {
                    vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                }
                if (vibrator == null || !vibrator.hasVibrator()) {
                    if (webView != null) {
                        webView.performHapticFeedback(
                                HapticFeedbackConstants.KEYBOARD_TAP
                        );
                    }
                    return;
                }
                try {
                    if (Build.VERSION.SDK_INT >= 26) {
                        VibrationEffect effect;
                        if ("success".equals(kind)) {
                            effect = VibrationEffect.createWaveform(
                                    new long[]{0, 10, 28, 10},
                                    new int[]{0, 70, 0, 70},
                                    -1
                            );
                        } else if ("warning".equals(kind)) {
                            effect = VibrationEffect.createWaveform(
                                    new long[]{0, 14, 26, 14},
                                    new int[]{0, 95, 0, 95},
                                    -1
                            );
                        } else {
                            effect = VibrationEffect.createOneShot(
                                    "select".equals(kind) ? 12 : 8,
                                    70
                            );
                        }
                        vibrator.vibrate(effect);
                    } else {
                        vibrator.vibrate(
                                "success".equals(kind) || "warning".equals(kind)
                                        ? 40
                                        : 12
                        );
                    }
                } catch (Exception error) {
                    if (webView != null) {
                        webView.performHapticFeedback(
                                HapticFeedbackConstants.KEYBOARD_TAP
                        );
                    }
                }
            });
        }
    }

    /**
     * Saves a browser-generated Blob (cloud backup JSON, export, etc.) into
     * the public Downloads/RouteFlow folder. Android WebView does not handle
     * <a download> blob links by itself, so this bridge is the file sink.
     */
    private final class DownloadBridge {
        @JavascriptInterface
        public String saveBase64(String base64, String fileName, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String safe = fileName == null
                        ? "routeflow-download"
                        : fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                if (safe.isEmpty()) safe = "routeflow-download";
                String type = mimeType == null || mimeType.isEmpty()
                        ? "application/octet-stream"
                        : mimeType;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, type);
                    values.put(
                            MediaStore.MediaColumns.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/RouteFlow"
                    );
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                            values
                    );
                    if (uri == null) throw new IllegalStateException("无法创建下载文件");
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out == null) throw new IllegalStateException("无法写入下载文件");
                        out.write(bytes);
                    }
                    values.clear();
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    getContentResolver().update(uri, values, null, null);
                    String saved = "下载/RouteFlow/" + safe;
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "已保存到 " + saved,
                            Toast.LENGTH_LONG
                    ).show());
                    return saved;
                }
                File base = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (base == null) base = getFilesDir();
                File dir = new File(base, "RouteFlow");
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new IllegalStateException("无法创建下载目录");
                }
                File target = new File(dir, safe);
                try (FileOutputStream out = new FileOutputStream(target)) {
                    out.write(bytes);
                }
                String saved = target.getAbsolutePath();
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "已保存到 " + saved,
                        Toast.LENGTH_LONG
                ).show());
                return saved;
            } catch (Exception error) {
                String message = error.getMessage();
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "保存失败：" + (message == null ? "未知错误" : message),
                        Toast.LENGTH_LONG
                ).show());
                return "error:" + (message == null ? "unknown" : message);
            }
        }
    }

    private final class GlassBridge {
        @JavascriptInterface
        public void setBounds(
                float left,
                float top,
                float width,
                float height,
                float viewportWidth,
                float iconCenterY,
                float labelBaseline
        ) {
            runOnUiThread(() -> {
                if (webView == null || glassIndicator == null) return;
                float scale = viewportWidth > 0f
                        ? webView.getWidth() / viewportWidth
                        : getResources().getDisplayMetrics().density;
                int nextLeft = Math.round(left * scale);
                int nextTop = Math.round(top * scale);
                int nextWidth = Math.round(width * scale);
                int nextHeight = Math.round(height * scale);
                int nextIconCenterY = Math.round(iconCenterY * scale);
                boolean boundsChanged = nextLeft != glassLeft || nextTop != glassTop
                        || nextWidth != glassWidth || nextHeight != glassHeight
                        || nextIconCenterY != glassIconCenterY;
                glassLeft = nextLeft;
                glassTop = nextTop;
                glassWidth = nextWidth;
                glassHeight = nextHeight;
                glassIconCenterY = nextIconCenterY;
                glassLabelBaseline = Math.round(labelBaseline * scale);
                if (boundsChanged) applyGlassBounds();
                else syncGlassLabelMetrics();
            });
        }

        @JavascriptInterface
        public void selectTab(int index, int count, boolean animate) {
            runOnUiThread(() -> {
                glassTabIndex = index;
                glassTabCount = count;
                glassTabAnimate = animate;
                glassIndicatorEnabled = true;
                if (glassIndicator == null) return;
                glassIndicator.setVisibility(View.VISIBLE);
                if (glassLabels != null) {
                    glassLabels.setVisibility(View.VISIBLE);
                    syncGlassLabelMetrics();
                    glassLabels.setState(index, glassDark);
                }
                if (index >= 0 && index < count) {
                    glassIndicator.selectTab(index, count, animate);
                    scheduleGlassBackdrop(animate ? 780L : 0L);
                }
            });
        }

        @JavascriptInterface
        public void hideIndicator(int index) {
            runOnUiThread(() -> {
                glassTabIndex = index;
                glassIndicatorEnabled = false;
                if (glassIndicator != null) {
                    glassIndicator.setVisibility(View.GONE);
                }
                if (glassLabels != null) {
                    glassLabels.setVisibility(View.VISIBLE);
                    syncGlassLabelMetrics();
                    glassLabels.setState(index, glassDark);
                    glassLabels.invalidate();
                }
            });
        }

        @JavascriptInterface
        public void setTheme(boolean dark) {
            runOnUiThread(() -> {
                glassDark = dark;
                saveNativeTheme(dark);
                applySystemBars(dark);
                int bg = dark ? COLOR_DARK_BG : COLOR_LIGHT_BG;
                if (webView != null) webView.setBackgroundColor(bg);
                if (rootLayout != null) rootLayout.setBackgroundColor(bg);
                if (glassLabels != null) {
                    glassLabels.setState(glassTabIndex, dark);
                    glassLabels.invalidate();
                }
                scheduleGlassBackdrop(780L);
            });
        }

        @JavascriptInterface
        public void setFont(String kind) {
            runOnUiThread(() -> {
                if (glassLabels != null) {
                    glassLabels.setFontKind(kind);
                }
            });
        }

        @JavascriptInterface
        public void hide() {
            runOnUiThread(() -> {
                glassIndicatorEnabled = false;
                if (glassIndicator != null) {
                    glassIndicator.setVisibility(View.GONE);
                }
                if (glassLabels != null) {
                    glassLabels.setVisibility(View.GONE);
                }
            });
        }
    }

    /** Placement, theme and live data for the native profile footprint card. */
    private final class FootprintBridge {
        @JavascriptInterface
        public void show(
                float left,
                float top,
                float width,
                float height,
                float viewportWidth,
                float distanceKm,
                int journeys,
                int cities,
                int places,
                boolean dark
        ) {
            runOnUiThread(() -> {
                if (footprintCard == null || webView == null) return;
                footprintCard.setTheme(
                        dark ? FootprintCardView.Theme.DARK : FootprintCardView.Theme.LIGHT
                );
                footprintCard.setData(distanceKm, journeys, cities, places);
                // Apply the restored layout before waking the GL thread, so
                // its first resumed frame uses the same bounds as the static
                // artwork and labels.
                applyFootprintBounds(left, top, width, height, viewportWidth);
                footprintCard.setRenderingActive(true);
            });
        }

        @JavascriptInterface
        public void setBounds(
                float left,
                float top,
                float width,
                float height,
                float viewportWidth
        ) {
            runOnUiThread(() -> applyFootprintBounds(left, top, width, height, viewportWidth));
        }

        @JavascriptInterface
        public void setData(float distanceKm, int journeys, int cities, int places) {
            runOnUiThread(() -> {
                if (footprintCard != null) {
                    footprintCard.setData(distanceKm, journeys, cities, places);
                }
            });
        }

        @JavascriptInterface
        public void setTheme(boolean dark) {
            runOnUiThread(() -> {
                if (footprintCard != null) {
                    footprintCard.setTheme(
                            dark ? FootprintCardView.Theme.DARK : FootprintCardView.Theme.LIGHT
                    );
                }
            });
        }

        @JavascriptInterface
        public void hide() {
            runOnUiThread(() -> {
                if (footprintCard != null) {
                    footprintCard.setVisibility(View.GONE);
                    footprintCard.setRenderingActive(false);
                }
            });
        }
    }

    private void applyFootprintBounds(
            float left,
            float top,
            float width,
            float height,
            float viewportWidth
    ) {
        if (footprintCard == null || webView == null) return;
        float scale = viewportWidth > 0f
                ? webView.getWidth() / viewportWidth
                : getResources().getDisplayMetrics().density;
        int nextLeft = Math.round(left * scale);
        int nextTop = Math.round(top * scale);
        int nextWidth = Math.round(width * scale);
        int nextHeight = Math.round(height * scale);
        if (nextWidth <= 0 || nextHeight <= 0) {
            footprintCard.setVisibility(View.GONE);
            footprintCard.setRenderingActive(false);
            return;
        }
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(nextWidth, nextHeight);
        params.leftMargin = nextLeft;
        params.topMargin = nextTop;
        footprintCard.setLayoutParams(params);
        footprintCard.setVisibility(View.VISIBLE);
    }

    private void syncGlassLabelMetrics() {
        if (glassLabels == null) return;
        glassLabels.setMetrics(
                glassIconCenterY + glassLabelsTopPad,
                glassLabelBaseline + glassLabelsTopPad
        );
    }

    private void applyGlassBounds() {
        if (glassIndicator == null || glassWidth <= 0 || glassHeight <= 0) return;
        float density = getResources().getDisplayMetrics().density;
        int centerY = glassTop + (glassIconCenterY > 0
                ? glassIconCenterY + Math.round(3f * density) : glassHeight / 2);
        glassLayerHeight = Math.round(68f * density);
        glassLayerTop = centerY - glassLayerHeight / 2;
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                glassWidth,
                glassLayerHeight
        );
        params.leftMargin = glassLeft;
        params.topMargin = glassLayerTop;
        glassIndicator.setLayoutParams(params);
        glassIndicator.setVisibility(
                glassIndicatorEnabled ? View.VISIBLE : View.GONE
        );
        glassIndicator.requestLayout();
        if (glassLabels != null) {
            // The route glyph reaches slightly above the icon centre; give the
            // native caption layer transparent headroom so its top circle is
            // not clipped by the view bounds.
            glassLabelsTopPad = Math.round(10f * density);
            FrameLayout.LayoutParams labelParams = new FrameLayout.LayoutParams(
                    glassWidth,
                    glassHeight + glassLabelsTopPad
            );
            labelParams.leftMargin = glassLeft;
            labelParams.topMargin = glassTop - glassLabelsTopPad;
            glassLabels.setLayoutParams(labelParams);
            glassLabels.setVisibility(View.VISIBLE);
            syncGlassLabelMetrics();
            glassLabels.setState(glassTabIndex, glassDark);
            glassLabels.requestLayout();
        }
        glassIndicator.post(() -> {
            if (glassIndicator == null) return;
            if (glassTabIndex >= 0 && glassTabIndex < glassTabCount) {
                glassIndicator.selectTab(
                        glassTabIndex,
                        glassTabCount,
                        glassTabAnimate
                );
            }
            if (!glassTabAnimate) scheduleGlassBackdrop(0L);
        });
    }

    private void scheduleGlassBackdrop(long delayMs) {
        if (webView == null) return;
        webView.removeCallbacks(refreshGlassBackdrop);
        webView.postDelayed(refreshGlassBackdrop, delayMs);
    }

    /** Capture only the WebView strip, keeping detail for the lens to refract. */
    private void captureGlassBackdrop() {
        if (webView == null || glassIndicator == null || !glassIndicatorEnabled) return;
        int viewWidth = webView.getWidth();
        int viewHeight = webView.getHeight();
        if (viewWidth <= 0 || viewHeight <= 0
                || glassWidth <= 0 || glassLayerHeight <= 0) return;
        int left = Math.max(0, Math.min(glassLeft, viewWidth - 1));
        int top = Math.max(0, Math.min(glassLayerTop, viewHeight - 1));
        int width = Math.min(glassWidth, viewWidth - left);
        int height = Math.min(glassLayerHeight, viewHeight - top);
        if (width <= 0 || height <= 0) return;
        try {
            int pixelWidth = Math.max(1, (width + 1) / 2);
            int pixelHeight = Math.max(1, (height + 1) / 2);
            Bitmap strip = Bitmap.createBitmap(pixelWidth, pixelHeight, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(strip);
            canvas.scale((float) pixelWidth / width, (float) pixelHeight / height);
            canvas.translate(-left, -top);
            webView.draw(canvas);
            glassIndicator.setBackdrop(strip);
        } catch (RuntimeException ignored) {
            // The glass material still works without a captured backdrop.
        }
    }

    private boolean handleUrl(Uri uri) {
        String scheme = uri.getScheme();
        if (scheme == null) return false;
        if ("http".equals(scheme) || "https".equals(scheme)) {
            if ("39.106.110.253".equals(uri.getHost())) {
                return false;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            } catch (Exception ignored) {
                return true;
            }
        }
        if ("tel".equals(scheme) || "mailto".equals(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
                // Nothing to open.
            }
            return true;
        }
        return true;
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_LOCATION || geolocationCallback == null) {
            return;
        }
        boolean granted = false;
        for (int result : grantResults) {
            if (result == PackageManager.PERMISSION_GRANTED) {
                granted = true;
                break;
            }
        }
        geolocationCallback.invoke(geolocationOrigin, granted, false);
        geolocationCallback = null;
        geolocationOrigin = null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_CAPTURE) {
            if (filePathCallback != null) {
                Uri captured = resultCode == RESULT_OK ? pendingCaptureUri : null;
                if (captured != null
                        && pendingCaptureFile != null
                        && pendingCaptureFile.length() == 0) {
                    captured = null;
                    Toast.makeText(
                            MainActivity.this,
                            "相机没有保存照片，请重试",
                            Toast.LENGTH_SHORT
                    ).show();
                }
                if (captured == null && pendingCaptureFile != null) {
                    //noinspection ResultOfMethodCallIgnored
                    pendingCaptureFile.delete();
                }
                filePathCallback.onReceiveValue(
                        captured == null ? null : new Uri[]{captured}
                );
                filePathCallback = null;
            }
            pendingCaptureUri = null;
            pendingCaptureFile = null;
            return;
        }
        if (requestCode != REQUEST_FILE || filePathCallback == null) {
            return;
        }

        Uri[] results = null;
        if (resultCode == RESULT_OK) {
            if (data != null) {
                ClipData clipData = data.getClipData();
                if (clipData != null) {
                    List<Uri> uris = new ArrayList<>();
                    for (int index = 0; index < clipData.getItemCount(); index += 1) {
                        Uri uri = clipData.getItemAt(index).getUri();
                        if (uri != null) uris.add(uri);
                    }
                    results = uris.isEmpty() ? null : uris.toArray(new Uri[0]);
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
        }

        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        // SPA pushState entries are not always reflected by WebView.canGoBack,
        // so let the page's own history decide first. Only leave the app when
        // the page is actually at its root.
        webView.evaluateJavascript(
                "(function(){"
                        + "try{ if (window.__routeflowBack && window.__routeflowBack() === 'handled') return 'handled'; }catch(e){}"
                        + "if (window.history.length > 1) { window.history.back(); return 'back'; }"
                        + "return 'root';"
                        + "})()",
                value -> {
                    if (value != null && value.contains("root")) {
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            MainActivity.super.onBackPressed();
                        }
                    }
                }
        );
    }

    @Override
    protected void onPause() {
        // Pause every animated layer as one clock and leave the last composed
        // frame visible. Hiding the card (or only the GL child) made the static
        // artwork and the globe desynchronize when the host resumed.
        if (footprintCard != null) {
            footprintCard.setRenderingActive(false);
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // visibilitychange normally fires on resume, but some WebView builds
        // restore the page before dispatching it. Nudge the mounted Profile
        // card so it re-reports its bounds and starts a fresh GL frame.
        if (webView != null) {
            webView.postDelayed(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "document.dispatchEvent(new Event('routeflow:footprint-refresh'));"
                                    + "window.dispatchEvent(new Event('resize'));",
                            null
                    );
                }
            }, 160);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.removeCallbacks(refreshGlassBackdrop);
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
