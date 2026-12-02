package com.routeflow.footprint;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.SurfaceTexture;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLES20;
import android.opengl.GLUtils;
import android.os.Build;
import android.util.Log;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.charset.StandardCharsets;

/** Native GLES surface. The card provides the independently drawn background and labels. */
final class FootprintGlobeView extends TextureView implements TextureView.SurfaceTextureListener {
    static final String ASSETS = "routeflow_footprint/";
    private static final double TURN = Math.PI * 2.0;
    private static final double SECONDS_PER_TURN = 105.0;
    private static final int MAX_RENDER_EDGE = 900;

    private volatile Session current;
    private volatile boolean dark;
    private volatile boolean hostActive = true;
    private volatile boolean visible;
    private volatile boolean allowMotion = true;
    private volatile boolean ready;
    private volatile boolean frameReady;
    private volatile double elapsed;
    private final Runnable onReadyChanged;

    FootprintGlobeView(Context context, Runnable onReadyChanged) {
        super(context);
        this.onReadyChanged = onReadyChanged;
        setOpaque(false);
        // The card's own artwork is visible until a fresh GL frame arrives.
        // This hides the stale TextureView buffer when returning from recents.
        setAlpha(0f);
        setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        setSurfaceTextureListener(this);
    }

    boolean hasFrame() { return ready; }

    void setDark(boolean value) {
        dark = value;
        wake();
    }

    void setHostActive(boolean value) {
        hostActive = value;
        // A host resume is also a render resume even when the compositor did
        // not deliver a fresh visibility callback (some WebView/Activity
        // combinations coalesce it while backgrounded).
        if (value) visible = true;
        wake();
    }

    void refreshMotionSetting() {
        allowMotion = Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled();
        wake();
    }

    @Override public void onVisibilityAggregated(boolean isVisible) {
        super.onVisibilityAggregated(isVisible);
        visible = isVisible;
        if (isVisible) {
            if (!frameReady) setAlpha(0f);
            refreshMotionSetting();
        }
        // Keep the last synchronized frame when the host is backgrounded.
        // The Activity pauses the render thread separately; the static card
        // artwork and this globe therefore freeze on the same frame instead
        // of one stale layer being hidden or left running.
        wake();
    }

    private void wake() {
        Session session = current;
        if (session != null) session.signal();
    }

    private void publishReady(Session session, boolean hasImage) {
        post(() -> {
            if (current != session) return;
            ready = hasImage;
            onReadyChanged.run();
        });
    }

