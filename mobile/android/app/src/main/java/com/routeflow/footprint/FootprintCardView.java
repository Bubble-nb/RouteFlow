package com.routeflow.footprint;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.util.AttributeSet;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.widget.FrameLayout;

import java.io.IOException;
import java.io.InputStream;
import java.text.NumberFormat;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Routeflow footprint card. Supply profile data from the app rather than
 * from artwork. In XML, leave height as wrap_content to use the final 1.99:1 slot.
 */
public final class FootprintCardView extends FrameLayout {
    public static final double ASPECT_RATIO = 1.99;
    private static final float STATS_START = .704f;
    private static final ExecutorService IMAGE_IO = Executors.newSingleThreadExecutor();

    public enum Theme { SYSTEM, LIGHT, DARK }

    private final Typeface regularTypeface;
    private final Typeface mediumTypeface;
    private final Artwork backdrop;
    private final FootprintGlobeView globe;
    private final Labels labels;
    private Theme theme = Theme.SYSTEM;
    private boolean dark;
    private Bitmap spaceArtwork;
    private Bitmap lightFallback;
    private String distanceText = "0.0";
    private final String[] counts = {"0","0","0"};
    private final String[] statNames = {"旅程","城市","地点"};
    private final NumberFormat distanceFormat = NumberFormat.getNumberInstance(Locale.CHINA);
    private final NumberFormat countFormat = NumberFormat.getIntegerInstance(Locale.CHINA);
    private final float density;

    public FootprintCardView(Context context) { this(context,null); }
    public FootprintCardView(Context context, AttributeSet attrs) { this(context,attrs,0); }

