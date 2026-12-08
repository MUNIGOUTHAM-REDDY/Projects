// Quality tiers. Everything that scales with the device lives here: how far detail reaches, how much of it
// exists, what the frame pipeline does. Desktop defaults to "high", touch devices to "mobile".
const params = new URLSearchParams(location.search);
export const IS_TOUCH = matchMedia('(pointer: coarse)').matches;
export const QUALITY = params.get('q') || (IS_TOUCH ? 'mobile' : 'high');

export const TIERS = {
  high: {
    // resolution: starts at prStart, settles within the first seconds between prMin and pixelRatio (see main.js)
    pixelRatio: 2.0, prStart: 1.5, prMin: 1.0, msaa: 4, sharpen: 0.1,
    shadowSize: 2048, shadowHalf: 30, shadowEvery: 2, staticShadows: false, mirrorSize: 512, mirrorEvery: 2,   // shadow map on odd frames, mirror on even ones
    ao: true, volumetric: 20, bloom: true, fxaa: false, dof: false, halfTextures: false,
    dist: 1.0,            // multiplier on every LOD distance
    count: 1.0,           // multiplier on how many small things exist
    heroLeaves: 0.5, leafScaleCap: 1.5, twigDensity: 1, heroCards: false, realUnderstory: true, terrain: [256, 160, 64], farTrees: 1.0, fernBig: 0.08,
    woodDetail: 1, fineStride: 1, fineDist: 38, sprayRadius: 30, cellScale: 1, ferns: 1, plantShadows: true, foliageShadows: true, mirrorK: 1, fuzz: 1, pebbles: 0.8,
  },
  low: {
    pixelRatio: 1.25, prStart: 1.0, prMin: 0.85, msaa: 4, sharpen: 0.1,
    shadowSize: 2048, shadowHalf: 24, shadowEvery: 2, staticShadows: false, mirrorSize: 384, mirrorEvery: 2,
    ao: true, volumetric: 12, bloom: true, fxaa: false, dof: false, halfTextures: false,
    dist: 0.6, count: 0.4, heroLeaves: 0.5, leafScaleCap: 1.5, twigDensity: 0.2, heroCards: false, realUnderstory: false, terrain: [176, 110, 48], farTrees: 0.55, fernBig: 0,
    woodDetail: 0.75, fineStride: 2, fineDist: 28, sprayRadius: 18, cellScale: 1.4, ferns: 0.5, plantShadows: true, foliageShadows: true, mirrorK: 0.7, fuzz: 0.4, pebbles: 0.4,
  },
  mobile: {
    pixelRatio: 2.0, prStart: 2.0, prMin: 1.4, msaa: 0, sharpen: 0.0,
    // phones: the shadow map is drawn once (its casters hold still in it), the small mirror every frame, so every frame costs the same
    shadowSize: 1024, shadowHalf: 18, shadowEvery: 0, staticShadows: true, mirrorSize: 512, mirrorEvery: 1,
    ao: false, volumetric: 0, bloom: false, fxaa: true, dof: false, halfTextures: true,
    dist: 0.36, count: 0.2, heroLeaves: 0, leafScaleCap: 1.7, twigDensity: 0.3, heroCards: true, realUnderstory: false, terrain: [112, 150, 40], farTrees: 0.3, fernBig: 0,
    woodDetail: 0.6, fineStride: 2, fineDist: 20, sprayRadius: 8, lightModels: true, cellScale: 1.7, ferns: 0.12, plantShadows: false, foliageShadows: false, mirrorK: 0.4, fuzz: 0, pebbles: 0.18,
  },
};
export const TIER = { name: TIERS[QUALITY] ? QUALITY : 'high', ...(TIERS[QUALITY] || TIERS.high) };
