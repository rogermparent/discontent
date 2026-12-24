import { QR_QUIET, qrPath, type QrCode } from "recipe-website-common/util/qr";

/** A code as a picture: always dark on white, whatever the theme, to scan. */
export function QrImage({
  code,
  label,
  className,
}: {
  code: QrCode;
  label: string;
  className?: string;
}) {
  const side = code.size + QR_QUIET * 2;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${side} ${side}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={side} height={side} fill="#fff" />
      <path d={qrPath(code)} fill="#000" />
    </svg>
  );
}
