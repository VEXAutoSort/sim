// Shadows from a lamp with a real size: sharp where a part touches the tray, softer the
// further the light has to travel past an edge. Replaces three's fixed-width filter.
import * as THREE from 'three';

export const LAMP = { near: 900, far: 2900, half: 0.44, radius: 95 };        // mm, and half the cone in radians

const SPLIT = 45;                                                             // mm above a surface: closer is "low"

// `fine` is for a screen with small pixels, where each one can take fewer looks.
export function softShadows(fine = false) {
  const [A, B, C, D] = fine ? [7, 11, 12, 18] : [10, 16, 18, 28];
  const f = (x) => Number(x).toFixed(6), k = 'shadowmap_pars_fragment';
  const code = `#if defined( SHADOWMAP_TYPE_PCF )
      float recv = lampDepth( shadowCoord.z ) - 0.5, span = ${f(2 * Math.tan(LAMP.half))} * recv, spin = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      // What stands between here and the lamp? Small parts close by and the machine high above
      // are looked for, and blurred, separately: a part in the bucket's shadow has its own.
      // Something off to one side only counts if it is high enough to be inside the cone
      // from this point to the lamp's rim.
      vec2 low = vec2( 0.0 ), high = vec2( 0.0 ); float dark = 0.0;
      float reach = ${f(LAMP.radius * 480)} / ( recv - 480.0 ) / span, foot = 2.6 / span;
      for ( int i = 0; i < ${A}; i ++ ) {
        float r = foot * ( float( i ) + 0.5 ) / ${A}.0, a = float( i ) * 2.3999632 + spin, d = lampAt( shadowMap, shadowCoord.xy, r, a ), up = recv - d;
        if ( up > 5.0 * r * span && up < ${f(SPLIT)} ) low += vec2( d, 1.0 );
      }
      for ( int i = 0; i < ${B}; i ++ ) {
        float r = reach * ( float( i ) + 0.5 ) / ${B}.0, a = float( i ) * 2.3999632 + spin, d = lampAt( shadowMap, shadowCoord.xy, r, a ), up = recv - d;
        if ( up > max( 5.0 * r * span, ${f(SPLIT)} ) ) high += vec2( d, 1.0 );
      }
      if ( low.y > 0.0 ) {
        float block = low.x / low.y, wide = max( ${f(LAMP.radius)} * ( recv - block ) / block / span, 1.9 / shadowMapSize.x );
        for ( int i = 0; i < ${C}; i ++ ) {
          float r = wide * sqrt( ( float( i ) + 0.5 ) / ${C}.0 ), up = recv - lampAt( shadowMap, shadowCoord.xy, r, float( i ) * 2.3999632 + spin );
          dark += up > 5.0 * r * span && up < ${f(SPLIT)} ? 1.0 / ${C}.0 : 0.0;
        }
      }
      if ( high.y > 0.0 ) {
        float block = high.x / high.y, wide = max( ${f(LAMP.radius)} * ( recv - block ) / block / span, 1.9 / shadowMapSize.x );
        for ( int i = 0; i < ${D}; i ++ ) {
          float r = wide * sqrt( ( float( i ) + 0.5 ) / ${D}.0 ), up = recv - lampAt( shadowMap, shadowCoord.xy, r, float( i ) * 2.3999632 + spin );
          dark += up > ${f(SPLIT)} ? 1.0 / ${D}.0 : 0.0;
        }
      }
      shadow = 1.0 - min( dark, 1.0 );
    #elif defined( SHADOWMAP_TYPE_PCF_SOFT )`;
  const was = THREE.ShaderChunk[k], now = was.replace(/#if defined\( SHADOWMAP_TYPE_PCF \)[\s\S]*?#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)/, code)
    .replace(/float getShadow\(/, `float lampDepth( float z ) { return ${f(LAMP.near * LAMP.far)} / ( ${f(LAMP.far)} - z * ${f(LAMP.far - LAMP.near)} ); }\nfloat lampAt( sampler2D map, vec2 at, float r, float a ) { return lampDepth( unpackRGBAToDepth( texture2D( map, at + r * vec2( cos( a ), sin( a ) ) ) ) ); }\nfloat getShadow(`);
  if (now === was) console.warn('shadow shader not found'); THREE.ShaderChunk[k] = now;
}
