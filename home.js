/* Pixecore — scroll-driven 3D plant floor */
(() => {
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = t => Math.max(0, Math.min(1, t));
  const smooth = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  // 1 while within `hold` of chapter c, fading to 0 over `fade`
  const win = (p, c, hold = 0.3, fade = 0.4) => {
    const d = Math.abs(p - c);
    return d <= hold ? 1 : clamp01(1 - (d - hold) / fade);
  };

  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // industries: the photo panel follows the item that's open (or hovered)
  {
    const items = [...document.querySelectorAll(".ind")];
    const imgs = [...document.querySelectorAll("#indMedia img")];
    const cap = document.getElementById("indCap");
    const show = i => {
      imgs.forEach((im, k) => im.classList.toggle("on", k === i));
      const s = items[i] && items[i].querySelector("summary");
      if (cap && s) cap.textContent = `${s.querySelector(".n").textContent.replace(".", "")} · ${s.querySelector(".t").textContent}`;
    };
    const current = () => Math.max(0, items.map(d => d.open).lastIndexOf(true));
    items.forEach((d, i) => {
      d.addEventListener("toggle", () => show(d.open ? i : current()));
      d.querySelector("summary").addEventListener("pointerenter", () => show(i));
    });
    const list = document.querySelector(".ind-list");
    list && list.addEventListener("pointerleave", () => show(current()));
  }

  const loaderBar = document.getElementById("loaderBar");
  const loader = document.getElementById("loader");
  const setLoad = v => loaderBar && (loaderBar.style.width = v + "%");
  setLoad(20);

  if (!window.THREE) {
    loader.classList.add("done");
    return;
  }
  const THREE = window.THREE;

  /* ------------------------------------------------------------------ */
  /* Renderer + scene                                                    */
  /* ------------------------------------------------------------------ */
  const canvas = document.getElementById("scene");
  const stage = canvas.parentElement;
  const isMobile = matchMedia("(max-width: 760px)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  renderer.outputEncoding = THREE.sRGBEncoding;

  const scene = new THREE.Scene();
  const DAY = new THREE.Color(0xe9ecef);
  const NIGHT = new THREE.Color(0x070b10);
  scene.background = DAY.clone();
  scene.fog = new THREE.Fog(DAY.clone(), 110, 260);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 800);

  // colour-temperature contrast reads as real light: a warm sun, a cool sky and a warm bounce off the floor
  const hemi = new THREE.HemisphereLight(0xe3ecff, 0xd8cfc4, 0.28);
  const sun = new THREE.DirectionalLight(0xfff0db, 1.05);
  sun.position.set(38, 62, 24);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isMobile ? 1024 : 4096, isMobile ? 1024 : 4096);
  const fill = new THREE.DirectionalLight(0xcfdcff, 0.24);
  fill.position.set(-40, 30, -30);
  scene.add(fill);

  // soft studio environment so white surfaces pick up gentle gradients and reflections
  {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(100, 60, 100), new THREE.MeshBasicMaterial({ color: 0x8c949c, side: THREE.BackSide })));
    [[0, 29, 0, 70, 1, 70, 2.6], [-49, 12, 0, 1, 30, 70, 1.1], [49, 18, 20, 1, 20, 40, 0.7], [0, 12, 49, 60, 20, 1, 0.5]].forEach(([x, y, z, w, h, d, i]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i) }));
      m.position.set(x, y, z);
      env.add(m);
    });
    scene.environment = pmrem.fromScene(env, 0.04).texture;
    pmrem.dispose();
  }
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 50, bottom: -50, near: 10, far: 200 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun);

  const world = new THREE.Group();
  scene.add(world);

  /* ------------------------------------------------------------------ */
  /* Materials                                                           */
  /* ------------------------------------------------------------------ */
  // Solid geometry is clipped by this plane so the twin can be "scanned" away and rebuilt.
  const clip = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 999);
  const mat = (color, o = {}) => {
    const Ctor = o.physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    delete o.physical;
    const m = new Ctor(Object.assign({ color, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.55 }, o));
    m.clippingPlanes = [clip];
    m.clipShadows = true;
    return m;
  };
  const M = {
    white: mat(0xf5f6f7),
    light: mat(0xe4e7ea),
    mid: mat(0xc6ccd2),
    steel: mat(0xb4bcc5, { metalness: 0.6, roughness: 0.3, envMapIntensity: 1 }),
    dark: mat(0x2b3038, { roughness: 0.6 }),
    crate: mat(0xe2d3bb),
    signal: mat(0xff4f1a, { emissive: 0xff4f1a, emissiveIntensity: 0.25 }),
    green: mat(0x12b76a, { emissive: 0x12b76a, emissiveIntensity: 0.6 }),
    glass: mat(0xbfd3e2, { transparent: true, opacity: 0.32, roughness: 0.1, metalness: 0.1, depthWrite: false }),
    robot: mat(0xfafbfc, { physical: true, roughness: 0.3, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.15, envMapIntensity: 1 }),
    sand: mat(0xe9dcc3, { roughness: 0.95 }),
    yellow: mat(0xffc21a, { roughness: 0.5 }),
    visor: mat(0x0b0e12, { roughness: 0.15, metalness: 0.5 }),
    glow: mat(0xffffff, { emissive: 0x7fc4ff, emissiveIntensity: 0 }),
    belt: mat(0x3a4049, { roughness: 0.9 }),
    // graphite joint castings and rubber pads: the dark accents that make white robots read as machined parts
    joint: mat(0x353b44, { roughness: 0.38, metalness: 0.55, envMapIntensity: 0.9 }),
    rubber: mat(0x1c1f24, { roughness: 0.85 }),
    screen: mat(0x0d1a26, { emissive: 0x2f8cff, emissiveIntensity: 0.55, roughness: 0.2 })
  };
  const alertMat = mat(0xf5f6f7, { emissive: 0xff2a00, emissiveIntensity: 0 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x1f7bff, transparent: true, opacity: 0 });
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x2b8cff, transparent: true, opacity: 0, depthWrite: false });
  const ghostEdge = new THREE.LineBasicMaterial({ color: 0x1f7bff, transparent: true, opacity: 0 });
  const W = {
    body: mat(0x3d4651, { transparent: true }),
    vest: mat(0xff7a3d, { transparent: true }),
    skin: mat(0xc9a184, { transparent: true }),
    hat: mat(0xffc21a, { transparent: true, roughness: 0.4 })
  };

  /* ------------------------------------------------------------------ */
  /* Geometry helpers                                                    */
  /* ------------------------------------------------------------------ */
  function part(geo, m, x, y, z, parent = world, edges = edgeMat) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = !m.transparent || m === W.body || m === W.vest || m === W.hat || m === W.skin;
    mesh.receiveShadow = true;
    if (edges) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edges));
    parent.add(mesh);
    return mesh;
  }
  // bevelled boxes catch highlights on their edges, which is most of what reads as "rendered"
  const geoCache = new Map();
  function boxGeo(w, h, d, rr) {
    const k = [w, h, d, rr || 0].map(v => v.toFixed(3)).join();
    if (geoCache.has(k)) return geoCache.get(k);
    const min = Math.min(w, h, d);
    let g;
    if (min < 0.18 && !rr) g = new THREE.BoxGeometry(w, h, d);
    else {
      const r = rr ? Math.min(rr, min * 0.45) : Math.min(0.1, min * 0.14);
      const sh = new THREE.Shape();
      sh.moveTo(-w / 2 + r, -h / 2 + r);
      sh.lineTo(w / 2 - r, -h / 2 + r);
      sh.lineTo(w / 2 - r, h / 2 - r);
      sh.lineTo(-w / 2 + r, h / 2 - r);
      sh.closePath();
      g = new THREE.ExtrudeGeometry(sh, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 3, curveSegments: 1 });
      g.translate(0, 0, -(d - 2 * r) / 2);
      g.computeVertexNormals();
    }
    geoCache.set(k, g);
    return g;
  }
  const box = (w, h, d, m, x, y, z, parent, edges) => part(boxGeo(w, h, d), m, x, y + h / 2, z, parent, edges);
  // box with an explicit corner radius, for small rounded parts (robot shells, panels)
  const rbox = (w, h, d, r, m, x, y, z, parent, edges) => part(boxGeo(w, h, d, r), m, x, y + h / 2, z, parent, edges);
  // capsule hanging down from its top (y = 0 to -len), tapering rTop -> rBot: limbs and links
  function capsGeo(len, rTop, rBot = rTop, seg = 16) {
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI / 2;
      pts.push(new THREE.Vector2(Math.sin(a) * rBot, -len + rBot - Math.cos(a) * rBot));
    }
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI / 2 + (i / 6) * Math.PI / 2;
      pts.push(new THREE.Vector2(Math.sin(a) * rTop, -rTop - Math.cos(a) * rTop));
    }
    return new THREE.LatheGeometry(pts, seg);
  }
  const caps = (len, rTop, rBot, m, x, y, z, parent, edges) => part(capsGeo(len, rTop, rBot), m, x, y, z, parent, edges);
  // a joint hub: short cylinder whose axis runs along z (the axis the arm joints rotate about)
  const hub = (r, d, m, x, y, z, parent, edges = null) =>
    part(new THREE.CylinderGeometry(r, r, d, 28).rotateX(Math.PI / 2), m, x, y, z, parent, edges);
  // side profile of a cast robot link: two circles joined by tangents, extruded and bevelled
  function linkGeo(len, r0, r1, depth) {
    const k = "link" + [len, r0, r1, depth].join();
    if (geoCache.has(k)) return geoCache.get(k);
    const s = new THREE.Shape();
    s.moveTo(r0, 0);
    s.lineTo(r1, len);
    s.absarc(0, len, r1, 0, Math.PI, false);
    s.lineTo(-r0, 0);
    s.absarc(0, 0, r0, Math.PI, Math.PI * 2, false);
    const b = Math.min(0.05, depth * 0.15);
    const g = new THREE.ExtrudeGeometry(s, { depth: depth - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 24 });
    g.translate(0, 0, -(depth - 2 * b) / 2);
    g.computeVertexNormals();
    geoCache.set(k, g);
    return g;
  }
  const cyl = (r, h, m, x, y, z, parent, edges, seg = 28, r2) =>
    part(new THREE.CylinderGeometry(r, r2 === undefined ? r : r2, h, seg), m, x, y + h / 2, z, parent, edges);
  const group = (x = 0, y = 0, z = 0, parent = world) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const pipe = (points, r, m, parent = world) => {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, "catmullrom", 0.05);
    return part(new THREE.TubeGeometry(curve, 64, r, 10, false), m, 0, 0, 0, parent, null);
  };

  /* ------------------------------------------------------------------ */
  /* Ground, hall shell                                                  */
  /* ------------------------------------------------------------------ */
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.MeshStandardMaterial({ color: 0xe6e8ea, roughness: 1, envMapIntensity: 0.3 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(41, 0.12, 27),
    new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.95 })
  );
  slab.position.y = 0.06;
  slab.receiveShadow = true;
  scene.add(slab);

  // floor grid inside the hall
  {
    const pts = [];
    for (let x = -20; x <= 20; x += 2) pts.push(x, 0.13, -13, x, 0.13, 13);
    for (let z = -13; z <= 13; z += 2) pts.push(-20, 0.13, z, 20, 0.13, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9aa6b2, transparent: true, opacity: 0.18 })));
  }
  // aisle markings
  [[0, -3.6, 38, 0.12], [0, 4.2, 22, 0.12]].forEach(([x, z, w, d]) => box(w, 0.02, d, M.signal, x, 0.12, z, world, null));

  box(40.6, 5.2, 0.3, M.white, 0, 0.12, -13.15);
  box(0.3, 5.2, 26.6, M.white, -20.15, 0.12, 0);
  box(40.6, 0.9, 0.3, M.white, 0, 0.12, 13.15);
  box(0.3, 0.9, 26.6, M.white, 20.15, 0.12, 0);
  for (let x = -20; x <= 20; x += 8) {
    box(0.7, 6, 0.7, M.light, x, 0.12, -13.15);
    box(0.7, 1.4, 0.7, M.light, x, 0.12, 13.15);
  }
  // wall panel seams
  for (let x = -18; x <= 18; x += 2) box(0.06, 5, 0.08, M.light, x, 0.2, -12.98, world, null);
  for (let z = -11; z <= 11; z += 2) box(0.08, 5, 0.06, M.light, -19.98, 0.2, z, world, null);
  // overhead service pipes and cable tray along the back wall
  [[4.3, 0.16, M.steel], [4.75, 0.11, M.signal]].forEach(([y, r, m]) => pipe([[-19.6, y, -12.3], [19.6, y, -12.3]], r, m));
  box(39, 0.06, 0.5, M.mid, 0, 3.9, -12.2, world, null);
  for (let x = -18; x <= 18; x += 3) box(0.05, 0.6, 0.5, M.mid, x, 3.9, -12.2, world, null);
  // safety bollards at aisle ends
  [[-19, -3.6], [19, -3.6], [-11, 4.2], [11, 4.2], [-19, -2.4], [19, -2.4]].forEach(([x, z]) => {
    cyl(0.14, 0.9, M.yellow, x, 0.12, z, world, null, 14);
    cyl(0.145, 0.1, M.dark, x, 0.75, z, world, null, 14);
  });
  // fire extinguishers
  [[-19.8, -8], [-19.8, 2], [5, -12.85]].forEach(([x, z]) => cyl(0.13, 0.6, mat(0xd8261c, { roughness: 0.35 }), x + (x < 0 ? 0.25 : 0), 0.6, z + (z < -12 ? 0.25 : 0), world, null, 12));
  // pallets near the yard containers
  [[-24, -12], [-24, -9.8]].forEach(([x, z]) => {
    box(1.2, 0.14, 1.2, M.sand, x, 0, z, world, null);
    box(1.1, 0.9, 1.1, M.crate, x, 0.14, z);
  });
  // outdoor light poles
  [[-24, 16], [24, 16], [-24, -16], [44, -12], [44, 12]].forEach(([x, z]) => {
    cyl(0.1, 7, M.mid, x, 0, z, world, null, 8);
    box(0.9, 0.12, 0.35, M.white, x + 0.35, 7, z, world, null);
    box(0.7, 0.03, 0.25, M.glow, x + 0.35, 6.98, z, world, null);
  });
  // overhead truss on the back wall
  box(40.6, 0.5, 1.4, M.light, 0, 5.4, -12.5);
  // strip lights for the night scene
  const strips = [];
  for (let x = -16; x <= 16; x += 8) strips.push(box(5, 0.08, 0.2, M.glow, x, 5.32, -11.9, world, null));

  // night light pools: every glowing fixture also lights what's under it (warm sodium outside, cool LED inside)
  const nightLights = [];
  const pool = (color, x, y, z, max, dist) => {
    const l = new THREE.PointLight(color, 0, dist, 1.6);
    l.position.set(x, y, z);
    l.userData.max = max;
    scene.add(l);
    nightLights.push(l);
  };
  [[-24, 16], [24, 16], [-24, -16], [44, -12], [44, 12]].forEach(([x, z]) => pool(0xffb36b, x + 0.35, 6.4, z, 1.6, 13));
  for (let x = -16; x <= 16; x += 8) pool(0xa9d4ff, x, 4.6, -10.6, isMobile ? 0 : 0.7, 10);

  // dust drifting through the hall, catching the light
  const dust = (() => {
    const n = isMobile ? 140 : 380;
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(Math.random() - 0.5) * 39, 0.4 + Math.random() * 5.2, (Math.random() - 0.5) * 25], i * 3);
      seed[i] = Math.random() * 100;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, color: { value: new THREE.Color(0xfff3e0) }, opacity: { value: 0.5 }, scale: { value: innerHeight * 0.5 } },
      vertexShader: `
        attribute float seed; uniform float time; uniform float scale; varying float vA;
        void main(){
          vec3 p = position;
          p.x += sin(time * 0.11 + seed) * 0.9;
          p.y += sin(time * 0.07 + seed * 1.7) * 0.5;
          p.z += cos(time * 0.09 + seed * 0.6) * 0.9;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (0.05 + fract(seed) * 0.05) * scale / -mv.z;
          vA = 0.4 + 0.6 * fract(seed * 7.3);
        }`,
      fragmentShader: `
        uniform vec3 color; uniform float opacity; varying float vA;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(color, smoothstep(0.5, 0.0, d) * opacity * vA);
        }`
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    scene.add(pts);
    return m;
  })();

  /* ------------------------------------------------------------------ */
  /* Zone A — robot cell                                                 */
  /* ------------------------------------------------------------------ */
  // safety fence
  [[-11, -10.2, 9.6, 0.06], [-15.8, -6, 0.06, 8.4], [-6.2, -6, 0.06, 8.4]].forEach(([x, z, w, d]) =>
    box(w, 1.6, d, M.glass, x, 0.12, z)
  );
  [[-15.8, -10.2], [-6.2, -10.2], [-15.8, -1.8], [-6.2, -1.8]].forEach(([x, z]) => box(0.12, 1.7, 0.12, M.signal, x, 0.12, z, world, null));
  box(3.4, 0.95, 1.8, M.mid, -11, 0.12, -6);
  box(1.2, 0.5, 0.9, M.crate, -11, 1.07, -6);

  // six-axis industrial arm: cast links, motor hubs on every joint, counterbalance and cable dress
  function makeArm(x, z, m) {
    const g = group(x, 0.12, z);
    // floor plate, anchor bolts, cast base
    rbox(1.7, 0.08, 1.7, 0.04, M.dark, 0, 0, 0, g, null);
    for (let i = 0; i < 4; i++) cyl(0.05, 0.06, M.steel, Math.cos(i * 1.571 + 0.785) * 0.7, 0.08, Math.sin(i * 1.571 + 0.785) * 0.7, g, null, 10);
    part(new THREE.LatheGeometry([[0, 0], [0.66, 0], [0.66, 0.08], [0.56, 0.16], [0.52, 0.32], [0, 0.32]].map(([a, b]) => new THREE.Vector2(a, b)), 40), M.joint, 0, 0.08, 0, g);
    const turret = group(0, 0.4, 0, g);
    // J1 turret casting with the J2 motor on its side
    part(new THREE.LatheGeometry([[0, 0], [0.52, 0], [0.5, 0.12], [0.4, 0.42], [0.36, 0.62], [0, 0.62]].map(([a, b]) => new THREE.Vector2(a, b)), 40), m, 0, 0, 0, turret);
    rbox(0.62, 0.5, 0.78, 0.12, m, 0.06, 0.32, 0, turret);
    hub(0.24, 0.3, M.joint, 0.06, 0.75, 0.48, turret);
    hub(0.17, 0.06, M.steel, 0.06, 0.75, 0.64, turret);
    const shoulder = group(0, 0.75, 0, turret);
    hub(0.33, 0.6, M.joint, 0, 0, 0, shoulder);
    // upper arm link + gas-spring counterbalance on its back
    part(linkGeo(2.2, 0.3, 0.24, 0.4), m, 0, 0, 0, shoulder);
    caps(0.9, 0.07, 0.07, M.steel, -0.34, 0.95, 0.24, shoulder, null).rotation.z = 0.12;
    caps(0.5, 0.045, 0.045, M.mid, -0.31, 0.25, 0.24, shoulder, null);
    // cable dress pack running up the link
    pipe([[-0.2, 0.25, -0.24], [-0.33, 1.1, -0.27], [-0.24, 2.0, -0.24]], 0.045, M.joint, shoulder);
    const elbow = group(0, 2.2, 0, shoulder);
    hub(0.27, 0.5, M.joint, 0, 0, 0, elbow);
    hub(0.15, 0.06, M.steel, 0, 0, 0.28, elbow);
    // J3 housing with the wrist motors packed behind the elbow
    rbox(0.42, 0.5, 0.44, 0.12, m, 0, -0.42, 0, elbow);
    [-0.1, 0.1].forEach(dz => caps(0.32, 0.09, 0.09, M.joint, 0, -0.38, dz, elbow, null));
    // forearm: a round tapered tube with the J4 roll seam
    part(new THREE.CylinderGeometry(0.15, 0.2, 1.45, 28), m, 0, 0.9, 0, elbow);
    cyl(0.205, 0.06, M.joint, 0, 0.45, 0, elbow, null, 28);
    const wrist = group(0, 1.8, 0, elbow);
    hub(0.15, 0.34, M.joint, 0, 0, 0, wrist);
    part(linkGeo(0.26, 0.14, 0.11, 0.26), m, 0, 0, 0, wrist);
    // J6 flange with a parallel gripper; it rolls and its fingers open and close
    const flange = group(0, 0.38, 0, wrist);
    cyl(0.1, 0.05, M.steel, 0, 0, 0, flange, null, 24);
    rbox(0.36, 0.13, 0.2, 0.04, M.joint, 0, 0.05, 0, flange);
    box(0.3, 0.015, 0.205, M.signal, 0, 0.12, 0, flange, null);
    const fingers = [-1, 1].map(s => {
      const f = group(s * 0.1, 0.18, 0, flange);
      rbox(0.045, 0.2, 0.12, 0.015, M.steel, 0, 0, 0, f, null);
      rbox(0.05, 0.05, 0.13, 0.015, M.rubber, s * -0.01, 0.16, 0, f, null);
      return f;
    });
    return { g, turret, shoulder, elbow, wrist, flange, fingers };
  }
  const arms = [makeArm(-13.6, -6, alertMat), makeArm(-8.4, -6, M.white)];
  arms[1].turret.rotation.y = Math.PI;

  /* ------------------------------------------------------------------ */
  /* Zone B — conveyor line                                              */
  /* ------------------------------------------------------------------ */
  const CONV = { x0: -17, x1: 13, z: 1.5 };
  box(30, 0.72, 1.5, M.light, -2, 0.12, CONV.z);
  box(30, 0.08, 1.24, M.belt, -2, 0.84, CONV.z, world, null);
  for (let x = -16.5; x <= 12.5; x += 3) box(0.12, 0.84, 1.6, M.mid, x, 0.12, CONV.z, world, null);
  // scanner arch
  box(0.25, 2.4, 0.25, M.white, 4, 0.12, CONV.z - 0.95);
  box(0.25, 2.4, 0.25, M.white, 4, 0.12, CONV.z + 0.95);
  box(0.5, 0.35, 2.2, M.white, 4, 2.4, CONV.z);
  box(0.12, 0.05, 1.6, M.signal, 4, 2.33, CONV.z, world, null);
  const crates = [];
  for (let i = 0; i < 11; i++) {
    const c = box(0.8, 0.6, 0.8, M.crate, 0, 0.92, CONV.z);
    c.userData.o = i / 11;
    crates.push(c);
  }

  /* ------------------------------------------------------------------ */
  /* Zone C — CNC row                                                    */
  /* ------------------------------------------------------------------ */
  const cncs = [];
  [-1, 4, 9, 14].forEach((x, i) => {
    const g = group(x, 0.12, -9.4);
    // plinth, enclosure, roof hood
    rbox(3.5, 0.3, 2.7, 0.04, M.dark, 0, 0, 0, g, null);
    // enclosure: a rear body plus a frame around the door opening, so the cell inside is visible
    rbox(3.6, 2.3, 1.7, 0.08, M.white, 0, 0.3, -0.55, g);
    box(0.4, 2.3, 1.1, M.white, -1.6, 0.3, 0.85, g);
    box(1.2, 2.3, 1.1, M.white, 1.2, 0.3, 0.85, g);
    box(2.0, 0.35, 1.1, M.white, -0.4, 0.3, 0.85, g);
    box(2.0, 0.65, 1.1, M.white, -0.4, 1.95, 0.85, g);
    rbox(3.4, 0.4, 2.6, 0.1, M.light, -0.1, 2.6, -0.05, g);
    // machining cell: dark back wall, table, vice and a spindle that plunges
    box(2.0, 1.3, 0.04, M.joint, -0.4, 0.65, 0.32, g, null);
    box(1.6, 0.1, 0.8, M.steel, -0.4, 0.65, 0.85, g, null);
    box(0.36, 0.16, 0.24, M.dark, -0.4, 0.75, 0.85, g, null);
    const spindle = group(-0.4, 1.38, 0.8, g);
    box(0.2, 0.7, 0.2, M.mid, 0, 0.45, 0, spindle, null);
    rbox(0.42, 0.5, 0.4, 0.06, M.light, 0, 0, 0, spindle, null);
    cyl(0.09, 0.22, M.steel, 0, -0.22, 0, spindle, null, 16);
    cyl(0.025, 0.14, M.yellow, 0, -0.34, 0, spindle, null, 8);
    // door glass and handle
    box(2.0, 1.3, 0.04, M.glass, -0.4, 0.65, 1.42, g, null);
    cyl(0.025, 0.9, M.steel, 0.5, 0.85, 1.5, g, null, 8);
    box(3.62, 0.06, 0.04, M.signal, 0, 2.48, 1.42, g, null);
    // side vents
    for (let v = 0; v < 6; v++) box(0.04, 0.03, 1.4, M.dark, 1.82, 1.1 + v * 0.12, 0, g, null);
    // control pendant on a swing arm, with a lit HMI screen
    box(0.08, 0.08, 0.5, M.mid, 1.6, 2.2, 1.55, g, null);
    rbox(0.62, 0.9, 0.16, 0.05, M.dark, 1.6, 1.25, 1.85, g, null);
    box(0.46, 0.34, 0.02, M.screen, 1.6, 1.68, 1.94, g, null);
    for (let b = 0; b < 3; b++) cyl(0.03, 0.03, b === 2 ? M.signal : M.green, 1.45 + b * 0.15, 1.42, 1.94, g, null, 10).rotation.x = Math.PI / 2;
    // stack light: red, amber, green from the top
    cyl(0.04, 1.0, M.mid, 1.55, 3.0, 1.1, g, null, 8);
    cyl(0.11, 0.18, mat(0x5a1d16, { roughness: 0.3 }), 1.55, 4.0, 1.1, g, null, 16);
    cyl(0.11, 0.18, mat(0x6b5214, { roughness: 0.3 }), 1.55, 4.18, 1.1, g, null, 16);
    const lamp = cyl(0.11, 0.2, M.green, 1.55, 4.36, 1.1, g, null, 16);
    cyl(0.08, 0.04, M.dark, 1.55, 4.56, 1.1, g, null, 16);
    // chip conveyor out of the side into a bin, and the coolant tank behind
    rbox(0.5, 0.35, 1.6, 0.05, M.mid, -2.05, 0.2, 0.2, g, null);
    rbox(0.7, 0.55, 0.7, 0.05, M.signal, -2.15, 0, 1.25, g, null);
    rbox(1.4, 0.7, 0.6, 0.06, M.light, 0.6, 0, -1.65, g, null);
    cncs.push({ g, lamp, x, spindle });
    box(2.6, 0.02, 1.4, M.light, 0, 0, 2.3, g, null);
  });

  /* ------------------------------------------------------------------ */
  /* Zone D — storage racks                                              */
  /* ------------------------------------------------------------------ */
  function rack(x, z0, z1) {
    const len = z1 - z0;
    const zc = (z0 + z1) / 2;
    for (let z = z0; z <= z1 + 0.01; z += len / 3) {
      box(0.12, 3.6, 0.12, M.signal, x - 0.6, 0.12, z, world, null);
      box(0.12, 3.6, 0.12, M.signal, x + 0.6, 0.12, z, world, null);
    }
    [0.2, 1.4, 2.6].forEach(y => {
      box(1.3, 0.08, len, M.mid, x, 0.12 + y, zc);
      for (let z = z0 + 0.6; z < z1 - 0.3; z += 1.1) {
        if (Math.sin(x * 7 + z * 3 + y * 5) > -0.35) box(0.85, 0.65, 0.85, M.crate, x, 0.2 + y, z);
      }
    });
  }
  rack(16.2, 3.5, 11.5);
  rack(19.2, 3.5, 11.5);

  /* ------------------------------------------------------------------ */
  /* Zone E — mechanical / engine room                                   */
  /* ------------------------------------------------------------------ */
  box(8, 3.2, 0.2, M.light, -16, 0.12, 4.6);
  box(2.4, 3.2, 0.2, M.light, -9.2, 0.12, 4.6);
  box(0.2, 3.2, 8.4, M.light, -8, 0.12, 8.8);
  // generator / engine block
  box(5, 1.9, 2.4, M.mid, -15, 0.12, 9.8);
  box(4.2, 0.6, 1.8, M.steel, -15, 2.02, 9.8);
  for (let i = 0; i < 6; i++) cyl(0.22, 0.45, M.dark, -16.8 + i * 0.72, 2.62, 9.8, world, null, 14);
  const gen = cyl(0.35, 3.6, M.steel, -12.9, 0.12, 11.6, world, null, 16);
  // pumps
  [[-10.6, 11.6], [-10.6, 8.2]].forEach(([x, z]) => {
    box(1.4, 0.3, 1, M.dark, x, 0.12, z);
    part(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 20).rotateZ(Math.PI / 2), M.white, x, 0.88, z);
    box(0.5, 0.6, 0.6, M.signal, x + 0.85, 0.42, z, world, null);
  });
  // electrical panel
  box(0.5, 2.3, 1.6, M.white, -19.6, 0.12, 6.2);
  box(0.04, 0.5, 0.8, M.glow, -19.33, 1.4, 6.2, world, null);
  // valve V-14
  const valve = part(new THREE.TorusGeometry(0.34, 0.06, 8, 24), M.signal, -10.2, 1.5, 6.4, world, null);
  valve.rotation.y = Math.PI / 2;
  pipe([[-12.2, 0.88, 11.6], [-10.2, 0.88, 11.6], [-10.2, 1.5, 9.5], [-10.2, 1.5, 6.4], [-10.2, 1.5, 5.2], [-12, 2.6, 5.0], [-17.4, 2.6, 5.0]], 0.13, M.steel);
  pipe([[-12.2, 0.88, 8.2], [-14, 0.88, 7.4], [-15, 1.2, 8.6]], 0.11, M.steel);

  /* ------------------------------------------------------------------ */
  /* Zone H — control room                                               */
  /* ------------------------------------------------------------------ */
  box(6, 2.8, 4.4, M.glass, 9.5, 0.12, 10.4);
  box(6.3, 0.18, 4.7, M.white, 9.5, 2.92, 10.4);
  [[6.6, 8.3], [12.4, 8.3], [6.6, 12.5], [12.4, 12.5]].forEach(([x, z]) => box(0.16, 2.8, 0.16, M.white, x, 0.12, z, world, null));
  box(4, 0.8, 0.8, M.white, 9.5, 0.12, 11.6);
  [8.3, 9.5, 10.7].forEach(x => box(0.9, 0.55, 0.06, M.dark, x, 0.92, 11.4, world, null));

  /* ------------------------------------------------------------------ */
  /* Outside — tank farm, stack, pipe rack, containers                   */
  /* ------------------------------------------------------------------ */
  function tank(x, z, r, h) {
    cyl(r, h, M.white, x, 0, z, world, edgeMat, 48);
    for (let y = 1; y < h; y += 1.1) {
      const ring = part(new THREE.TorusGeometry(r + 0.02, 0.03, 4, 64), M.light, x, y, z, world, null);
      ring.rotation.x = Math.PI / 2;
    }
    part(new THREE.SphereGeometry(r, 48, 12, 0, Math.PI * 2, 0, 0.35), M.white, x, h - r * Math.cos(0.35), z, world, null);
    box(0.5, 0.06, 0.5, M.signal, x, h + 0.15, z, world, null);
    // roof handrail
    const rail = part(new THREE.TorusGeometry(r * 0.92, 0.035, 6, 72), M.steel, x, h + 0.9, z, world, null);
    rail.rotation.x = Math.PI / 2;
    for (let a = 0; a < 16; a++) cyl(0.03, 0.9, M.steel, x + Math.cos(a * 0.3927) * r * 0.92, h - 0.02, z + Math.sin(a * 0.3927) * r * 0.92, world, null, 6);
    // caged ladder on the side facing the hall
    const lx = x - r - 0.25;
    box(0.06, h + 0.9, 0.06, M.steel, lx, 0, z - 0.3, world, null);
    box(0.06, h + 0.9, 0.06, M.steel, lx, 0, z + 0.3, world, null);
    for (let y = 0.4; y < h + 0.8; y += 0.35) box(0.04, 0.04, 0.6, M.steel, lx, y, z, world, null);
    for (let y = 2.4; y < h + 0.8; y += 0.9) {
      const hoop = part(new THREE.TorusGeometry(0.42, 0.025, 4, 20, Math.PI), M.steel, lx, y, z, world, null);
      hoop.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    }
    // inlet nozzles
    [0.9, -0.9].forEach(dz => {
      const n = part(new THREE.CylinderGeometry(0.22, 0.22, 0.6, 16).rotateZ(Math.PI / 2), M.light, x - r - 0.2, 1.1, z + dz * r * 0.5, world, null);
      part(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 16).rotateZ(Math.PI / 2), M.steel, -0.32, 0, 0, n, null);
    });
    // bund wall around the tank
    const bund = part(new THREE.RingGeometry(r + 1, r + 1.3, 64), M.sand, x, 0.02, z, world, null);
    bund.rotation.x = -Math.PI / 2;
  }
  tank(31, -6.5, 5, 6.5);
  tank(30, 7.5, 3.8, 9);
  // spherical tank on legs
  {
    const sx = 42, sz = 0;
    for (let a = 0; a < 4; a++) cyl(0.15, 3.4, M.mid, sx + Math.cos(a * 1.57 + 0.78) * 2.1, 0, sz + Math.sin(a * 1.57 + 0.78) * 2.1, world, null, 8);
    part(new THREE.SphereGeometry(2.8, 40, 24), M.white, sx, 5.6, sz);
  }
  // stack
  cyl(0.7, 18, M.white, 23.5, 0, -16, world, edgeMat, 24, 0.9);
  cyl(0.72, 1.4, M.signal, 23.5, 15.2, -16, world, null, 24);
  // pipe rack from tanks to hall
  for (let x = 21; x <= 26; x += 2.5) {
    box(0.2, 3.2, 0.2, M.mid, x, 0, -1.4, world, null);
    box(0.2, 3.2, 0.2, M.mid, x, 0, 1.4, world, null);
    box(0.25, 0.2, 3, M.mid, x, 3.2, 0, world, null);
  }
  [-0.8, 0, 0.8].forEach((z, i) => pipe([[20.2, 3.55, z], [27, 3.55, z], [28, 3.55 - i * 0.2, z * 1.4]], 0.16, i === 1 ? M.signal : M.steel));
  // containers
  [[-29, -9, 0xf5f6f7], [-29, -5.8, 0xd8dde2], [-29, -2.6, 0xf5f6f7]].forEach(([x, z, c]) => box(6, 2.6, 2.4, mat(c), x, 0, z));
  box(6, 2.6, 2.4, M.white, -29, 2.6, -7.4);

  /* ------------------------------------------------------------------ */
  /* Perimeter fence + patrol route                                      */
  /* ------------------------------------------------------------------ */
  const route = new THREE.CatmullRomCurve3(
    [[-34, -20], [10, -22], [50, -18], [52, 0], [48, 18], [10, 21], [-34, 19], [-37, 0]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
    true,
    "centripetal"
  );
  {
    const len = route.getLength();
    const n = Math.floor(len / 3.2);
    const rail = [];
    for (let i = 0; i <= n; i++) {
      const p = route.getPointAt(i / n).multiplyScalar(1.08);
      if (i < n) cyl(0.06, 1.3, M.mid, p.x, 0, p.z, world, null, 6);
      rail.push(new THREE.Vector3(p.x, 1.25, p.z));
    }
    const rg = new THREE.BufferGeometry().setFromPoints(rail);
    scene.add(new THREE.Line(rg, new THREE.LineBasicMaterial({ color: 0xb4bcc5 })));
    // patrol trail drawn on the ground
    const trail = route.getSpacedPoints(400).map(p => new THREE.Vector3(p.x, 0.04, p.z));
    const tg = new THREE.BufferGeometry().setFromPoints(trail);
    var trailMat = new THREE.LineDashedMaterial({ color: 0xff4f1a, dashSize: 0.8, gapSize: 0.6, transparent: true, opacity: 0 });
    const tl = new THREE.Line(tg, trailMat);
    tl.computeLineDistances();
    scene.add(tl);
  }

  /* ------------------------------------------------------------------ */
  /* People, humanoids, robot dog                                        */
  /* ------------------------------------------------------------------ */
  function makeWorker() {
    const g = group();
    const legs = [-0.11, 0.11].map(x => {
      const hip = group(x, 0.86, 0, g);
      box(0.15, 0.84, 0.17, W.body, 0, -0.84, 0, hip, null);
      return hip;
    });
    cyl(0.25, 0.68, W.vest, 0, 0.84, 0, g, null, 12);
    const arms2 = [-0.32, 0.32].map(x => {
      const sh = group(x, 1.45, 0, g);
      box(0.11, 0.62, 0.12, W.vest, 0, -0.62, 0, sh, null);
      return sh;
    });
    part(new THREE.SphereGeometry(0.15, 14, 10), W.skin, 0, 1.68, 0, g, null);
    part(new THREE.SphereGeometry(0.18, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), W.hat, 0, 1.73, 0, g, null);
    return { g, legs, arms: arms2 };
  }
  const walkers = [
    { a: [-4, -3.6], b: [17, -3.6], s: 1.1 },
    { a: [16, -2.6], b: [-3, -2.6], s: 0.9 },
    { a: [-6, 4.2], b: [8, 4.2], s: 0.8 },
    { a: [6, 6.5], b: [6, 11.5], s: 0.6 },
    { a: [-19, -1], b: [-7, -1], s: 1.0 }
  ].map((w, i) => Object.assign(makeWorker(), w, { ph: i * 1.7, id: "P-0" + (i + 3) }));

  // engineer in the engine room — walks the annotated LINK path
  const engineer = makeWorker();
  const linkCurve = new THREE.CatmullRomCurve3(
    [[-9.6, 2.6], [-11.2, 3.8], [-11.2, 5.6], [-12.5, 7.2], [-14.4, 7.6], [-18.6, 7.2], [-18.6, 6.2]].map(([x, z]) => new THREE.Vector3(x, 0.2, z))
  );
  const linkPath = part(new THREE.TubeGeometry(linkCurve, 160, 0.09, 8, false), mat(0xff4f1a, { emissive: 0xff4f1a, emissiveIntensity: 0.8 }), 0, 0, 0, world, null);
  linkPath.castShadow = false;
  const linkTotal = linkPath.geometry.index.count;
  linkPath.geometry.setDrawRange(0, 0);
  const valveRing = part(new THREE.RingGeometry(0.5, 0.62, 40), mat(0xff4f1a, { emissive: 0xff4f1a, emissiveIntensity: 1, transparent: true, side: THREE.DoubleSide }), -10.2, 1.5, 6.4, world, null);
  valveRing.rotation.y = Math.PI / 2;

  function makeHumanoid(mb, mj, mv, edges) {
    const g = group();
    const hips = group(0, 0.96, 0, g);
    // pelvis + waist actuator
    rbox(0.34, 0.16, 0.22, 0.06, mj, 0, -0.14, 0, hips, edges);
    cyl(0.1, 0.12, mj, 0, 0.0, 0, hips, null, 20);
    const torso = group(0, 0, 0, hips);
    // tapered chest shell, sternum light, battery pack on the back
    part(new THREE.CylinderGeometry(0.2, 0.15, 0.42, 20, 1).scale(1.15, 1, 0.68), mb, 0, 0.33, 0, torso, edges);
    rbox(0.42, 0.12, 0.25, 0.05, mb, 0, 0.48, 0, torso, edges);
    box(0.12, 0.035, 0.02, M.glow, 0, 0.42, 0.135, torso, null);
    rbox(0.26, 0.3, 0.07, 0.03, mj, 0, 0.18, -0.15, torso, null);
    // neck and head with a wrap-around visor
    cyl(0.045, 0.1, mj, 0, 0.6, 0, torso, null, 12);
    rbox(0.2, 0.24, 0.22, 0.08, mb, 0, 0.66, 0, torso, edges);
    part(new THREE.CylinderGeometry(0.106, 0.106, 0.085, 24, 1, true, -1.0, 2.0), mv, 0, 0.8, 0.012, torso, null);
    const armsH = [-1, 1].map(s => {
      const sh = group(s * 0.29, 0.5, 0, torso);
      part(new THREE.SphereGeometry(0.07, 16, 12), mj, 0, 0, 0, sh, null);
      rbox(0.13, 0.1, 0.16, 0.04, mb, s * 0.02, 0.0, 0, sh, null);
      caps(0.3, 0.055, 0.048, mb, 0, -0.03, 0, sh, edges);
      const el = group(0, -0.32, 0, sh);
      hub(0.045, 0.09, mj, 0, 0, 0, el).rotation.y = Math.PI / 2;
      caps(0.26, 0.046, 0.04, mj, 0, -0.02, 0, el, edges);
      rbox(0.06, 0.1, 0.08, 0.025, mj, 0, -0.38, 0.0, el, null);
      return { sh, el };
    });
    const legsH = [-1, 1].map(s => {
      const hip = group(s * 0.11, -0.12, 0, hips);
      part(new THREE.SphereGeometry(0.07, 16, 12), mj, 0, 0, 0, hip, null);
      caps(0.4, 0.075, 0.062, mb, 0, -0.02, 0, hip, edges);
      const knee = group(0, -0.4, 0, hip);
      hub(0.058, 0.13, mj, 0, 0, 0, knee).rotation.y = Math.PI / 2;
      caps(0.36, 0.06, 0.05, mj, 0, -0.02, 0, knee, edges);
      rbox(0.12, 0.06, 0.25, 0.025, mb, 0, -0.44, 0.04, knee, edges);
      return { hip, knee };
    });
    const crate = box(0.6, 0.45, 0.5, mb === ghostMat ? ghostMat : M.crate, 0, 0.98, 0.42, g, edges);
    return { g, hips, arms: armsH, legs: legsH, crate };
  }
  const humanoid = makeHumanoid(M.robot, M.dark, M.visor, edgeMat);
  const ghosts = [];
  for (let i = 0; i < 6; i++) {
    const h = makeHumanoid(ghostMat, ghostMat, ghostMat, ghostEdge);
    h.off = { t: i * 0.17, dx: -(i % 3) * 0.9, dz: Math.floor(i / 3) * 1.1 - 0.4 };
    ghosts.push(h);
  }
  // pick at the rack, drop at the end of the conveyor
  const PICK = new THREE.Vector3(14.9, 0.12, 7.4);
  const DROP = new THREE.Vector3(13.9, 0.12, 2.9);

  function makeDog() {
    const g = group();
    const body = group(0, 0.74, 0, g);
    // rounded body shell over a graphite belly pan, with handle bars and a sensor mast
    rbox(0.42, 0.24, 0.98, 0.1, M.robot, 0, -0.12, 0, body);
    rbox(0.36, 0.08, 0.9, 0.035, M.joint, 0, -0.18, 0, body, null);
    // graphite side band and orange flank marker: contrast so the white shell holds up against a bright floor
    rbox(0.44, 0.07, 0.8, 0.03, M.joint, 0, -0.1, 0, body, null);
    [-1, 1].forEach(s => box(0.01, 0.025, 0.3, M.signal, s * 0.222, -0.075, -0.2, body, null));
    [-0.13, 0.13].forEach(x => pipe([[x, 0.1, -0.28], [x, 0.18, -0.2], [x, 0.18, 0.12], [x, 0.1, 0.2]], 0.018, M.joint, body));
    // sensor head: dark face, stereo cameras, status light
    rbox(0.32, 0.2, 0.24, 0.07, M.joint, 0, -0.1, 0.56, body, null);
    box(0.2, 0.04, 0.02, M.glow, 0, -0.03, 0.685, body, null);
    [-0.08, 0.08].forEach(x => cyl(0.03, 0.03, M.visor, x, 0.03, 0.685, body, null, 12).rotation.x = Math.PI / 2);
    cyl(0.03, 0.2, M.joint, 0, 0.12, -0.32, body, null, 10);
    cyl(0.06, 0.06, M.steel, 0, 0.32, -0.32, body, null, 16);
    const legs = [[-0.24, 0.38], [0.24, 0.38], [-0.24, -0.38], [0.24, -0.38]].map(([x, z]) => {
      const hip = group(x, -0.16, z, body);
      hub(0.075, 0.12, M.joint, 0, 0, 0, hip).rotation.y = Math.PI / 2;
      caps(0.32, 0.055, 0.045, M.robot, 0, 0.0, 0, hip, null);
      const knee = group(0, -0.3, 0, hip);
      hub(0.04, 0.09, M.joint, 0, 0, 0, knee).rotation.y = Math.PI / 2;
      caps(0.3, 0.035, 0.025, M.joint, 0, 0.0, 0, knee, null);
      part(new THREE.SphereGeometry(0.04, 12, 10), M.rubber, 0, -0.29, 0, knee, null);
      return { hip, knee };
    });
    return { g, body, legs };
  }
  const dog = makeDog();
  const dogPulse = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.05, 48),
    new THREE.MeshBasicMaterial({ color: 0xff4f1a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
  );
  dogPulse.rotation.x = -Math.PI / 2;
  scene.add(dogPulse);

  /* ------------------------------------------------------------------ */
  /* Real robot models: Unitree H1, Unitree Go2, Universal Robots UR10e  */
  /* ------------------------------------------------------------------ */
  // Converted from MuJoCo Menagerie (see assets/robots/README.txt). They load after the first frame;
  // the procedural rigs above keep driving the motion and stand in until the models arrive.
  const noAOExtra = [];
  const RM = {
    h1: {
      black: mat(0x2a2e35, { roughness: 0.42, metalness: 0.45, envMapIntensity: 0.9 }),
      white: mat(0xf2f3f5, { roughness: 0.35 })
    },
    go2: {
      black: mat(0x17191d, { roughness: 0.5, metalness: 0.2 }),
      white: M.robot,
      gray: mat(0xb9bfc8, { roughness: 0.38, metalness: 0.35, envMapIntensity: 0.9 }),
      metal: mat(0xdde2e6, { roughness: 0.3, metalness: 0.65, envMapIntensity: 1 })
    },
    ur10e: {
      black: mat(0x1b1d21, { roughness: 0.5 }),
      jointgray: mat(0x4a4f57, { roughness: 0.4, metalness: 0.4 }),
      linkgray: mat(0xd5d9de, { roughness: 0.32, metalness: 0.5, envMapIntensity: 1 }),
      urblue: mat(0x7fb0cf, { roughness: 0.35, metalness: 0.15 })
    }
  };
  // MuJoCo is Z-up with X forward; the scene is Y-up with characters facing +Z
  const MJ_TO_SCENE = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1));

  async function loadRobot(name) {
    const [spec, buf] = await Promise.all([
      fetch(`assets/robots/${name}.json`).then(r => r.json()),
      fetch(`assets/robots/${name}.bin`).then(r => r.arrayBuffer())
    ]);
    spec.geos = spec.meshes.map(m => {
      const q = new Int16Array(buf, m.pos, m.count * 3);
      const pos = new Float32Array(m.count * 3);
      for (let i = 0; i < pos.length; i++) pos[i] = m.min[i % 3] + ((q[i] + 32768) / 65535) * m.ext[i % 3];
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(buf, m.nrm, m.count * 4), 4), 3, 0, true));
      g.setIndex(new THREE.BufferAttribute(m.idx32 ? new Uint32Array(buf, m.idx, m.idxCount) : new Uint16Array(buf, m.idx, m.idxCount), 1));
      g.computeBoundingSphere();
      return g;
    });
    return spec;
  }
  // one instance of a loaded robot; matFor(materialName) picks the material per part
  function buildRobot(spec, matFor, shadows = true) {
    const root = new THREE.Group();
    root.quaternion.copy(MJ_TO_SCENE);
    const bodies = [];
    const joints = {};
    spec.bodies.forEach(b => {
      const g = new THREE.Group();
      g.position.fromArray(b.pos);
      g.quaternion.set(b.quat[1], b.quat[2], b.quat[3], b.quat[0]);
      const pivot = new THREE.Group();
      g.add(pivot);
      (b.parent < 0 ? root : bodies[b.parent].pivot).add(g);
      bodies.push({ g, pivot });
      if (b.joint) joints[b.joint.name] = { pivot, axis: new THREE.Vector3().fromArray(b.joint.axis) };
    });
    spec.meshes.forEach((m, i) => {
      const mesh = new THREE.Mesh(spec.geos[i], matFor(m.mat));
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      bodies[m.body].pivot.add(mesh);
    });
    const set = (name, a) => joints[name] && joints[name].pivot.quaternion.setFromAxisAngle(joints[name].axis, a);
    return { root, bodies, set };
  }
  // hide a procedural stand-in, keeping its groups (they still carry position, rotation and visibility)
  const hideRig = (g, keep = []) => g.traverse(o => (o.isMesh || o.isLine) && !keep.includes(o) && (o.visible = false));

  const real = { h1: null, ghosts: [], go2: null, ur: [] };
  setTimeout(() => {
    loadRobot("h1")
      .then(spec => {
        real.h1 = buildRobot(spec, n => RM.h1[n] || RM.h1.black);
        hideRig(humanoid.g, [humanoid.crate]);
        humanoid.g.add(real.h1.root);
        // H1 is taller than the stand-in: carry the tote at its hands
        humanoid.crate.position.set(0, 1.12, 0.46);
        ghosts.forEach(h => {
          const r = buildRobot(spec, () => ghostMat, false);
          r.root.traverse(o => o.isMesh && noAOExtra.push(o));
          hideRig(h.g, [h.crate]);
          h.g.add(r.root);
          h.crate.position.set(0, 1.12, 0.46);
          real.ghosts.push(r);
        });
      })
      .catch(() => {});
    loadRobot("go2")
      .then(spec => {
        real.go2 = buildRobot(spec, n => RM.go2[n] || RM.go2.gray);
        hideRig(dog.g);
        dog.g.add(real.go2.root);
      })
      .catch(() => {});
    loadRobot("ur10e")
      .then(spec => {
        arms.forEach((a, i) => {
          // arm 0 is the one that throws the torque alarm: its blue shells take the alert glow
          const r = buildRobot(spec, n => (i === 0 && n === "urblue" ? alertMat : RM.ur10e[n] || RM.ur10e.linkgray));
          hideRig(a.g);
          // floor-bolted pedestal, then the arm at 1.8x so it spans the cell
          const ped = group(0, 0, 0, a.g);
          rbox(1.4, 0.08, 1.4, 0.04, M.dark, 0, 0, 0, ped, null);
          cyl(0.34, 0.9, M.joint, 0, 0.08, 0, ped, null, 32);
          cyl(0.42, 0.06, M.steel, 0, 0.98, 0, ped, null, 32);
          r.root.position.y = 1.04;
          r.root.scale.setScalar(1.8);
          a.g.add(r.root);
          // gripper on the tool flange (+y of the wrist-3 frame)
          const tool = new THREE.Group();
          tool.position.set(0, 0.1, 0);
          r.bodies[r.bodies.length - 1].pivot.add(tool);
          rbox(0.16, 0.06, 0.1, 0.02, M.joint, 0, 0, 0, tool, null);
          box(0.14, 0.008, 0.102, M.signal, 0, 0.055, 0, tool, null);
          r.fingers = [-1, 1].map(s => {
            const f = group(s * 0.045, 0.06, 0, tool);
            rbox(0.02, 0.09, 0.05, 0.006, M.steel, 0, 0, 0, f, null);
            rbox(0.024, 0.024, 0.055, 0.006, M.rubber, 0, 0.07, 0, f, null);
            return f;
          });
          real.ur[i] = r;
        });
      })
      .catch(() => {});
  }, 0);

  // copy the procedural rigs' poses onto the real joints
  const legDrop = (h, k) => 0.8 - 0.4 * Math.cos(h) - 0.4 * Math.cos(h + k);
  function syncH1(r, h) {
    if (!r) return;
    const side = ["right", "left"];
    let drop = Infinity;
    h.legs.forEach((l, i) => {
      const hp = l.hip.rotation.x - 0.1;
      const kn = l.knee.rotation.x + 0.22;
      r.set(`${side[i]}_hip_pitch`, hp);
      r.set(`${side[i]}_knee`, kn);
      r.set(`${side[i]}_ankle`, Math.max(-0.87, Math.min(0.52, -(hp + kn))));
      drop = Math.min(drop, legDrop(hp, kn));
    });
    h.arms.forEach((a, i) => {
      r.set(`${side[i]}_shoulder_pitch`, a.sh.rotation.x);
      r.set(`${side[i]}_shoulder_roll`, (i ? 1 : -1) * 0.12);
      r.set(`${side[i]}_elbow`, 1.1 + a.el.rotation.x * 1.2);
    });
    r.bodies[0].g.position.z = 1.06 + (h.hips.position.y - 0.96) - drop;
  }
  function syncGo2(r, d, t) {
    if (!r) return;
    ["FR", "FL", "RR", "RL"].forEach((n, i) => {
      const l = d.legs[i];
      r.set(`${n}_hip_joint`, 0);
      r.set(`${n}_thigh_joint`, 0.85 + l.hip.rotation.x);
      r.set(`${n}_calf_joint`, -1.7 + (l.knee.rotation.x + 0.5) * 1.2);
    });
    r.bodies[0].g.position.z = 0.3 + Math.abs(Math.sin(t * 9)) * 0.01;
  }

  // AGVs
  const agvs = [0, 0.5].map(o => {
    const g = group();
    box(1.3, 0.38, 0.9, M.white, 0, 0.12, 0, g);
    box(0.3, 0.06, 0.3, M.signal, 0.3, 0.5, 0, g, null);
    box(0.9, 0.1, 0.8, M.mid, -0.1, 0.52, 0, g, null);
    return { g, o };
  });

  /* ------------------------------------------------------------------ */
  /* CCTV cameras + calibrated frustums                                  */
  /* ------------------------------------------------------------------ */
  const camDefs = [
    { id: "CAM-01", name: "Robot cell R1–R2", p: [-19.4, 4.9, -12.4], t: [-11, 0.5, -6] },
    { id: "CAM-02", name: "CNC row", p: [19.4, 4.9, -12.4], t: [7, 0.8, -6] },
    { id: "CAM-03", name: "Engine room", p: [-19.4, 3.1, 12.4], t: [-12.5, 0.4, 7] },
    { id: "CAM-04", name: "Storage", p: [19.4, 4.4, 12.6], t: [14.5, 0.5, 5] },
    { id: "CAM-05", name: "Line 1", p: [-2, 4.6, 12.8], t: [1, 0.5, 0] },
    { id: "CAM-06", name: "Tank farm", p: [44, 7, -18], t: [30, 0.5, 0] }
  ];
  const frustums = new THREE.Group();
  scene.add(frustums);
  const coneMat = new THREE.MeshBasicMaterial({ color: 0x1f7bff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const coneEdge = new THREE.LineBasicMaterial({ color: 0x1f7bff, transparent: true, opacity: 0 });
  const footMat = new THREE.MeshBasicMaterial({ color: 0x1f7bff, transparent: true, opacity: 0, depthWrite: false });
  const cctv = camDefs.map(d => {
    const pos = new THREE.Vector3(...d.p);
    const tgt = new THREE.Vector3(...d.t);
    const housing = box(0.34, 0.26, 0.56, M.dark, 0, 0, 0, world, null);
    housing.position.copy(pos);
    housing.lookAt(tgt);
    if (d.p[1] > 4.6 && Math.abs(d.p[2]) > 12.5 && d.p[0] > 30) cyl(0.08, d.p[1], M.mid, d.p[0], 0, d.p[2] + 0.3, world, null, 8);
    if (d.id === "CAM-05" || d.id === "CAM-04") cyl(0.08, d.p[1] - 0.12, M.mid, d.p[0], 0.12, d.p[2] + 0.2, world, null, 8);
    const dist = pos.distanceTo(tgt);
    const r = dist * Math.tan(THREE.MathUtils.degToRad(26));
    const geo = new THREE.ConeGeometry(r, dist, 4, 1, true);
    geo.translate(0, -dist / 2, 0);
    geo.rotateY(Math.PI / 4);
    geo.rotateX(-Math.PI / 2);
    const cone = new THREE.Mesh(geo, coneMat);
    cone.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), coneEdge));
    cone.position.copy(pos);
    cone.lookAt(tgt);
    frustums.add(cone);
    const foot = new THREE.Mesh(new THREE.CircleGeometry(r * 0.75, 40), footMat);
    foot.rotation.x = -Math.PI / 2;
    foot.position.set(tgt.x, 0.15, tgt.z);
    frustums.add(foot);
    const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.3, 200);
    cam.position.copy(pos);
    cam.lookAt(tgt);
    return { d, pos, tgt, cam };
  });

  // scan sweep plane for the capture chapter
  const scanPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 14),
    new THREE.MeshBasicMaterial({ color: 0x1f7bff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
  );
  scanPlane.rotation.y = Math.PI / 2;
  scanPlane.position.y = 7;
  const scanLine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 60), new THREE.MeshBasicMaterial({ color: 0x1f7bff }));
  scanLine.position.y = 0.2;
  scene.add(scanPlane, scanLine);

  // alert ring on the floor of the robot cell
  const alertRing = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 1.85, 64),
    new THREE.MeshBasicMaterial({ color: 0xff2a00, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
  );
  alertRing.rotation.x = -Math.PI / 2;
  alertRing.position.set(-13.6, 0.16, -6);
  scene.add(alertRing);

  setLoad(70);

  /* ------------------------------------------------------------------ */
  /* Projected HTML tags                                                 */
  /* ------------------------------------------------------------------ */
  const tagLayer = document.getElementById("tags");
  const tags = [];
  function tag(text, at, show, cls = "") {
    const el = document.createElement("div");
    el.className = "tag " + cls;
    el.innerHTML = text;
    tagLayer.appendChild(el);
    const t = { el, at, show, v: new THREE.Vector3() };
    tags.push(t);
    return t;
  }
  const P = (x, y, z) => () => new THREE.Vector3(x, y, z);
  const follow = (obj, dy) => () => obj.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, dy, 0));

  // hero
  tag("Twin synced · 14 ms", P(-2, 6.2, -9.4), p => win(p, 0, 0.25, 0.35));
  tag("Line 1 · 42 units/min", P(-6, 2.4, 1.5), p => win(p, 0, 0.25, 0.35));
  tag("6 cameras · 7 tracks", P(-19.4, 6, -12.4), p => win(p, 0, 0.25, 0.35), "twin");
  tag("H-1 · tote run", follow(humanoid.g, 2.3), p => win(p, 0, 0.25, 0.35), "twin");
  tag("Q-1 · perimeter", follow(dog.g, 1.5), p => win(p, 0, 0.25, 0.35));
  // capture
  tag("Scanning · 2.4M pts/s", () => new THREE.Vector3(scanLine.position.x, 6, 0), p => win(p, 1, 0.45, 0.2) * (Math.abs(clip.constant) < 40 ? 1 : 0), "twin big");
  // fuse — telemetry
  const telem = [];
  cncs.forEach((c, i) => {
    const t = tag("", P(c.x, 4.6, -9.4), p => win(p, 2, 0.35, 0.4), i === 2 ? "warn" : "");
    t.fmt = (s) => `CNC-0${i + 1} · ${Math.round(4600 + 400 * Math.sin(s * 0.7 + i))} rpm · ${(58 + 6 * Math.sin(s * 0.3 + i * 2) + (i === 2 ? 14 : 0)).toFixed(1)}°C`;
    telem.push(t);
  });
  const tTank = tag("", P(31, 8.2, -6.5), p => win(p, 2, 0.35, 0.4));
  tTank.fmt = s => `TK-01 · ${(78 + Math.sin(s * 0.2) * 2).toFixed(1)}% · ${(3.2 + Math.sin(s) * 0.05).toFixed(2)} bar`;
  const tLine = tag("", P(-8, 2.2, 1.5), p => win(p, 2, 0.35, 0.4));
  tLine.fmt = s => `LINE-1 · ${Math.round(42 + Math.sin(s * 0.5) * 2)} u/min · 99.1% up`;
  const tGen = tag("", P(-15, 3.6, 9.8), p => win(p, 2, 0.35, 0.4));
  tGen.fmt = s => `GEN-1 · ${Math.round(412 + Math.sin(s * 0.8) * 9)} kW`;
  telem.push(tTank, tLine, tGen);
  // calibrate
  cctv.forEach(c => tag(`${c.d.id} · reproj 0.${3 + (c.d.id.charCodeAt(5) % 4)} px`, () => c.pos.clone().add(new THREE.Vector3(0, 0.7, 0)), p => win(p, 3, 0.3, 0.35), "twin"));
  walkers.forEach(w => tag(w.id, follow(w.g, 2.25), p => Math.max(win(p, 3, 0.3, 0.4), win(p, 4, 0.3, 0.3)), "track"));
  // EYE alert
  tag("ANOMALY · R2 torque +38% · person in envelope", follow(arms[0].wrist, 0.8), p => win(p, 4, 0.3, 0.35), "warn big");
  // LINK pins
  const pinShow = (a, b) => p => smooth(a, a + 0.08, p) * (1 - smooth(5.45, 5.7, p)) * (p < b ? 1 : 1);
  tag("Isolate breaker CB-3", P(-19.4, 2.9, 6.2), pinShow(4.6, 6), "mark").el.dataset.n = "1";
  tag("Close V-14 · ¼ turn", P(-10.2, 2.3, 6.4), pinShow(4.75, 6), "mark").el.dataset.n = "2";
  tag("Inspect P-2 seal", P(-10.6, 1.8, 8.2), pinShow(4.9, 6), "mark").el.dataset.n = "3";
  tag("J. Mathew · on site", follow(engineer.g, 2.3), p => win(p, 5, 0.3, 0.35), "track");
  // simulate / deploy / patrol / lights out
  tag("Sim · 6 parallel episodes", P(16, 3.4, 5), p => win(p, 6, 0.3, 0.35), "twin big");
  tag("H-1 · tote → Line 1 · 0 interventions", follow(humanoid.g, 2.3), p => win(p, 7, 0.3, 0.35), "big");
  tag("Q-1 · patrol loop 3 · 0 anomalies", follow(dog.g, 1.6), p => win(p, 8, 0.3, 0.35), "big");
  tag("Humans on floor · 0", P(0, 7, -9), p => smooth(8.6, 9, p), "big");
  tag("Uptime · 24/7 · autonomous", P(30, 11, 7.5), p => smooth(8.7, 9, p));

  /* ------------------------------------------------------------------ */
  /* Camera keyframes per chapter                                        */
  /* ------------------------------------------------------------------ */
  const K = [
    { p: [50, 42, 58], t: [-6, 0, 10] },
    { p: [2, 66, 34], t: [2, 0, -1] },
    { p: [24, 17, 16], t: [4, 1.5, -7] },
    { p: [-4, 34, 38], t: [-2, 0, 0] },
    { p: [1, 16, 10], t: [-11.5, 1.2, -6] },
    { p: [-5, 22, 19], t: [-14, 0.5, 7.2] },
    { p: [4, 11, 13], t: [14.5, 0.8, 5] },
    { p: [7.5, 3.8, 6.2], t: [14.4, 1.1, 5] },
    { p: [70, 26, 46], t: [24, 0, 4] },
    { p: [64, 58, 70], t: [3, 0, 0] }
  ].map(k => ({ p: new THREE.Vector3(...k.p), t: new THREE.Vector3(...k.t) }));
  const N = K.length;

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */
  const story = document.getElementById("story");
  const chaps = [...document.querySelectorAll(".stage .chap")];
  const railBtns = [...document.querySelectorAll("#rail button")];
  const progressBar = document.getElementById("progressBar");
  const nav = document.getElementById("nav");
  const msgs = [...document.querySelectorAll(".feed .msg")];
  const hudEp = document.getElementById("hudEp");
  const hudSr = document.getElementById("hudSr");

  let target = 0;
  let p = 0;
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", e => {
    mouse.x = e.clientX / innerWidth - 0.5;
    mouse.y = e.clientY / innerHeight - 0.5;
  });

  function readScroll() {
    const r = story.getBoundingClientRect();
    const span = story.offsetHeight - innerHeight;
    target = span > 0 ? clamp01(-r.top / span) * (N - 1) : 0;
  }
  addEventListener("scroll", readScroll, { passive: true });

  railBtns.forEach(b =>
    b.addEventListener("click", () => {
      const c = +b.dataset.c;
      const span = story.offsetHeight - innerHeight;
      scrollTo({ top: story.offsetTop + (c / (N - 1)) * span + 2, behavior: "smooth" });
    })
  );

  /* ------------------------------------------------------------------ */
  /* Post-processing: ambient occlusion + bloom + output curve          */
  /* ------------------------------------------------------------------ */
  let composer = null;
  let ssao = null;
  let bloom = null;
  let outputPass = null;
  const hasPost = !isMobile && THREE.EffectComposer && THREE.SSAOPass && THREE.UnrealBloomPass;
  if (hasPost) {
    // the composer works in linear space, so the clear colour must be linear too
    DAY.convertSRGBToLinear();
    NIGHT.convertSRGBToLinear();
    scene.background.copy(DAY);
    composer = new THREE.EffectComposer(renderer);
    composer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    ssao = new THREE.SSAOPass(scene, camera, 16, 16);
    ssao.kernelRadius = 10;
    ssao.minDistance = 0.0004;
    ssao.maxDistance = 0.012;
    ssao.normalMaterial.clippingPlanes = [clip];
    // lines and see-through things must not cast AO
    const noAO = [];
    scene.traverse(o => {
      if (o.isLine || o.isLineSegments || o.isPoints) noAO.push(o);
      else if (o.isMesh && o.material.transparent && !Object.values(W).includes(o.material)) noAO.push(o);
    });
    const baseOverride = ssao.renderOverride.bind(ssao);
    ssao.renderOverride = (...args) => {
      const all = noAOExtra.length ? noAO.concat(noAOExtra) : noAO;
      const vis = all.map(o => o.visible);
      all.forEach(o => (o.visible = false));
      baseOverride(...args);
      all.forEach((o, i) => (o.visible = vis[i]));
    };
    // plain render used while AO is off (scan chapter)
    var basePass = new THREE.RenderPass(scene, camera);
    basePass.enabled = false;
    composer.addPass(basePass);
    composer.addPass(ssao);
    bloom = new THREE.UnrealBloomPass(new THREE.Vector2(16, 16), 0.15, 0.5, 0.92);
    composer.addPass(bloom);
    outputPass = new THREE.ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        exposure: { value: 1.04 },
        time: { value: 0 },
        grain: { value: 0.03 },
        fringe: { value: 0.0025 },
        saturation: { value: 1.06 }
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float exposure, time, grain, fringe, saturation; varying vec2 vUv;
        vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
        // linear up to the knee, then a soft filmic shoulder so bright glow rolls off instead of clipping
        vec3 shoulder(vec3 c){ const float k = 0.78; return mix(c, k + (1.0 - k) * (1.0 - exp(-(c - k) / (1.0 - k))), step(k, c)); }
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec2 d = vUv - 0.5;
          float r2 = dot(d, d);
          // faint lens fringe, only toward the corners
          vec2 off = d * r2 * fringe * 4.0;
          vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
          c = shoulder(max(c * exposure, 0.0));
          c = toSRGB(c);
          // grade: a touch of saturation, cool shadows, warm highlights
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, saturation);
          c += mix(vec3(-0.006, 0.0, 0.012), vec3(0.008, 0.003, -0.008), smoothstep(0.2, 0.8, l));
          // gentle S-curve for a print-like finish
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.18);
          c *= 1.0 - r2 * 0.24;
          c += (hash(vUv * 1024.0 + fract(time) * 97.0) - 0.5) * grain;
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }`
    });
    composer.addPass(outputPass);
  }

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    renderer.setSize(w, h, false);
    if (composer) composer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 1 ? 52 : camera.aspect < 1.4 ? 38 : 30;
    camera.updateProjectionMatrix();
    dust.uniforms.scale.value = h * renderer.getPixelRatio() * 0.5;
  }
  addEventListener("resize", resize);
  resize();

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const c1 = new THREE.Color();

  // Applies everything that depends on scroll position (deterministic in p).
  function applyState(p) {
    // capture: deconstruct to wireframe, then rebuild
    const down = smooth(0.15, 0.9, p);
    const up = smooth(1.1, 1.85, p);
    clip.constant = p < 1 ? lerp(60, -45, down) : lerp(-45, 60, up);
    const scanning = clip.constant > -44 && clip.constant < 59;
    scanPlane.visible = scanLine.visible = scanning && p > 0.1 && p < 2;
    scanPlane.position.x = scanLine.position.x = clip.constant;

    const night = smooth(8.25, 9, p);
    const twinGlow = Math.max(win(p, 1, 0.55, 0.45), 0);
    edgeMat.opacity = lerp(0, 0.75, twinGlow) * (1 - night) + night * 0.35;
    edgeMat.color.set(night > 0.5 ? 0x46a8ff : 0x1f7bff);

    // camera frustums
    const fr = win(p, 3, 0.3, 0.4) + win(p, 4, 0.2, 0.3) * 0.35;
    coneMat.opacity = fr * 0.07;
    coneEdge.opacity = fr * 0.55;
    footMat.opacity = fr * 0.12;
    frustums.visible = fr > 0.001;

    // alert
    const al = win(p, 4, 0.3, 0.35);
    alertRing.material.opacity = al * 0.8;

    // LINK path
    const draw = smooth(4.55, 5.05, p) * (1 - smooth(5.5, 5.75, p));
    linkPath.geometry.setDrawRange(0, Math.floor((linkTotal * draw) / 3) * 3);
    linkPath.visible = draw > 0.001;
    valveRing.visible = draw > 0.5;

    // sim ghosts vs the real humanoid
    const gh = win(p, 6, 0.3, 0.4);
    ghostMat.opacity = gh * 0.32;
    ghostEdge.opacity = gh * 0.85;
    ghosts.forEach(h => (h.g.visible = gh > 0.001));
    humanoid.g.visible = p < 0.6 || p > 6.55;

    // patrol trail
    trailMat.opacity = win(p, 8, 0.35, 0.4) * 0.9 + night * 0.3;

    // lights-out
    scene.background.copy(DAY).lerp(NIGHT, night);
    scene.fog.color.copy(scene.background);
    ground.material.color.copy(c1.set(0xe6e8ea).lerp(tmpColor.set(0x111821), night));
    slab.material.color.copy(c1.set(0xf2f3f5).lerp(tmpColor.set(0x172029), night));
    // matte by day; at night the sealed floor shows a sheen that picks up the light pools
    slab.material.roughness = lerp(0.95, 0.55, night);
    hemi.intensity = lerp(0.3, 0.08, night);
    sun.intensity = lerp(1.05, 0.06, night);
    fill.intensity = lerp(0.22, 0.05, night);
    scene.environment && (M.white.envMapIntensity = lerp(0.55, 0.15, night));
    if (bloom) {
      bloom.strength = lerp(0.15, 0.45, night);
      bloom.threshold = lerp(0.92, 0.62, night);
    }
    if (outputPass) {
      outputPass.uniforms.grain.value = lerp(0.03, 0.055, night);
      outputPass.uniforms.saturation.value = lerp(1.06, 1.14, night);
    }
    if (ssao) {
      ssao.enabled = twinGlow < 0.98;
      basePass.enabled = !ssao.enabled;
    }
    M.glow.emissiveIntensity = night * 2.2;
    nightLights.forEach(l => (l.intensity = l.userData.max * night));
    dust.uniforms.opacity.value = lerp(0.5, 0.28, night) * (1 - twinGlow * 0.8);
    dust.uniforms.color.value.set(night > 0.5 ? 0xbfe0ff : 0xfff3e0);
    const wo = 1 - smooth(8.3, 8.8, p);
    Object.values(W).forEach(m => (m.opacity = wo));
    walkers.forEach(w => (w.g.visible = wo > 0.02));
    engineer.g.visible = wo > 0.02;
    stage.classList.toggle("night", night > 0.5);

    return { night, al, draw };
  }
  const tmpColor = new THREE.Color();

  /* ------------------------------------------------------------------ */
  /* Time-driven animation                                              */
  /* ------------------------------------------------------------------ */
  function walkPose(legs, armsW, ph, amp) {
    legs[0].rotation.x = Math.sin(ph) * 0.5 * amp;
    legs[1].rotation.x = -Math.sin(ph) * 0.5 * amp;
    armsW[0].rotation.x = -Math.sin(ph) * 0.4 * amp;
    armsW[1].rotation.x = Math.sin(ph) * 0.4 * amp;
  }

  function humanoidTask(h, t, dx = 0, dz = 0) {
    const cyc = 9;
    const u = (t % cyc) / cyc;
    const a = tmpA.copy(PICK).add(new THREE.Vector3(dx, 0, dz));
    const b = tmpB.copy(DROP).add(new THREE.Vector3(dx, 0, dz));
    let pos, carry, walking, face;
    if (u < 0.14) { pos = a; carry = u > 0.08; walking = false; face = Math.PI / 2; }
    else if (u < 0.5) { const k = smooth(0.14, 0.5, u); pos = a.clone().lerp(b, k); carry = true; walking = true; face = Math.atan2(b.x - a.x, b.z - a.z); }
    else if (u < 0.62) { pos = b; carry = u < 0.56; walking = false; face = Math.PI / 2 - 0.4; }
    else { const k = smooth(0.62, 1, u); pos = b.clone().lerp(a, k); carry = false; walking = true; face = Math.atan2(a.x - b.x, a.z - b.z); }
    h.g.position.copy(pos);
    h.g.rotation.y = lerp(h.g.rotation.y, face, 0.15);
    const ph = t * 7;
    const amp = walking ? 1 : 0;
    h.legs.forEach((l, i) => {
      const s = Math.sin(ph + i * Math.PI);
      l.hip.rotation.x = s * 0.45 * amp;
      l.knee.rotation.x = Math.max(0, -s) * 0.7 * amp;
    });
    h.hips.position.y = 0.96 + (walking ? Math.abs(Math.sin(ph)) * 0.03 : 0);
    h.arms.forEach((ar, i) => {
      const target = carry ? -1.15 : walking ? Math.sin(ph + i * Math.PI) * 0.35 : -0.2;
      ar.sh.rotation.x = lerp(ar.sh.rotation.x, target, 0.2);
      ar.el.rotation.x = lerp(ar.el.rotation.x, carry ? -0.5 : -0.1, 0.2);
    });
    h.crate.visible = carry;
  }

  function animate(t, p) {
    // robot arms
    arms.forEach((a, i) => {
      const ph = i * 2.1;
      const jitter = i === 0 ? win(p, 4, 0.3, 0.35) : 0;
      a.turret.rotation.y = (i ? Math.PI : 0) + Math.sin(t * 0.7 + ph) * 0.9 + jitter * Math.sin(t * 30) * 0.03;
      a.shoulder.rotation.z = 0.45 + Math.sin(t * 0.9 + ph) * 0.25;
      a.elbow.rotation.z = 1.1 + Math.sin(t * 1.2 + ph) * 0.35;
      a.wrist.rotation.z = 0.4 + Math.sin(t * 1.5 + ph) * 0.3;
      a.flange.rotation.y = Math.sin(t * 0.8 + ph) * 1.4;
      const grip = 0.5 + 0.5 * Math.sin(t * 1.5 + ph + 1.2);
      a.fingers.forEach((f, s) => (f.position.x = (s ? 1 : -1) * (0.045 + grip * 0.06)));
      // UR10e: swing between pick and place around its upright home pose
      const ur = real.ur[i];
      if (ur) {
        ur.set("shoulder_pan_joint", a.turret.rotation.y + Math.PI / 2);
        ur.set("shoulder_lift_joint", -1.25 + Math.sin(t * 0.9 + ph) * 0.3);
        ur.set("elbow_joint", 1.35 + Math.sin(t * 1.2 + ph) * 0.35);
        ur.set("wrist_1_joint", -1.7 + Math.sin(t * 1.5 + ph) * 0.3);
        ur.set("wrist_2_joint", -Math.PI / 2);
        ur.set("wrist_3_joint", Math.sin(t * 0.8 + ph) * 1.4);
        ur.fingers.forEach((f, s) => (f.position.x = (s ? 1 : -1) * (0.02 + grip * 0.03)));
      }
    });
    const al = win(p, 4, 0.3, 0.35);
    alertMat.emissiveIntensity = al * (0.35 + 0.35 * Math.sin(t * 8));
    alertRing.scale.setScalar(1 + ((t * 0.8) % 1) * 0.5);

    // conveyor
    const len = CONV.x1 - CONV.x0;
    crates.forEach(c => {
      const u = (c.userData.o + t * 0.04) % 1;
      c.position.x = CONV.x0 + 0.5 + u * (len - 1);
    });
    cncs.forEach((c, i) => {
      c.lamp.material === M.green && (c.lamp.scale.y = 1);
      // peck-drilling cycle: plunge, retract, step
      const u = (t * 0.6 + i * 0.37) % 1;
      c.spindle.position.y = 1.38 - (u < 0.6 ? Math.sin((u / 0.6) * Math.PI) * 0.1 : 0);
    });

    // workers
    walkers.forEach(w => {
      const d = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
      const per = (d / w.s) * 2;
      const u = ((t + w.ph * 3) % per) / per;
      const k = u < 0.5 ? u * 2 : 2 - u * 2;
      const x = lerp(w.a[0], w.b[0], k);
      const z = lerp(w.a[1], w.b[1], k);
      const dir = u < 0.5 ? 1 : -1;
      w.g.position.set(x, 0.12, z);
      w.g.rotation.y = Math.atan2((w.b[0] - w.a[0]) * dir, (w.b[1] - w.a[1]) * dir);
      walkPose(w.legs, w.arms, t * 6 + w.ph, 1);
    });

    // engineer follows the LINK path
    const lk = smooth(4.7, 5.25, p);
    const ep = linkCurve.getPointAt(Math.min(lk * 0.55, 1));
    const en = linkCurve.getTangentAt(Math.min(lk * 0.55 + 0.01, 1));
    engineer.g.position.set(ep.x, 0.12, ep.z);
    engineer.g.rotation.y = Math.atan2(en.x, en.z);
    const moving = lk > 0.01 && lk < 0.99;
    walkPose(engineer.legs, engineer.arms, t * 6, moving ? 1 : 0);
    valveRing.scale.setScalar(1 + Math.sin(t * 5) * 0.12);

    // humanoid + ghosts
    if (humanoid.g.visible) {
      humanoidTask(humanoid, t);
      syncH1(real.h1, humanoid);
    }
    ghosts.forEach((h, i) => {
      if (!h.g.visible) return;
      humanoidTask(h, t + h.off.t * 9, h.off.dx, h.off.dz);
      syncH1(real.ghosts[i], h);
    });

    // robot dog
    const du = (t * 0.012) % 1;
    const dp = route.getPointAt(du);
    const dt = route.getTangentAt(du);
    dog.g.position.set(dp.x, 0, dp.z);
    dog.g.rotation.y = Math.atan2(dt.x, dt.z);
    dog.legs.forEach((l, i) => {
      const s = Math.sin(t * 9 + (i === 0 || i === 3 ? 0 : Math.PI));
      l.hip.rotation.x = s * 0.4;
      l.knee.rotation.x = -0.5 - Math.max(0, s) * 0.5;
    });
    dog.body.position.y = 0.74 + Math.abs(Math.sin(t * 9)) * 0.02;
    syncGo2(real.go2, dog, t);
    const pu = (t * 0.6) % 1;
    dogPulse.position.set(dp.x, 0.06, dp.z);
    dogPulse.scale.setScalar(1 + pu * 5);
    dogPulse.material.opacity = (1 - pu) * 0.6 * (win(p, 8, 0.35, 0.4) + smooth(8.4, 9, p) * 0.6);

    // AGVs loop around the hall aisle
    agvs.forEach(a => {
      const u = (t * 0.03 + a.o) % 1;
      const x = lerp(-17, 17, u < 0.5 ? u * 2 : 2 - u * 2);
      a.g.position.set(x, 0, u < 0.5 ? -4.6 : -4.6);
      a.g.rotation.y = u < 0.5 ? 0 : Math.PI;
    });

    // live telemetry text (throttled)
    if (((t * 4) | 0) !== animate.lastTick) {
      animate.lastTick = (t * 4) | 0;
      telem.forEach(tg => (tg.el.textContent = tg.fmt(t)));
      if (hudEp) {
        hudEp.textContent = Math.floor(12480 + t * 14).toLocaleString("en-US");
        hudSr.textContent = (97.4 + Math.sin(t * 0.2) * 0.3).toFixed(1) + "%";
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* UI overlay per frame                                                */
  /* ------------------------------------------------------------------ */
  function updateOverlay(p, w, h) {
    chaps.forEach(el => {
      const c = +el.dataset.c;
      const o = c === 0 ? 1 - smooth(0.12, 0.42, p) : win(p, c, 0.3, 0.18);
      el.style.opacity = o;
      const y = (c === 0 ? -smooth(0.12, 0.42, p) * 40 : (c - p) * 40);
      if (el.classList.contains("card") || el.classList.contains("feed") || el.classList.contains("call") || el.classList.contains("hud")) {
        el.style.transform = isMobile && el.classList.contains("card") ? `translateY(${y}px)` : `translateY(calc(-50% + ${y}px))`;
      } else if (el.classList.contains("scroll-hint")) {
        el.style.transform = `translateX(-50%)`;
      } else {
        el.style.transform = `translateY(${y}px)`;
      }
      el.classList.toggle("on", o > 0.5);
    });
    // staggered agent messages
    const fp = clamp01((p - 3.65) / 0.6);
    msgs.forEach((m, i) => m.style.setProperty("--o", clamp01(fp * 4 - i) * win(p, 4, 0.3, 0.3)));

    const active = Math.round(p);
    railBtns.forEach((b, i) => b.classList.toggle("active", i === active));
    progressBar.style.width = (p / (N - 1)) * 100 + "%";

    tags.forEach(tg => {
      const o = tg.show(p);
      if (o < 0.01) {
        if (tg.el.style.opacity !== "0") tg.el.style.opacity = 0;
        return;
      }
      tg.v.copy(tg.at()).project(camera);
      if (tg.v.z > 1) {
        tg.el.style.opacity = 0;
        return;
      }
      const x = (tg.v.x * 0.5 + 0.5) * w;
      const y = (-tg.v.y * 0.5 + 0.5) * h;
      tg.el.style.opacity = o;
      tg.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    });
  }

  /* ------------------------------------------------------------------ */
  /* EYE dashboard — a second renderer looking through the CCTV cameras */
  /* ------------------------------------------------------------------ */
  const eyeCanvas = document.getElementById("eyeCanvas");
  const eyeOverlay = document.getElementById("eyeOverlay");
  const eyeLabels = document.getElementById("eyeLabels");
  let eyeR = null;
  const octx = eyeOverlay.getContext("2d");
  cctv.forEach(c => {
    const d = document.createElement("div");
    d.innerHTML = `<span>${c.d.id} · ${c.d.name}</span><span>● REC</span>`;
    eyeLabels.appendChild(d);
  });
  const tracked = () => [
    ...walkers.map(w => ({ o: w.g, label: w.id, kind: "person" })),
    { o: engineer.g, label: "P-02", kind: "person" },
    { o: humanoid.g, label: "H-1 humanoid", kind: "robot" },
    { o: dog.g, label: "Q-1 quadruped", kind: "robot" },
    ...agvs.map((a, i) => ({ o: a.g, label: "AGV-" + (i + 1), kind: "vehicle" })),
    { o: arms[0].g, label: "R2 · torque ↑", kind: "alert" }
  ];
  let trackList = null;
  const bb = new THREE.Box3();
  const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
  const COLORS = { person: "#7dffc0", robot: "#8cbcff", vehicle: "#ffd166", alert: "#ff5a36" };

  function renderEye(t) {
    if (!eyeR) {
      eyeR = new THREE.WebGLRenderer({ canvas: eyeCanvas, antialias: true });
      eyeR.setPixelRatio(Math.min(devicePixelRatio, 1.5));
      eyeR.shadowMap.enabled = true;
      eyeR.outputEncoding = THREE.sRGBEncoding;
      eyeR.setScissorTest(true);
      trackList = tracked();
    }
    const W2 = eyeCanvas.clientWidth;
    const H2 = eyeCanvas.clientHeight;
    if (eyeCanvas.width !== Math.floor(W2 * eyeR.getPixelRatio())) {
      eyeR.setSize(W2, H2, false);
      eyeOverlay.width = W2 * 2;
      eyeOverlay.height = H2 * 2;
    }
    const tw = W2 / 3;
    const th = H2 / 2;
    frustums.visible = false;
    scanPlane.visible = scanLine.visible = false;
    octx.setTransform(2, 0, 0, 2, 0, 0);
    octx.clearRect(0, 0, W2, H2);
    octx.font = "500 9px JetBrains Mono, monospace";
    octx.lineWidth = 1.5;

    cctv.forEach((c, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = col * tw;
      const yTop = row * th;
      eyeR.setViewport(x, H2 - yTop - th, tw, th);
      eyeR.setScissor(x, H2 - yTop - th, tw, th);
      c.cam.aspect = tw / th;
      c.cam.updateProjectionMatrix();
      eyeR.render(scene, c.cam);

      octx.save();
      octx.beginPath();
      octx.rect(x, yTop, tw, th);
      octx.clip();
      trackList.forEach(e => {
        if (!e.o.visible) return;
        // only track what this lens can plausibly see (no x-ray through walls)
        if (e.o.getWorldPosition(tmpB).distanceTo(c.tgt) > (e.kind === "alert" ? 9 : 13)) return;
        if (e.kind === "alert" && Math.sin(t * 6) < -0.2) return;
        bb.setFromObject(e.o);
        if (bb.isEmpty()) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, behind = false;
        corners.forEach((v, k) => {
          v.set(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).project(c.cam);
          if (v.z > 1 || v.z < -1) behind = true;
          const sx = x + (v.x * 0.5 + 0.5) * tw;
          const sy = yTop + (-v.y * 0.5 + 0.5) * th;
          minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
          minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
        });
        if (behind || maxX < x || minX > x + tw || maxY < yTop || minY > yTop + th) return;
        if (maxX - minX > tw * 0.9 || maxX - minX < 3) return;
        const color = COLORS[e.kind];
        octx.strokeStyle = color;
        const bw = maxX - minX, bh = maxY - minY, k = Math.min(8, bw / 3, bh / 3);
        octx.beginPath();
        [[minX, minY, 1, 1], [maxX, minY, -1, 1], [minX, maxY, 1, -1], [maxX, maxY, -1, -1]].forEach(([cx, cy, sx, sy]) => {
          octx.moveTo(cx + sx * k, cy);
          octx.lineTo(cx, cy);
          octx.lineTo(cx, cy + sy * k);
        });
        octx.stroke();
        octx.globalAlpha = 0.12;
        octx.fillStyle = color;
        octx.fillRect(minX, minY, bw, bh);
        octx.globalAlpha = 1;
        const label = e.label;
        const lw = octx.measureText(label).width + 8;
        octx.fillRect(minX, minY - 13, lw, 12);
        octx.fillStyle = "#000";
        octx.fillText(label, minX + 4, minY - 4);
      });
      octx.restore();
    });
    // timestamp
    octx.fillStyle = "rgba(255,255,255,.75)";
    octx.font = "9px JetBrains Mono, monospace";
    const ts = new Date().toISOString().replace("T", " ").slice(0, 19);
    for (let i = 0; i < 6; i++) octx.fillText(ts, (i % 3) * tw + 8, Math.floor(i / 3) * th + th - 8);
  }

  // agent channel for the dashboard
  const feedEl = document.getElementById("eyeFeed");
  const feedMsgs = [
    ["Vision·Safety", "P-05 in robot cell envelope. R2 slowed to 10%.", ""],
    ["Ops·Agent", "Line 1 throughput back to 42 u/min.", "ok"],
    ["Vision·PPE", "P-04 near CNC-03 without eye protection. Shift lead notified.", ""],
    ["Twin·Agent", "CNC-03 spindle temp 72°C, trending up. Coolant check queued.", "info"],
    ["Maint·Agent", "WO-2291 created and assigned to M. Rao.", "info"],
    ["Vision·Yard", "Q-1 confirms perimeter gate 2 closed.", "ok"],
    ["Vision·Fire", "Steam plume near TK-01 classified as normal vent. No action.", "ok"],
    ["Ops·Agent", "H-1 completed 118 tote runs this shift, 0 interventions.", "ok"],
    ["Vision·Safety", "Forklift and P-07 near-miss at aisle B. Clip saved to twin.", ""]
  ];
  let feedI = 0;
  function pushFeed() {
    const [who, text, cls] = feedMsgs[feedI++ % feedMsgs.length];
    const d = document.createElement("div");
    d.className = "eye-msg " + cls;
    d.innerHTML = `<b>${who}</b>${text}`;
    feedEl.prepend(d);
    while (feedEl.children.length > 6) feedEl.lastChild.remove();
  }
  for (let i = 0; i < 4; i++) pushFeed();

  /* ------------------------------------------------------------------ */
  /* Other sections                                                      */
  /* ------------------------------------------------------------------ */
  // word-by-word manifesto reveal
  const revealText = document.getElementById("revealText");
  const manifesto = document.getElementById("manifesto");
  (function splitWords(node) {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(s => {
          if (!s) return;
          if (/^\s+$/.test(s)) frag.appendChild(document.createTextNode(s));
          else {
            const sp = document.createElement("span");
            sp.className = "w";
            sp.textContent = s;
            frag.appendChild(sp);
          }
        });
        n.replaceWith(frag);
      } else splitWords(n);
    });
  })(revealText);
  const words = [...revealText.querySelectorAll(".w")];

  const plates = document.getElementById("plates");
  const plateEls = [...plates.querySelectorAll(".plate")];
  const layerItems = [...document.querySelectorAll("#layerList li")];
  const stackSec = document.getElementById("stack");
  let hoverLayer = -1;
  layerItems.forEach(li => {
    li.addEventListener("mouseenter", () => (hoverLayer = +li.dataset.l));
    li.addEventListener("mouseleave", () => (hoverLayer = -1));
  });

  function sectionProgress(el) {
    const r = el.getBoundingClientRect();
    return clamp01(-r.top / (el.offsetHeight - innerHeight));
  }

  function updateSections() {
    const mp = sectionProgress(manifesto);
    const lit = Math.floor(mp * 1.25 * words.length);
    words.forEach((w, i) => w.classList.toggle("on", i < lit));

    const sp = sectionProgress(stackSec);
    plates.style.setProperty("--gap", lerp(18, isMobile ? 46 : 78, smooth(0.05, 0.55, sp)) + "px");
    const activeL = hoverLayer >= 0 ? hoverLayer : Math.min(4, Math.floor(smooth(0.3, 0.95, sp) * 5));
    plateEls.forEach((pl, i) => pl.classList.toggle("on", i === activeL));
    layerItems.forEach(li => li.classList.toggle("on", +li.dataset.l <= activeL));
  }

  const ladder = document.getElementById("ladder");
  new IntersectionObserver(
    (en, ob) => en.forEach(e => e.isIntersecting && (ladder.classList.add("in"), ob.disconnect())),
    { threshold: 0.3 }
  ).observe(ladder);

  // visibility of the two WebGL views
  let eyeVisible = false;
  new IntersectionObserver(en => en.forEach(e => (eyeVisible = e.isIntersecting)), { rootMargin: "100px" }).observe(
    document.getElementById("eyeFrame")
  );

  // nav burger
  const burger = document.getElementById("navBurger");
  burger.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    burger.setAttribute("aria-expanded", open);
  });
  document.querySelectorAll("#navLinks a").forEach(a => a.addEventListener("click", () => nav.classList.remove("open")));

  // form
  document.getElementById("ctaForm").addEventListener("submit", e => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.textContent = "Received. We'll be in touch within 48 h";
    btn.disabled = true;
    e.target.reset();
  });

  /* ------------------------------------------------------------------ */
  /* Loop                                                                */
  /* ------------------------------------------------------------------ */
  readScroll();
  p = target;
  const clock = new THREE.Clock();
  let lastFeed = 0;
  setLoad(100);
  setTimeout(() => loader.classList.add("done"), 250);

  let lastT = 0;
  function frame() {
    requestAnimationFrame(frame);
    const t = clock.getElapsedTime();
    // exponential easing, the same feel at 60, 120 or 30 fps
    const dt = Math.min(t - lastT, 0.1);
    lastT = t;
    p += (target - p) * (1 - Math.exp(-dt * 5.3));
    if (Math.abs(target - p) < 0.0005) p = target;
    dust.uniforms.time.value = t;
    if (outputPass) outputPass.uniforms.time.value = t;

    const storyRect = story.getBoundingClientRect();
    const storyVisible = storyRect.bottom > 0 && storyRect.top < innerHeight;

    if (storyVisible) {
      applyState(p);
      animate(t, p);
      // camera between keyframes, with a short hold at each chapter
      // the patrol chapter tracks the robot dog
      K[8].t.set(dog.g.position.x, 0.6, dog.g.position.z);
      K[8].p.set(dog.g.position.x + 7, 5.5, dog.g.position.z + 9);
      const i = Math.min(Math.floor(p), N - 2);
      const f = smooth(0.15, 0.85, p - i);
      const ms = 1 - Math.exp(-dt * 3);
      mouse.sx += (mouse.x - mouse.sx) * ms;
      mouse.sy += (mouse.y - mouse.sy) * ms;
      camera.position.lerpVectors(K[i].p, K[i + 1].p, f);
      // crane move: rise through the middle of each transition, scaled by how far the camera travels
      camera.position.y += Math.sin(Math.PI * f) * Math.min(K[i].p.distanceTo(K[i + 1].p) * 0.12, 8);
      const look = tmpA.lerpVectors(K[i].t, K[i + 1].t, f);
      // a slow drift so the scene never sits dead still
      camera.position.x += Math.sin(t * 0.15) * 0.8 + mouse.sx * 3;
      camera.position.y += -mouse.sy * 2;
      camera.lookAt(look);      if (composer) composer.render();
      else renderer.render(scene, camera);
      updateOverlay(p, stage.clientWidth, stage.clientHeight);
    } else if (eyeVisible) {
      applyState(2);
      animate(t, 2);
      renderEye(t);
      if (t - lastFeed > 2.6) {
        lastFeed = t;
        pushFeed();
      }
    }
    updateSections();
  }
  frame();
})();