    private void publishFrame(Session session) {
        post(() -> {
            if (current != session) return;
            // Always publish the latest complete swap. Backgrounding pauses
            // the thread through hostActive instead of hiding this layer.
            setAlpha(1f);
        });
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture texture, int width, int height) {
        Session session = new Session(texture, width, height);
        current = session;
        ready = false;
        frameReady = false;
        setAlpha(0f);
        onReadyChanged.run();
        session.start();
    }

    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture texture, int width, int height) {
        Session session = current;
        if (session != null) session.resize(width, height);
    }

    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture texture) {
        Session session = current;
        current = null;
        ready = false;
        onReadyChanged.run();
        if (session == null) return true;
        session.returnTextureAfterEglCloses();
        return false;
    }

    @Override public void onSurfaceTextureUpdated(SurfaceTexture texture) { }

    private final class Session extends Thread {
        private final SurfaceTexture texture;
        private final Object lock = new Object();
        private int width;
        private int height;
        private int revision;
        private boolean done;
        private boolean ownsTexture;
        private volatile boolean stopping;
        private EGLDisplay display = EGL14.EGL_NO_DISPLAY;
        private EGLContext context = EGL14.EGL_NO_CONTEXT;
        private EGLSurface eglSurface = EGL14.EGL_NO_SURFACE;
        private Surface surface;
        private int program;
        private int sizeUniform, tiltUniform, lightingUniform, referenceUniform, turnUniform, rotationUniform;

        Session(SurfaceTexture texture, int width, int height) {
            super("RouteflowFootprintGles");
            this.texture = texture;
            this.width = width;
            this.height = height;
        }

        void signal() {
            synchronized (lock) { revision++; lock.notifyAll(); }
        }

        void resize(int width, int height) {
            synchronized (lock) {
                this.width = width;
                this.height = height;
                revision++;
                lock.notifyAll();
            }
        }

        void returnTextureAfterEglCloses() {
            synchronized (lock) {
                stopping = true;
                ownsTexture = true;
                if (done) texture.release();
                lock.notifyAll();
            }
        }

        @Override public void run() {
            try {
                startEgl();
                configureProgram(getContext().getAssets());
                renderFrames();
            } catch (Exception error) {
                Log.w("RouteflowFootprint", "Native globe unavailable; keeping its static artwork.", error);
                publishReady(this, false);
            } finally {
                releaseEgl();
                synchronized (lock) {
                    done = true;
                    if (ownsTexture) texture.release();
                }
            }
        }

        private void startEgl() {
            display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
            int[] version = new int[2];
            require(display != EGL14.EGL_NO_DISPLAY &&
                EGL14.eglInitialize(display, version, 0, version, 1), "eglInitialize");
            int[] requested = {
                EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT,
                EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
                EGL14.EGL_NONE
            };
            EGLConfig[] config = new EGLConfig[1];
            int[] count = new int[1];
            require(EGL14.eglChooseConfig(display, requested, 0, config, 0, 1, count, 0) &&
                count[0] > 0, "eglChooseConfig");
            context = EGL14.eglCreateContext(display, config[0], EGL14.EGL_NO_CONTEXT,
                new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
            require(context != EGL14.EGL_NO_CONTEXT, "eglCreateContext");
            surface = new Surface(texture);
            eglSurface = EGL14.eglCreateWindowSurface(display, config[0], surface, new int[]{EGL14.EGL_NONE}, 0);
            require(eglSurface != EGL14.EGL_NO_SURFACE &&
                EGL14.eglMakeCurrent(display, eglSurface, eglSurface, context), "eglMakeCurrent");
            EGL14.eglSwapInterval(display, 1);
        }

        private void configureProgram(AssetManager assets) throws IOException {
            int vert = shader(GLES20.GL_VERTEX_SHADER, read(assets, "globe.vert"));
            int frag = shader(GLES20.GL_FRAGMENT_SHADER, read(assets, "globe.frag"));
            program = GLES20.glCreateProgram();
            GLES20.glAttachShader(program, vert);
            GLES20.glAttachShader(program, frag);
            GLES20.glLinkProgram(program);
            GLES20.glDeleteShader(vert);
            GLES20.glDeleteShader(frag);
            int[] status = new int[1];
            GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, status, 0);
            if (status[0] == 0) throw new IllegalStateException(GLES20.glGetProgramInfoLog(program));
            GLES20.glUseProgram(program);

            int[] buffer = new int[1];
            GLES20.glGenBuffers(1, buffer, 0);
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, buffer[0]);
            FloatBuffer vertices = ByteBuffer.allocateDirect(24).order(ByteOrder.nativeOrder()).asFloatBuffer();
            vertices.put(new float[]{-1f,-1f, 3f,-1f, -1f,3f}).position(0);
            GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, 24, vertices, GLES20.GL_STATIC_DRAW);
            int corner = GLES20.glGetAttribLocation(program, "corner");
            GLES20.glEnableVertexAttribArray(corner);
            GLES20.glVertexAttribPointer(corner, 2, GLES20.GL_FLOAT, false, 0, 0);

            upload(assets,0,"earth-blue-marble-2k.jpg","earth",true);
            upload(assets,1,"earth-night-lights.jpg","nightLights",true);
            upload(assets,2,"space-artwork.png","artwork",false);
            GLES20.glUniform1i(uniform("hasNightLights"),1);
            sizeUniform = uniform("size");
            tiltUniform = uniform("tilt");
            lightingUniform = uniform("spaceLighting");
            referenceUniform = uniform("referenceFrame");
            turnUniform = uniform("referenceTurn");
            rotationUniform = uniform("rotation");
            GLES20.glClearColor(0,0,0,0);
        }

        private void renderFrames() throws InterruptedException {
            boolean first = true;
            long previous = 0;
            int presentedRevision = -1, bufferWidth = 0, bufferHeight = 0;
            while (!stopping && current == this) {
                int requestedWidth, requestedHeight, snapshot;
                boolean animate;
                synchronized (lock) {
                    while (!stopping && (!visible || !hostActive ||
                            (!allowMotion && revision == presentedRevision))) {
                        previous = 0;
                        lock.wait();
                    }
                    if (stopping) break;
                    requestedWidth = Math.max(1, width);
                    requestedHeight = Math.max(1, height);
                    animate = allowMotion;
                    snapshot = revision;
                }
                float scale = Math.min(1f, MAX_RENDER_EDGE / (float)Math.max(requestedWidth, requestedHeight));
                int renderWidth = Math.max(1,Math.round(requestedWidth * scale));
                int renderHeight = Math.max(1,Math.round(requestedHeight * scale));
                if (renderWidth != bufferWidth || renderHeight != bufferHeight) {
                    texture.setDefaultBufferSize(renderWidth, renderHeight);
                    bufferWidth = renderWidth;
                    bufferHeight = renderHeight;
                }
                long now = System.nanoTime();
                if (animate && previous != 0L) elapsed += (now - previous) / 1_000_000_000.0;
                previous = animate ? now : 0L;
                paint(bufferWidth, bufferHeight);
                require(EGL14.eglSwapBuffers(display, eglSurface), "eglSwapBuffers");
                if (first) {
                    first = false;
                    publishReady(this, true);
                }
                if (!frameReady) {
                    frameReady = true;
                    publishFrame(this);
                }
                presentedRevision = snapshot;
                long remaining = 33_000_000L - (System.nanoTime() - now);
                if (animate && remaining > 0) {
                    synchronized (lock) {
                        if (!stopping && revision == snapshot) {
                            lock.wait(remaining / 1_000_000L, (int)(remaining % 1_000_000L));
                        }
                    }
                }
            }
        }

        private void paint(int width, int height) {
            boolean night = dark;
            double phase = TURN*(elapsed % SECONDS_PER_TURN)/SECONDS_PER_TURN;
            double cloudPeriod = SECONDS_PER_TURN/1.026;
            double cloudPhase = TURN*(elapsed % cloudPeriod)/cloudPeriod;
            float longitude = night ? 1.97f : .12f;
            GLES20.glViewport(0,0,width,height);
            GLES20.glUniform2f(sizeUniform,width,height);
            GLES20.glUniform1f(tiltUniform,night ? .35f : .18f);
            GLES20.glUniform1f(lightingUniform,night ? 1f : 0f);
            GLES20.glUniform1i(referenceUniform,night ? 1 : 0);
            GLES20.glUniform1f(turnUniform,(float)(phase > Math.PI ? TURN-phase : -phase));
            GLES20.glUniform2f(rotationUniform,(float)(-1.48+longitude-phase),(float)(-1.58+longitude-cloudPhase));
            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES,0,3);
        }

        private void upload(AssetManager assets, int unit, String name, String sampler, boolean repeat) throws IOException {
            int[] id = new int[1];
            GLES20.glGenTextures(1, id, 0);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0 + unit);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,id[0]);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_S,
                repeat ? GLES20.GL_REPEAT : GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_T,GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MIN_FILTER,GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MAG_FILTER,GLES20.GL_LINEAR);
            try (InputStream stream = assets.open(ASSETS + name)) {
                Bitmap bitmap = BitmapFactory.decodeStream(stream);
                if (bitmap == null) throw new IOException("Unable to decode " + name);
                try { GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,bitmap,0); }
                finally { bitmap.recycle(); }
            }
            GLES20.glUniform1i(uniform(sampler),unit);
            if (GLES20.glGetError() != GLES20.GL_NO_ERROR) throw new IOException("Unable to upload " + name);
        }

        private int uniform(String name) { return GLES20.glGetUniformLocation(program,name); }

        private void releaseEgl() {
            if (display != EGL14.EGL_NO_DISPLAY) {
                EGL14.eglMakeCurrent(display,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_CONTEXT);
                if (eglSurface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display,eglSurface);
                if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display,context);
                EGL14.eglReleaseThread();
                EGL14.eglTerminate(display);
            }
            if (surface != null) surface.release();
        }
    }

    private static int shader(int type, String source) {
        int id = GLES20.glCreateShader(type);
        GLES20.glShaderSource(id,source);
        GLES20.glCompileShader(id);
        int[] status = new int[1];
        GLES20.glGetShaderiv(id,GLES20.GL_COMPILE_STATUS,status,0);
        if (status[0] == 0) {
            String details = GLES20.glGetShaderInfoLog(id);
            GLES20.glDeleteShader(id);
            throw new IllegalStateException(details);
        }
        return id;
    }

    private static String read(AssetManager assets, String name) throws IOException {
        try (InputStream stream = assets.open(ASSETS + name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] bytes = new byte[4096];
            int n;
            while ((n = stream.read(bytes)) != -1) out.write(bytes,0,n);
            return new String(out.toByteArray(),StandardCharsets.UTF_8);
        }
    }

    private static void require(boolean success, String operation) {
        if (!success) throw new IllegalStateException(operation + " failed, EGL error 0x" +
            Integer.toHexString(EGL14.eglGetError()));
    }
}
