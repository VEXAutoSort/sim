// Copy the libraries the page loads into vendor/, so the site needs no build step and
// nothing from a CDN.   npm install && node tools/vendor.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), NM = path.join(HERE, '../node_modules'), OUT = path.join(HERE, '../vendor');
const put = (to, text) => { fs.mkdirSync(path.dirname(path.join(OUT, to)), { recursive: true }); fs.writeFileSync(path.join(OUT, to), text); };
const get = (f) => fs.readFileSync(path.join(NM, f), 'utf8');

put('three.module.min.js', get('three/build/three.module.min.js'));
for (const f of ['controls/OrbitControls', 'loaders/GLTFLoader', 'utils/BufferGeometryUtils', 'geometries/ConvexGeometry', 'math/ConvexHull', 'postprocessing/EffectComposer', 'postprocessing/Pass', 'postprocessing/ShaderPass', 'postprocessing/MaskPass',
  'postprocessing/OutputPass', 'shaders/CopyShader', 'shaders/OutputShader']) put(`three/${f}.js`, get(`three/examples/jsm/${f}.js`));

// N8AO ships one file with adapters for two effect libraries; only three's own is used here
let ao = get('n8ao/dist/N8AO.js').replace('"three/examples/jsm/postprocessing/Pass.js"', '"three/addons/postprocessing/Pass.js"').replace(/^\/\/# sourceMappingURL.*$/m, '');
ao = ao.replace(/^import \{Pass as (\S+)\} from "postprocessing";$/m, 'class $1 {}');
if (/from "postprocessing"/.test(ao)) throw new Error('n8ao has changed: check the import patch');
put('n8ao.js', ao);

put('rapier.mjs', get('@dimforge/rapier3d-compat/rapier.mjs').replace(/^\/\/# sourceMappingURL.*$/m, '').replace(/console\.warn\("using deprecated parameters for the initialization function; pass a single object instead"\)/, '0'));
put('LICENSES.txt', [['three.js', 'three'], ['N8AO', 'n8ao'], ['Rapier', '@dimforge/rapier3d-compat']].map(([n, d]) => { const v = JSON.parse(get(`${d}/package.json`)); const f = fs.readdirSync(path.join(NM, d)).find((x) => /^licen[sc]e/i.test(x)); return `${n} ${v.version} (${v.license})\n\n${f ? get(`${d}/${f}`) : ''}`; }).join(`\n\n${'-'.repeat(72)}\n\n`));
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(path.join(OUT, f)).size);
