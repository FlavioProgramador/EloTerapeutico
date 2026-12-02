"use client";

import { useMemo } from "react";
import { Download } from "lucide-react";
import qrcode from "qrcode-generator";

import { Button } from "@/components/ui/button";

/** Módulos do QR Code do link, para desenhar em SVG sem HTML injetado. */
function modules(url: string): boolean[][] {
  const code = qrcode(0, "M");
  code.addData(url);
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => code.isDark(row, col)));
}

const MARGIN = 4;

function svgText(grid: boolean[][]): string {
  const size = grid.length + MARGIN * 2;
  const path = grid
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + MARGIN} ${y + MARGIN}h1v1h-1z` : "")))
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

function save(blob: Blob, filename: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** QR Code do link da página, para imprimir na recepção ou postar. */
export function BookingQrCode({ url, name }: { url: string; name: string }) {
  const grid = useMemo(() => (url.startsWith("http") ? modules(url) : []), [url]);
  if (!grid.length) return null;
  const size = grid.length + MARGIN * 2;
  const svg = svgText(grid);

  function png() {
    const scale = 16;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size * scale;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#000";
    grid.forEach((row, y) => row.forEach((dark, x) => dark && context.fillRect((x + MARGIN) * scale, (y + MARGIN) * scale, scale, scale)));
    canvas.toBlob((blob) => blob && save(blob, `agendamento-${name}.png`));
  }

  return (
    <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-border p-3">
      <svg viewBox={`0 0 ${size} ${size}`} className="size-28 shrink-0 rounded-lg" role="img" aria-label="QR Code do link de agendamento" shapeRendering="crispEdges">
        <rect width="100%" height="100%" fill="#fff" />
        {grid.map((row, y) =>
          row.map((dark, x) => (dark ? <rect key={`${x}-${y}`} x={x + MARGIN} y={y + MARGIN} width={1} height={1} fill="#000" /> : null)),
        )}
      </svg>
      <div className="grid min-w-0 flex-1 gap-2">
        <p className="text-sm">Para imprimir na recepção ou postar nas redes. Quem aponta a câmera abre a página.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" leftIcon={<Download className="size-4" />} onClick={png}>
            Baixar PNG
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            leftIcon={<Download className="size-4" />}
            onClick={() => save(new Blob([svg], { type: "image/svg+xml" }), `agendamento-${name}.svg`)}
          >
            Baixar SVG
          </Button>
        </div>
      </div>
    </div>
  );
}
