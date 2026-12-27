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

// ── Ancho ────────────────────────────────────────────────────────────────
//
// En una pantalla de PC sobra ancho: un panel pensado para una ventana
// angosta deja la mitad del monitor en negro y obliga a paginar o a hacer
// scroll lateral por nada. Cada panel declara hasta donde le sirve crecer,
// segun lo que muestra, y mas alla de eso se queda quieto para que las
// lineas no queden demasiado largas para leer.

/** Hasta donde crece cada panel de trabajo, en pixeles. */
export const PANEL_MAX_W = {
  /** Consola del respirador: tres curvas y los dos bucles. */
  consola: 1760,
  /** Laboratorio: tabla panoramica con una columna por extraccion. */
  laboratorio: 1760,
  /** Monitor PiCCO: el esquema y la columna de numeros. */
  picco: 1280,
  /** Estudios de imagen: la lista y la placa. */
  imagenes: 1280,
  /** Destete: condiciones y metricas de la prueba. */
  destete: 1100,
  /** Ficha del paciente: antecedentes y reserva fisiologica. */
  ficha: 1000,
} as const;

/** Ancho de un panel de trabajo: toma la pantalla hasta su maximo. */
export function panelWidth(max: number): CSSProperties {
  return { width: '96vw', maxWidth: max };
}