    public FootprintCardView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context,attrs,defStyleAttr);
        density = getResources().getDisplayMetrics().density;
        Typeface regular = Typeface.create("sans-serif", Typeface.NORMAL);
        Typeface medium = Typeface.create("sans-serif-medium", Typeface.NORMAL);
        try {
            Typeface wenkai = Typeface.createFromAsset(
                    context.getAssets(), "fonts/routeflow-card-wenkai.ttf");
            regular = wenkai;
            medium = wenkai;
        } catch (RuntimeException ignored) {
            // Keep the platform faces if the bundled card subset is missing.
        }
        regularTypeface = regular;
        mediumTypeface = medium;
        distanceFormat.setMinimumFractionDigits(1);
        distanceFormat.setMaximumFractionDigits(1);
        backdrop = new Artwork(context);
        globe = new FootprintGlobeView(context,backdrop::invalidate);
        labels = new Labels(context);
        addView(backdrop,new LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT));
        addView(globe,new LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT));
        addView(labels,new LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT));
        setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        setClipToOutline(true);
        setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View view, Outline outline) {
                outline.setRoundRect(0,0,view.getWidth(),view.getHeight(),radius(view.getWidth()));
            }
        });
        refreshTheme();
        setData(0,0,0,0);
        IMAGE_IO.execute(() -> {
            Bitmap artwork = decode("space-artwork.png");
            Bitmap fallback = decode("earth-fallback.png");
            post(() -> {
                spaceArtwork = artwork;
                lightFallback = fallback;
                backdrop.invalidate();
            });
        });
    }

    /** Call on the UI thread whenever the profile's backing values change. */
    public void setData(double distanceKm, long journeys, long cities, long places) {
        if (Double.isNaN(distanceKm) || Double.isInfinite(distanceKm)) distanceKm = 0;
        distanceText = distanceFormat.format(Math.max(0,distanceKm));
        counts[0] = countFormat.format(Math.max(0,journeys));
        counts[1] = countFormat.format(Math.max(0,cities));
        counts[2] = countFormat.format(Math.max(0,places));
        setContentDescription("足迹，" + distanceText + " 公里；旅程 " + counts[0] +
            "，城市 " + counts[1] + "，地点 " + counts[2]);
        labels.invalidate();
    }

    /** Call on the UI thread. SYSTEM follows the Android configuration. */
    public void setTheme(Theme theme) {
        this.theme = theme == null ? Theme.SYSTEM : theme;
        refreshTheme();
    }

    private boolean renderingActive = true;

    /** Optional for tabs whose visibility is managed by the host outside the View tree. */
    public void setRenderingActive(boolean active) {
        if (active) {
            globe.refreshMotionSetting();
            if (!renderingActive) {
                // Every layer resumes against the same layout/theme snapshot.
                backdrop.invalidate();
                labels.invalidate();
            }
        }
        renderingActive = active;
        globe.setHostActive(active);
    }

    @Override protected void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        refreshTheme();
        globe.refreshMotionSetting();
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int measuredWidth = resolveSize(Math.round(348*density),widthSpec);
        if (MeasureSpec.getMode(widthSpec) != MeasureSpec.UNSPECIFIED) {
            measuredWidth = MeasureSpec.getSize(widthSpec);
        }
        int measuredHeight = resolveSize((int)Math.round(measuredWidth/ASPECT_RATIO),heightSpec);
        super.onMeasure(MeasureSpec.makeMeasureSpec(measuredWidth,MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(measuredHeight,MeasureSpec.EXACTLY));
    }

    @Override protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w,h,oldw,oldh);
        invalidateOutline();
    }

    private float radius(float width) { return clamp(width*.0796f,20*density,34*density); }

    private void refreshTheme() {
        int systemMode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        dark = theme == Theme.DARK || (theme == Theme.SYSTEM && systemMode == Configuration.UI_MODE_NIGHT_YES);
        globe.setDark(dark);
        backdrop.invalidate();
        labels.invalidate();
    }

    private Bitmap decode(String name) {
        try (InputStream stream = getContext().getAssets().open(FootprintGlobeView.ASSETS + name)) {
            return BitmapFactory.decodeStream(stream);
        } catch (IOException ignored) { return null; }
    }

    private final class Artwork extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final RectF target = new RectF();
        private Shader light;
        Artwork(Context context) { super(context); setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO); }

        @Override protected void onSizeChanged(int w,int h,int oldw,int oldh) {
            light = new LinearGradient(0,0,w,h,new int[]{0xfff5fbff,0xffe8f4fc,0xffd6eaf7},
                new float[]{.04f,.53f,1f},Shader.TileMode.CLAMP);
        }

        @Override protected void onDraw(Canvas canvas) {
            float w = getWidth(), h = getHeight();
            if (dark) {
                canvas.drawColor(0xff081629);
                if (spaceArtwork == null) return;
                float scale = Math.max(2.4202f*h,1.53f*w)/1774f;
                target.set(0,-3*scale,1208*scale,542*scale);
                int saved = canvas.save();
                canvas.clipRect(0,0,w,h*STATS_START);
                canvas.drawBitmap(spaceArtwork,null,target,paint);
                canvas.restoreToCount(saved);
                return;
            }
            paint.setShader(light);
            canvas.drawRect(0,0,w,h,paint);
            paint.setShader(null);
            if (!globe.hasFrame() && lightFallback != null) {
                target.set(w*.30f,-.22f*h,w*.30f+2.4f*h,2.18f*h);
                int saved = canvas.save();
                canvas.clipRect(w*.34f,0,w,h);
                canvas.drawBitmap(lightFallback,null,target,paint);
                canvas.restoreToCount(saved);
            }
        }
    }

    private final class Labels extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF frame = new RectF();
        private final Path steps = new Path();
        private Shader darkStats;
        Labels(Context context) {
            super(context);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        @Override protected void onSizeChanged(int w,int h,int oldw,int oldh) {
            darkStats = new LinearGradient(0,h*STATS_START,w,h,
                new int[]{0xff101e37,0xff142a49,0xff08172a},
                new float[]{0f,.55f,1f},Shader.TileMode.CLAMP);
        }

        @Override protected void onDraw(Canvas canvas) {
            float w = getWidth(), h = getHeight();
            float dividerY = h*STATS_START;
            paint.setStyle(Paint.Style.FILL);
            paint.setShader(dark ? darkStats : null);
            paint.setColor(dark ? Color.WHITE : 0x9dedf8fd);
            canvas.drawRect(0,dividerY,w,h,paint);
            paint.setShader(null);
            paint.setColor(dark ? 0x478db8f3 : 0x67ffffff);
            canvas.drawRect(0,dividerY,w,dividerY+1,paint);

            float small = clamp(w*.034f,11*density,13*density);
            float number = clamp(w*.056f,16*density,22*density);
            float rowCenter = (dividerY+h)*.5f;
            float statTitleY = rowCenter-4*density;
            float statNumberY = rowCenter+16*density;
            for (int i=0;i<3;i++) {
                float center = w*(i+.5f)/3f;
                if (i>0) {
                    paint.setColor(dark ? 0x399ebce0 : 0x267697b3);
                    canvas.drawRect(w*i/3f,dividerY+8*density,w*i/3f+1,h-8*density,paint);
                }
                text(canvas,statNames[i],center,statTitleY,small,
                    dark ? 0xffb4c5db : 0xff456071,Paint.Align.CENTER,regularTypeface);
                text(canvas,counts[i],center,statNumberY,number,
                    dark ? 0xfff7f9ff : 0xff172b3a,Paint.Align.CENTER,mediumTypeface);
            }

            float x = w*.065f, titleY = h*.165f, distanceY = h*.50f;
            int primary = dark ? 0xfff3f6ff : 0xff172b3a;
            drawIcon(canvas,x,titleY-11*density,primary);
            text(canvas,"足迹",x+23*density,titleY,clamp(w*.040f,13*density,17*density),
                primary,Paint.Align.LEFT,mediumTypeface);
            float distanceSize = clamp(w*.122f,29*density,49*density);
            text(canvas,distanceText,x,distanceY,distanceSize,primary,Paint.Align.LEFT,regularTypeface);
            float unitX = x+paint.measureText(distanceText)+7*density;
            text(canvas,"公里",unitX,distanceY,small,dark ? 0xffc4d0e2 : primary,Paint.Align.LEFT,regularTypeface);

            frame.set(.5f,.5f,w-.5f,h-.5f);
            paint.setColor(dark ? 0x5591add2 : 0x60ffffff);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1);
            canvas.drawRoundRect(frame,radius(w),radius(w),paint);
            paint.setStyle(Paint.Style.FILL);
        }

        private void text(Canvas canvas,String text,float x,float y,float size,int color,Paint.Align align,Typeface font) {
            paint.setTextAlign(align);
            paint.setTypeface(font);
            paint.setTextSize(size);
            paint.setColor(color);
            canvas.drawText(text,x,y,paint);
        }

        private void drawIcon(Canvas canvas,float x,float y,int color) {
            int saved = canvas.save();
            canvas.translate(x,y);
            canvas.scale(density,density);
            paint.setColor(color);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.35f);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
            canvas.drawCircle(8,1.8f,1.35f,paint);
            steps.reset();
            steps.moveTo(4,14); steps.lineTo(5.7f,8); steps.lineTo(8,5); steps.lineTo(9.6f,9.5f);
            steps.moveTo(5.7f,8); steps.lineTo(7.7f,10.3f); steps.lineTo(8.4f,14);
            steps.moveTo(5.5f,5); steps.lineTo(4.4f,8);
            canvas.drawPath(steps,paint);
            paint.setStyle(Paint.Style.FILL);
            canvas.restoreToCount(saved);
        }
    }

    private static float clamp(float value,float min,float max) { return Math.max(min,Math.min(max,value)); }
}
