package com.liquidglass;

import android.animation.ValueAnimator;
import android.annotation.TargetApi;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.RuntimeShader;
import android.graphics.Shader;
import android.os.Build;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;

/**
 * Decorative layer for an existing Android bottom navigation bar, with no library dependencies.
 * Build with compileSdk >= 33. Minimum runtime API 21.
 *
 * 1. Put this view in the navigation content's FrameLayout, above its background and below
 *    the existing icons and labels. Match the tab row's width and height, excluding system
 *    bottom insets. Clear the framework's default selected-item indicator.
 * 2. Initialize after setting up the navigation: glass.selectTab(selectedIndex, tabCount, false).
 *    Call glass.selectTab(index, tabCount, true) when a selection is accepted. Keep the real
 *    navigation and accessibility semantics on the existing tabs.
 * 3. For Compose, use AndroidView in a Box as a layer behind an equal-width tab Row, and pass
 *    the current index to selectTab from the update callback.
 * 4. For unequal slots, call selectAt with center X and slot width as fractions of this view,
 *    measured from the physical left edge. Equal-width selectTab handles RTL itself.
 *
 * Optional: supply an already aligned bitmap of the background only, filling this view.
 * The bitmap can be a cropped wallpaper or blurred background. Do not include the icon/label
 * row in the bitmap. The caller owns the bitmap and must keep it alive while it is assigned.
 * On Android 13+, the shader refracts that bitmap with mild RGB dispersion. Without a bitmap,
 * it paints a translucent reflective material. Older devices use the same liquid silhouette
 * and a Canvas glass fill. The default refraction strength is 0.85.
 */
public final class LiquidGlassTabIndicator extends View {
    private static final float[] TIMES = {0f, .12f, .36f, .65f, .79f, .91f, 1f};

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Path outline = new Path();
    private final Path trackOutline = new Path();
    private final RectF track = new RectF();
    private final State current = new State();
    private final State[] keys = new State[TIMES.length];
    private final float density;
    private final Matrix bitmapMatrix = new Matrix();
    private Shader background = new LinearGradient(0, 0, 1, 1,
            Color.TRANSPARENT, Color.TRANSPARENT, Shader.TileMode.CLAMP);
    private Bitmap backdrop;
    private Object gpu;
    private ValueAnimator animator;
    private float[] contourX = new float[0];
    private float[] contourY = new float[0];
    private float targetX = Float.NaN;
    private float slotFraction = 1f / 4f;
    private float heightDp = 36f;
    private float centerExclusionDp;
    private float refraction = .85f;
    private int tint = 0xffd5e9ff;

    public LiquidGlassTabIndicator(Context context) {
        this(context, null);
    }

