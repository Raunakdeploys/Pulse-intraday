import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function detectSoftwareGl() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer);
  } catch {
    return true;
  }
}

export function buildFallbackNseBars(symbol = 'NIFTY 50') {
  const count = 64;
  let seed = 31;
  for (let i = 0; i < symbol.length; i += 1) {
    seed = (seed * 31 + symbol.charCodeAt(i)) % 997;
  }
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  let price = symbol === 'NIFTY 50' ? 25880 : symbol === 'TCS' ? 3890 : symbol === 'RELIANCE' ? 1295 : 1720;
  const stepScale = symbol === 'NIFTY 50' ? 15 : 3.2;
  const prevClose = Number((price * 0.996).toFixed(2));
  const bars = [];

  for (let i = 0; i < count; i += 1) {
    const totalMin = 9 * 60 + 15 + i * 5;
    const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
    const mm = String(totalMin % 60).padStart(2, '0');
    const drift = i < 14 ? -0.05 : i < 46 ? 0.18 : 0.05;
    const delta = (drift + (rnd() - 0.46) * 0.78) * stepScale;
    const open = price;
    const close = Number(Math.max(prevClose * 0.975, open + delta).toFixed(2));
    const spread = Math.max(Math.abs(close - open), stepScale * 0.35);
    const high = Number((Math.max(open, close) + spread * 0.4).toFixed(2));
    const low = Number((Math.min(open, close) - spread * 0.4).toFixed(2));
    const t = i / (count - 1);
    const volume = Math.round((0.45 + 0.9 * Math.pow(Math.cos(t * Math.PI), 2) + rnd() * 0.35) * 160);
    bars.push({ index: i, time: `${hh}:${mm}`, open, high, low, close, volume });
    price = close;
  }
  return { prevClose, bars };
}

