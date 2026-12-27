// src/components/panelLayout.ts
//
// Medidas compartidas de los paneles de trabajo.
//
// En una PC el monitor es lo que se mira: el reloj, la velocidad, el
// laboratorio y el destete viven en la barra de arriba, y un panel que la tapa
// obliga a cerrarlo para tocar cualquiera de esas cosas. Por eso los paneles de
// trabajo arrancan por debajo de la barra y la dejan libre.
//
// Los modales que SI deben tapar todo (el selector de caso, la configuracion,
// la paleta de comandos) no usan esto: tapar es justamente lo que hacen.

import type { CSSProperties } from 'react';

/** Alto de la barra superior del monitor, en pixeles. */
export const TOPBAR_H = 40;

/** Fondo de un panel de trabajo: cubre la pantalla menos la barra de arriba. */
export const WORK_PANEL_OVERLAY: CSSProperties = {
  position: 'fixed',
  top: TOPBAR_H,
  left: 0,
  right: 0,
  bottom: 0,
};

/** Alto maximo de un panel de trabajo, descontando la barra. */
export function panelMaxHeight(vh: number): string {
  return `calc(${vh}vh - ${TOPBAR_H}px)`;
}
