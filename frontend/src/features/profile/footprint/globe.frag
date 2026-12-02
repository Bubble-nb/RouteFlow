precision highp float;
    uniform vec2 size;
    uniform vec2 rotation;
    uniform float tilt;
    uniform float spaceLighting;
    uniform sampler2D earth;
    uniform sampler2D nightLights;
    uniform bool hasNightLights;
    uniform bool referenceFrame;
    uniform float referenceTurn;
    uniform sampler2D artwork;
    const vec2 artworkSize = vec2(1774.0,887.0);
    const vec2 artworkCenter = vec2(1501.36,709.58);
    const float artworkRadius = 643.0;
    const vec2 artOrigin = vec2(510.0,72.0);
    const vec2 artSize = vec2(1208.0,545.0);
    float artworkLimb(float y) {
      if (y <= 74.0) return mix(1440.0,1419.0,(y-72.0)/2.0);
if (y <= 78.0) return mix(1419.0,1399.0,(y-74.0)/4.0);
if (y <= 90.0) return mix(1399.0,1347.0,(y-78.0)/12.0);
if (y <= 110.0) return mix(1347.0,1285.0,(y-90.0)/20.0);
if (y <= 140.0) return mix(1285.0,1217.0,(y-110.0)/30.0);
if (y <= 170.0) return mix(1217.0,1163.0,(y-140.0)/30.0);
if (y <= 200.0) return mix(1163.0,1118.0,(y-170.0)/30.0);
if (y <= 240.0) return mix(1118.0,1069.0,(y-200.0)/40.0);
if (y <= 280.0) return mix(1069.0,1028.0,(y-240.0)/40.0);
if (y <= 320.0) return mix(1028.0,994.0,(y-280.0)/40.0);
if (y <= 360.0) return mix(994.0,966.0,(y-320.0)/40.0);
if (y <= 400.0) return mix(966.0,941.0,(y-360.0)/40.0);
if (y <= 440.0) return mix(941.0,921.0,(y-400.0)/40.0);
if (y <= 480.0) return mix(921.0,904.0,(y-440.0)/40.0);
if (y <= 520.0) return mix(904.0,890.0,(y-480.0)/40.0);
if (y <= 560.0) return mix(890.0,880.0,(y-520.0)/40.0);
if (y <= 600.0) return mix(880.0,874.0,(y-560.0)/40.0);
if (y <= 617.0) return mix(874.0,872.0,(y-600.0)/17.0);
      return 872.0;
    }
    float cardDistance(vec2 pixel) {
      vec2 corner = abs(pixel-vec2(887.0,438.5))-vec2(831.0,366.5)+89.0;
      return length(max(corner,0.0))+min(max(corner.x,corner.y),0.0)-89.0;
    }
    float artworkMask(vec2 pixel) {
      return smoothstep(2.0,14.0,pixel.x-artworkLimb(pixel.y)) *
             smoothstep(1.5,5.0,-cardDistance(pixel)) *
             (1.0-smoothstep(606.0,616.0,pixel.y));
    }
    vec3 artworkNormal(vec3 n, float turnAngle) {
      float c = cos(tilt), s = sin(tilt);
      vec3 aligned = vec3(n.x,c*n.y+s*n.z,-s*n.y+c*n.z);
      float a = cos(turnAngle), b = sin(turnAngle);
      vec3 spun = vec3(a*aligned.x+b*aligned.z,aligned.y,-b*aligned.x+a*aligned.z);
      return vec3(spun.x,c*spun.y-s*spun.z,s*spun.y+c*spun.z);
    }

    // Ray intersections use an orthographic camera and concentric spheres.
    vec3 direction(vec3 n, float angle) {
      n = vec3(n.x, cos(tilt)*n.y + sin(tilt)*n.z,
                   -sin(tilt)*n.y + cos(tilt)*n.z);
      return vec3(cos(angle)*n.x + sin(angle)*n.z, n.y,
                  -sin(angle)*n.x + cos(angle)*n.z);
    }
    float hash(vec3 p) {
      p = fract(p * 0.3183099 + 0.1) * 17.0;
      return fract(p.x * p.y * p.z * (p.x+p.y+p.z));
    }
    float noise(vec3 p) {
      vec3 i = floor(p), f = fract(p);
      f = f*f*(3.0-2.0*f);
      return mix(
        mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
            mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
        mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
            mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
    }
    void main() {
      float pixel = 2.10 / (2.40 * size.y);
      vec2 screen = vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
      vec2 p = (gl_FragCoord.xy - vec2(0.30*size.x + 1.20*size.y,0.02*size.y))*pixel;
      vec2 artworkPixel = vec2(0.0);
      float targetMask = 0.0;
      if (referenceFrame) {
        if (screen.y >= size.y*0.704) discard;
        float artScale = max(2.4202*size.y,1.53*size.x)/1774.0;
        artworkPixel = vec2(510.0,75.0)+screen/artScale;
        if (artworkPixel.y < 73.5 || artworkPixel.y > 616.0 || artworkPixel.x < 872.0) discard;
        targetMask = artworkMask(artworkPixel);
        if (targetMask <= 0.0) discard;
        p = (artworkPixel-artworkCenter)*vec2(1.0,-1.0)/artworkRadius;
        pixel = 1.8/artScale/artworkRadius;
      }
      float radius = length(p);
      if (radius > 1.041) discard;
      float coverage = 1.0-smoothstep(1.0-pixel,1.0+pixel,radius);
      vec3 sun = normalize(mix(vec3(-0.56,0.65,0.75),vec3(-0.84,0.39,-0.27),spaceLighting));
      vec3 n = normalize(vec3(p,sqrt(max(0.0,1.0-dot(p,p)))));
      vec3 ground = direction(n, rotation.x);
      vec2 uv = vec2(0.5+atan(ground.x,ground.z)/6.2831853,
                     0.5-asin(clamp(ground.y,-1.0,1.0))/3.1415927);
      vec3 albedo = texture2D(earth, uv).rgb;
      float luminance = dot(albedo, vec3(0.2126,0.7152,0.0722));
      float water = (1.0-smoothstep(0.019,0.115,luminance)) *
                    smoothstep(-0.005,0.018,albedo.b-albedo.r);
      vec3 land = mix(pow(albedo,vec3(0.81)),vec3(pow(luminance,0.81)),0.17);
      // Keep persistent ice visible as muted terrain rather than bright white.
      float chroma = max(albedo.r,max(albedo.g,albedo.b))-min(albedo.r,min(albedo.g,albedo.b));
      float ice = smoothstep(0.54,0.83,luminance) * (1.0-smoothstep(0.08,0.23,chroma));
      land = mix(land,land*vec3(0.53,0.62,0.65),ice);
      vec3 sea = mix(vec3(0.155,0.339,0.538),vec3(0.043,0.145,0.325),spaceLighting)
                 + albedo * vec3(0.6,0.63,0.53);
      float incidence = dot(n,sun);
      float daylight = mix(smoothstep(-0.58,0.93,incidence),smoothstep(-0.29,0.57,incidence),spaceLighting);
      vec3 color = mix(land,sea,water) * mix(0.62,1.09,daylight);
      vec3 nightSurface = color*vec3(0.16,0.31,0.56)+vec3(0.017,0.039,0.075);
      color = mix(color,mix(nightSurface,color*1.13,daylight),spaceLighting);
      float gloss = pow(max(0.0,dot(n,normalize(sun+vec3(0,0,1)))), 20.0);
      color += vec3(0.09,0.13,0.15)*gloss*water*mix(1.0,0.28,spaceLighting);
      // A broad, sunlit ocean shoulder behind the brighter atmospheric edge.
      float grazing = 1.0-max(0.0,n.z);
      float oceanSheen = pow(grazing,1.65)*daylight*water*spaceLighting;
      color = mix(color,vec3(0.095,0.40,0.82),oceanSheen*0.67);
      float extraCityLights = 0.0;
      if (spaceLighting > 0.0 && hasNightLights) {
        // Sampling with the surface UVs makes the lights rotate with the continents.
        float observed = texture2D(nightLights,uv).r;
        float darkness = 1.0-smoothstep(-0.24,0.29,incidence);
        float signal = pow(smoothstep(0.045,0.86,observed),0.72);
        color += vec3(1.0,0.63,0.29)*signal*darkness*0.91;
        if (referenceFrame) {
          float edge = artworkLimb(artworkPixel.y);
          float across = (artworkPixel.x-edge)/(1718.0-edge);
          float reach = smoothstep(0.26,0.41,across);
          float twilight = reach*(1.0-smoothstep(0.33,0.90,incidence));
          extraCityLights = signal*max(0.0,twilight-darkness)*0.67;
        }
      }

      vec3 shell = vec3(p,sqrt(max(0.0,1.012*1.012-dot(p,p))))/1.012;
      vec3 cloud = direction(shell, rotation.y);
      vec3 drift = cloud*vec3(9.0,15.0,9.0) + 1.65*noise(cloud*6.0+7.0);
      float density = 0.55*noise(drift) + 0.27*noise(drift*2.25)
                    + 0.12*noise(drift*4.6) + 0.06*noise(drift*9.1);
      float cloudAlpha = smoothstep(0.49,0.76,density)*0.32;
      vec3 cloudShadow = mix(vec3(0.62,0.71,0.80),vec3(0.12,0.21,0.40),spaceLighting);
      vec3 cloudDay = mix(vec3(0.95,0.97,0.98),vec3(0.90,0.94,0.98),spaceLighting);
      color = mix(color,mix(cloudShadow,cloudDay,daylight),cloudAlpha);

      float rim = pow(grazing,3.3);
      float scattering = mix(0.10*daylight+rim*(0.22+0.26*daylight),
                             0.045*daylight+rim*(0.043+0.20*daylight),spaceLighting);
      color = mix(color,vec3(0.69,0.85,0.97),scattering);
      float brightLimb = pow(grazing,4.8)*daylight*spaceLighting;
      color = mix(color,vec3(0.69,0.89,1.0),0.97*brightLimb);
      float haze = 0.29*exp(-max(0.0,radius-1.0)*112.0)
                 *(1.0-smoothstep(1.016,1.041,radius))*mix(1.0,0.72+0.45*daylight,spaceLighting);
      float alpha = coverage + (1.0-coverage)*haze;
      vec3 rgb = mix(vec3(0.69,0.85,0.98),color,coverage/max(alpha,0.001));
      if (referenceFrame) {
        // Back-project the reference's visible surface onto the rotating sphere.
        vec3 previous = artworkNormal(n,referenceTurn);
        vec2 samplePixel = artworkCenter+vec2(previous.x,-previous.y)*artworkRadius;
        float inside = -cardDistance(samplePixel);
        float starting = smoothstep(0.0,0.23,abs(referenceTurn));
        float blendToSatellite = smoothstep(0.10,0.78,abs(referenceTurn));
        // Keep the baked rim at its original edge; never drag it across the surface.
        float sourceRim = samplePixel.x-artworkLimb(samplePixel.y);
        float surfaceOnly = smoothstep(12.0+45.0*starting,33.0+56.0*starting,sourceRim);
        float confidence = smoothstep(0.008,0.098,previous.z) *
                           smoothstep(0.0,14.0,min(inside-4.0,612.0-samplePixel.y)) *
                           surfaceOnly *
                           (1.0-0.78*blendToSatellite);
        vec3 photographed = texture2D(artwork,(samplePixel-artOrigin)/artSize).rgb;
        float originalDay = smoothstep(-0.29,0.57,dot(previous,sun));
        float relativeExposure = clamp((0.38+daylight)/(0.38+originalDay),0.48,1.55);
        photographed *= relativeExposure;
        rgb = mix(rgb,photographed,confidence);
        rgb += vec3(1.0,0.66,0.36)*extraCityLights;
        float horizon = pow(grazing,3.9)*daylight;
        rgb += vec3(0.035,0.125,0.27)*horizon*starting*
               (0.56+0.44*cos(referenceTurn+0.55));
        float mask = targetMask*coverage*mix(smoothstep(0.0,0.08,abs(referenceTurn)),1.0,confidence);
        gl_FragColor = vec4(clamp(rgb,0.0,1.0)*mask,mask);
        return;
      }
      float x = screen.x/size.x;
      alpha *= smoothstep(0.32,0.41,x);
      gl_FragColor = vec4(clamp(rgb,0.0,1.0)*alpha,alpha);
    }
