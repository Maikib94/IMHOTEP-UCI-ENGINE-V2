// src/store/useComplicationsStore.ts
//
// Complicaciones intrahospitalarias y de la estadia en UCI.
//
// El caso puede complicarse o no. Cada complicacion tiene un riesgo por dia de
// dispositivo tomado de la literatura, multiplicado por lo que hace el alumno:
// la sedacion profunda, el sitio femoral, los dias de sonda, la falta de
// profilaxis. Retirar el dispositivo lleva el riesgo a cero. Esa es la leccion.
//
// Bibliografia:
//   - NAV: Papazian L, Klompas M, Luyt CE. Intensive Care Med 2020 (10/1000 dias de ARM)
//          Melsen WG, Lancet Infect Dis 2013 (incidencia acumulada 10-20% >48 h)
//   - CLABSI: CDC/NHSN 2023 (1-2/1000 dias de cateter); Parienti JJ, NEJM 2015
//             (femoral vs yugular/subclavia: mas colonizacion)
//   - ITU asociada a sonda: Nicolle LE, Antimicrob Resist Infect Control 2014
//             (3-5/1000 dias de sonda; el factor de riesgo dominante es el dia de sonda)
//   - Hemorragia digestiva por ulcera de estres: Cook DJ, NEJM 1994 (ARM > 48 h y
//             coagulopatia como factores independientes); Krag M, NEJM 2018 (SUP-ICU:
//             sangrado clinicamente importante 2-4%)
//   - Germenes nosocomiales por sitio: Sanford Guide 2025; IDSA VAP/HAP 2016,
//             CLABSI 2022, CAUTI 2022.

import { create } from 'zustand';
import type { CultureSiteType } from './useMicrobiologyStore';

// ══════════════════════════════════════════════════════════════════════════════
// TIPOS
// ══════════════════════════════════════════════════════════════════════════════

export type ComplicationId =
  | 'nav'                   // neumonia asociada a la ventilacion
  | 'bacteriemia_cvc'       // bacteriemia asociada a cateter venoso central
  | 'itu_sonda'             // infeccion urinaria asociada a sonda vesical
  | 'hemorragia_digestiva'  // hemorragia digestiva por ulcera de estres
  | 'colitis_cdiff';        // colitis por Clostridioides difficile

/** Lo que genera el riesgo mientras esta puesto o en curso. Sin eso no hay
 *  riesgo: tres son dispositivos y el cuarto es la exposicion a antibioticos de
 *  amplio espectro, que es el factor dominante de la colitis por C. difficile. */
export type ComplicationDevice = 'ventilador' | 'cvc' | 'sonda_vesical' | 'antibioticos';

export type ComplicationPhase =
  | 'incubando'   // ya ocurrio, todavia no se manifiesta
  | 'manifiesta'  // da la cara: fiebre, deterioro, sangrado
  | 'tratada'     // el tratamiento es adecuado y esta cediendo
  | 'resuelta';   // termino

export interface ComplicationSpec {
  id:               ComplicationId;
  label:            string;
  short:            string;
  infecciosa:       boolean;
  device:           ComplicationDevice;
  /** Riesgo diario de base, por dia de dispositivo, de la literatura. */
  hazardPerDay:     number;
  /** Horas de dispositivo antes de que el riesgo empiece a correr. */
  minDeviceHours:   number;
  /** Horas entre que ocurre y que se manifiesta. */
  incubationHours:  [number, number];
  /** Germenes posibles. Vacio en las no infecciosas. */
  pathogens:        string[];
  /** Cultivos que corresponde pedir. */
  cultureSites:     CultureSiteType[];
  /** Que se espera que haga el alumno, en una linea. */
  expectedAction:   string;
  /** El germen de la complicacion pasa al slot de microbiologia y los cultivos
   *  lo muestran. Falso cuando el diagnostico no es un cultivo, como la toxina
   *  de C. difficile: ahi la complicacion no le pisa el germen al caso. */
  occupiesCultureSlot: boolean;
  /** Cuanta fiebre hace, relativo a su severidad. La colitis da mas
   *  leucocitosis que fiebre. */
  feverFactor:      number;
}

