const strokes = [
  // R: stem first, then the bowl and leading leg. A slightly slower first
  // stroke hides the remaining app-startup work without feeling sluggish.
  ["M15 82 C21 73 32 47 47 21", 0, 210],
  ["M13 40 C31 16 66 12 75 25 C86 42 60 51 38 51 C50 52 54 77 65 77 C70 78 76 72 82 66", 170, 260],
  // oute: one stroke travels between the bowls and the ascender.
  ["M82 66 C85 54 98 52 101 59 C106 69 95 80 87 76 C78 73 83 58 95 55 C104 52 105 64 114 59 C110 69 107 78 114 77 C122 76 129 64 134 55 C127 69 125 77 132 76 C144 75 152 55 156 44 C159 35 161 29 159 31 C153 37 143 67 145 73 C147 83 161 73 167 65 C177 64 184 58 180 54 C174 49 164 61 166 70 C169 82 186 75 196 65", 350, 320],
  ["M140 50 Q150 46 169 46", 650, 80],
  // F: the downstroke flows up into the cap, followed by the cross stroke.
  ["M198 83 C208 67 219 38 229 21 C233 14 217 21 213 24 C221 20 247 15 268 18", 710, 120],
  ["M205 51 Q223 46 243 49", 800, 80],
  // low: finishing loop and sweeping exit.
  ["M240 75 C250 68 262 49 268 35 C277 13 268 15 260 34 C252 52 245 76 256 77 C264 78 272 68 275 61 C283 50 294 52 295 61 C297 70 287 79 280 77 C272 75 272 64 280 57 C286 51 295 52 301 58 C305 62 312 58 315 54 C310 64 307 77 313 77 C321 77 327 61 332 54 C328 65 325 77 332 77 C342 76 350 61 354 55 C357 52 356 58 355 61 C360 65 369 60 374 56", 860, 320],
] as const;

export function Wordmark({ animate = false }: { animate?: boolean }) {
  return (
    <svg className={animate ? "rf-wordmark rf-wordmark--write" : "rf-wordmark"}
      viewBox="5 7 377 87" role="img" aria-label="RouteFlow">
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        {strokes.map(([path, delay, duration]) => (
          <path key={delay} d={path} pathLength={1}
            style={{
              animationDelay: `calc(var(--rf-launch-write-lead, 0ms) + ${delay}ms)`,
              animationDuration: `${duration}ms`,
            }} />
        ))}
      </g>
    </svg>
  );
}

