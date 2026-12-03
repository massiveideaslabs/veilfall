import * as THREE from 'three';
import './world.css';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const heightAt = (x, z) => Math.sin(x * .16) * .55 + Math.cos(z * .19) * .42 + Math.sin(x * .31 + z * .17) * .22;

/** Renders either an explicit local practice expedition or an authoritative multiplayer room. */
export function mountWorld(container, { onEvent = () => {}, getStats = () => ({}), network = null } = {}) {
  const stats = { ...(getStats() || {}), ...(network?.snapshot ? { theme: network.snapshot.theme, chapter: network.snapshot.chapter } : {}) };
  const online = Boolean(network);
  const chapter = clamp(Math.floor(Number(stats.chapter) || 1), 1, 1000);
  const palettes = {
    verdant: {
      name: 'The Verdant Fracture', title: 'The Hollow March', subtitle: 'Ash on the wind. Something stirs beneath the roots.',
      sky: '#7a8f83', fog: '#7b8d7a', skyLight: '#d8e0ba', groundLight: '#152c2a', sun: '#ffe5ad', fill: '#abc5d2',
      terrainHue: .20, terrainSat: .19, terrainLight: .24, stone: '#687365', darkStone: '#424f46', moss: '#718452', bark: '#383e30',
      leaves: ['#56673a', '#71804a', '#8a8e4f', '#4a6749', '#899551'], grass: '#7d8e51', grassHue: .18,
      rift: '#c569f4', riftRing: '#dd9cf9', riftCore: '#7135ac', motes: '#e6d49c', map: '#192a23',
      arrival: 'Walk softly. The valley remembers.',
    },
    ashen: {
      name: 'The Ashen Fracture', title: 'Emberwake Vale', subtitle: 'The roots smolder. Beneath the ash, a new world waits.',
      sky: '#9b806d', fog: '#927d69', skyLight: '#f0c7a0', groundLight: '#302522', sun: '#ffbb80', fill: '#bdac9c',
      terrainHue: .075, terrainSat: .16, terrainLight: .22, stone: '#70665d', darkStone: '#423d38', moss: '#8b7046', bark: '#332d2b',
      leaves: ['#806344', '#966e3b', '#aa8346', '#65543d', '#a28a59'], grass: '#8d754b', grassHue: .07,
      rift: '#f18b68', riftRing: '#ffbe89', riftCore: '#944b43', motes: '#ffbe73', map: '#30251e',
      arrival: 'From the embers, another age begins.',
    },
    astral: {
      name: 'The Astral Fracture', title: 'The Starless Reach', subtitle: 'The sky has come undone. Starlight gathers in the hollow.',
      sky: '#58647c', fog: '#65718a', skyLight: '#c5d3f6', groundLight: '#20283f', sun: '#d9d6ff', fill: '#a7c7e5',
      terrainHue: .59, terrainSat: .13, terrainLight: .24, stone: '#686f82', darkStone: '#414959', moss: '#72849c', bark: '#353b50',
      leaves: ['#576d7c', '#6b779b', '#8487a6', '#4e7085', '#899fba'], grass: '#8391ad', grassHue: .56,
      rift: '#78c5ff', riftRing: '#bceaff', riftCore: '#40589b', motes: '#c4ddff', map: '#1e2638',
      arrival: 'Follow the stars that fell to earth.',
    },
  };
  const palette = palettes[stats.theme] || palettes.verdant;
  // Chapters raise the challenge gradually while leaving a finite, reachable encounter.
  const enemyMaxHp = 42 + Math.min(chapter - 1, 12) * 4;
  const root = document.createElement('div');
  root.className = 'vf-world';
  root.innerHTML = `
    <div class="vf-world-top"><div><div class="vf-world-kicker">${palette.name} · Chapter ${chapter}</div><h1 class="vf-world-title">${palette.title}</h1><div class="vf-world-weather">${palette.subtitle}</div></div><div class="vf-world-back"><button data-action="pause" aria-label="Pause expedition">Ⅱ Pause</button><button data-action="exit">Leave realm</button></div></div>
    <div class="vf-world-quest"><strong>A wound in the world</strong><p data-quest="kills"></p><p data-quest="ore"></p><p data-quest="rift"></p></div>
    <div class="vf-world-minimap" aria-label="Minimap showing your position, crystals and the rift"><canvas width="180" height="180"></canvas></div>
    <div class="vf-world-nameplates" aria-hidden="true"></div>
    <div class="vf-world-party" hidden><div><span class="vf-network-dot"></span><strong data-network-state>Connecting to realm</strong></div><p>ROOM <b data-room-code></b> <span data-party-count></span></p><ul data-party-list></ul></div>
    <div class="vf-world-message" role="status" aria-live="polite"></div>
    <div class="vf-world-prompt"></div>
    <div class="vf-world-caption"><b>A WORLD BETWEEN ERAS</b>Follow the old road north.<br>Blue crystals hold what the rift has taken.</div>
    <div class="vf-world-bottom"><div class="vf-world-health"><span class="vf-world-health-label">VITALITY</span><div class="vf-world-health-track"><div class="vf-world-health-fill"></div></div><span data-hp></span></div><div class="vf-world-abilities">
    <button class="vf-world-ability" data-action="attack" title="Cleave · Space or 1" aria-label="Cleave, attack nearby enemies"><svg viewBox="0 0 32 32"><path d="m7 26 18-20 2 1-1 5L10 27M5 22l7 6M5 27l-2 3M20 6l6 6"/></svg><kbd>1</kbd><span class="vf-cooldown" hidden></span></button>
    <button class="vf-world-ability" data-action="dash" title="Veilstep · 2" aria-label="Veilstep, dash forward"><svg viewBox="0 0 32 32"><path d="m6 24 10-11-2-5 12-4-4 12-4-2-9 13M5 10h6M3 16h5M13 28v-5"/></svg><kbd>2</kbd><span class="vf-cooldown" hidden></span></button>
    <button class="vf-world-ability" data-action="heal" title="Renew · 3" aria-label="Renew, heal yourself"><svg viewBox="0 0 32 32"><path d="M16 27V12M16 20C4 22 6 10 5 8c10 0 12 6 11 12Zm0-5C14 5 23 5 27 4c-1 7-3 13-11 11Z"/></svg><kbd>3</kbd><span class="vf-cooldown" hidden></span></button>
    <button class="vf-world-ability" data-action="interact" title="Interact · E" aria-label="Gather a nearby crystal or seal the rift"><svg viewBox="0 0 32 32"><path d="m16 3 8 10-8 16-8-16 8-10ZM8 13h16M16 3v26"/></svg><kbd>E</kbd></button>
    </div><div class="vf-world-controls"><span>WASD</span> Move <span>CLICK</span> Travel <span>SPACE</span> Cleave <span>E</span> Interact</div></div>
    <div class="vf-world-mobile" aria-label="Movement controls"><button data-dir="up" aria-label="Move north">⌃</button><button data-dir="left" aria-label="Move west">‹</button><button data-dir="down" aria-label="Move south">⌄</button><button data-dir="right" aria-label="Move east">›</button></div>
    <div class="vf-world-pause" hidden><div><div class="vf-world-kicker">Veilfall</div><h2 data-pause-title>The world can wait.</h2><p data-pause-text>Your expedition is paused. Take a breath, wanderer.</p><div class="vf-world-pause-actions"><button class="vf-resume" data-action="resume">Continue expedition</button><button data-action="exit">Return to sanctuary</button></div></div></div>`;
  container.append(root);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
  } catch {
    root.innerHTML = '<div class="vf-world-fallback"><div><h2>The veil is out of reach.</h2><p>This expedition needs a browser with WebGL enabled. Your character and sanctuary are still available.</p><button>Return to sanctuary</button></div></div>';
    root.querySelector('button').onclick = () => onEvent({ type: 'exit' });
    return { dispose: () => root.remove(), setPaused() {} };
  }
  renderer.domElement.className = 'vf-world-canvas';
  renderer.domElement.setAttribute('aria-label', 'The Hollow March. Move with WASD, attack with Space, gather with E.');
  renderer.domElement.tabIndex = 0;
  root.prepend(renderer.domElement);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.sky);
  scene.fog = new THREE.FogExp2(palette.fog, .022);
  const camera = new THREE.PerspectiveCamera(42, 1, .1, 170);
  const ambient = new THREE.HemisphereLight(palette.skyLight, palette.groundLight, 2.1);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(palette.sun, 3.5);
  sun.position.set(-18, 35, 15);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 100 });
  sun.shadow.bias = -.0005;
  sun.shadow.normalBias = .06;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(palette.fill, .8);
  fill.position.set(15, 10, -20);
  scene.add(fill);

  const geometries = new Set(), materials = new Set(), textures = new Set();
  const g = geometry => { geometries.add(geometry); return geometry; };
  const mat = (color, options = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: .91, ...options }); materials.add(m); return m; };
  const basic = (color, options = {}) => { const m = new THREE.MeshBasicMaterial({ color, ...options }); materials.add(m); return m; };
  const stoneMat = mat(palette.stone, { flatShading: true });
  const stoneDark = mat(palette.darkStone, { flatShading: true });
  const mossMat = mat(palette.moss, { flatShading: true });
  const barkMat = mat(palette.bark, { flatShading: true });
  const leafMats = palette.leaves.map(c => mat(c, { flatShading: true }));
  const box = g(new THREE.BoxGeometry(1, 1, 1));
  const orb = g(new THREE.IcosahedronGeometry(1, 1));
  const cone = g(new THREE.ConeGeometry(1, 1, 6));
  const cylinder = g(new THREE.CylinderGeometry(1, 1, 1, 7));
  const obstacles = [];

  let seed = 578;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const mesh = (geometry, material, parent = scene) => { const m = new THREE.Mesh(geometry, material); parent.add(m); m.castShadow = true; m.receiveShadow = true; return m; };
  const terrainG = g(new THREE.PlaneGeometry(100, 100, 100, 100));
  terrainG.rotateX(-Math.PI / 2);
  const pos = terrainG.attributes.position;
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    const c = new THREE.Color().setHSL(palette.terrainHue + random() * .025, palette.terrainSat + random() * .05, palette.terrainLight + random() * .075);
    colors.push(c.r, c.g, c.b);
  }
  terrainG.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainG.computeVertexNormals();
  const terrain = mesh(terrainG, mat('#ffffff', { vertexColors: true }));
  terrain.castShadow = false;

  // An ancient road draws the player from sanctuary to the fracture.
  for (let z = -21; z < 24; z += 1.5) {
    for (let n = 0; n < 3; n++) {
      const x = Math.sin(z * .16) * 2 + (n - 1) * 1.15 + (random() - .5) * .35;
      const paver = mesh(box, random() > .5 ? stoneMat : stoneDark);
      paver.position.set(x, heightAt(x, z) + .03, z + (random() - .5) * .5);
      paver.scale.set(.75 + random() * .4, .12 + random() * .12, 1.1 + random() * .4);
      paver.rotation.y = (random() - .5) * .45;
    }
  }
  function makeRock(x, z, scale = 1) {
    const rock = mesh(orb, random() > .25 ? stoneMat : stoneDark);
    rock.position.set(x, heightAt(x, z) + scale * .24, z);
    rock.scale.set(scale, scale * (.5 + random() * .4), scale * (.65 + random() * .5));
    rock.rotation.set(random(), random() * TAU, random());
    if (scale > .9) obstacles.push({ x, z, r: scale * .6 });
    const moss = mesh(orb, mossMat);
    moss.position.copy(rock.position).add(new THREE.Vector3(-.06, scale * .37, .01));
    moss.scale.set(scale * .9, scale * .2, scale * .7);
    moss.rotation.y = random() * TAU;
    return rock;
  }
  function tree(x, z, size) {
    const group = new THREE.Group();
    group.position.set(x, heightAt(x, z) - .15, z);
    group.rotation.y = random() * TAU;
    const trunk = mesh(cylinder, barkMat, group);
    trunk.scale.set(.22 * size, size * 4.8, .22 * size);
    trunk.position.y = size * 2.4;
    trunk.rotation.z = (random() - .5) * .1;
    for (let i = 0; i < 4; i++) {
      const leaves = mesh(cone, leafMats[Math.floor(random() * leafMats.length)], group);
      const width = size * (2.05 - i * .35);
      leaves.scale.set(width, size * (2.8 - i * .25), width);
      leaves.position.y = size * (2.8 + i * .95);
      leaves.rotation.y = i * .7;
    }
    for (let i = 0; i < 4; i++) {
      const rootMesh = mesh(cone, barkMat, group);
      rootMesh.scale.set(.22 * size, size * 1.6, .22 * size);
      rootMesh.position.set(Math.sin(i * Math.PI / 2) * size * .4, .15, Math.cos(i * Math.PI / 2) * size * .4);
      rootMesh.rotation.set(Math.cos(i * Math.PI / 2) * 1.3, 0, Math.sin(i * Math.PI / 2) * 1.3);
    }
    scene.add(group);
    obstacles.push({ x, z, r: .42 * size });
  }
  for (let i = 0; i < 88; i++) {
    const x = (random() - .5) * 85, z = (random() - .5) * 85;
    if (Math.abs(x) < 8 || (Math.abs(x) < 14 && z > -20 && z < 20 && random() < .65)) continue;
    tree(x, z, .8 + random() * 1.15);
  }
  for (let i = 0; i < 86; i++) {
    const x = (random() - .5) * 70, z = (random() - .5) * 70;
    if (Math.abs(x) < 4) continue;
    makeRock(x, z, .4 + random() * 1.8);
  }
  // Instanced ground cover keeps the open world inexpensive to render.
  const grassG = g(new THREE.ConeGeometry(.045, .6, 3));
  const grasses = new THREE.InstancedMesh(grassG, mat(palette.grass), 1400);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 1400; i++) {
    const x = (random() - .5) * 74, z = (random() - .5) * 74;
    dummy.position.set(x, heightAt(x, z) + .2, z);
    dummy.rotation.set((random() - .5) * .5, random() * TAU, (random() - .5) * .5);
    dummy.scale.set(1, .5 + random(), 1);
    dummy.updateMatrix(); grasses.setMatrixAt(i, dummy.matrix);
    grasses.setColorAt(i, new THREE.Color().setHSL(palette.grassHue + random() * .07, .25, .28 + random() * .1));
  }
  grasses.receiveShadow = true; scene.add(grasses);

  function column(x, z, h = 4.2) {
    const baseY = heightAt(x, z);
    const group = new THREE.Group(); group.position.set(x, baseY, z); scene.add(group);
    const footing = mesh(box, stoneDark, group); footing.scale.set(1.4, .45, 1.4); footing.position.y = .2;
    const shaft = mesh(box, stoneMat, group); shaft.scale.set(.8, h, .8); shaft.position.y = h / 2;
    const capital = mesh(box, stoneMat, group); capital.scale.set(1.25, .4, 1.25); capital.position.y = h;
    const band = mesh(box, mossMat, group); band.scale.set(.84, .22, .84); band.position.y = h * .7;
    obstacles.push({ x, z, r: .7 });
    return group;
  }
  column(-4, 11, 5.7); column(4, 11, 5.7);
  const arch = mesh(g(new THREE.TorusGeometry(4, .48, 5, 18, Math.PI)), stoneMat);
  arch.position.set(0, 6 + heightAt(0, 11), 11);
  for (let i = 0; i < 5; i++) column(-9, -9 + i * 4.5, 2 + random() * 2);
  for (let i = 0; i < 7; i++) {
    const ruin = mesh(box, stoneDark);
    ruin.scale.set(1.6 + random(), .4 + random(), 1.2);
    ruin.position.set(-9 + (random() - .5) * 4, heightAt(-9, -9 + i * 2.5), -9 + i * 2.5);
    ruin.rotation.set(random() * .1, random() * 3, random() * .2);
  }

  function glowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const context = c.getContext('2d');
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255,255,255,0.95)'); gradient.addColorStop(.14, 'rgba(255,255,255,0.6)'); gradient.addColorStop(.45, 'rgba(255,255,255,0.12)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient; context.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); textures.add(t); return t;
  }
  const glowMap = glowTexture();
  function glow(color, scale, parent = scene, opacity = .7) {
    const material = new THREE.SpriteMaterial({ map: glowMap, color, blending: THREE.AdditiveBlending, transparent: true, opacity, depthWrite: false }); materials.add(material);
    const sprite = new THREE.Sprite(material); sprite.scale.set(scale, scale, 1); parent.add(sprite); return sprite;
  }
  // Lanterns anchor the first steps in warm light.
  for (const [x, z] of [[-3, 15], [3, 7], [-3, -2], [3, -9]]) {
    const post = mesh(cylinder, barkMat); post.scale.set(.1, 1.9, .1); post.position.set(x, heightAt(x, z) + .9, z);
    const lamp = mesh(g(new THREE.OctahedronGeometry(.2)), basic('#ffd99a')); lamp.position.set(x, heightAt(x, z) + 2, z);
    const halo = glow('#ffc170', 2.5); halo.position.copy(lamp.position);
    const light = new THREE.PointLight('#ffd292', 3, 5); light.position.copy(lamp.position); scene.add(light);
  }

  const portal = new THREE.Group();
  portal.position.set(0, heightAt(0, -18), -18); scene.add(portal);
  const portalBase = mesh(g(new THREE.CylinderGeometry(3.4, 3.7, .4, 24)), stoneDark, portal); portalBase.position.y = .15;
  const ringMat = mat('#a2a4a0', { roughness: .6, metalness: .25 });
  const portalRing = mesh(g(new THREE.TorusGeometry(2.6, .35, 7, 32)), ringMat, portal); portalRing.position.y = 3;
  const ringGlow = mesh(g(new THREE.TorusGeometry(2.25, .09, 6, 64)), basic(palette.riftRing), portal); ringGlow.position.y = 3;
  const core = mesh(g(new THREE.CircleGeometry(2.2, 48)), basic(palette.riftCore, { transparent: true, opacity: .65, side: THREE.DoubleSide, depthWrite: false }), portal); core.position.set(0, 3, .02);
  const portalHalo = glow(palette.rift, 8, portal, .85); portalHalo.position.set(0, 3, .1);
  const portalLight = new THREE.PointLight(palette.rift, 12, 13); portalLight.position.set(0, 3, 1); portal.add(portalLight);
  const swirls = [];
  for (let i = 0; i < 3; i++) {
    const swirl = mesh(g(new THREE.TorusGeometry(1.1 + i * .36, .025, 3, 40, Math.PI * 1.4)), basic(palette.riftRing, { transparent: true, opacity: .5 }), portal);
    swirl.position.set(0, 3, .08 + i * .02); swirls.push(swirl);
  }
  for (let i = 0; i < 6; i++) {
    const slab = mesh(box, stoneMat, portal); const a = i / 6 * TAU;
    slab.position.set(Math.sin(a) * 3.1, .55, Math.cos(a) * 3.1);
    slab.scale.set(.8, .45, 1.3); slab.rotation.y = a;
  }

  const crystals = [];
  const crystalMat = mat('#76d6ca', { emissive: '#3dada7', emissiveIntensity: .65, metalness: .3, roughness: .25, flatShading: true });
  for (const [x, z] of [[5, 5], [-5, -8], [8, -12], [-7, 16]]) {
    const group = new THREE.Group(); group.position.set(x, heightAt(x, z), z);
    for (let i = 0; i < 4; i++) {
      const crystal = mesh(g(new THREE.OctahedronGeometry(1, 0)), crystalMat, group);
      crystal.scale.set(.28 + random() * .2, .7 + random() * .6, .3 + random() * .2);
      crystal.position.set((random() - .5) * .9, .8, (random() - .5) * .9);
      crystal.rotation.z = (random() - .5) * .5;
    }
    const halo = glow('#6be7da', 4, group, .65); halo.position.y = .8;
    const base = mesh(orb, stoneDark, group); base.scale.set(.85, .3, .7); base.position.y = .1;
    scene.add(group); crystals.push({ id: `c${crystals.length}`, group, x, z, active: true, halo });
  }

  function character(isEnemy = false, variant = 0) {
    const group = new THREE.Group();
    const armor = mat(isEnemy ? '#483f4c' : '#d0c8a3', { metalness: isEnemy ? .1 : .5, roughness: .65 });
    const cloth = mat(isEnemy ? '#403449' : ['#314f4a', '#4d4674', '#6c493c', '#496a7b'][variant % 4]);
    const body = mesh(g(new THREE.CylinderGeometry(.32, .25, .75, 7)), armor, group); body.position.y = 1.08;
    const head = mesh(g(new THREE.IcosahedronGeometry(.25, 1)), isEnemy ? stoneDark : armor, group); head.position.y = 1.65;
    const eye = mesh(box, basic(isEnemy ? '#de97ff' : '#e0f7d5'), group); eye.scale.set(.28, .045, .04); eye.position.set(0, 1.68, -.22);
    const cloak = mesh(g(new THREE.ConeGeometry(.5, 1.25, 5, 1, true)), cloth, group); cloak.position.set(0, .98, .18); cloak.rotation.x = -.18;
    const shoulder1 = mesh(orb, armor, group); shoulder1.scale.set(.3, .22, .28); shoulder1.position.set(-.38, 1.38, 0);
    const shoulder2 = mesh(orb, armor, group); shoulder2.scale.set(.3, .22, .28); shoulder2.position.set(.38, 1.38, 0);
    const legs = [];
    for (const x of [-.16, .16]) {
      const leg = mesh(box, stoneDark, group); leg.scale.set(.18, .6, .22); leg.position.set(x, .4, 0); legs.push(leg);
    }
    const arm = new THREE.Group(); arm.position.set(.43, 1.2, 0); group.add(arm);
    const hilt = mesh(box, mat('#877554'), arm); hilt.scale.set(.28, .08, .08); hilt.position.set(0, -.25, -.1);
    const blade = mesh(box, isEnemy ? mat('#ab80bb', { emissive: '#654570', emissiveIntensity: .2 }) : mat('#d5dfdb', { metalness: .75, roughness: .25 }), arm);
    blade.scale.set(.09, .7, .07); blade.position.set(0, -.02, -.4); blade.rotation.x = Math.PI / 2;
    const shadow = mesh(g(new THREE.CircleGeometry(.6, 18)), basic('#08110a', { transparent: true, opacity: .2, depthWrite: false }), group); shadow.rotation.x = -Math.PI / 2; shadow.position.y = .035;
    const halo = glow(isEnemy ? '#b37ed9' : '#b5cfa1', isEnemy ? 1.6 : 1.2, group, isEnemy ? .35 : .14); halo.position.y = 1.3;
    group.userData = { arm, legs, cloak, halo };
    return group;
  }
  const player = character(); scene.add(player);
  player.position.set(0, heightAt(0, 20), 20);
  player.rotation.y = 0;
  const enemies = [];
  for (const [x, z] of [[1, 8], [-2, 1], [2, -8], [-6, -13], [6, -2]]) {
    const group = character(true); group.position.set(x, heightAt(x, z), z); scene.add(group);
    const barGroup = new THREE.Group(); group.add(barGroup); barGroup.position.y = 2.25;
    const back = mesh(g(new THREE.PlaneGeometry(.9, .07)), basic('#25222b', { side: THREE.DoubleSide }), barGroup);
    const health = mesh(g(new THREE.PlaneGeometry(.86, .045)), basic('#ca8ab0', { side: THREE.DoubleSide }), barGroup); health.position.z = .01;
    enemies.push({ id: `e${enemies.length}`, group, home: new THREE.Vector3(x, 0, z), hp: enemyMaxHp, maxHp: enemyMaxHp, timer: 0, alive: true, barGroup, health, hit: 0, destination: new THREE.Vector3(x, 0, z) });
  }
  const pointerRing = mesh(g(new THREE.RingGeometry(.32, .38, 32)), basic('#e7dba6', { side: THREE.DoubleSide, transparent: true, opacity: .8, depthWrite: false }));
  pointerRing.rotation.x = -Math.PI / 2; pointerRing.visible = false;
  const playerRing = mesh(g(new THREE.RingGeometry(.65, .69, 40)), basic('#c5d8a4', { side: THREE.DoubleSide, transparent: true, opacity: .3, depthWrite: false }));
  playerRing.rotation.x = -Math.PI / 2;

  const motesN = 170, moteData = new Float32Array(motesN * 3);
  for (let i = 0; i < motesN; i++) { moteData[i * 3] = (random() - .5) * 58; moteData[i * 3 + 1] = random() * 7 + 1; moteData[i * 3 + 2] = (random() - .5) * 58; }
  const motesG = g(new THREE.BufferGeometry()); motesG.setAttribute('position', new THREE.BufferAttribute(moteData, 3));
  const motesM = new THREE.PointsMaterial({ color: palette.motes, map: glowMap, size: .18, transparent: true, opacity: .75, blending: THREE.AdditiveBlending, depthWrite: false }); materials.add(motesM);
  const motes = new THREE.Points(motesG, motesM); scene.add(motes);

  let maxHp = clamp(Number(stats.maxHp) || 100, 50, 500);
  let hp = maxHp, kills = 0, ore = 0, complete = false, dead = false;
  let disposed = false, paused = false, frame = 0, last = performance.now(), elapsed = 0, statusTime = 0;
  let attackTimer = 0, dashTimer = 0, healTimer = 0, dashActive = 0, attackPose = 0, messageTimer = 0;
  let target = null, lastDirection = new THREE.Vector3(0, 0, -1), moving = false;
  const keys = new Set(), effects = [];
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const healthFill = root.querySelector('.vf-world-health-fill');
  const hpLabel = root.querySelector('[data-hp]');
  const prompt = root.querySelector('.vf-world-prompt');
  const messageEl = root.querySelector('.vf-world-message');
  const pauseEl = root.querySelector('.vf-world-pause');
  const minimap = root.querySelector('.vf-world-minimap canvas');
  const map = minimap.getContext('2d');
  const cooldownEls = ['attack', 'dash', 'heal'].map(action => root.querySelector(`[data-action="${action}"] .vf-cooldown`));
  const remotePlayers = new Map();
  const nameplateLayer = root.querySelector('.vf-world-nameplates');
  const partyEl = root.querySelector('.vf-world-party');
  const authoritativePosition = player.position.clone();
  let serverSelf = null, latestRevision = -1, serverClockOffset = 0;
  let inputSeq = 0, inputInFlight = false, pendingAction = null, networkFailed = false;
  let inputInterval = null, unsubscribeNetwork = null, seenEventIds = new Set();
  let receivedFirstSnapshot = false, partyMembers = [], lastNetworkSnapshotAt = performance.now();
  const networkMove = new THREE.Vector3();
  if (online) {
    partyEl.hidden = false;
    root.classList.add('vf-world-online');
    root.querySelector('[data-pause-text]').textContent = 'Your controls are paused. This is a live realm: other players and nearby enemies keep moving.';
    root.querySelector('[data-action="pause"]').textContent = 'Ⅱ Controls';
    root.querySelector('[data-action="pause"]').setAttribute('aria-label', 'Pause your controls');
    root.querySelector('.vf-world-caption').innerHTML = '<b>A SHARED WORLD</b>Stay close to your party.<br>Actions and rewards are verified by the server.';
  }

  function safeEvent(event) { if (!disposed) onEvent(event); }
  function message(text, seconds = 2.8) { messageEl.textContent = text; messageEl.style.opacity = '1'; messageTimer = seconds; }
  function status() { safeEvent({ type: 'status', hp: Math.ceil(hp), maxHp, kills, ore, message: messageEl.textContent || '', completed: complete, paused, online, connected: online ? !networkFailed : undefined }); }
  function updateQuest() {
    root.querySelector('[data-quest="kills"]').innerHTML = `<span class="vf-quest-glyph">${kills >= 3 ? '✓' : '◇'}</span> <span class="${kills >= 3 ? 'done' : ''}">${online ? 'Party: Hollow defeated' : 'Defeat the Hollow'} <b>${Math.min(3, kills)}/3</b></span>`;
    root.querySelector('[data-quest="ore"]').innerHTML = `<span class="vf-quest-glyph">${ore >= 2 ? '✓' : '◇'}</span> <span class="${ore >= 2 ? 'done' : ''}">${online ? 'Party: crystals gathered' : 'Gather veil crystals'} <b>${Math.min(2, ore)}/2</b></span>`;
    root.querySelector('[data-quest="rift"]').innerHTML = `<span class="vf-quest-glyph">${complete ? '✓' : '◇'}</span> <span class="${complete ? 'done' : ''}">${complete ? 'The fracture is sealed' : 'Seal the northern fracture'}</span>`;
  }
  function pulse(position, color, radius = 3, life = .5) {
    const material = basic(color, { transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false });
    const ring = mesh(g(new THREE.RingGeometry(.94, 1, 40)), material);
    ring.rotation.x = -Math.PI / 2; ring.position.copy(position); ring.position.y += .12;
    effects.push({ mesh: ring, age: 0, life, radius, type: 'ring' });
  }
  function burst(position, color) {
    for (let i = 0; i < 8; i++) {
      const shard = mesh(g(new THREE.OctahedronGeometry(.075)), basic(color));
      shard.position.copy(position).add(new THREE.Vector3(0, 1, 0));
      effects.push({ mesh: shard, age: 0, life: .55, velocity: new THREE.Vector3((random() - .5) * 5, random() * 3 + 1, (random() - .5) * 5), type: 'shard' });
    }
  }
  function attack() {
    if (paused || dead || complete || attackTimer > 0) return;
    if (online) { queueAction('attack'); return; }
    attackTimer = .55; attackPose = .4; target = null; pointerRing.visible = false;
    const nearest = enemies.filter(e => e.alive && e.group.position.distanceTo(player.position) < 3.1).sort((a, b) => a.group.position.distanceToSquared(player.position) - b.group.position.distanceToSquared(player.position))[0];
    if (nearest) {
      const direction = nearest.group.position.clone().sub(player.position); direction.y = 0; direction.normalize();
      player.rotation.y = Math.atan2(-direction.x, -direction.z); lastDirection.copy(direction);
    }
    pulse(player.position, '#f4e1ab', 2.7, .28);
    const liveStats = getStats() || {};
    const power = clamp(Number(liveStats.power) || 17, 8, 100);
    for (const enemy of enemies) {
      if (!enemy.alive || enemy.group.position.distanceTo(player.position) > 3.1) continue;
      enemy.hp -= power; enemy.hit = .25; burst(enemy.group.position, '#edb3e9');
      if (enemy.hp <= 0) {
        enemy.alive = false; enemy.group.visible = false; kills++;
        safeEvent({ type: 'kill', enemy: 'hollow' });
        message(kills === 3 ? 'The Hollow fall. The fracture awaits.' : 'A Hollow returns to the earth.', 2);
        updateQuest();
      }
    }
    status();
  }
  function dash() {
    if (paused || dead || complete || dashTimer > 0) return;
    if (online) { queueAction('dash'); return; }
    dashTimer = 3.5; dashActive = .32; pulse(player.position, '#94d4df', 2.1, .45);
  }
  function heal() {
    if (paused || dead || complete || healTimer > 0) return;
    if (online) { queueAction('heal'); return; }
    if (hp >= maxHp) { message('Your vitality is already restored.', 1.5); return; }
    healTimer = 12; hp = Math.min(maxHp, hp + maxHp * .38); pulse(player.position, '#b7e99b', 3, .85);
    message('The old roots answer.', 1.8); status();
  }
  function interact() {
    if (paused || dead || complete) return;
    if (online) { queueAction('interact'); return; }
    const crystal = crystals.find(c => c.active && Math.hypot(c.x - player.position.x, c.z - player.position.z) < 2.7);
    if (crystal) {
      crystal.active = false; crystal.group.visible = false; ore++;
      burst(crystal.group.position, '#8bf5d9'); pulse(player.position, '#8bf5d9', 2, .6);
      safeEvent({ type: 'gather', resource: 'ore' }); message('Veil crystal gathered', 1.6); updateQuest(); status(); return;
    }
    if (Math.hypot(player.position.x, player.position.z + 18) < 4) {
      if (kills < 3 || ore < 2) { message('Defeat 3 Hollow and gather 2 crystals first.', 2.6); return; }
      complete = true; portalLight.color.set('#b6d99b'); portalHalo.material.color.set('#bbdba6');
      core.material.color.set('#456e53'); ringGlow.material.color.set('#c6dfad');
      pulse(player.position, '#c9e8ab', 8, 1.5); updateQuest();
      safeEvent({ type: 'rift' }); message('THE FRACTURE IS SEALED', 5);
      root.querySelector('[data-action="exit"]').textContent = 'Return victorious';
      root.querySelector('[data-pause-title]').textContent = 'The valley remembers.';
      root.querySelector('[data-pause-text]').textContent = 'The fracture is sealed. Your gathered materials and expedition rewards are waiting in the sanctuary.';
      root.querySelector('[data-action="resume"]').textContent = 'Take in the view';
      status(); return;
    }
    message('Move closer to a blue crystal or the northern rift.', 2);
  }
  // Network snapshots are the sole authority for all positions, combat, pickups and rewards.
  // Local animations never call economic onEvent callbacks in online mode.
  function queueAction(action) {
    if (!receivedFirstSnapshot || networkFailed || paused || dead || complete || pendingAction) return;
    pendingAction = action;
  }
  function markNetworkUnavailable(reason = 'Waiting for the server.') {
    if (disposed || !online) return;
    networkFailed = true; pendingAction = null; networkMove.set(0, 0, 0); keys.clear(); target = null;
    pointerRing.visible = false; partyEl.classList.add('is-offline');
    root.querySelector('[data-network-state]').textContent = 'Reconnecting · controls held';
    partyEl.title = reason;
  }
  async function sendNetworkInput() {
    if (disposed || !online || inputInFlight || !receivedFirstSnapshot || networkFailed) return;
    inputInFlight = true;
    const action = paused || dead ? null : pendingAction;
    pendingAction = null;
    const move = paused || dead ? { x: 0, z: 0 } : { x: networkMove.x, z: networkMove.z };
    try {
      const result = await network.sendInput({ seq: ++inputSeq, move, action });
      if (!disposed && result) applySnapshot(result);
    } catch (error) {
      markNetworkUnavailable(error?.message || 'The input request did not reach the realm.');
    } finally { inputInFlight = false; }
  }
  function applySnapshot(value) {
    if (disposed || !online || !value) return;
    if (value.connection === 'reconnecting' || value.connection === 'offline') { markNetworkUnavailable(value.message); return; }
    const snapshot = value.snapshot || value.room || value;
    if (!Array.isArray(snapshot.players) || !Array.isArray(snapshot.enemies) || !Array.isArray(snapshot.crystals) || !Number.isSafeInteger(snapshot.revision)) return;
    if (snapshot.revision < latestRevision) return;
    const own = snapshot.players.find(member => member.id === network.playerId);
    if (!own || own.active === false || !Number.isFinite(own.x) || !Number.isFinite(own.z) || !Number.isFinite(own.hp) || !Number.isFinite(own.maxHp)) {
      markNetworkUnavailable('Your membership in this expedition is no longer active.'); return;
    }
    const first = !receivedFirstSnapshot;
    receivedFirstSnapshot = true; latestRevision = snapshot.revision; lastNetworkSnapshotAt = performance.now();
    if (Number.isFinite(snapshot.serverTime)) serverClockOffset = snapshot.serverTime - Date.now();
    inputSeq = Math.max(inputSeq, Number.isSafeInteger(own.seq) ? own.seq : 0);
    serverSelf = own;
    authoritativePosition.set(own.x, heightAt(own.x, own.z), own.z);
    if (first || player.position.distanceTo(authoritativePosition) > 6) player.position.copy(authoritativePosition);
    if (!first && own.hp < hp) pulse(player.position, '#b97d86', 1, .25);
    maxHp = Math.max(1, own.maxHp); hp = clamp(own.hp, 0, maxHp);
    kills = Math.max(0, Number(snapshot.teamKills) || 0); ore = Math.max(0, Number(snapshot.teamOre) || 0);
    partyMembers = snapshot.players.filter(member => member.active !== false);
    root.querySelector('[data-room-code]').textContent = String(snapshot.code || '');
    root.querySelector('[data-party-count]').textContent = `${partyMembers.length} / 4 wardens`;
    root.querySelector('[data-network-state]').textContent = 'Server connected';
    partyEl.classList.remove('is-offline'); partyEl.title = 'Position, combat and rewards are server-verified.';
    networkFailed = false;
    const partyList = root.querySelector('[data-party-list]');
    partyList.replaceChildren();
    for (const member of partyMembers) {
      const row = document.createElement('li');
      const name = document.createElement('span'); name.textContent = `${member.name || 'Riftwarden'}${member.id === network.playerId ? ' · you' : ''}`;
      const health = document.createElement('span'); health.textContent = member.hp > 0 ? `${Math.ceil(member.hp)} HP` : 'Fallen';
      row.append(name, health); partyList.append(row);
      if (member.id === network.playerId) continue;
      let remote = remotePlayers.get(member.id);
      if (!remote) {
        const group = character(false, remotePlayers.size % 3 + 1); scene.add(group);
        const label = document.createElement('div'); label.className = 'vf-world-nameplate';
        const nameLabel = document.createElement('span'); nameLabel.textContent = member.name || 'Riftwarden';
        const hpBar = document.createElement('div'); const hpFill = document.createElement('i'); hpBar.append(hpFill);
        label.append(nameLabel, hpBar); nameplateLayer.append(label);
        group.position.set(member.x, heightAt(member.x, member.z), member.z);
        remote = { group, label, nameLabel, hpFill, target: group.position.clone(), hp: member.hp, facing: member.facing };
        remotePlayers.set(member.id, remote);
      }
      remote.nameLabel.textContent = member.name || 'Riftwarden';
      remote.target.set(member.x, heightAt(member.x, member.z), member.z);
      remote.hp = member.hp; remote.facing = member.facing;
      remote.hpFill.style.width = `${clamp(member.hp / Math.max(1, member.maxHp) * 100, 0, 100)}%`;
      remote.label.classList.toggle('is-fallen', member.hp <= 0);
    }
    const activeIds = new Set(partyMembers.map(member => member.id));
    for (const [id, remote] of remotePlayers) if (!activeIds.has(id)) {
      scene.remove(remote.group); remote.label.remove(); remotePlayers.delete(id);
    }
    for (const enemy of enemies) {
      const serverEnemy = snapshot.enemies.find(entry => entry.id === enemy.id);
      if (!serverEnemy) { enemy.alive = false; enemy.group.visible = false; continue; }
      const wasAlive = enemy.alive;
      const oldHp = enemy.hp;
      enemy.alive = serverEnemy.alive !== false && serverEnemy.hp > 0;
      enemy.group.visible = enemy.alive; enemy.hp = Math.max(0, Number(serverEnemy.hp) || 0);
      enemy.maxHp = Math.max(1, Number(serverEnemy.maxHp) || enemyMaxHp);
      enemy.destination.set(serverEnemy.x, heightAt(serverEnemy.x, serverEnemy.z), serverEnemy.z);
      if (first) enemy.group.position.copy(enemy.destination);
      if (!first && enemy.hp < oldHp) { burst(enemy.group.position, '#edb3e9'); enemy.hit = .25; }
      if (!first && wasAlive && !enemy.alive) message('The party drives back the Hollow.', 1.8);
    }
    for (const crystal of crystals) {
      const serverCrystal = snapshot.crystals.find(entry => entry.id === crystal.id);
      const active = Boolean(serverCrystal && !serverCrystal.collected);
      if (!first && crystal.active && !active) burst(crystal.group.position, '#8bf5d9');
      crystal.active = active; crystal.group.visible = active;
    }
    // Cosmetic action events are deduplicated; they never mutate the character ledger.
    for (const event of snapshot.events || []) {
      if (!event?.id || seenEventIds.has(event.id)) continue;
      seenEventIds.add(event.id);
      if (first) continue;
      if (event.playerId === network.playerId && event.type === 'attack') { attackPose = .4; pulse(player.position, '#f4e1ab', 2.7, .28); }
      if (event.type === 'heal' || event.type === 'dash') {
        const actor = event.playerId === network.playerId ? player : remotePlayers.get(event.playerId)?.group;
        if (actor) pulse(actor.position, event.type === 'heal' ? '#b7e99b' : '#94d4df', 2.5, .6);
      }
      if (event.playerId === network.playerId && typeof event.message === 'string') message(event.message.slice(0, 180), 2.2);
    }
    if (seenEventIds.size > 400) seenEventIds = new Set([...seenEventIds].slice(-200));
    if (snapshot.sealed && !complete) {
      complete = true; portalLight.color.set('#b6d99b'); portalHalo.material.color.set('#bbdba6');
      core.material.color.set('#456e53'); ringGlow.material.color.set('#c6dfad');
      if (!first) pulse(player.position, '#c9e8ab', 8, 1.5);
      message('THE PARTY HAS SEALED THE FRACTURE', 5);
      root.querySelector('[data-action="exit"]').textContent = 'Return victorious';
      root.querySelector('[data-pause-title]').textContent = 'The valley remembers.';
      root.querySelector('[data-pause-text]').textContent = 'The party sealed the fracture. Return to the sanctuary to review your server-saved progress.';
      root.querySelector('[data-action="resume"]').textContent = 'Take in the view';
    }
    if (hp <= 0 && !dead) {
      dead = true;
      root.querySelector('[data-pause-title]').textContent = 'Even light can falter.';
      root.querySelector('[data-pause-text]').textContent = 'You have fallen in this expedition. Return to the sanctuary to recover. Your party can continue.';
      root.querySelector('[data-action="resume"]').hidden = true;
      setPaused(true);
    }
    if (first) message(`Connected to room ${snapshot.code}. Your party awaits.`, 3);
    updateQuest(); status();
  }
  function updateRemotePlayers(dt) {
    for (const remote of remotePlayers.values()) {
      const dx = remote.target.x - remote.group.position.x, dz = remote.target.z - remote.group.position.z;
      const isMoving = Math.hypot(dx, dz) > .03 && remote.hp > 0;
      remote.group.position.lerp(remote.target, 1 - Math.exp(-dt * 12));
      remote.group.position.y = heightAt(remote.group.position.x, remote.group.position.z);
      const facing = remote.facing;
      if (facing && Math.hypot(facing.x, facing.z) > .1) remote.group.rotation.y = Math.atan2(-facing.x, -facing.z);
      remote.group.userData.legs[0].rotation.x = isMoving ? Math.sin(elapsed * 13) * .5 : 0;
      remote.group.userData.legs[1].rotation.x = -remote.group.userData.legs[0].rotation.x;
      remote.group.rotation.z = remote.hp > 0 ? 0 : Math.PI / 2;
      remote.group.userData.halo.material.opacity = remote.hp > 0 ? .22 : 0;
    }
  }
  function positionNameplates() {
    for (const remote of remotePlayers.values()) {
      const p = remote.group.position.clone().add(new THREE.Vector3(0, 2.3, 0)).project(camera);
      const visible = p.z > -1 && p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1;
      remote.label.hidden = !visible;
      if (visible) { remote.label.style.left = `${(p.x + 1) / 2 * root.clientWidth}px`; remote.label.style.top = `${(1 - p.y) / 2 * root.clientHeight}px`; }
    }
  }
  function setPaused(value) {
    if (disposed) return;
    paused = Boolean(value); keys.clear(); target = null; pointerRing.visible = false;
    if (online) { networkMove.set(0, 0, 0); pendingAction = null; }
    pauseEl.hidden = !paused;
    last = performance.now();
    if (!paused) renderer.domElement.focus({ preventScroll: true });
    status();
  }
  const listeners = [];
  function listen(element, type, handler, options) { element.addEventListener(type, handler, options); listeners.push(() => element.removeEventListener(type, handler, options)); }
  listen(window, 'keydown', event => {
    if (disposed || /INPUT|TEXTAREA|SELECT/.test(event.target?.tagName || '')) return;
    const k = event.key.toLowerCase();
    if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' ','1','2','3','e','escape'].includes(k)) event.preventDefault();
    if (k === 'escape' && !event.repeat) { if (!dead) setPaused(!paused); return; }
    if (paused || dead) return;
    keys.add(k);
    if (k === ' ' || k === '1') attack();
    if (!event.repeat && k === '2') dash();
    if (!event.repeat && k === '3') heal();
    if (!event.repeat && k === 'e') interact();
  });
  listen(window, 'keyup', event => keys.delete(event.key.toLowerCase()));
  listen(window, 'blur', () => { if (!dead) setPaused(true); });
  listen(document, 'visibilitychange', () => { if (document.hidden && !dead) setPaused(true); });
  listen(renderer.domElement, 'pointerdown', event => {
    if (event.button !== 0 || paused || dead) return;
    renderer.domElement.focus({ preventScroll: true });
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(terrain)[0];
    if (hit) {
      target = new THREE.Vector3(clamp(hit.point.x, -25, 25), 0, clamp(hit.point.z, -25, 25));
      pointerRing.position.set(target.x, heightAt(target.x, target.z) + .12, target.z); pointerRing.visible = true;
    }
  });
  listen(root, 'click', event => {
    const button = event.target.closest('button[data-action]'); if (!button) return;
    const action = button.dataset.action;
    if (action === 'exit') { safeEvent({ type: 'exit' }); return; }
    if (action === 'pause') setPaused(true);
    if (action === 'resume' && !dead) setPaused(false);
    if (action === 'attack') attack(); if (action === 'dash') dash(); if (action === 'heal') heal(); if (action === 'interact') interact();
    if (!paused) renderer.domElement.focus({ preventScroll: true });
  });
  for (const button of root.querySelectorAll('[data-dir]')) {
    const mapping = { up: 'w', left: 'a', down: 's', right: 'd' };
    listen(button, 'pointerdown', event => { event.preventDefault(); button.setPointerCapture(event.pointerId); keys.add(mapping[button.dataset.dir]); });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(button, name, () => keys.delete(mapping[button.dataset.dir]));
  }
  function resize() {
    if (disposed) return;
    const width = Math.max(1, root.clientWidth), height = Math.max(1, root.clientHeight);
    renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize); observer.observe(root); resize();

  function drawMap() {
    if (!map) return;
    map.clearRect(0, 0, 180, 180);
    map.fillStyle = palette.map; map.fillRect(0, 0, 180, 180);
    map.strokeStyle = '#a3a17b31'; map.lineWidth = 10; map.beginPath();
    for (let z = -25; z <= 25; z += 2) { const x = Math.sin(z * .16) * 2; const mx = 90 + x * 2.8, my = 90 + z * 2.8; if (z === -25) map.moveTo(mx, my); else map.lineTo(mx, my); }
    map.stroke();
    map.strokeStyle = '#93a47820'; map.lineWidth = 1;
    for (const [x, z] of [[-12, 10], [14, -4], [-15,-18], [16,18]]) { map.beginPath(); map.ellipse(90 + x * 2.8, 90 + z * 2.8, 12, 21, .6, 0, TAU); map.stroke(); }
    for (const c of crystals) if (c.active) { map.fillStyle = '#8de1cd'; map.fillRect(88 + c.x * 2.8, 88 + c.z * 2.8, 4, 4); }
    for (const e of enemies) if (e.alive) { map.fillStyle = '#c283a5'; map.beginPath(); map.arc(90 + e.group.position.x * 2.8, 90 + e.group.position.z * 2.8, 2.5, 0, TAU); map.fill(); }
    map.strokeStyle = complete ? '#c5dba4' : palette.riftRing; map.lineWidth = 2; map.beginPath(); map.arc(90, 90 - 18 * 2.8, 6, 0, TAU); map.stroke();
    for (const remote of remotePlayers.values()) { map.fillStyle = remote.hp > 0 ? '#9dcde5' : '#756e79'; map.beginPath(); map.arc(90 + remote.group.position.x * 2.8, 90 + remote.group.position.z * 2.8, 3.5, 0, TAU); map.fill(); }
    const px = 90 + player.position.x * 2.8, pz = 90 + player.position.z * 2.8;
    map.save(); map.translate(px, pz); map.rotate(-player.rotation.y); map.fillStyle = '#f0ddae'; map.beginPath(); map.moveTo(0, -6); map.lineTo(4, 4); map.lineTo(0, 2); map.lineTo(-4, 4); map.closePath(); map.fill(); map.restore();
  }
  function resolveObstacles(position) {
    for (const obstacle of obstacles) {
      const dx = position.x - obstacle.x, dz = position.z - obstacle.z, dist = Math.hypot(dx, dz), r = obstacle.r + .28;
      if (dist > 0 && dist < r) { position.x = obstacle.x + dx / dist * r; position.z = obstacle.z + dz / dist * r; }
    }
    position.x = clamp(position.x, -25, 25); position.z = clamp(position.z, -25, 25);
  }
  function movementIntent() {
    const move = new THREE.Vector3();
    const forward = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const right = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    if (forward || right) { move.set(right * .8 - forward * .6, 0, -right * .6 - forward * .8).normalize(); target = null; pointerRing.visible = false; }
    else if (target) {
      move.copy(target).sub(online ? authoritativePosition : player.position); move.y = 0;
      if (move.length() < (online ? .45 : .18)) { target = null; pointerRing.visible = false; move.set(0, 0, 0); } else move.normalize();
    }
    return move;
  }
  function update(dt) {
    elapsed += dt;
    attackTimer = Math.max(0, attackTimer - dt); dashTimer = Math.max(0, dashTimer - dt); healTimer = Math.max(0, healTimer - dt); attackPose = Math.max(0, attackPose - dt);
    messageTimer -= dt; if (messageTimer < 0) messageEl.style.opacity = '0';
    if (keys.has(' ') || keys.has('1')) attack();
    const move = paused || networkFailed ? new THREE.Vector3() : movementIntent();
    if (online) {
      networkMove.copy(move);
      const oldX = player.position.x, oldZ = player.position.z;
      player.position.lerp(authoritativePosition, 1 - Math.exp(-dt * 16));
      moving = Math.hypot(player.position.x - oldX, player.position.z - oldZ) > .001;
      const facing = serverSelf?.facing;
      if (facing && Math.hypot(facing.x, facing.z) > .1) player.rotation.y = Math.atan2(-facing.x, -facing.z);
      const serverNow = Date.now() + serverClockOffset;
      attackTimer = Math.max(0, ((serverSelf?.attackUntil || 0) - serverNow) / 1000);
      dashTimer = Math.max(0, ((serverSelf?.dashUntil || 0) - serverNow) / 1000);
      healTimer = Math.max(0, ((serverSelf?.healUntil || 0) - serverNow) / 1000);
      updateRemotePlayers(dt);
    } else {
      if (dashActive > 0) { dashActive -= dt; move.copy(lastDirection); }
      moving = move.lengthSq() > 0;
      if (moving && !dead) {
        lastDirection.copy(move); player.position.addScaledVector(move, dt * (dashActive > 0 ? 16 : 5.5));
        resolveObstacles(player.position); player.rotation.y = Math.atan2(-move.x, -move.z);
      }
    }
    player.position.y = heightAt(player.position.x, player.position.z);
    player.userData.legs[0].rotation.x = moving ? Math.sin(elapsed * 13) * .5 : 0;
    player.userData.legs[1].rotation.x = moving ? -Math.sin(elapsed * 13) * .5 : 0;
    player.userData.cloak.rotation.x = -.18 + (moving ? Math.sin(elapsed * 9) * .08 + .15 : Math.sin(elapsed * 1.8) * .03);
    player.userData.arm.rotation.y = attackPose > 0 ? Math.sin((.4 - attackPose) * 10) * 2.2 : 0;
    playerRing.position.copy(player.position); playerRing.position.y += .08;

    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      const direction = player.position.clone().sub(enemy.group.position); direction.y = 0;
      const distance = direction.length(); enemy.timer = Math.max(0, enemy.timer - dt); enemy.hit = Math.max(0, enemy.hit - dt);
      if (online) {
        enemy.group.position.lerp(enemy.destination, 1 - Math.exp(-dt * 14));
        const dx = enemy.destination.x - enemy.group.position.x, dz = enemy.destination.z - enemy.group.position.z;
        if (Math.hypot(dx, dz) > .03) enemy.group.rotation.y = Math.atan2(-dx, -dz);
        enemy.group.userData.legs[0].rotation.x = Math.hypot(dx, dz) > .02 ? Math.sin(elapsed * 9) * .3 : 0;
        enemy.group.userData.legs[1].rotation.x = -enemy.group.userData.legs[0].rotation.x;
      } else if (distance < 8 && !dead && !complete) {
        direction.normalize(); enemy.group.rotation.y = Math.atan2(-direction.x, -direction.z);
        if (distance > 1.45) { enemy.group.position.addScaledVector(direction, dt * (enemy.hit > 0 ? .15 : 2.1)); resolveObstacles(enemy.group.position); }
        if (distance < 1.85 && enemy.timer === 0 && dashActive <= 0) {
          const armor = clamp(Number((getStats() || {}).armor) || 0, 0, 18);
          hp = Math.max(0, hp - Math.max(3, 8 - armor * .18)); enemy.timer = 1.65;
          pulse(player.position, '#b97d86', 1, .25);
          if (hp <= 0 && !dead) {
            dead = true; safeEvent({ type: 'death' });
            root.querySelector('[data-pause-title]').textContent = 'Even light can falter.';
            root.querySelector('[data-pause-text]').textContent = 'The Hollow have driven you back. Return to the sanctuary, improve your equipment, and begin a new expedition.';
            root.querySelector('[data-action="resume"]').hidden = true;
            setPaused(true); status();
          }
        }
        enemy.group.userData.legs[0].rotation.x = Math.sin(elapsed * 9) * .3;
        enemy.group.userData.legs[1].rotation.x = -Math.sin(elapsed * 9) * .3;
      } else if (!complete) {
        const destination = enemy.home.clone().add(new THREE.Vector3(Math.sin(elapsed * .45 + enemy.home.x) * .6, 0, Math.cos(elapsed * .4) * .6));
        const wander = destination.sub(enemy.group.position); wander.y = 0;
        if (wander.length() > .2) enemy.group.position.addScaledVector(wander.normalize(), dt * .4);
      }
      enemy.group.position.y = heightAt(enemy.group.position.x, enemy.group.position.z);
      enemy.group.userData.halo.material.opacity = enemy.hit > 0 ? 1 : .3;
      enemy.health.scale.x = Math.max(0, enemy.hp / enemy.maxHp);
      enemy.barGroup.quaternion.copy(camera.quaternion); enemy.barGroup.rotation.y -= enemy.group.rotation.y;
      enemy.barGroup.visible = distance < 10;
    }
    const nearCrystal = crystals.find(c => c.active && Math.hypot(c.x - player.position.x, c.z - player.position.z) < 2.7);
    const nearPortal = Math.hypot(player.position.x, player.position.z + 18) < 4;
    prompt.innerHTML = networkFailed ? 'Connection interrupted. Waiting for the server…' : complete ? 'The fracture is sealed. Return to sanctuary when ready.' : nearCrystal ? '<kbd>E</kbd> Gather veil crystal' : nearPortal ? (kills >= 3 && ore >= 2 ? '<kbd>E</kbd> Seal the fracture' : 'The fracture needs 3 Hollow defeated and 2 crystals.') : '';
    for (const c of crystals) if (c.active) c.halo.material.opacity = .5 + Math.sin(elapsed * 2 + c.x) * .12;
    swirls.forEach((swirl, i) => { swirl.rotation.z = elapsed * (.3 + i * .15) * (i % 2 ? -1 : 1); swirl.scale.setScalar(1 + Math.sin(elapsed * 1.5 + i) * .04); });
    portalHalo.material.opacity = .65 + Math.sin(elapsed * 1.3) * .1;
    portalLight.intensity = 10 + Math.sin(elapsed * 2) * 2;
    for (let i = 0; i < motesN; i++) { moteData[i * 3] += Math.sin(elapsed * .2 + i) * dt * .12; moteData[i * 3 + 1] += Math.sin(elapsed + i * .8) * dt * .07; }
    motesG.attributes.position.needsUpdate = true;
    for (let i = effects.length - 1; i >= 0; i--) {
      const effect = effects[i]; effect.age += dt;
      if (effect.age >= effect.life) { scene.remove(effect.mesh); effect.mesh.geometry.dispose(); geometries.delete(effect.mesh.geometry); effect.mesh.material.dispose(); materials.delete(effect.mesh.material); effects.splice(i, 1); continue; }
      const progress = effect.age / effect.life;
      if (effect.type === 'ring') { effect.mesh.scale.setScalar(.25 + progress * effect.radius); effect.mesh.material.opacity = (1 - progress) * .7; }
      else { effect.velocity.y -= dt * 8; effect.mesh.position.addScaledVector(effect.velocity, dt); effect.mesh.scale.setScalar(1 - progress); }
    }
    const cameraTarget = player.position.clone().add(new THREE.Vector3(13.2, 17.6, 18.4));
    camera.position.lerp(cameraTarget, 1 - Math.exp(-dt * 4));
    camera.lookAt(player.position.x, player.position.y + .5, player.position.z - 1.7);
    healthFill.style.width = `${hp / maxHp * 100}%`; hpLabel.textContent = String(Math.ceil(hp));
    [attackTimer, dashTimer, healTimer].forEach((value, i) => { const e = cooldownEls[i]; e.hidden = value <= 0; e.style.display = value > 0 ? 'flex' : 'none'; e.textContent = value > 0 ? String(Math.ceil(value)) : ''; });
    drawMap();
    if (online) { positionNameplates(); if (performance.now() - lastNetworkSnapshotAt > 8000 && !networkFailed) markNetworkUnavailable('Waiting for an authoritative server update.'); }
    statusTime += dt; if (statusTime > .5) { statusTime = 0; status(); }
  }
  function animate(now) {
    if (disposed) return;
    const dt = Math.min((now - last) / 1000, .05); last = now;
    if (!paused || online) update(dt);
    renderer.render(scene, camera); frame = requestAnimationFrame(animate);
  }
  camera.position.copy(player.position).add(new THREE.Vector3(13.2, 17.6, 18.4));
  camera.lookAt(player.position.x, player.position.y + .5, player.position.z - 1.7);
  updateQuest(); message(online ? 'Joining your party in the Reach…' : palette.arrival, 4);
  if (online) {
    if (network.snapshot) applySnapshot(network.snapshot);
    unsubscribeNetwork = network.subscribe?.(applySnapshot);
    inputInterval = setInterval(sendNetworkInput, 250);
  }
  update(0); status();
  frame = requestAnimationFrame(animate);
  renderer.domElement.focus({ preventScroll: true });

  return {
    setPaused,
    dispose() {
      if (disposed) return; disposed = true; cancelAnimationFrame(frame); observer.disconnect();
      if (inputInterval) clearInterval(inputInterval);
      if (typeof unsubscribeNetwork === 'function') unsubscribeNetwork();
      pendingAction = null; networkMove.set(0, 0, 0);
      for (const remote of remotePlayers.values()) { scene.remove(remote.group); remote.label.remove(); }
      remotePlayers.clear();
      for (const remove of listeners) remove();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      renderer.dispose(); renderer.forceContextLoss(); root.remove();
    },
  };
}