export const COMPLICATION_CATALOG: Record<ComplicationId, ComplicationSpec> = {
  nav: {
    id: 'nav',
    label: 'Neumonía asociada a la ventilación',
    short: 'NAV',
    infecciosa: true,
    device: 'ventilador',
    hazardPerDay: 0.010,              // 10/1000 días de ARM (Papazian ICM 2020)
    minDeviceHours: 48,               // definición: más de 48 h de ARM
    incubationHours: [6, 14],
    pathogens: ['paeru_mdr', 'acinetobacter_xdr', 'kpneumo_esbl', 'saureus_mrsa'],
    cultureSites: ['tracheal_secretion', 'bal', 'blood_peripheral_1'],
    expectedAction: 'Cultivo de secreción traqueal o LBA y antibiótico que cubra germen nosocomial',
    occupiesCultureSlot: true,
    feverFactor: 1,
  },
  bacteriemia_cvc: {
    id: 'bacteriemia_cvc',
    label: 'Bacteriemia asociada a catéter central',
    short: 'Bacteriemia por catéter',
    infecciosa: true,
    device: 'cvc',
    hazardPerDay: 0.0015,             // 1.5/1000 días de catéter (NHSN 2023)
    minDeviceHours: 48,
    incubationHours: [4, 10],
    pathogens: ['saureus_mrsa', 'kpneumo_esbl', 'candida_albicans', 'efaecium_vre'],
    cultureSites: ['blood_peripheral_1', 'blood_peripheral_2', 'retroculture_cvc'],
    expectedAction: 'Hemocultivos de dos sitios, retrocultivo y retirar el catéter',
    occupiesCultureSlot: true,
    feverFactor: 1,
  },
  itu_sonda: {
    id: 'itu_sonda',
    label: 'Infección urinaria asociada a sonda',
    short: 'ITU por sonda',
    infecciosa: true,
    device: 'sonda_vesical',
    hazardPerDay: 0.004,              // 4/1000 días de sonda (Nicolle 2014)
    minDeviceHours: 48,
    incubationHours: [8, 18],
    pathogens: ['ecoli_wild', 'kpneumo_esbl', 'candida_albicans', 'paeru_mdr'],
    cultureSites: ['urine_catheter', 'blood_peripheral_1'],
    expectedAction: 'Urocultivo por sonda y retirar la sonda si ya no hace falta',
    occupiesCultureSlot: true,
    feverFactor: 1,
  },
  hemorragia_digestiva: {
    id: 'hemorragia_digestiva',
    label: 'Hemorragia digestiva por úlcera de estrés',
    short: 'Hemorragia digestiva',
    infecciosa: false,
    device: 'ventilador',
    hazardPerDay: 0.004,              // 2-4% acumulado sin profilaxis (Krag NEJM 2018)
    minDeviceHours: 48,               // ARM > 48 h (Cook NEJM 1994)
    incubationHours: [1, 4],
    pathogens: [],
    cultureSites: [],
    expectedAction: 'Protección gástrica, reponer volumen y controlar la hemoglobina',
    occupiesCultureSlot: false,
    feverFactor: 0,
  },
  colitis_cdiff: {
    id: 'colitis_cdiff',
    label: 'Colitis por Clostridioides difficile',
    short: 'Colitis por C. difficile',
    infecciosa: true,
    device: 'antibioticos',
    // 1.5 por cada 1000 dias de antibiotico de amplio espectro. La incidencia
    // hospitalaria ronda 7 por cada 10.000 dias-paciente y sube varias veces
    // bajo antibioticos de amplio espectro; contada por dia de exposicion da
    // cerca del 1.5% en un curso de diez dias, que es lo que se ve en UCI.
    // Ref: Magill SS, NEJM 2014; Brown KA, Antimicrob Agents Chemother 2013.
    hazardPerDay: 0.0015,
    // Hacen falta unos dias de exposicion: antes de eso practicamente no pasa.
    minDeviceHours: 72,
    // Aparece dias despues, no horas: la microbiota tarda en perderse.
    incubationHours: [24, 72],
    pathogens: ['cdifficile'],
    cultureSites: ['stool_cdiff'],
    expectedAction: 'Toxina en materia fecal, vancomicina oral y suspender el antibiótico que la desencadenó',
    // El diagnostico es la toxina, no un cultivo: no le pisa el germen al caso.
    occupiesCultureSlot: false,
    // Da mucha leucocitosis y poca fiebre, que es justamente lo que la delata.
    feverFactor: 0.5,
  },
};

