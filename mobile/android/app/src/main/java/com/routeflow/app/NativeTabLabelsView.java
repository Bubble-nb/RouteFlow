package com.routeflow.app;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.view.View;

/**
 * Draws the four side-tab icons and labels above the native liquid-glass
 * indicator. The WebView remains the source of truth for clicks and routing;
 * this view is intentionally non-interactive and only mirrors the active slot.
 * The centre slot stays with the HTML floating 留痕 circle.
 */
final class NativeTabLabelsView extends View {
    private static final String[] LABELS = {"探索", "旅程", "", "记录", "我的"};

    private final Paint iconPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final float density;
    private final float scaledDensity;
    private final Typeface wenkaiTypeface;
    private int activeIndex = 0;
    private boolean dark;
    private boolean useWenkai = true;
    private int iconCenterY = -1;
    private int labelBaseline = -1;

    NativeTabLabelsView(Context context) {
        super(context);
        density = getResources().getDisplayMetrics().density;
        scaledDensity = getResources().getDisplayMetrics().scaledDensity;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        setClickable(false);
        setFocusable(false);
        setWillNotDraw(false);
        iconPaint.setStyle(Paint.Style.STROKE);
        iconPaint.setStrokeCap(Paint.Cap.ROUND);
        iconPaint.setStrokeJoin(Paint.Join.ROUND);
        iconPaint.setStrokeWidth(1.65f * density);
        fillPaint.setStyle(Paint.Style.FILL);
        textPaint.setTextAlign(Paint.Align.CENTER);
        Typeface loaded = null;
        try {
            loaded = Typeface.createFromAsset(
                    context.getAssets(),
                    "fonts/routeflow-wenkai.ttf"
            );
        } catch (Exception error) {
            // Fall through to the platform face if the asset is unavailable.
            android.util.Log.w("RouteFlowTabs", "WenKai font load failed", error);
        }
        wenkaiTypeface = loaded;
        textPaint.setTypeface(
                wenkaiTypeface != null
                        ? wenkaiTypeface
                        : Typeface.create("sans-serif", Typeface.NORMAL)
        );
        textPaint.setTextSize(10.5f * scaledDensity);
    }

    /** Mirrors the in-app "界面字体" choice for the native-drawn tabs. */
    void setFontKind(String kind) {
        boolean next = !"system".equals(kind);
        if (next != useWenkai) {
            useWenkai = next;
            invalidate();
        }
    }

    void setState(int index, boolean darkTheme) {
        activeIndex = index;
        dark = darkTheme;
        invalidate();
    }

    void setMetrics(int iconCenterPx, int labelBaselinePx) {
        iconCenterY = iconCenterPx;
        labelBaseline = labelBaselinePx;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int width = getWidth();
        int height = getHeight();
        if (width <= 0 || height <= 0) return;

        float slot = width / 5f;
        float centerY = iconCenterY >= 0 ? iconCenterY : height * 0.43f;
        float baseline = labelBaseline >= 0 ? labelBaseline : height * 0.68f;
        int activeColor = Color.rgb(52, 120, 246);
        int idleColor = dark
                ? Color.rgb(158, 164, 176)
                : Color.rgb(95, 100, 109);

        for (int index = 0; index < LABELS.length; index += 1) {
            if (index == 2) continue; // HTML floating 留痕 pin
            boolean active = index == activeIndex;
            int color = active ? activeColor : idleColor;
            float centerX = slot * (index + 0.5f);
            drawIcon(canvas, index, centerX, centerY, color);
            textPaint.setColor(color);
            if (useWenkai && wenkaiTypeface != null) {
                textPaint.setTypeface(wenkaiTypeface);
                textPaint.setFakeBoldText(false);
            } else {
                textPaint.setTypeface(
                        active
                                ? Typeface.create("sans-serif-medium", Typeface.NORMAL)
                                : Typeface.create("sans-serif", Typeface.NORMAL)
                );
            }
            canvas.drawText(LABELS[index], centerX, baseline, textPaint);
        }
    }

    private void drawIcon(Canvas canvas, int index, float cx, float cy, int color) {
        iconPaint.setColor(color);
        fillPaint.setColor(color);
        canvas.save();
        canvas.translate(cx, cy);

        if (index == 0) {
            // compass
            canvas.drawCircle(0f, 0f, 7.6f * density, iconPaint);
            path.reset();
            path.moveTo(-3.4f * density, 3.4f * density);
            path.lineTo(0f, -0.6f * density);
            path.lineTo(3.4f * density, -3.4f * density);
            path.lineTo(0.8f * density, 1.7f * density);
            path.close();
            canvas.drawPath(path, fillPaint);
        } else if (index == 1) {
            // mirrored from the web icon's SVG route path
            float u = density;
            path.reset();
            path.moveTo(-3.8f * u, 6f * u);
            path.lineTo(0.3f * u, 6f * u);
            path.cubicTo(4.0f * u, 6f * u, 4.0f * u, -0.4f * u, 0.3f * u, -0.4f * u);
            path.lineTo(-2.3f * u, -0.4f * u);
            path.cubicTo(-6.0f * u, -0.4f * u, -6.0f * u, -8.6f * u, -2.3f * u, -8.6f * u);
            path.lineTo(3.8f * u, -8.6f * u);
            canvas.drawPath(path, iconPaint);
            canvas.drawCircle(-6f * u, 6f * u, 2.2f * u, fillPaint);
            canvas.drawCircle(6f * u, -6f * u, 2.2f * u, fillPaint);
        } else if (index == 3) {
            // Compact camera / record tab; the centre circle belongs to the
            // web 留痕 pin, so this must never use the location crosshair.
            float u = density;
            path.reset();
            path.moveTo(-7f * u, -3.5f * u);
            path.lineTo(-4.5f * u, -3.5f * u);
            path.lineTo(-2.8f * u, -6.2f * u);
            path.lineTo(2.8f * u, -6.2f * u);
            path.lineTo(4.5f * u, -3.5f * u);
            path.lineTo(7f * u, -3.5f * u);
            path.lineTo(7f * u, 6.5f * u);
            path.lineTo(-7f * u, 6.5f * u);
            path.close();
            canvas.drawPath(path, iconPaint);
            canvas.drawCircle(0f, 1.3f * u, 2.9f * u, iconPaint);
        } else {
            // profile
            canvas.drawCircle(0f, -4.1f * density, 3.25f * density, iconPaint);
            path.reset();
            path.moveTo(-6.2f * density, 6.5f * density);
            path.cubicTo(-6.0f * density, 1.2f * density,
                    6.0f * density, 1.2f * density,
                    6.2f * density, 6.5f * density);
            canvas.drawPath(path, iconPaint);
        }
        canvas.restore();
    }
}
