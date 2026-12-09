import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const _camPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _col = new THREE.Color();

function detectSoftwareGl() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer);
  } catch {
    return true;
  }
}

function createRakedStoneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#070a0f';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concentric raked-gravel ripples and horizontal lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1.25;
  for (let y = 8; y < 512; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y - 4, 340, y + 4, 512, y);
    ctx.stroke();
  }

  for (let r = 40; r <= 240; r += 26) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(41, 151, 255, 0.045)';
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSanctuaryGate(darkStoneMat, brushedSteelMat, blueGlowMat, bullMat, bearMat) {
  const gate = new THREE.Group();

  const plinthGeo = new THREE.BoxGeometry(1.45, 0.45, 1.45);
  const colGeo = new THREE.BoxGeometry(0.68, 5.4, 0.68);
  const collarGeo = new THREE.BoxGeometry(0.84, 0.22, 0.84);
  const capGeo = new THREE.BoxGeometry(0.95, 0.28, 0.95);
  const mainBeamGeo = new THREE.BoxGeometry(9.2, 0.44, 0.72);
  const beamTrimGeo = new THREE.BoxGeometry(8.6, 0.08, 0.78);
  const subBeamGeo = new THREE.BoxGeometry(7.2, 0.26, 0.48);

  [-2.85, 2.85].forEach((x) => {
    const plinth = new THREE.Mesh(plinthGeo, darkStoneMat);
    plinth.position.set(x, 0.225, 0);
    gate.add(plinth);

    const col = new THREE.Mesh(colGeo, darkStoneMat);
    col.position.set(x, 3.15, 0);
    gate.add(col);

    const collar = new THREE.Mesh(collarGeo, brushedSteelMat);
    collar.position.set(x, 1.15, 0);
    gate.add(collar);

    const cap = new THREE.Mesh(capGeo, brushedSteelMat);
    cap.position.set(x, 5.88, 0);
    gate.add(cap);
  });

  const topBeam = new THREE.Mesh(mainBeamGeo, darkStoneMat);
  topBeam.position.set(0, 5.72, 0);
  gate.add(topBeam);

  const topTrim = new THREE.Mesh(beamTrimGeo, blueGlowMat);
  topTrim.position.set(0, 5.48, 0);
  gate.add(topTrim);

  const subBeam = new THREE.Mesh(subBeamGeo, brushedSteelMat);
  subBeam.position.set(0, 4.55, 0);
  gate.add(subBeam);

  // Suspended Bull & Bear Equilibrium Scale Ring inside the Gate
  const scaleGroup = new THREE.Group();
  scaleGroup.position.set(0, 3.65, 0);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.032, 16, 48), blueGlowMat);
  scaleGroup.add(ring);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.045, 0.045), brushedSteelMat);
  scaleGroup.add(bar);

  const bullWeight = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), bullMat);
  bullWeight.position.set(-0.98, -0.45, 0);
  scaleGroup.add(bullWeight);

  const bearWeight = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), bearMat);
  bearWeight.position.set(0.98, -0.45, 0);
  scaleGroup.add(bearWeight);

  gate.userData.scaleGroup = scaleGroup;
  gate.add(scaleGroup);

  return gate;
}

function buildLantern(darkStoneMat, brushedSteelMat, lanternMat) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.24, 6), darkStoneMat);
  base.position.y = 0.12;
  g.add(base);

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.95, 6), darkStoneMat);
  post.position.y = 0.7;
  g.add(post);

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), lanternMat);
  core.position.y = 1.35;
  g.add(core);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.28, 6), brushedSteelMat);
  roof.position.y = 1.66;
  g.add(roof);

  return g;
}

