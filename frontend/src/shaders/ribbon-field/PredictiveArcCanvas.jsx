import "../threeui.css";
import { RibbonFieldBackground } from "./RibbonFieldBackground";

export function PredictiveArcCanvas({ variant = "ribbon-field", ...props }) {
  if (variant === "ribbon-field") {
    return <RibbonFieldBackground {...props} />;
  }
  return <RibbonFieldBackground {...props} />;
}