    public LiquidGlassTabIndicator(Context context, AttributeSet attrs) {
        super(context, attrs);
        density = getResources().getDisplayMetrics().density;
        for (int i = 0; i < keys.length; i++) keys[i] = new State();
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        setClickable(false);
        setFocusable(false);
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                gpu = new Glass33();
            } catch (RuntimeException error) {
                logFallback(error);
            }
        }
    }

    public void selectTab(int index, int count, boolean animate) {
        if (count < 1 || index < 0 || index >= count) {
            throw new IllegalArgumentException("Tab index must be in [0, count).");
        }
        int physicalIndex = getLayoutDirection() == LAYOUT_DIRECTION_RTL ? count - 1 - index : index;
        selectAt((physicalIndex + .5f) / count, 1f / count, animate);
    }

    public void selectAt(float centerFraction, float slotWidthFraction, boolean animate) {
        if (!(centerFraction >= 0f && centerFraction <= 1f
                && slotWidthFraction > 0f && slotWidthFraction <= 1f)) {
            throw new IllegalArgumentException("Use fractions of the indicator view's width.");
        }
        if (centerFraction == targetX && slotWidthFraction == slotFraction) return;

        boolean hadSelection = !Float.isNaN(targetX);
        targetX = centerFraction;
        slotFraction = slotWidthFraction;
        stopAnimator();
        boolean systemAllows = Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled();
        if (!animate || !hadSelection || !isAttachedToWindow() || getWidth() == 0 || !systemAllows) {
            snap();
            return;
        }

        // Carry both rendered lobes into the new transition so rapid taps can retarget in place.
        keys[0].copy(current);
        float start = keys[0].frontSize >= keys[0].tailSize ? keys[0].frontX : keys[0].tailX;
        float distance = targetX - start;
        float direction = distance >= 0f ? 1f : -1f;
        float radius = halfWidth(getWidth()) / getWidth();
        float launch = Math.min(Math.abs(distance) * .16f, .89f * radius);
        float overshoot = Math.min(Math.abs(distance) * .10f, 4f * density / getWidth());
        float mid = start + distance * .45f;
        float nearTarget = targetX - distance * .095f;
        keys[1].set(start + direction * launch, .92f,
                start, .78f, 1.10f);
        keys[2].set(mid, 1.00f,
                mid - direction * Math.min(Math.abs(distance) * .40f, radius * 1.65f), .72f, 1.20f);
        keys[3].set(nearTarget, 1.00f,
                nearTarget - direction * radius * 1.66f, .52f, 1.15f);
        float landing = targetX + direction * overshoot;
        keys[4].set(landing, 1.045f,
                landing - direction * radius * 1.88f, .43f, 1.025f);
        keys[5].set(targetX - direction * overshoot * .32f, .982f,
                landing - direction * radius * 1.84f, .11f, .98f);
        keys[6].set(targetX, 1f, landing - direction * radius * 1.75f, 0f, 1f);

        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setInterpolator(new LinearInterpolator());
        animator.setDuration(490L + Math.round(Math.min(1f, Math.abs(distance)) * 240f));
        animator.addUpdateListener(value -> {
            float t = (float) value.getAnimatedValue();
            sample(t);
            if (t >= 1f) {
                animator = null;
                current.set(targetX, 1f, targetX, 0f, 1f);
            }
            invalidate();
        });
        animator.start();
    }

    /** Normalized strength in [0, 1]. */
    public void setRefraction(float strength) {
        if (!(strength >= 0f && strength <= 1f)) {
            throw new IllegalArgumentException("Refraction strength must be in [0, 1].");
        }
        refraction = strength;
        invalidate();
    }

    /** RGB tint for the reflective material. */
    public void setGlassTint(int color) {
        tint = color;
        invalidate();
    }

    /** Height at rest, in dp. Centered vertically in this view. */
    public void setIndicatorHeightDp(float dp) {
        if (!(dp > 0f) || Float.isInfinite(dp)) throw new IllegalArgumentException("Use a finite height > 0.");
        heightDp = dp;
        invalidate();
    }

    /** Skip sampling an independent control above the middle of the track. */
    public void setCenterExclusionDp(float halfWidthDp) {
        centerExclusionDp = Math.max(0f, halfWidthDp);
        invalidate();
    }

    public void setBackdrop(Bitmap bitmap) {
        if (bitmap != null && (bitmap.isRecycled()
                || (Build.VERSION.SDK_INT >= 26 && bitmap.getConfig() == Bitmap.Config.HARDWARE))) {
            throw new IllegalArgumentException("Supply a live software bitmap.");
        }
        backdrop = bitmap;
        updateBackdropMatrix();
        invalidate();
    }

    private void updateBackdropMatrix() {
        if (backdrop == null || getWidth() == 0 || getHeight() == 0) {
            background = new LinearGradient(0, 0, 1, 1,
                    Color.TRANSPARENT, Color.TRANSPARENT, Shader.TileMode.CLAMP);
            return;
        }
        bitmapMatrix.setScale((float) getWidth() / backdrop.getWidth(),
                (float) getHeight() / backdrop.getHeight());
        background = new BitmapShader(backdrop, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        background.setLocalMatrix(bitmapMatrix);
    }

    private void sample(float t) {
        int next = 1;
        while (next < TIMES.length - 1 && t > TIMES[next]) next++;
        float u = (t - TIMES[next - 1]) / (TIMES[next] - TIMES[next - 1]);
        float eased = u * u * (3f - 2f * u);
        current.interpolate(keys[next - 1], keys[next], eased);
        current.frontX = glide(next - 1, u, true);
        current.tailX = glide(next - 1, u, false);
    }

    private float glide(int segment, float t, boolean front) {
        float a = keys[segment].center(front);
        float b = keys[segment + 1].center(front);
        float duration = TIMES[segment + 1] - TIMES[segment];
        float startVelocity = slopeAt(segment, front) * duration;
        float endVelocity = slopeAt(segment + 1, front) * duration;
        float t2 = t * t;
        float t3 = t2 * t;
        return a + (b - a) * (3f * t2 - 2f * t3)
                + startVelocity * (t3 - 2f * t2 + t) + endVelocity * (t3 - t2);
    }

    private float slopeAt(int key, boolean front) {
        if (key == 0 || key == keys.length - 1) return 0f;
        float a = (keys[key].center(front) - keys[key - 1].center(front)) / (TIMES[key] - TIMES[key - 1]);
        float b = (keys[key + 1].center(front) - keys[key].center(front)) / (TIMES[key + 1] - TIMES[key]);
        // Match speeds through the intermediate keys without overshooting a reversal.
        return a * b > 0f ? 2f * a * b / (a + b) : 0f;
    }

    private void stopAnimator() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
    }

    private void snap() {
        stopAnimator();
        current.set(targetX, 1f, targetX, 0f, 1f);
        invalidate();
    }

    @Override
    protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        updateBackdropMatrix();
        int capacity = (int) Math.ceil(width / contourStep()) + 6;
        contourX = new float[capacity];
        contourY = new float[capacity];
    }

    @Override
    protected void onDetachedFromWindow() {
        if (!Float.isNaN(targetX)) snap();
        super.onDetachedFromWindow();
    }

    private float halfWidth(int width) {
        float slot = width * slotFraction;
        return Math.max(1f, Math.min(36f * density, slot * .445f));
    }

    private float contourStep() {
        return Math.max(.8f, density * .65f);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (Float.isNaN(targetX) || getWidth() == 0 || getHeight() == 0) return;
        float width = getWidth();
        float centerY = getHeight() * .5f;
        float rx = halfWidth(getWidth());
        float ry = Math.max(.5f, Math.min(heightDp * density * .5f,
                Math.min(centerY, getHeight() - centerY) - 2f * density));
        float frontX = current.frontX * width;
        float tailX = current.tailX * width;
        float frontW = rx * current.frontSize * current.stretch;
        float tailW = rx * current.tailSize;
        float frontH = ry * current.frontSize / (1f + .60f * (current.stretch - 1f));
        float tailH = ry * current.tailSize;
        float join = Math.min(rx, ry) * Math.min(current.frontSize, current.tailSize) * 1.28f;
        float xmin = Math.max(0f, Math.min(frontX - frontW, tailX - tailW) - join - 2f);
        float xmax = Math.min(width, Math.max(frontX + frontW, tailX + tailW) + join + 2f);

        int saved = canvas.save();
        try {
            track.set(1f, Math.max(2f * density, centerY - 33f * density), width - 1f,
                    Math.min(getHeight() - 2f * density, centerY + 33f * density));
            trackOutline.rewind();
            trackOutline.addRoundRect(track, 23f * density, 23f * density, Path.Direction.CW);
            canvas.clipPath(trackOutline);
            if (Build.VERSION.SDK_INT >= 33 && gpu != null && canvas.isHardwareAccelerated()) {
                try {
                    ((Glass33) gpu).draw(canvas, this, xmin, xmax, centerY, ry,
                            frontX, frontW, frontH, tailX, tailW, tailH, join);
                    return;
                } catch (RuntimeException error) {
                    gpu = null;
                    logFallback(error);
                }
            }
            drawCanvasGlass(canvas, xmin, xmax, centerY, ry,
                    frontX, frontW, frontH, tailX, tailW, tailH, join);
        } finally {
            canvas.restoreToCount(saved);
        }
    }

    private void drawCanvasGlass(Canvas canvas, float left, float right, float centerY, float ry,
            float frontX, float frontW, float frontH, float tailX, float tailW, float tailH, float join) {
        outline.rewind();
        float cap = Math.max(frontH, tailH) + join + 1f;
        int columns = Math.max(1, (int) Math.ceil((right - left) / contourStep()));
        int count = 0;
        for (int column = 0; column <= columns; column++) {
            float x = left + (right - left) * column / columns;
            float first = capsuleDistance(x - frontX, 0, frontW, frontH);
            float second = capsuleDistance(x - tailX, 0, tailW, tailH);
            boolean inside = merge(first, second, join) <= 0f;
            if (inside) {
                if (count == 0 && column > 0) {
                    contourX[count] = left + (right - left) * (column - .5f) / columns;
                    contourY[count++] = 0f;
                }
                float lo = 0f;
                float hi = cap;
                for (int i = 0; i < 8; i++) {
                    float mid = (lo + hi) * .5f;
                    first = capsuleDistance(x - frontX, mid, frontW, frontH);
                    second = capsuleDistance(x - tailX, mid, tailW, tailH);
                    if (merge(first, second, join) <= 0f) lo = mid;
                    else hi = mid;
                }
                contourX[count] = x;
                contourY[count++] = (lo + hi) * .5f;
            }
            if (count > 0 && (!inside || column == columns)) {
                if (!inside) {
                    contourX[count] = left + (right - left) * (column - .5f) / columns;
                    contourY[count++] = 0;
                }
                outline.moveTo(contourX[0], centerY - contourY[0]);
                for (int i = 1; i < count; i++) outline.lineTo(contourX[i], centerY - contourY[i]);
                for (int i = count - 1; i >= 0; i--) outline.lineTo(contourX[i], centerY + contourY[i]);
                outline.close();
                count = 0;
            }
        }

        paint.setStyle(Paint.Style.FILL);
        paint.setColor(Color.WHITE);
        if (backdrop != null) {
            paint.setShader(background);
            canvas.drawPath(outline, paint);
        }
        paint.setShader(new LinearGradient(0, centerY - ry, 0, centerY + ry,
                new int[] {withAlpha(tint, 82), withAlpha(tint, 26), withAlpha(tint, 57)},
                new float[] {0f, .55f, 1f}, Shader.TileMode.CLAMP));
        canvas.drawPath(outline, paint);
        paint.setShader(new LinearGradient(left, centerY - ry, right, centerY + ry,
                new int[] {0xd4ffffff, withAlpha(tint, 56), withAlpha(tint, 151)},
                null, Shader.TileMode.CLAMP));
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1f, density * .65f));
        canvas.drawPath(outline, paint);
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(null);
    }

    private static int withAlpha(int rgb, int alpha) {
        return (rgb & 0x00ffffff) | (alpha << 24);
    }

    private static float capsuleDistance(float x, float y, float width, float height) {
        if (width <= .05f || height <= .05f) return 10000f;
        float radius = Math.min(width, height);
        x = Math.max(Math.abs(x) - (width - radius), 0f);
        y = Math.max(Math.abs(y) - (height - radius), 0f);
        return (float) Math.sqrt(x * x + y * y) - radius;
    }

    private static float merge(float a, float b, float join) {
        float h = Math.max(join - Math.abs(a - b), 0f);
        return Math.min(a, b) - h * h / (4f * Math.max(join, .001f));
    }

    private void logFallback(RuntimeException error) {
        if ((getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            android.util.Log.w("LiquidGlassTabs", "Using Canvas glass", error);
        }
    }

    private static final class State {
        float frontX, frontSize, tailX, tailSize, stretch;

        void set(float x, float size, float trailingX, float trailingSize, float stretchFactor) {
            frontX = x;
            frontSize = size;
            tailX = trailingX;
            tailSize = trailingSize;
            stretch = stretchFactor;
        }

        void copy(State state) {
            set(state.frontX, state.frontSize, state.tailX, state.tailSize, state.stretch);
        }

        float center(boolean front) {
            return front ? frontX : tailX;
        }

        void interpolate(State a, State b, float t) {
            set(mix(a.frontX, b.frontX, t), mix(a.frontSize, b.frontSize, t),
                    mix(a.tailX, b.tailX, t), mix(a.tailSize, b.tailSize, t),
                    mix(a.stretch, b.stretch, t));
        }

        private static float mix(float a, float b, float t) {
            return a + (b - a) * t;
        }
    }

    @TargetApi(33)
    private static final class Glass33 {
        // Original AGSL adaptation of the earlier preview's distance-field optics.
        // Reference: https://github.com/iyinchao/liquid-glass-studio
        private static final String AGSL = String.join("\n",
            "uniform shader backdrop;",
            "uniform float4 front, tail;",
            "uniform float4 settings;", // blend, thickness, density, strength
            "uniform float2 centerExclusion;", // center X and exclusion radius
            "uniform float3 tint;",
            "float capsule(float2 p, float4 lobe) {",
            "  if (min(lobe.z, lobe.w) <= .05) return 10000.;",
            "  float r = min(lobe.z, lobe.w);",
            "  return length(max(abs(p - lobe.xy) - (lobe.zw - r), 0.)) - r;",
            "}",
            "float field(float2 p) {",
            "  float a = capsule(p, front), b = capsule(p, tail);",
            "  float k = settings.x;",
            "  float h = max(k - abs(a - b), 0.);",
            "  return min(a, b) - h*h / (4. * max(k, .001));",
            "}",
            "half4 main(float2 p) {",
            "  float d = field(p);",
            "  if (d >= 1.) return half4(0.);",
            "  float ry = settings.y, density = settings.z, strength = settings.w;",
            "  float z = max(-d, 0.);",
            "  float2 e = float2(max(.75, .45*density), 0.);",
            "  float2 gradient = float2(field(p+e.xy)-field(p-e.xy), field(p+e.yx)-field(p-e.yx));",
            "  float2 n = gradient / max(length(gradient), .18*density);",
            "  float bevel = exp(-z / max(ry * .25, 1.));",
            "  float2 shift = n * (ry * strength * (.80 * bevel + .09));",
            "  half4 red = backdrop.eval(p + shift * (1. + .14*strength));",
            "  half4 green = backdrop.eval(p + shift);",
            "  half4 blue = backdrop.eval(p + shift * (1. - .14*strength));",
            "  float sampleWeight = 1.;",
            "  if (centerExclusion.y > 0.) {",
            "    float nearest = min(abs(p.x-centerExclusion.x),",
            "                        abs(p.x+shift.x-centerExclusion.x));",
            "    sampleWeight = smoothstep(centerExclusion.y, centerExclusion.y+5.*density, nearest);",
            "  }",
            "  float light = dot(n, float2(-.52, -.854));",
            "  float spec = pow(max(light, 0.), 4.) + .55 * pow(max(-light, 0.), 9.);",
            "  float rim = exp(-z / max(.95*density, ry*.075));",
            "  float glaze = .07 + .10*bevel + rim*(.16 + .46*spec);",
            "  float3 reflection = mix(tint, float3(1.), clamp(rim*spec, 0., .86));",
            "  float base = sampleWeight * (1.-glaze);",
            "  float3 rgb = float3(red.r,green.g,blue.b)*base + reflection*glaze;",
            "  float a = green.a*base + glaze;",
            "  float innerRim = exp(-abs(z - 2.0*density) / max(density, .7));",
            "  rgb *= 1. - innerRim * (.035 + .072 * max(-light, 0.));",
            "  float clearGlass = mix(.72, .94, min(1., rim));",
            "  return half4(clamp(rgb, 0., a), a) * (clearGlass * (1.-smoothstep(-.7, 1., d)));",
            "}");

        private final RuntimeShader shader = new RuntimeShader(AGSL);

        void draw(Canvas canvas, LiquidGlassTabIndicator owner, float left, float right,
                float y, float ry, float x, float w, float h, float tx, float tw, float th, float join) {
            shader.setInputShader("backdrop", owner.background);
            shader.setFloatUniform("front", x, y, w, h);
            shader.setFloatUniform("tail", tx, y, tw, th);
            shader.setFloatUniform("settings", join, ry, owner.density, owner.refraction);
            shader.setFloatUniform("centerExclusion", owner.getWidth() * .5f,
                    owner.centerExclusionDp * owner.density);
            shader.setFloatUniform("tint", Color.red(owner.tint) / 255f,
                    Color.green(owner.tint) / 255f, Color.blue(owner.tint) / 255f);
            owner.paint.setColor(Color.WHITE);
            owner.paint.setShader(shader);
            float vertical = Math.max(h, th) + join + 2f;
            canvas.drawRect(left, Math.max(0f, y - vertical),
                    right, Math.min(owner.getHeight(), y + vertical), owner.paint);
            owner.paint.setShader(null);
        }
    }
}