export const COMPLICATION_IDS = Object.keys(COMPLICATION_CATALOG) as ComplicationId[];

export interface ActiveComplication {
  id:              ComplicationId;
  /** Segundo simulado en que ocurrió. */
  startedAtS:      number;
  /** Segundo simulado en que da la cara. */
  manifestAtS:     number;
  phase:           ComplicationPhase;
  /** 0 a 1. Sube sin tratamiento, baja con tratamiento adecuado. */
  severity:        number;
  /** Germen, en las infecciosas. */
  pathogenId:      string | null;
  /** Si el germen quedó en el slot de microbiología y los cultivos lo van a mostrar. */
  pathogenVisible: boolean;
  /** Cuándo el tratamiento pasó a ser adecuado. */
  treatedAtS:      number | null;
  /** El alumno ya vio el aviso. */
  acknowledged:    boolean;
}

export interface ComplicationAlert {
  id:        ComplicationId;
  raisedAtS: number;
}

export interface ComplicationLogEntry {
  id:    ComplicationId;
  atS:   number;
  event: string;
}

interface ComplicationsState {
  /** El docente puede apagar las complicaciones para una clase guiada. */
  enabled:        boolean;
  /** 1 = tasas de la literatura. Más alto para una clase corta. */
  rateMultiplier: number;
  active:         ActiveComplication[];
  alert:          ComplicationAlert | null;
  /** Riesgo diario vigente de cada complicación, para el panel docente. */
  hazardPerDay:   Record<ComplicationId, number>;
  log:            ComplicationLogEntry[];

  setEnabled:        (v: boolean) => void;
  setRateMultiplier: (v: number) => void;
  addComplication:   (c: ActiveComplication) => void;
  patchComplication: (id: ComplicationId, patch: Partial<ActiveComplication>) => void;
  raiseAlert:        (id: ComplicationId, atS: number) => void;
  clearAlert:        () => void;
  setHazards:        (h: Record<ComplicationId, number>) => void;
  logEvent:          (id: ComplicationId, atS: number, event: string) => void;
  resetComplications: () => void;
}

const ZERO_HAZARDS = (): Record<ComplicationId, number> => ({
  nav: 0, bacteriemia_cvc: 0, itu_sonda: 0, hemorragia_digestiva: 0, colitis_cdiff: 0,
});

/** El log no crece sin límite: una clase larga no necesita más que esto. */
const LOG_MAX = 40;

export const useComplicationsStore = create<ComplicationsState>((set) => ({
  enabled:        true,
  rateMultiplier: 1,
  active:         [],
  alert:          null,
  hazardPerDay:   ZERO_HAZARDS(),
  log:            [],

  setEnabled:        (v) => set({ enabled: v }),
  setRateMultiplier: (v) => set({ rateMultiplier: Math.max(0, Math.min(20, v)) }),

  addComplication: (c) => set((s) =>
    s.active.some(a => a.id === c.id) ? s : { active: [...s.active, c] }),

  patchComplication: (id, patch) => set((s) => ({
    active: s.active.map(a => (a.id === id ? { ...a, ...patch } : a)),
  })),

  raiseAlert: (id, atS) => set({ alert: { id, raisedAtS: atS } }),
  clearAlert: () => set({ alert: null }),
  setHazards: (h) => set({ hazardPerDay: h }),

  logEvent: (id, atS, event) => set((s) => ({
    log: [...s.log, { id, atS, event }].slice(-LOG_MAX),
  })),

  resetComplications: () => set({
    active: [], alert: null, hazardPerDay: ZERO_HAZARDS(), log: [],
  }),
}));
