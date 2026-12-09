import { lazy, Suspense } from "react";
import "../threeui.css";

const MatrixField = lazy(() =>
  import("../neuform-isolated/NeuformBatchEffects").then((module) => ({ default: module.MatrixField })),
);

const ThreeUILaserVariantRenderer = lazy(() =>
  import("./LaserVariants").then((module) => ({ default: module.LaserVariants })),
);

const FALLBACK = <div className="threeui-background laser-variant" />;

export function LaserCollection({ variant = "matrix-field", ...props }) {
  if (variant !== "matrix-field") {
    return (
      <Suspense fallback={FALLBACK}>
        <ThreeUILaserVariantRenderer {...props} variant={variant} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={FALLBACK}>
      <MatrixField {...props} />
    </Suspense>
  );
}
