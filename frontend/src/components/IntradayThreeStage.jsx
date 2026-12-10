import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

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

function createFloorGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(256, 256, 12, 256, 256, 250);
  grad.addColorStop(0, 'rgba(41, 151, 255, 0.18)');
  grad.addColorStop(0.45, 'rgba(48, 209, 88, 0.07)');
  grad.addColorStop(1, 'rgba(9, 9, 11, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawPriceLadderCanvas(canvas, low, prevClose, high) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(20, 20, 24, 0.72)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const steps = [
    { y: 40, val: high, color: '#30d158', tag: 'HIGH' },
    { y: 128, val: (high + prevClose) / 2, color: '#a1a1a6', tag: '' },
    { y: 256, val: prevClose, color: '#ffffff', tag: 'PREV' },
    { y: 384, val: (low + prevClose) / 2, color: '#a1a1a6', tag: '' },
    { y: 472, val: low, color: '#ff453a', tag: 'LOW' },
  ];

  ctx.font = '600 22px "Plus Jakarta Sans Variable", system-ui, sans-serif';
  ctx.textAlign = 'right';
  for (const s of steps) {
    ctx.fillStyle = s.color;
    const formatted = Number(s.val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    ctx.fillText(formatted, canvas.width - 18, s.y + 8);
    if (s.tag) {
      ctx.font = '600 13px "Plus Jakarta Sans Variable", system-ui, sans-serif';
      ctx.fillStyle = '#8e8e93';
      ctx.fillText(s.tag, canvas.width - 18, s.y - 16);
      ctx.font = '600 22px "Plus Jakarta Sans Variable", system-ui, sans-serif';
    }
  }
}

function drawSessionAxisCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const labels = ['09:15', '10:30', '12:00', '13:30', '15:30'];
  ctx.font = '600 22px "Plus Jakarta Sans Variable", system-ui, sans-serif';
  ctx.fillStyle = '#8e8e93';
  ctx.textAlign = 'center';
  labels.forEach((lbl, idx) => {
    const x = 64 + (idx / (labels.length - 1)) * (canvas.width - 128);
    ctx.fillText(lbl, x, 38);
  });
}

function drawHudCardCanvas(canvas, { symbol, price, changePct, time, high, low, showSummary }) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Rounded dark card background
  const r = 28;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.quadraticCurveTo(w, 0, w, r);
  ctx.lineTo(w, h - r);
  ctx.quadraticCurveTo(w, h, w - r, h);
  ctx.lineTo(r, h);
  ctx.quadraticCurveTo(0, h, 0, h - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(20, 20, 24, 0.94)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.stroke();

  const isPos = changePct >= 0;
  const deltaColor = isPos ? '#30d158' : '#ff453a';

  // Top line: Symbol + Time
  ctx.font = '600 24px "Plus Jakarta Sans Variable", system-ui, sans-serif';
  ctx.fillStyle = '#8e8e93';
  ctx.textAlign = 'left';
  ctx.fillText(symbol, 28, 44);
  ctx.textAlign = 'right';
  ctx.fillText(`${time} IST`, w - 28, 44);

  // Middle: Live Price
  ctx.textAlign = 'left';
  ctx.font = '700 48px "Plus Jakarta Sans Variable", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  const priceStr = Number(price).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  ctx.fillText(priceStr, 28, 108);

  // Delta %
  ctx.font = '600 28px "Plus Jakarta Sans Variable", system-ui, sans-serif';
  ctx.fillStyle = deltaColor;
  ctx.textAlign = 'right';
  ctx.fillText(`${isPos ? '+' : ''}${changePct.toFixed(2)}%`, w - 28, 106);

  // Bottom bar: High / Low or Live Session status
  ctx.textAlign = 'left';
  ctx.font = '500 20px "Plus Jakarta Sans Variable", system-ui, sans-serif';
  ctx.fillStyle = '#a1a1a6';
  if (showSummary) {
    ctx.fillText(
      `H ${Number(high).toLocaleString('en-IN', { maximumFractionDigits: 1 })}   L ${Number(low).toLocaleString('en-IN', { maximumFractionDigits: 1 })}`,
      28,
      152
    );
  } else {
    ctx.fillText(isPos ? 'Above previous close' : 'Below previous close', 28, 152);
  }
}