export default function ZenSanctuaryCanvas({
  scrollProgressRef,
  activePhaseIndex = 0,
  intradayData,
  reducedMotion = false,
}) {
  const mountRef = useRef(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const barsMetaRef = useRef({ bullRatio: 0.56, heights: [] });
  const phaseRef = useRef(activePhaseIndex);
  const reducedRef = useRef(reducedMotion);

  phaseRef.current = activePhaseIndex;
  reducedRef.current = reducedMotion;

  useEffect(() => {
    const bars = Array.isArray(intradayData?.bars) ? intradayData.bars : [];
    if (!bars.length) {
      barsMetaRef.current = { bullRatio: 0.56, heights: [] };
      return;
    }
    const maxVol = bars.reduce((acc, b) => Math.max(acc, Number(b.volume || 1)), 1);
    let green = 0;
    const heights = bars.slice(0, 36).map((b) => {
      const up = Number(b.close || 0) >= Number(b.open || 0);
      if (up) green += 1;
      return {
        h: 0.8 + (Number(b.volume || 1) / maxVol) * 2.8,
        up,
      };
    });
    barsMetaRef.current = {
      bullRatio: bars.length ? green / bars.length : 0.56,
      heights,
    };
  }, [intradayData]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return undefined;

    const isSoftwareGl = detectSoftwareGl();
    const width = container.clientWidth || window.innerWidth || 1280;
    const height = container.clientHeight || window.innerHeight || 720;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070a);
    scene.fog = new THREE.FogExp2(0x05070a, 0.025);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 140);
    camera.position.set(0, 2.55, 18.5);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Lighting Rig: Cool Mist Fill + Studio Key + Electric Blue Moonwater Core + Bull Green Rim
    const hemiLight = new THREE.HemisphereLight(0x88bfff, 0x080c12, 0.9);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xeef6ff, 1.35);
    dirLight.position.set(14, 24, 18);
    if (!isSoftwareGl) {
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.set(1024, 1024);
      dirLight.shadow.bias = -0.0005;
    }
    scene.add(dirLight);

    const moonLight = new THREE.PointLight(0x2997ff, 22, 46, 1.55);
    moonLight.position.set(0, 4.4, -42);
    scene.add(moonLight);

    const gardenGreenLight = new THREE.PointLight(0x30d158, 9, 30, 1.7);
    gardenGreenLight.position.set(-4.5, 2.2, -10);
    scene.add(gardenGreenLight);

    const gardenBlueLight = new THREE.PointLight(0x0071e3, 10, 34, 1.7);
    gardenBlueLight.position.set(4.5, 2.5, -20);
    scene.add(gardenBlueLight);

    // Materials
    const stoneTex = createRakedStoneTexture();
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x080c12,
      map: stoneTex,
      roughness: 0.78,
      metalness: 0.18,
    });
    const mirrorPoolMat = new THREE.MeshPhysicalMaterial({
      color: 0x050910,
      roughness: 0.08,
      metalness: 0.75,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const darkStoneMat = new THREE.MeshStandardMaterial({
      color: 0x10151d,
      roughness: 0.65,
      metalness: 0.28,
    });
    const brushedSteelMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.24,
      metalness: 0.88,
    });
    const blueGlowMat = new THREE.MeshStandardMaterial({
      color: 0x2997ff,
      emissive: 0x0071e3,
      emissiveIntensity: 1.9,
      roughness: 0.2,
      metalness: 0.4,
    });
    const bullMat = new THREE.MeshStandardMaterial({
      color: 0x30d158,
      emissive: 0x188c38,
      emissiveIntensity: 1.35,
      roughness: 0.22,
      metalness: 0.35,
    });
    const bearMat = new THREE.MeshStandardMaterial({
      color: 0xff9f0a,
      emissive: 0xb45309,
      emissiveIntensity: 1.25,
      roughness: 0.22,
      metalness: 0.35,
    });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0x2997ff,
      emissiveIntensity: 2.1,
      roughness: 0.15,
    });

    // Ground Terrain & Central Reflective Promenade
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 150), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -18);
    ground.receiveShadow = !isSoftwareGl;
    scene.add(ground);

    const waterBasin = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 72), mirrorPoolMat);
    waterBasin.rotation.x = -Math.PI / 2;
    waterBasin.position.set(0, 0.025, -18);
    scene.add(waterBasin);

    // Horizon Mountain Ridges (Natural Outdoor Perimeter)
    const ridgeGeo = new THREE.ConeGeometry(16, 11, 5);
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0x070b11,
      roughness: 0.92,
      metalness: 0.08,
    });
    const ridgePositions = [
      [-28, 0, -48, 1.3],
      [-14, 0, -56, 1.5],
      [18, 0, -54, 1.4],
      [32, 0, -44, 1.2],
      [-34, 0, -14, 1.1],
      [36, 0, -18, 1.15],
    ];
    ridgePositions.forEach(([x, y, z, s]) => {
      const m = new THREE.Mesh(ridgeGeo, ridgeMat);
      m.position.set(x, y + 4.5 * s, z);
      m.scale.set(s * 1.4, s, s);
      m.rotation.y = x * 0.17;
      scene.add(m);
    });

    // 1. Sanctuary Threshold Gate (z = 7.5)
    const gate = buildSanctuaryGate(darkStoneMat, brushedSteelMat, blueGlowMat, bullMat, bearMat);
    gate.position.set(0, 0, 7.5);
    scene.add(gate);

    // 2. Bull & Bear Candlestick Monolith Avenue (36 Instanced Pillars + Base Plinths)
    const pillarCount = 36;
    const pillarGeo = new THREE.BoxGeometry(0.46, 1, 0.46);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.4,
      emissive: 0x111827,
      emissiveIntensity: 0.65,
    });
    const pillarInstanced = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarCount);
    pillarInstanced.frustumCulled = false;

    const plinthInstGeo = new THREE.BoxGeometry(0.76, 0.24, 0.76);
    const plinthInstanced = new THREE.InstancedMesh(plinthInstGeo, darkStoneMat, pillarCount);
    plinthInstanced.frustumCulled = false;

    const pillarCoords = [];
    for (let i = 0; i < pillarCount; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2);
      const z = 11 - row * 2.55;
      const x = side * (4.15 + Math.sin(row * 0.55) * 0.45);
      pillarCoords.push({ x, z, row, side });

      _dummy.position.set(x, 0.12, z);
      _dummy.scale.set(1, 1, 1);
      _dummy.rotation.set(0, 0, 0);
      _dummy.updateMatrix();
      plinthInstanced.setMatrixAt(i, _dummy.matrix);
    }
    plinthInstanced.instanceMatrix.needsUpdate = true;
    scene.add(plinthInstanced);
    scene.add(pillarInstanced);

    // 3. Stone & Electric-Blue Market Lanterns lining the path
    const lanternSpecs = [
      [-2.7, 13.5],
      [2.7, 13.5],
      [-2.7, 1.5],
      [2.7, 1.5],
      [-2.7, -12.5],
      [2.7, -12.5],
      [-2.7, -26.5],
      [2.7, -26.5],
    ];
    lanternSpecs.forEach(([x, z]) => {
      const lantern = buildLantern(darkStoneMat, brushedSteelMat, lanternMat);
      lantern.position.set(x, 0, z);
      scene.add(lantern);
    });

    // 4. Mid-Pathway Open Equilibrium Rings Pavilion (z = -17)
    const pavilion = new THREE.Group();
    pavilion.position.set(0, 0, -17);
    const pavRingOuter = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.045, 16, 72), blueGlowMat);
    pavRingOuter.position.y = 3.4;
    pavilion.add(pavRingOuter);
    const pavRingInner = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.035, 16, 64), bullMat);
    pavRingInner.position.y = 3.4;
    pavRingInner.rotation.x = Math.PI / 5;
    pavilion.add(pavRingInner);
    scene.add(pavilion);

    // 5. Moonwater AI Sanctuary Core (z = -42)
    const moonGroup = new THREE.Group();
    moonGroup.position.set(0, 0, -42);

    const altarStep1 = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 0.35, 36), darkStoneMat);
    altarStep1.position.y = 0.175;
    moonGroup.add(altarStep1);

    const altarStep2 = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.25, 36), brushedSteelMat);
    altarStep2.position.y = 0.45;
    moonGroup.add(altarStep2);

    const moonOrb = new THREE.Mesh(new THREE.SphereGeometry(1.45, 36, 36), blueGlowMat);
    moonOrb.position.y = 2.85;
    moonGroup.add(moonOrb);

    const moonHalo1 = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.035, 16, 72), lanternMat);
    moonHalo1.position.y = 2.85;
    moonHalo1.rotation.x = Math.PI * 0.36;
    moonGroup.add(moonHalo1);

    const moonHalo2 = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.025, 16, 72), bullMat);
    moonHalo2.position.y = 2.85;
    moonHalo2.rotation.y = Math.PI * 0.28;
    moonHalo2.rotation.x = -Math.PI * 0.24;
    moonGroup.add(moonHalo2);

    scene.add(moonGroup);

    // 6. Floating Calm Mist / Firefly Sparks (140 Instanced Particles)
    const sparkCount = 140;
    const sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.72 });
    const sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCount);
    sparkInstanced.frustumCulled = false;

    const sparkSeeds = Array.from({ length: sparkCount }, (_, i) => ({
      x: ((Math.sin(i * 19.3) * 0.5 + 0.5) - 0.5) * 20,
      y: 0.4 + ((Math.cos(i * 7.7) * 0.5 + 0.5) * 5.2),
      z: 16 - ((i / sparkCount) * 60),
      speed: 0.25 + (i % 7) * 0.08,
      phase: i * 0.43,
    }));
    scene.add(sparkInstanced);

    // Camera Spline Path (scroll 0 -> 1 glides through the sanctuary)
    const camCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 2.55, 18.5),
      new THREE.Vector3(0.45, 2.25, 8.2),
      new THREE.Vector3(-0.35, 2.1, -3.5),
      new THREE.Vector3(0.25, 2.25, -15.5),
      new THREE.Vector3(0, 2.7, -30.5),
    ]);
    const lookCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 2.75, 4.0),
      new THREE.Vector3(0, 2.35, -6.5),
      new THREE.Vector3(0, 2.35, -18.5),
      new THREE.Vector3(0, 2.65, -34.0),
      new THREE.Vector3(0, 2.85, -42.0),
    ]);

    let smoothScroll = scrollProgressRef?.current || 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let frameId = 0;
    let disposed = false;
    let contextLost = false;
    const timer = new THREE.Timer();

    const onPointerMove = (e) => {
      const nx = (e.clientX / (window.innerWidth || 1)) * 2 - 1;
      const ny = (e.clientY / (window.innerHeight || 1)) * 2 - 1;
      pointerRef.current.x = THREE.MathUtils.clamp(nx, -1, 1);
      pointerRef.current.y = THREE.MathUtils.clamp(ny, -1, 1);
    };

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const onContextLost = (e) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      contextLost = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    function afterDraw(cb) {
      const gl = renderer.getContext();
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateSceneObjects(elapsed) {
      // Update Candlestick Monolith Heights & Colors from Live Data
      const { heights } = barsMetaRef.current;
      const activeSliceBase = phaseRef.current * 9;
      for (let i = 0; i < pillarCount; i += 1) {
        const coord = pillarCoords[i];
        const sample = heights[i % Math.max(1, heights.length)];
        const baseH = sample ? sample.h : 1.15 + ((i * 7) % 5) * 0.42;
        const isUp = sample ? sample.up : i % 3 !== 0;
        const breath = reducedRef.current ? 0 : Math.sin(elapsed * 1.4 + i * 0.4) * 0.08;
        const h = Math.max(0.55, baseH + breath);

        _dummy.position.set(coord.x, 0.24 + h * 0.5, coord.z);
        _dummy.scale.set(1, h, 1);
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        pillarInstanced.setMatrixAt(i, _dummy.matrix);

        const highlight = Math.abs(i - activeSliceBase) < 9 ? 1 : 0.62;
        _col.setHex(isUp ? 0x30d158 : 0xff9f0a).multiplyScalar(highlight);
        pillarInstanced.setColorAt(i, _col);
      }
      pillarInstanced.instanceMatrix.needsUpdate = true;
      if (pillarInstanced.instanceColor) pillarInstanced.instanceColor.needsUpdate = true;

      // Gentle Sanctuary Animations
      if (!reducedRef.current) {
        if (gate.userData.scaleGroup) {
          gate.userData.scaleGroup.rotation.z = Math.sin(elapsed * 0.85) * 0.06;
        }
        pavRingOuter.rotation.y = elapsed * 0.14;
        pavRingInner.rotation.y = -elapsed * 0.22;
        moonOrb.position.y = 2.85 + Math.sin(elapsed * 0.9) * 0.12;
        moonHalo1.rotation.z = elapsed * 0.18;
        moonHalo2.rotation.z = -elapsed * 0.14;

        for (let i = 0; i < sparkCount; i += 1) {
          const s = sparkSeeds[i];
          const yOffset = ((s.y + elapsed * s.speed) % 5.6) + 0.35;
          const xDrift = s.x + Math.sin(elapsed * 0.6 + s.phase) * 0.45;
          _dummy.position.set(xDrift, yOffset, s.z);
          const sc = 0.7 + 0.35 * Math.sin(elapsed * 2 + s.phase);
          _dummy.scale.set(sc, sc, sc);
          _dummy.updateMatrix();
          sparkInstanced.setMatrixAt(i, _dummy.matrix);
        }
        sparkInstanced.instanceMatrix.needsUpdate = true;
      }
    }

    function tick() {
      if (disposed) return;
      timer.update();
      const delta = Math.min(0.05, timer.getDelta() || 0.016);
      const elapsed = timer.getElapsed();

      const targetScroll = THREE.MathUtils.clamp(scrollProgressRef?.current || 0, 0, 1);
      smoothScroll = reducedRef.current
        ? targetScroll
        : THREE.MathUtils.damp(smoothScroll, targetScroll, 5.2, delta);

      smoothPtrX = reducedRef.current
        ? 0
        : THREE.MathUtils.damp(smoothPtrX, pointerRef.current.x, 4.5, delta);
      smoothPtrY = reducedRef.current
        ? 0
        : THREE.MathUtils.damp(smoothPtrY, pointerRef.current.y, 4.5, delta);

      camCurve.getPointAt(smoothScroll, _camPos);
      lookCurve.getPointAt(smoothScroll, _lookTarget);

      camera.position.set(
        _camPos.x + smoothPtrX * 0.55,
        _camPos.y - smoothPtrY * 0.24,
        _camPos.z
      );
      camera.lookAt(
        _lookTarget.x + smoothPtrX * 0.85,
        _lookTarget.y - smoothPtrY * 0.35,
        _lookTarget.z
      );

      updateSceneObjects(elapsed);

      if (!contextLost) {
        renderer.render(scene, camera);
      }
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      timer.dispose();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      stoneTex.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, [scrollProgressRef]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none bg-[#05070a]"
    />
  );
}