export default function EntryThreeCanvas({
  targetProgressRef,
  intradayData,
  selectedSymbol = 'NIFTY 50',
  reducedMotion = false,
  onCursorUpdate,
}) {
  const mountRef = useRef(null);
  const reducedRef = useRef(reducedMotion);
  const rebuildRef = useRef(null);
  const onCursorRef = useRef(onCursorUpdate);
  const [webglFallback, setWebglFallback] = useState(false);

  const resolvedData =
    Array.isArray(intradayData?.bars) && intradayData.bars.length >= 8
      ? {
          prevClose: Number(intradayData.previousClose || intradayData.bars[0].open || intradayData.bars[0].close),
          bars: intradayData.bars,
        }
      : buildFallbackNseBars(selectedSymbol);

  const dataRef = useRef(resolvedData);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onCursorRef.current = onCursorUpdate;
  }, [onCursorUpdate]);

  useEffect(() => {
    dataRef.current = resolvedData;
    if (rebuildRef.current) {
      rebuildRef.current(resolvedData);
    }
  }, [intradayData, selectedSymbol]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return undefined;

    let renderer;
    try {
      const isSoftwareGl = detectSoftwareGl();
      const width = container.clientWidth || 620;
      const height = container.clientHeight || 340;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x09090b);

      // Pure 2D Orthographic Camera (flat X/Y coordinate graph, zero 3D distortion)
      const viewW = 6.4;
      const viewH = 3.4;
      const camera = new THREE.OrthographicCamera(
        -viewW / 2,
        viewW / 2,
        viewH / 2,
        -viewH / 2,
        0.1,
        20
      );
      camera.position.set(0, 0, 10);
      camera.lookAt(0, 0, 0);

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const disposables = [];
      const chartW = 5.75;
      const priceTop = 1.32;
      const priceBottom = -0.68;
      const volFloor = -1.36;
      const volCeiling = -0.84;

      // Static 2D background grid lines
      const gridPoints = [];
      for (let i = 0; i <= 4; i += 1) {
        const x = -chartW / 2 + (i / 4) * chartW;
        gridPoints.push(new THREE.Vector3(x, volFloor, -0.5), new THREE.Vector3(x, priceTop, -0.5));
      }
      for (let j = 0; j <= 4; j += 1) {
        const y = priceBottom + (j / 4) * (priceTop - priceBottom);
        gridPoints.push(new THREE.Vector3(-chartW / 2, y, -0.5), new THREE.Vector3(chartW / 2, y, -0.5));
      }
      const gridGeo = new THREE.BufferGeometry().setFromPoints(gridPoints);
      const gridMat = new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.06,
      });
      const gridLines = new THREE.LineSegments(gridGeo, gridMat);
      scene.add(gridLines);
      disposables.push(gridGeo, gridMat);

      // Dashed previous-close baseline
      const baseGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-chartW / 2, 0.25, -0.35),
        new THREE.Vector3(chartW / 2, 0.25, -0.35),
      ]);
      const baseMat = new THREE.LineDashedMaterial({
        color: 0x71717a,
        dashSize: 0.11,
        gapSize: 0.08,
        transparent: true,
        opacity: 0.65,
      });
      const baseLine = new THREE.Line(baseGeo, baseMat);
      baseLine.computeLineDistances();
      scene.add(baseLine);
      disposables.push(baseGeo, baseMat);

      // Bull & Bear AI zone bands (fade in smoothly during Beat 02 & Beat 03)
      const bandGeo = new THREE.PlaneGeometry(chartW, 0.42);
      const bullBandMat = new THREE.MeshBasicMaterial({
        color: 0x30d158,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const bullBand = new THREE.Mesh(bandGeo, bullBandMat);
      bullBand.position.set(0, priceBottom + 0.26, -0.42);
      scene.add(bullBand);

      const bearBandMat = new THREE.MeshBasicMaterial({
        color: 0xff453a,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const bearBand = new THREE.Mesh(bandGeo, bearBandMat);
      bearBand.position.set(0, priceTop - 0.24, -0.42);
      scene.add(bearBand);
      disposables.push(bandGeo, bullBandMat, bearBandMat);

      // Dynamic group rebuilt when symbol/intraday bars update
      const seriesGroup = new THREE.Group();
      scene.add(seriesGroup);

      // Active crosshair vertical laser + 2D glowing marker bead
      const crosshairGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, volFloor, 0.2),
        new THREE.Vector3(0, priceTop, 0.2),
      ]);
      const crosshairMat = new THREE.LineBasicMaterial({
        color: 0x2997ff,
        transparent: true,
        opacity: 0.72,
      });
      const crosshair = new THREE.Line(crosshairGeo, crosshairMat);
      scene.add(crosshair);
      disposables.push(crosshairGeo, crosshairMat);

      const beadGeo = new THREE.CircleGeometry(0.075, 24);
      const beadMat = new THREE.MeshBasicMaterial({ color: 0x30d158 });
      const bead = new THREE.Mesh(beadGeo, beadMat);
      bead.position.z = 0.3;
      scene.add(bead);

      const haloGeo = new THREE.RingGeometry(0.1, 0.16, 24);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x30d158,
        transparent: true,
        opacity: 0.35,
      });
      const beadHalo = new THREE.Mesh(haloGeo, haloMat);
      beadHalo.position.z = 0.28;
      scene.add(beadHalo);
      disposables.push(beadGeo, beadMat, haloGeo, haloMat);

      const volGeoUnit = new THREE.PlaneGeometry(1, 1);
      const volGreenMat = new THREE.MeshBasicMaterial({ color: 0x30d158, transparent: true, opacity: 0.38 });
      const volRedMat = new THREE.MeshBasicMaterial({ color: 0xff453a, transparent: true, opacity: 0.35 });
      disposables.push(volGeoUnit, volGreenMat, volRedMat);

      let mappedPoints = [];
      let volMeshes = [];
      let activeLine = null;
      let ghostLine = null;
      let areaMesh = null;
      let baselineY = 0.25;
      let activeBars = [];
      let activePrevClose = 0;

      function clearSeries() {
        for (const obj of [...seriesGroup.children]) {
          if (obj.geometry && obj.geometry !== volGeoUnit) obj.geometry.dispose();
          if (obj.material && obj.material !== volGreenMat && obj.material !== volRedMat) obj.material.dispose();
          seriesGroup.remove(obj);
        }
        mappedPoints = [];
        volMeshes = [];
        activeLine = null;
        ghostLine = null;
        areaMesh = null;
      }

      function buildSeries(dataset) {
        clearSeries();
        const bars = dataset?.bars || [];
        if (bars.length < 2) return;
        activeBars = bars;
        activePrevClose = Number(dataset.prevClose || bars[0].close);

        let minP = activePrevClose;
        let maxP = activePrevClose;
        let maxV = 1;
        for (const b of bars) {
          minP = Math.min(minP, Number(b.low ?? b.close));
          maxP = Math.max(maxP, Number(b.high ?? b.close));
          maxV = Math.max(maxV, Number(b.volume || 1));
        }
        const pad = Math.max(0.5, (maxP - minP) * 0.14);
        minP -= pad;
        maxP += pad;
        const span = Math.max(0.01, maxP - minP);
        const mapY = (p) => priceBottom + ((p - minP) / span) * (priceTop - priceBottom);

        baselineY = THREE.MathUtils.clamp(mapY(activePrevClose), priceBottom + 0.05, priceTop - 0.05);
        baseLine.position.y = baselineY - 0.25;

        const ghostPts = [];
        const linePositions = [];
        const lineColors = [];
        const areaPositions = [];
        const areaColors = [];
        const barW = (chartW / bars.length) * 0.62;

        bars.forEach((b, idx) => {
          const x = -chartW / 2 + (idx / (bars.length - 1)) * chartW;
          const y = mapY(Number(b.close));
          const isUp = Number(b.close) >= activePrevClose;
          const isBarUp = Number(b.close) >= Number(b.open ?? activePrevClose);

          mappedPoints.push({ x, y, bar: b, isUp });
          ghostPts.push(new THREE.Vector3(x, y, -0.15));
          linePositions.push(x, y, 0.05);

          const col = new THREE.Color(isUp ? 0x30d158 : 0xff453a);
          lineColors.push(col.r, col.g, col.b);

          if (idx > 0) {
            const prevB = bars[idx - 1];
            const prevX = -chartW / 2 + ((idx - 1) / (bars.length - 1)) * chartW;
            const prevY = mapY(Number(prevB.close));
            const pCol = new THREE.Color(Number(prevB.close) >= activePrevClose ? 0x30d158 : 0xff453a);

            areaPositions.push(
              prevX, prevY, -0.05,
              prevX, priceBottom, -0.05,
              x, y, -0.05,
              prevX, priceBottom, -0.05,
              x, priceBottom, -0.05,
              x, y, -0.05
            );
            areaColors.push(
              pCol.r, pCol.g, pCol.b, 0.24,
              pCol.r, pCol.g, pCol.b, 0.01,
              col.r, col.g, col.b, 0.24,
              pCol.r, pCol.g, pCol.b, 0.01,
              col.r, col.g, col.b, 0.01,
              col.r, col.g, col.b, 0.24
            );
          }

          const volH = Math.max(0.03, (Number(b.volume || 0) / maxV) * (volCeiling - volFloor));
          const vMesh = new THREE.Mesh(volGeoUnit, isBarUp ? volGreenMat : volRedMat);
          vMesh.scale.set(barW, volH, 1);
          vMesh.position.set(x, volFloor + volH / 2, 0.02);
          seriesGroup.add(vMesh);
          volMeshes.push(vMesh);
        });

        const ghostGeo = new THREE.BufferGeometry().setFromPoints(ghostPts);
        ghostLine = new THREE.Line(
          ghostGeo,
          new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 })
        );
        seriesGroup.add(ghostLine);

        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
        lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineColors, 3));
        activeLine = new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.98 })
        );
        seriesGroup.add(activeLine);

        const areaGeo = new THREE.BufferGeometry();
        areaGeo.setAttribute('position', new THREE.Float32BufferAttribute(areaPositions, 3));
        areaGeo.setAttribute('color', new THREE.Float32BufferAttribute(areaColors, 4));
        areaMesh = new THREE.Mesh(
          areaGeo,
          new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        seriesGroup.add(areaMesh);
      }

      rebuildRef.current = buildSeries;
      buildSeries(dataRef.current);

      let currentProgress = targetProgressRef?.current || 0.04;
      let lastCursorBarIdx = -1;
      let frameId = 0;
      let disposed = false;
      let isVisible = true;

      const timer = new THREE.Timer();
      timer.connect(document);

      const onResize = () => {
        if (!container || disposed) return;
        const w = container.clientWidth || 620;
        const h = container.clientHeight || 340;
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', onResize);

      const observer = new IntersectionObserver(
        (entries) => {
          isVisible = entries.some((entry) => entry.isIntersecting);
        },
        { threshold: 0.05 }
      );
      observer.observe(container);

      const onContextLost = (e) => {
        e.preventDefault();
        setWebglFallback(true);
      };
      const onContextRestored = () => {
        setWebglFallback(false);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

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
            frameId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 70);
          }
        };
        frameId = window.setTimeout(poll, 6);
      }

      function tick() {
        if (disposed) return;

        if (!isVisible || document.hidden) {
          frameId = window.setTimeout(() => {
            if (!disposed) requestAnimationFrame(tick);
          }, 180);
          return;
        }

        timer.update();
        const delta = Math.min(timer.getDelta(), 0.1);
        const elapsed = timer.getElapsed();
        const rawTarget = THREE.MathUtils.clamp(targetProgressRef?.current || 0, 0, 1);

        currentProgress = reducedRef.current
          ? rawTarget
          : THREE.MathUtils.damp(currentProgress, rawTarget, 4.8, delta);

        // Start with 35% of the 2D NSE curve visible right at load so it looks unmistakably like a 2D stock graph first
        const revealRatio = THREE.MathUtils.clamp(0.36 + currentProgress * 0.64, 0.36, 1);

        if (mappedPoints.length > 1) {
          const activeIdx = Math.min(
            mappedPoints.length - 1,
            Math.max(1, Math.round(revealRatio * (mappedPoints.length - 1)))
          );

          if (activeLine) activeLine.geometry.setDrawRange(0, activeIdx + 1);
          if (areaMesh) areaMesh.geometry.setDrawRange(0, Math.max(0, activeIdx * 6));

          for (let i = 0; i < volMeshes.length; i += 1) {
            volMeshes[i].visible = i <= activeIdx;
          }

          const pt = mappedPoints[activeIdx];
          crosshair.position.x = pt.x;
          bead.position.set(pt.x, pt.y, 0.3);
          beadHalo.position.set(pt.x, pt.y, 0.28);

          const pulseScale = reducedRef.current ? 1 : 1 + 0.22 * Math.sin(elapsed * 3.4);
          beadHalo.scale.set(pulseScale, pulseScale, 1);

          const colorHex = pt.isUp ? 0x30d158 : 0xff453a;
          beadMat.color.setHex(colorHex);
          haloMat.color.setHex(colorHex);

          // Highlight Bull support & Bear resistance bands gently on 2D graph during AI Debate & Verdict stages
          const debateStrength = THREE.MathUtils.smoothstep(currentProgress, 0.42, 0.72);
          bullBandMat.opacity = debateStrength * 0.08;
          bearBandMat.opacity = debateStrength * 0.08;

          if (activeIdx !== lastCursorBarIdx && onCursorRef.current && activeBars[activeIdx]) {
            lastCursorBarIdx = activeIdx;
            onCursorRef.current({
              bar: activeBars[activeIdx],
              prevClose: activePrevClose,
            });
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
        observer.disconnect();
        timer.dispose();
        window.removeEventListener('resize', onResize);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

        clearSeries();
        disposables.forEach((d) => d.dispose?.());
        renderer.dispose();
      };
    } catch {
      setWebglFallback(true);
      if (renderer) renderer.dispose();
      return undefined;
    }
  }, [targetProgressRef]);

  if (webglFallback) {
    const pts = resolvedData.bars;
    const minP = Math.min(...pts.map((b) => b.close));
    const maxP = Math.max(...pts.map((b) => b.close));
    const span = Math.max(0.01, maxP - minP);
    const d = pts
      .map((b, i) => {
        const x = (i / Math.max(1, pts.length - 1)) * 560;
        const y = 220 - ((b.close - minP) / span) * 180;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

    return (
      <div className="h-full w-full bg-[#09090b] flex items-center justify-center p-4">
        <svg viewBox="0 0 560 250" className="w-full h-full" aria-label="2D NSE intraday price graph">
          <path d={d} fill="none" stroke="#30d158" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="h-full w-full overflow-hidden bg-[#09090b]"
      aria-label={`Interactive 2D Three.js NSE intraday chart for ${selectedSymbol}`}
    />
  );
}