export default function IntradayThreeStage({ targetProgressRef, intradayData, reducedMotion }) {
  const mountRef = useRef(null);
  const dataRef = useRef(intradayData);
  const reducedRef = useRef(reducedMotion);
  const rebuildGraphRef = useRef(null);

  useEffect(() => {
    dataRef.current = intradayData;
    if (rebuildGraphRef.current) {
      rebuildGraphRef.current(intradayData);
    }
  }, [intradayData]);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return undefined;

    const isSoftwareGl = detectSoftwareGl();
    const width = container.clientWidth || 720;
    const height = container.clientHeight || 520;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x09090b);
    scene.fog = new THREE.FogExp2(0x09090b, 0.045);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.5, 5.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Warm/Cool 3-point Studio Lighting
    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x09090b, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 1.8);
    keyLight.position.set(4, 6, 5);
    keyLight.castShadow = !isSoftwareGl;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.15);
    rimLight.position.set(-5, 3, -3);
    scene.add(rimLight);

    // Stage group (receives subtle pointer parallax)
    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Subtle radial floor glow plane
    const floorTex = createFloorGlowTexture();
    const floorPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(9.5, 5.5),
      new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false })
    );
    floorPlane.rotation.x = -Math.PI / 2;
    floorPlane.position.set(0, -1.38, 0);
    stageGroup.add(floorPlane);

    // Chart backing frame (#141418) + grid lines
    const chartW = 5.4;
    const chartH = 2.5;
    const backPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(chartW + 0.5, chartH + 0.45),
      new THREE.MeshStandardMaterial({
        color: 0x141418,
        roughness: 0.72,
        metalness: 0.15,
      })
    );
    backPlate.position.set(0.15, 0.05, -0.28);
    stageGroup.add(backPlate);

    // Vertical time gridlines + horizontal gridlines
    const gridPoints = [];
    for (let i = 0; i <= 4; i++) {
      const x = -chartW / 2 + (i / 4) * chartW;
      gridPoints.push(new THREE.Vector3(x, -1.15, -0.26), new THREE.Vector3(x, 1.25, -0.26));
    }
    for (let j = 0; j <= 4; j++) {
      const y = -1.15 + (j / 4) * 2.4;
      gridPoints.push(new THREE.Vector3(-chartW / 2, y, -0.26), new THREE.Vector3(chartW / 2, y, -0.26));
    }
    const gridGeo = new THREE.BufferGeometry().setFromPoints(gridPoints);
    const gridLines = new THREE.LineSegments(
      gridGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08 })
    );
    stageGroup.add(gridLines);

    // Time axis CanvasTexture plane at bottom
    const timeCanvas = document.createElement('canvas');
    timeCanvas.width = 1024;
    timeCanvas.height = 64;
    drawSessionAxisCanvas(timeCanvas);
    const timeTex = new THREE.CanvasTexture(timeCanvas);
    timeTex.colorSpace = THREE.SRGBColorSpace;
    timeTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const timePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(chartW, 0.32),
      new THREE.MeshBasicMaterial({ map: timeTex, transparent: true, depthWrite: false })
    );
    timePlane.position.set(0, -1.34, -0.22);
    stageGroup.add(timePlane);

    // Right price ladder CanvasTexture plane
    const ladderCanvas = document.createElement('canvas');
    ladderCanvas.width = 256;
    ladderCanvas.height = 512;
    const ladderTex = new THREE.CanvasTexture(ladderCanvas);
    ladderTex.colorSpace = THREE.SRGBColorSpace;
    ladderTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const ladderPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 2.3),
      new THREE.MeshBasicMaterial({ map: ladderTex, transparent: true, depthWrite: false })
    );
    ladderPlane.position.set(chartW / 2 + 0.56, 0.05, -0.24);
    stageGroup.add(ladderPlane);

    // Previous close dashed horizontal baseline
    const baseGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-chartW / 2, 0, -0.22),
      new THREE.Vector3(chartW / 2, 0, -0.22),
    ]);
    const baseLine = new THREE.Line(
      baseGeo,
      new THREE.LineDashedMaterial({ color: 0x8e8e93, dashSize: 0.12, gapSize: 0.08 })
    );
    baseLine.computeLineDistances();
    stageGroup.add(baseLine);

    // Dynamic chart geometry group (candles, wicks, volume bars, price line, area ribbon)
    const chartGroup = new THREE.Group();
    stageGroup.add(chartGroup);

    // Active crosshair laser + glowing sphere head + floating HUD card
    const crosshairGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -1.15, 0.08),
      new THREE.Vector3(0, 1.25, 0.08),
    ]);
    const crosshairLine = new THREE.Line(
      crosshairGeo,
      new THREE.LineBasicMaterial({ color: 0x2997ff, transparent: true, opacity: 0.75 })
    );
    stageGroup.add(crosshairLine);

    const headMat = new THREE.MeshStandardMaterial({
      color: 0x30d158,
      emissive: 0x30d158,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.1,
    });
    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.068, 20, 20), headMat);
    stageGroup.add(headSphere);

    const headRing = new THREE.Mesh(
      new THREE.RingGeometry(0.095, 0.125, 24),
      new THREE.MeshBasicMaterial({ color: 0x30d158, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
    );
    stageGroup.add(headRing);

    const hudCanvas = document.createElement('canvas');
    hudCanvas.width = 512;
    hudCanvas.height = 180;
    const hudTex = new THREE.CanvasTexture(hudCanvas);
    hudTex.colorSpace = THREE.SRGBColorSpace;
    hudTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const hudMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.52, 0.54),
      new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, depthWrite: false })
    );
    hudMesh.position.set(0, 0.9, 0.42);
    stageGroup.add(hudMesh);

    // Shared geometries/materials for candles & volume
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const unitCyl = new THREE.CylinderGeometry(0.008, 0.008, 1, 8);
    const greenMat = new THREE.MeshStandardMaterial({
      color: 0x30d158,
      emissive: 0x16a34a,
      emissiveIntensity: 0.38,
      roughness: 0.28,
      metalness: 0.22,
    });
    const redMat = new THREE.MeshStandardMaterial({
      color: 0xff453a,
      emissive: 0xdc2626,
      emissiveIntensity: 0.34,
      roughness: 0.32,
      metalness: 0.2,
    });
    const volGreenMat = new THREE.MeshStandardMaterial({
      color: 0x30d158,
      transparent: true,
      opacity: 0.36,
      roughness: 0.5,
      metalness: 0.1,
    });
    const volRedMat = new THREE.MeshStandardMaterial({
      color: 0xff453a,
      transparent: true,
      opacity: 0.36,
      roughness: 0.5,
      metalness: 0.1,
    });

    let candleEntries = [];
    let mappedCoords = [];
    let priceLineMesh = null;
    let areaRibbonMesh = null;
    let activeDataset = null;

    function clearDynamicGroup() {
      for (const obj of [...chartGroup.children]) {
        if (obj.geometry && obj.geometry !== unitBox && obj.geometry !== unitCyl) {
          obj.geometry.dispose();
        }
        if (obj.material && obj.material !== greenMat && obj.material !== redMat && obj.material !== volGreenMat && obj.material !== volRedMat) {
          obj.material.dispose();
        }
        chartGroup.remove(obj);
      }
      candleEntries = [];
      mappedCoords = [];
    }

    function buildIntradayGeometry(dataset) {
      clearDynamicGroup();
      const bars = dataset?.bars || [];
      if (bars.length < 2) return;
      activeDataset = dataset;

      const prevClose = dataset.previousClose;
      const maxPrice = Math.max(dataset.high, prevClose * 1.002);
      const minPrice = Math.min(dataset.low, prevClose * 0.998);
      const maxDev = Math.max(Math.abs(maxPrice - prevClose), Math.abs(prevClose - minPrice), 1);

      const mapY = (p) => THREE.MathUtils.clamp(((p - prevClose) / maxDev) * 0.95, -0.95, 0.98);
      const maxVol = Math.max(...bars.map((b) => b.volume || 1), 1);

      drawPriceLadderCanvas(ladderCanvas, minPrice, prevClose, maxPrice);
      ladderTex.needsUpdate = true;

      const linePositions = [];
      const lineColors = [];
      const areaPositions = [];
      const areaColors = [];
      const floorY = -1.12;
      const barWidth = (chartW / bars.length) * 0.56;

      bars.forEach((b, idx) => {
        const x = -chartW / 2 + (idx / (bars.length - 1)) * chartW;
        const yOpen = mapY(b.open);
        const yClose = mapY(b.close);
        const yHigh = mapY(b.high);
        const yLow = mapY(b.low);
        const isUp = b.close >= b.open;
        const mat = isUp ? greenMat : redMat;

        // 3D Candlestick body
        const bodyH = Math.max(0.022, Math.abs(yClose - yOpen));
        const bodyMesh = new THREE.Mesh(unitBox, mat);
        bodyMesh.position.set(x, (yOpen + yClose) / 2, 0.04);
        bodyMesh.scale.set(barWidth, bodyH, barWidth * 1.4);
        bodyMesh.castShadow = !isSoftwareGl;
        chartGroup.add(bodyMesh);

        // Wick cylinder
        const wickH = Math.max(0.03, yHigh - yLow);
        const wickMesh = new THREE.Mesh(unitCyl, mat);
        wickMesh.position.set(x, (yHigh + yLow) / 2, 0.04);
        wickMesh.scale.set(1, wickH, 1);
        chartGroup.add(wickMesh);

        // Bottom volume histogram bar
        const volH = Math.max(0.02, (b.volume / maxVol) * 0.34);
        const volMesh = new THREE.Mesh(unitBox, isUp ? volGreenMat : volRedMat);
        volMesh.position.set(x, -1.15 + volH / 2, -0.08);
        volMesh.scale.set(barWidth * 0.85, volH, barWidth);
        chartGroup.add(volMesh);

        candleEntries.push({
          idx,
          bar: b,
          x,
          baseY: yClose,
          bodyMesh,
          wickMesh,
          volMesh,
          bodyH,
          volH,
        });

        mappedCoords.push(new THREE.Vector3(x, yClose, 0.09));
        linePositions.push(x, yClose, 0.09);

        const abovePrev = b.close >= prevClose;
        const col = abovePrev ? new THREE.Color(0x30d158) : new THREE.Color(0xff453a);
        lineColors.push(col.r, col.g, col.b);

        if (idx > 0) {
          const prevB = bars[idx - 1];
          const prevX = -chartW / 2 + ((idx - 1) / (bars.length - 1)) * chartW;
          const prevY = mapY(prevB.close);
          const pAbove = prevB.close >= prevClose;
          const pCol = pAbove ? new THREE.Color(0x30d158) : new THREE.Color(0xff453a);

          // 2 triangles forming area quad down to floorY
          areaPositions.push(
            prevX, prevY, -0.02,
            prevX, floorY, -0.02,
            x, yClose, -0.02,
            prevX, floorY, -0.02,
            x, floorY, -0.02,
            x, yClose, -0.02
          );
          areaColors.push(
            pCol.r, pCol.g, pCol.b, 0.22,
            pCol.r, pCol.g, pCol.b, 0.01,
            col.r, col.g, col.b, 0.22,
            pCol.r, pCol.g, pCol.b, 0.01,
            col.r, col.g, col.b, 0.01,
            col.r, col.g, col.b, 0.22
          );
        }
      });

      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
      lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineColors, 3));
      priceLineMesh = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 })
      );
      chartGroup.add(priceLineMesh);

      const areaGeo = new THREE.BufferGeometry();
      areaGeo.setAttribute('position', new THREE.Float32BufferAttribute(areaPositions, 3));
      areaGeo.setAttribute('color', new THREE.Float32BufferAttribute(areaColors, 4));
      areaRibbonMesh = new THREE.Mesh(
        areaGeo,
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      chartGroup.add(areaRibbonMesh);
    }

    rebuildGraphRef.current = buildIntradayGeometry;
    buildIntradayGeometry(dataRef.current);

    // 4-Beat Camera Spline + LookAt Spline
    const cameraSpline = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.45, 0.28, 3.65), // 01 · Open
      new THREE.Vector3(1.55, 0.62, 3.85),  // 02 · Volatility (3/4 side depth)
      new THREE.Vector3(-0.75, 0.85, 3.65), // 03 · Dip & Reversal
      new THREE.Vector3(0.0, 0.55, 5.35),   // 04 · Session Close overview
    ]);

    const lookAtSpline = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.25, 0.02, 0.0),
      new THREE.Vector3(-0.05, 0.02, 0.0),
      new THREE.Vector3(0.35, -0.05, 0.0),
      new THREE.Vector3(0.0, 0.05, 0.0),
    ]);

    // Pre-allocated vectors for zero-GC animation loop
    const _camPos = new THREE.Vector3();
    const _lookAt = new THREE.Vector3();
    let pointerX = 0;
    let pointerY = 0;
    let currentProgress = targetProgressRef.current || 0;
    let hudTickAccum = 0;
    let frameId = 0;
    let disposed = false;
    const timer = new THREE.Timer();
    timer.connect(document);

    const onPointerMove = (e) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    container.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    function afterDraw(cb) {
      const gl = renderer.getContext();
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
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

    function tick() {
      if (disposed) return;
      timer.update();
      const delta = Math.min(timer.getDelta(), 0.1);
      const elapsed = timer.getElapsed();
      const target = THREE.MathUtils.clamp(targetProgressRef.current || 0, 0, 1);

      currentProgress = reducedRef.current
        ? target
        : THREE.MathUtils.damp(currentProgress, target, 3.6, delta);

      // Camera rail glide
      cameraSpline.getPointAt(currentProgress, _camPos);
      lookAtSpline.getPointAt(currentProgress, _lookAt);
      camera.position.copy(_camPos);
      camera.lookAt(_lookAt);

      // Subtle pointer parallax
      if (!reducedRef.current) {
        stageGroup.rotation.y = THREE.MathUtils.damp(stageGroup.rotation.y, pointerX * 0.055, 4, delta);
        stageGroup.rotation.x = THREE.MathUtils.damp(stageGroup.rotation.x, -pointerY * 0.035, 4, delta);
      }

      // Scrub intraday reveal + live up-and-down tick on active head
      if (candleEntries.length > 1 && activeDataset) {
        const revealedFloat = 6 + currentProgress * (candleEntries.length - 7);
        const activeIdx = Math.min(candleEntries.length - 1, Math.max(0, Math.round(revealedFloat)));
        const livePulse = reducedRef.current
          ? 0
          : Math.sin(elapsed * 2.4) * 0.028 + Math.cos(elapsed * 4.1) * 0.014;

        for (let i = 0; i < candleEntries.length; i++) {
          const c = candleEntries[i];
          const vis = i <= activeIdx;
          c.bodyMesh.visible = vis;
          c.wickMesh.visible = vis;
          c.volMesh.visible = vis;

          if (i === activeIdx && vis) {
            c.bodyMesh.scale.y = Math.max(0.025, c.bodyH + Math.abs(livePulse));
            c.bodyMesh.position.y = c.baseY + livePulse * 0.5;
          } else {
            c.bodyMesh.scale.y = c.bodyH;
          }
        }

        if (priceLineMesh) {
          priceLineMesh.geometry.setDrawRange(0, activeIdx + 1);
        }
        if (areaRibbonMesh) {
          areaRibbonMesh.geometry.setDrawRange(0, Math.max(0, activeIdx * 6));
        }

        const activeEntry = candleEntries[activeIdx];
        const headY = activeEntry.baseY + livePulse;
        const headX = activeEntry.x;

        crosshairLine.position.x = headX;
        headSphere.position.set(headX, headY, 0.12);
        headRing.position.set(headX, headY, 0.12);
        const ringScale = reducedRef.current ? 1 : 1 + 0.18 * Math.sin(elapsed * 3.2);
        headRing.scale.set(ringScale, ringScale, 1);

        const bar = activeEntry.bar;
        const livePrice = bar.close * (1 + livePulse * 0.008);
        const pctFromPrev =
          activeDataset.previousClose > 0
            ? ((livePrice - activeDataset.previousClose) / activeDataset.previousClose) * 100
            : 0;
        const above = pctFromPrev >= 0;
        headMat.color.setHex(above ? 0x30d158 : 0xff453a);
        headMat.emissive.setHex(above ? 0x30d158 : 0xff453a);
        headRing.material.color.setHex(above ? 0x30d158 : 0xff453a);

        // Position floating HUD card smoothly near active crosshair
        const targetHudX = THREE.MathUtils.clamp(headX, -1.75, 1.75);
        const targetHudY = THREE.MathUtils.clamp(headY + 0.45, -0.45, 0.92);
        hudMesh.position.x = THREE.MathUtils.damp(hudMesh.position.x, targetHudX, 6, delta);
        hudMesh.position.y = THREE.MathUtils.damp(hudMesh.position.y, targetHudY, 6, delta);

        hudTickAccum += delta;
        if (hudTickAccum >= 0.12) {
          hudTickAccum = 0;
          drawHudCardCanvas(hudCanvas, {
            symbol: activeDataset.symbol,
            price: livePrice,
            changePct: pctFromPrev,
            time: bar.time,
            high: activeDataset.high,
            low: activeDataset.low,
            showSummary: currentProgress > 0.72,
          });
          hudTex.needsUpdate = true;
        }
      }

      renderer.render(scene, camera);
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
      container.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      clearDynamicGroup();
      unitBox.dispose();
      unitCyl.dispose();
      greenMat.dispose();
      redMat.dispose();
      volGreenMat.dispose();
      volRedMat.dispose();
      floorTex.dispose();
      timeTex.dispose();
      ladderTex.dispose();
      hudTex.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, [targetProgressRef]);

  return (
    <div
      ref={mountRef}
      className="h-[260px] sm:h-[320px] md:h-[380px] lg:h-[74vh] lg:min-h-[480px] lg:max-h-[720px] w-full rounded-3xl bg-[#09090b] ring-1 ring-white/[0.08] overflow-hidden"
      aria-label="Interactive 3D real-day intraday trading chart"
    />
  );
}
