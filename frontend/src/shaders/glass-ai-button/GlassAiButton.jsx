import { useEffect, useMemo, useRef, useState } from "react";
import "../threeui.css";
import sourceDocument from "./sources/glass-ai-button.html?raw";

function buildInteractiveDocument(rawHtml) {
  const bridgeScript = `<script data-threeui-activate-bridge>(function(){
  var btn = document.getElementById('activate');
  if (!btn) return;
  var lastEmit = 0;
  function emitActivate() {
    var now = Date.now();
    if (now - lastEmit < 250) return;
    lastEmit = now;
    try {
      window.parent.postMessage({ type: 'threeui-glass-ai-activate' }, '*');
    } catch (e) {}
  }
  btn.addEventListener('pointerdown', function (e) {
    if (e.button === 0) emitActivate();
  });
  btn.addEventListener('click', function (e) {
    if (e.detail === 0) emitActivate();
  });
  btn.addEventListener('keydown', function (e) {
    if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) emitActivate();
  });
})();</script>`;

  if (rawHtml.includes("</body>")) {
    return rawHtml.replace("</body>", `${bridgeScript}</body>`);
  }
  return `${rawHtml}${bridgeScript}`;
}

export function GlassAiButton({ className = "", style, onActivate }) {
  const hostRef = useRef(null);
  const iframeRef = useRef(null);
  const onActivateRef = useRef(onActivate);
  onActivateRef.current = onActivate;

  const [documentVisible, setDocumentVisible] = useState(() => (
    typeof document === "undefined" || !document.hidden
  ));
  const [hostVisible, setHostVisible] = useState(false);
  const [ready, setReady] = useState(false);

  const srcDoc = useMemo(
    () => (onActivate ? buildInteractiveDocument(sourceDocument) : sourceDocument),
    [Boolean(onActivate)]
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setHostVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      setHostVisible(entry?.isIntersecting ?? true);
    }, { rootMargin: "80px" });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const update = () => setDocumentVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleMessage = (event) => {
      if (!event.data || event.data.type !== "threeui-glass-ai-activate") return;
      const frameWindow = iframeRef.current?.contentWindow;
      if (frameWindow && event.source !== frameWindow) return;
      onActivateRef.current?.();
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const mounted = hostVisible && documentVisible;

  useEffect(() => {
    setReady(false);
  }, [mounted]);

  return (
    <div
      ref={hostRef}
      className={`threeui-background glass-ai-button${className ? ` ${className}` : ""}`}
      role="group"
      aria-label="Interactive glass AI button"
      data-state={!mounted ? "paused" : ready ? "ready" : "loading"}
      style={{
        position: "relative",
        overflow: "hidden",
        background: "#a8b0bd",
        pointerEvents: "auto",
        ...style,
      }}
    >
      {mounted ? (
        <iframe
          ref={iframeRef}
          title="Glass AI Button"
          srcDoc={srcDoc}
          sandbox="allow-scripts"
          loading="eager"
          onLoad={() => setReady(true)}
          style={{
            position: "absolute",
            inset: 0,
            display: "block",
            width: "100%",
            height: "100%",
            border: 0,
            background: "#a8b0bd",
            opacity: ready ? 1 : 0,
            pointerEvents: ready ? "auto" : "none",
            transition: "opacity 240ms ease-out",
          }}
        />
      ) : null}
    </div>
  );
}

export default GlassAiButton;
