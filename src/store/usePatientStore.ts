import { create } from 'zustand';

export type PupilState = 'reactive' | 'sluggish' | 'unreactive' | 'miotic';
export type LabCategory = 'gases' | 'hema' | 'quimica' | 'especial';

// ─── Procedures — estado anatómico invasivo ───────────────────────────────────
// Robba C et al., Lancet Neurol 2021 (SYNAPSE-ICU) — PIC selectivo.
// Lehman LH et al., Crit Care Med 2013 — NIBP vs IBP.

export type ArterialSite  = 'radial_left' | 'radial_right' | 'femoral_left' | 'femoral_right' | 'brachial';
export type CentralSite   = 'subclavian_right' | 'subclavian_left' | 'jugular_right' | 'jugular_left' | 'femoral';
export type ICPDevice     = 'none' | 'parenchymal' | 'ventricular_evd';
export type NIBPInterval  = 5 | 10 | 15 | 30;

export interface NIBPSample {
  systolicBP:           number;
  diastolicBP:          number;
  meanArterialPressure: number;
  capturedAtSimS:       number; // useTimeStore.simulatedElapsed (C1.9)
}

export interface ProceduresState {
  arterialLine:    boolean;
  arterialSite:    ArterialSite;
  centralLine:     boolean;
  centralSite:     CentralSite;
  piccCatheter:    boolean;
  picMonitor:      boolean;
  icpDevice:       ICPDevice;
  urinaryCatheter: boolean;
  ecmo:            boolean;
  crrt:            boolean;
  nibp: {
    enabled:         boolean;
    intervalMinutes: NIBPInterval;
    isInflating:     boolean;
    lastSample:      NIBPSample | null;
  };
}

const INITIAL_PROCEDURES: ProceduresState = {
  arterialLine:    false,
  arterialSite:    'radial_left',
  centralLine:     false,
  centralSite:     'jugular_right',
  piccCatheter:    false,
  picMonitor:      false,
  icpDevice:       'none',
  urinaryCatheter: true,   // estándar UCI — Foley default ON
  ecmo:            false,
  crrt:            false,
  nibp: {
    enabled:         true,
    intervalMinutes: 5,
    isInflating:     false,
    lastSample:      null,
  },
};

export type FluidType =
  | 'ringer_lactato' | 'sf_09' | 'dex5' | 'dex10' | 'dex50'
  | 'prbc' | 'ffp' | 'platelets' | 'cryo';

export interface FluidProperties {
  label: string;
  shortLabel: string;
  color: string;
  category: 'cristaloide' | 'hemo';
  rbcFraction: number;
  isCrystalloid: boolean;
  glucoseG_per_L: number;
  volumes: number[];
  volumeUnit: string;
  desc: string;
}

export const FLUID_CATALOG: Record<FluidType, FluidProperties> = {
  ringer_lactato: {
    label: 'Ringer Lactato', shortLabel: 'RL', color: '#38bdf8',
    category: 'cristaloide', rbcFraction: 0, isCrystalloid: true, glucoseG_per_L: 0,
    volumes: [100, 250, 500, 1000], volumeUnit: 'mL',
    desc: 'Cristaloide balanceado — menor riesgo acidosis hiperclorémica',
  },
  sf_09: {
    label: 'Suero Fisiologico 0.9%', shortLabel: 'SF', color: '#7dd3fc',
    category: 'cristaloide', rbcFraction: 0, isCrystalloid: true, glucoseG_per_L: 0,
    volumes: [100, 250, 500, 1000], volumeUnit: 'mL',
    desc: 'Riesgo acidosis hiperclorémica si mayor de 3L (EAST 2023)',
  },
  dex5: {
    label: 'Dextrosa 5%', shortLabel: 'D5%', color: '#fde68a',
    category: 'cristaloide', rbcFraction: 0, isCrystalloid: true, glucoseG_per_L: 50,
    volumes: [100, 250, 500, 1000], volumeUnit: 'mL',
    desc: '50g glucosa/L — NO para resucitacion de volumen',
  },
  dex10: {
    label: 'Dextrosa 10%', shortLabel: 'D10%', color: '#fbbf24',
    category: 'cristaloide', rbcFraction: 0, isCrystalloid: true, glucoseG_per_L: 100,
    volumes: [100, 250, 500], volumeUnit: 'mL',
    desc: '100g glucosa/L — hipoglicemia moderada-grave',
  },
  dex50: {
    label: 'Dextrosa 50%', shortLabel: 'D50%', color: '#f59e0b',
    category: 'cristaloide', rbcFraction: 0, isCrystalloid: false, glucoseG_per_L: 500,
    volumes: [20, 50, 100], volumeUnit: 'mL (amp)',
    desc: '500g glucosa/L — ampollas para hipoglicemia grave',
  },
  prbc: {
    label: 'GRE (PRBC)', shortLabel: 'GRE', color: '#ef4444',
    category: 'hemo', rbcFraction: 0.70, isCrystalloid: false, glucoseG_per_L: 0,
    volumes: [300, 600], volumeUnit: 'mL (1U=300)',
    desc: 'Objetivo Hb mayor de 7 g/dL trauma — PROPPR 2015',
  },
  ffp: {
    label: 'PFC (FFP)', shortLabel: 'PFC', color: '#f97316',
    category: 'hemo', rbcFraction: 0, isCrystalloid: false, glucoseG_per_L: 0,
    volumes: [250, 500], volumeUnit: 'mL (1U=250)',
    desc: 'Factores coag — ratio 1:1 con GRE (PROPPR 2015)',
  },
  platelets: {
    label: 'Plaquetas', shortLabel: 'PLT', color: '#a78bfa',
    category: 'hemo', rbcFraction: 0, isCrystalloid: false, glucoseG_per_L: 0,
    volumes: [250], volumeUnit: 'mL (1 aferesis)',
    desc: 'Objetivo mayor de 50K trauma — ratio 1:1:1 (EAST 2023)',
  },
  cryo: {
    label: 'Crioprecipitado', shortLabel: 'CRYO', color: '#e879f9',
    category: 'hemo', rbcFraction: 0, isCrystalloid: false, glucoseG_per_L: 0,
    volumes: [50, 250], volumeUnit: 'mL (1U=50)',
    desc: 'Fibrinogeno — indicado si menor de 1.5 g/L',
  },
};

export interface Vitals {
  heartRate: number;
  systolicBP: number;
  diastolicBP: number;
  meanArterialPressure: number;
  cardiacOutput: number;
  strokeVolume: number;
  svr: number;
  baseSvr: number;
  cvp: number;
  plethAmplitude: number;
  spo2: number;
  etco2: number;
  respiratoryRate: number;
  paO2: number;
  paCO2: number;
  pplat: number;
  meanAirwayPressure: number; // Pmean (Mean Airway Pressure)
  ppico: number;
  deltaP: number; // Driving Pressure (Pplat - PEEP)
  mechanicalPower: number; // Potencia Mecánica (J/min)
  urineOutput: number;
  gcs: number;
  pupilState: PupilState;
  icp: number;   // mmHg — PIC (Monroe-Kelly); normal 5-15 mmHg
  pH: number;
  hco3: number;
  lactate: number;
  anionGap: number;
  baseExcess: number;
  deltaDelta: number;
  weight: number;
  temperature: number;   // °C — 36.0-37.5 normal (SATI/Cárdenas)
  creatinine: number;    // mg/dL — creatinina sérica (normal 0.7-1.2)
  // ARDS derivados (Berlin 2012) — publicados por RespiratoryEngine cada tick
  pfRatio: number;       // paO2 / fio2Effective (mmHg)
  ardsActive: boolean;   // pfRatio ≤ 300 con PEEP ≥ 5 (con histéresis: desactiva > 320)
  ardsSeverityLevel: 'NONE' | 'MILD' | 'MODERATE' | 'SEVERE'; // clasificación Berlin
  // Electrolitos (Fase 4) — actualizados por RenalEngine
  kPlasma: number;       // mEq/L — potasio sérico (normal 3.5-5.0; alarma < 3.0)
  // Glucemia (Fase 4 layout; motor Fase 5)
  glucoseMgdL: number;   // mg/dL — glucemia (normal 70-140 UCI; GlucoseEngine Fase 5)
  // Magnesio sérico (Área 5 — sulfato Mg obstétrico/eclampsia)
  magnesiumMgdL: number; // mg/dL — normal 1.7-2.4; tóxico >7; letal >12
  // GEDI continua (actualizada cada tick por CardiovascularEngine)
  // Ref: Sakka SG ICM 2000 — GEDI normal 680-800 mL/m²
  gedi: number;          // mL/m² — global end-diastolic index
  // EVLWI continua (actualizada por CardiovascularEngine; furosemida lo reduce)
  // Ref: Kushimoto Crit Care 2012 — normal 3-7 mL/kg PBW; ≥10 ARDS
  evlwi: number;         // mL/kg PBW — extravascular lung water index
  // ─── Hematología (dominio hematológico — HematologyEngine) ────────────────
  //
  // Viven en Vitals, y no dentro del estado de la patología, por dos razones:
  // son magnitudes MEDIBLES del paciente (como la creatinina o el potasio, que
  // ya están aquí), y LabOrder.snapshot es un Partial<Vitals> — ponerlas aquí
  // hace que la muestra extraída a las 14:00 conserve los valores de las 14:00
  // sin una línea de plomería extra. Antes de esto el hemograma derivaba las
  // plaquetas de la severidad de la sepsis y la coagulación de la PAM, de modo
  // que una CID con fibrinógeno de 90 o una PTT con 12.000 plaquetas eran
  // literalmente inexpresables.
  plateletsK: number;      // K/µL — plaquetas (normal 150-400)
  wbcK: number;            // K/µL — leucocitos (normal 4.5-11)
  ancK: number;            // K/µL — neutrófilos absolutos (normal 1.5-7.5; neutropenia febril < 0.5)
  fibrinogenMgDl: number;  // mg/dL — fibrinógeno (normal 200-400; crítico < 100)
  inr: number;             // razón normalizada internacional (normal 0.9-1.1)
  dDimerNgMl: number;      // ng/mL FEU — dímero-D (normal < 500)
  ldhUl: number;           // U/L — LDH (normal 120-250; marcador de hemólisis)
  haptoglobinMgDl: number; // mg/dL — haptoglobina (normal 30-200; se consume en hemólisis)
  schistocytes: number;    // cruces 0-3 en el frotis — hemólisis mecánica
  uricAcidMgDl: number;    // mg/dL — ácido úrico (normal 3-7; lisis tumoral > 8)
  phosphateMgDl: number;   // mg/dL — fósforo (normal 2.5-4.5; lisis tumoral > 6)
  // ─── Obstetricia (ObstetricEngine) ────────────────────────────────────────
  /** Reflejos osteotendinosos: 0 abolidos, 2 normales, 4 clonus.
   *  Existe para que la toxicidad por sulfato de magnesio sea OBSERVABLE antes
   *  de ser letal. El simulador ya tenía el umbral de parada cardíaca por
   *  Mg > 12 mg/dL, pero nada entre medias: el residente no tenía forma de
   *  notar la arreflexia de los 9 mg/dL, que es justo la señal que manda
   *  suspender la infusión. También sube con la preeclampsia (hiperreflexia e
   *  hiperreflexia con clonus anteceden a la convulsión). */
  reflexes: number;
  /** AST, U/L. El hepatograma la derivaba de la presión arterial media, así
   *  que el HELLP del catálogo —que declara AST 240— no podía informarla. */
  astUl: number;
}

export type VentilatorMode = 'VC-AC' | 'PC-AC' | 'PSV' | 'SIMV' | 'CPAP';

export type VentilatorPauseState = 'NONE' | 'INSPIRATORY' | 'EXPIRATORY';

// Modos simplificados para UI del ventilador (Fase 2+)
export type VentMode = 'VCV' | 'PCV' | 'PSV' | 'CPAP' | 'OFF';

export type RespiratorySupport =
  | 'room_air' | 'nasal_cannula' | 'simple_mask' | 'venturi' | 'hfnc' | 'arm';

// Soporte de oxígeno extendido para Fase 4 (8 niveles escalados)
export type O2Support =
  | 'NONE'
  | 'NASAL_CANNULA'
  | 'SIMPLE_MASK'
  | 'RESERVOIR_MASK'
  | 'HFNC'
  | 'NIV_CPAP'
  | 'NIV_BIPAP'
  | 'INVASIVE_ARM';

export interface RespiratoryDevice {
  support: RespiratorySupport;
  cannulaFlow: number;   // L/min (1-6)
  venturiFiO2: number;   // 0.24-0.60
  hfncFlow: number;      // L/min (20-60)
  hfncFiO2: number;      // 0.21-1.0
}

export function computeDeviceFiO2(dev: RespiratoryDevice): number {
  switch (dev.support) {
    case 'nasal_cannula':
      return Math.min(0.44, 0.21 + 0.04 * dev.cannulaFlow);
    case 'simple_mask':
      return Math.min(0.60, 0.35 + 0.01 * Math.max(0, dev.hfncFlow - 5));
    case 'venturi':
      return dev.venturiFiO2;
    case 'hfnc':
      return dev.hfncFiO2;
    case 'arm':
    case 'room_air':
    default:
      return 0.21;
  }
}

export function computeDevicePEEP(dev: RespiratoryDevice): number {
  if (dev.support === 'hfnc') return Math.min(5, dev.hfncFlow / 10);
  return 0;
}

// ─── Mapa clínico de FiO₂ efectiva y efecto mecánico (Fase 4) ───────────────
//
//  Tabla (especificación clínica):
//  NONE           → FiO₂ 0.21,  PEEP_eff 0,   cFactor 1.0
//  NASAL_CANNULA  → 0.21+0.04×L,PEEP_eff 0,   cFactor 1.0
//  SIMPLE_MASK    → interp 0.35–0.55, PEEP 0,  cFactor 1.0
//  RESERVOIR_MASK → interp 0.60–0.90, PEEP 0,  cFactor 1.0
//  HFNC           → set directo,  PEEP +1/10L, cFactor 1.0
//  NIV_CPAP       → set directo,  PEEP=CPAP,   cFactor 1.05
//  NIV_BIPAP      → set directo,  PEEP=EPAP,   cFactor 1.05
//  INVASIVE_ARM   → set directo,  PEEP=set,    cFactor por patología
//
export interface O2MechanicsResult {
  fio2Eff:  number;  // 0.21–1.0
  peepEff:  number;  // cmH₂O adicional
  cFactor:  number;  // multiplicador de compliance (≥1 → reclutamiento)
}

export function computeEffectiveFiO2AndMechanics(
  o2Support:  O2Support,
  ventilator: Pick<Ventilator, 'fio2' | 'peep' | 'pressureSupport'>,
  device:     RespiratoryDevice,
): O2MechanicsResult {
  switch (o2Support) {
    case 'NONE':
      return { fio2Eff: 0.21, peepEff: 0, cFactor: 1.0 };

    case 'NASAL_CANNULA':
      return {
        fio2Eff: Math.min(0.44, 0.21 + 0.04 * device.cannulaFlow),
        peepEff: 0,
        cFactor: 1.0,
      };

    case 'SIMPLE_MASK': {
      const flow = Math.max(6, Math.min(10, device.hfncFlow));
      const fio2 = 0.35 + ((flow - 6) / 4) * 0.20;
      return { fio2Eff: Math.min(0.55, fio2), peepEff: 0, cFactor: 1.0 };
    }

    case 'RESERVOIR_MASK': {
      const flow = Math.max(10, Math.min(15, device.hfncFlow));
      const fio2 = 0.60 + ((flow - 10) / 5) * 0.30;
      return { fio2Eff: Math.min(0.90, fio2), peepEff: 0, cFactor: 1.0 };
    }

    case 'HFNC':
      return {
        fio2Eff: Math.max(0.21, Math.min(1.0, device.hfncFiO2)),
        peepEff: Math.min(5, device.hfncFlow / 10),
        cFactor: 1.0,
      };

    case 'NIV_CPAP':
      return {
        fio2Eff: Math.max(0.21, Math.min(1.0, ventilator.fio2)),
        peepEff: ventilator.peep,
        cFactor: 1.05,
      };

    case 'NIV_BIPAP':
      return {
        fio2Eff: Math.max(0.21, Math.min(1.0, ventilator.fio2)),
        peepEff: ventilator.peep,
        cFactor: 1.05,
      };

    case 'INVASIVE_ARM':
      return {
        fio2Eff: Math.max(0.21, Math.min(1.0, ventilator.fio2)),
        peepEff: ventilator.peep,
        cFactor: 1.0,
      };
  }
}

export interface Ventilator {
  // ── Controles seteados (UI) ──────────────────────────────────────────────
  mode: VentilatorMode;
  o2Support: O2Support;                 // nivel de soporte de oxígeno (Fase 4)
  fio2: number;                         // 0.21–1.0
  vt: number;                           // mL (VCV)
  peep: number;                         // cmH₂O
  setRR: number;                        // resp/min
  pressureSupport: number;              // cmH₂O sobre PEEP (PSV)
  flowRate: number;                     // L/min flujo inspiratorio (VCV)
  ieRatio: number;                      // I:E como decimal (0.5 = 1:2)
  pControl: number;                     // cmH₂O (PC-AC)
  iTime: number;                        // segundos (tiempo inspiratorio)
  flowPattern: 'SQUARE' | 'DECEL';     // patrón de flujo VCV

  // ── Estado de pausa ──────────────────────────────────────────────────────
  isPaused: boolean;                    // congela tick de CronosEngine
  pauseManeuver: VentilatorPauseState;  // maniobra operador: NONE | INSPIRATORY | EXPIRATORY

  // ── Outputs calculados (read-only para UI, escritos por RespiratoryEngine) ─
  fio2Effective: number;               // 0.21–1.0 (calculado según o2Support)
  pPeak: number;                       // cmH₂O
  pPlateau: number;                    // cmH₂O
  pMean: number;                       // cmH₂O (Mean Airway Pressure)
  autoPEEP: number;                    // cmH₂O
  minuteVentilation: number;           // L/min
  // ── Resultados de maniobras de pausa (escritos por RespiratoryEngine) ─────
  measuredCstat: number;               // mL/cmH₂O (Cstat = Vt / (Pplat - PEEP))
  measuredAutoPeepInspPause: number;   // cmH₂O (auto-PEEP detectado en pausa espiratoria)
}

export interface LabResult {
  values: Record<string, number | string>;
  units: Record<string, string>;
  refs: Record<string, string>;
  flags: Record<string, 'H' | 'L' | 'C' | ''>;
}

export type LabPriority = 'rutina' | 'urgente';

export interface LabOrder {
  id: string;
  type: string;
  label: string;
  category: LabCategory;
  priority: LabPriority;
  /** Tiempo nominal (s sim) antes de aplicar saturacion — C6 commit 1.
   *  Para 'urgente' ya incluye el factor 0.45x + piso de 8 min. Se usa
   *  para recalcular readyAt cuando cambia el numero de urgentes activos. */
  baseProcessingTimeS: number;
  orderedAt: number;
  readyAt: number;
  result: LabResult | null;
  snapshot: Partial<Vitals>;
  bloodVolume: number;
  redBloodCellMass: number;
}

/** Pedido del control diario de laboratorio.
 *
 *  La guardia pide a medianoche lo que quiere para el control de la manana,
 *  la sangre se extrae de madrugada y el resultado vuelve a las 8. Si nadie
 *  contesta el pedido antes de la extraccion, se saca el panel estandar: una
 *  UCI no deja a un paciente sin control diario porque el medico no respondio,
 *  y dejar la pantalla sin resultados se leeria como una falla del simulador.
 *  La diferencia queda registrada en `state`, que es lo que el instructor mira. */
/** Que se decidio ante un pico febril. */
export type FeverAlertAction = 'ignorar' | 'cultivos' | 'antipiretico' | 'rotar_atb';

/** Un pico febril que pide una decision.
 *
 *  La fiebre en una UCI no es un numero en la pantalla: es el momento en que
 *  alguien decide si saca cultivos, si baja la temperatura, si cambia el
 *  antibiotico o si no hace nada porque ya sabe de donde viene. Quedan
 *  registrados los cuatro, el "no hacer nada" incluido, porque ignorar un pico
 *  es una decision y a veces es la correcta. */
export interface FeverAlert {
  id: string;
  /** Momento del pico, en segundos simulados. */
  atSimS: number;
  /** Temperatura que disparo el aviso. */
  temperatureC: number;
  /** De donde viene esta fiebre, segun ThermoEngine. */
  etiology: string;
  /** Lo que eligio el alumno, o null mientras el aviso sigue abierto. */
  action: FeverAlertAction | null;
  resolvedAtSimS: number | null;
}

// ─── DESTETE Y EXTUBACION ────────────────────────────────────────────────────
//
//  Sacar a alguien del respirador no es apretar un boton: es decidir si ya
//  puede, probarlo, mirar como lo tolera y recien ahi extubar. Esa secuencia
//  es la que se modela aca, y es la parte del manejo donde mas se aprende
//  mirando numeros: el indice de respiracion rapida y superficial, la presion
//  de oclusion, la fuerza inspiratoria. El alumno los lee y decide.
//
//  Las fases van en un solo sentido salvo que el alumno vuelva a empezar.

export type WeaningPhase =
  /** Nadie pidio progresar el destete todavia. */
  | 'sin_iniciar'
  /** Se valoro y el paciente no esta en condiciones: se ve que falta. */
  | 'no_apto'
  /** Prueba de ventilacion espontanea corriendo. */
  | 'prueba_en_curso'
  | 'prueba_superada'
  | 'prueba_fallida'
  | 'extubado'
  /** Extubado y hubo que volver a intubarlo. */
  | 'reintubado';

/** Una condicion de la valoracion, con el valor que se midio. */
export interface WeaningCriterion {
  id: string;
  /** Que se mira, en las palabras en que se dice en la cabecera. */
  label: string;
  /** El valor medido, como se lee en el monitor. */
  value: string;
  met: boolean;
}

/** Lo que se mira mientras corre la prueba. */
export interface SBTMetrics {
  /** Indice de respiracion rapida y superficial, f/Vt en L. */
  rsbi: number;
  /** Frecuencia espontanea del paciente. */
  spontaneousRR: number;
  vtMl: number;
  /** Presion de oclusion en los primeros 100 ms, cmH2O. */
  p01: number;
  /** Presion inspiratoria maxima, negativa, cmH2O. */
  mip: number;
  spo2: number;
  heartRate: number;
  /** Signos que se ven, no se miden. */
  diaphoresis: boolean;
  accessoryMuscles: boolean;
}

export type SBTMode = 'presion_soporte' | 'tubo_en_t';

export interface WeaningState {
  phase: WeaningPhase;
  criteria: WeaningCriterion[];
  sbtStartedAtS: number | null;
  /** Segundos simulados que lleva la prueba. */
  sbtElapsedS: number;
  sbtMode: SBTMode | null;
  metrics: SBTMetrics | null;
  /** Por que fallo la prueba o la extubacion, en palabras. */
  failureReason: string | null;
  /** Dias de respirador al empezar la prueba: el diafragma se debilita. */
  ventDaysAtStart: number;
}

export const WEANING_INITIAL: WeaningState = {
  phase: 'sin_iniciar',
  criteria: [],
  sbtStartedAtS: null,
  sbtElapsedS: 0,
  sbtMode: null,
  metrics: null,
  failureReason: null,
  ventDaysAtStart: 0,
};

export interface DailyLabRequest {
  /** Dia simulado del control. El dia 1 lo cubre la rutina de ingreso. */
  day: number;
  /** Medianoche en que se emitio el pedido, en segundos simulados. */
  requestedAt: number;
  /** Extraccion: hasta aqui se puede cambiar lo pedido. */
  drawAt: number;
  /** Devolucion del resultado, 8 de la manana. */
  resultsAt: number;
  /** Analitos pedidos, por su clave en el registro de laboratorio. */
  selected: string[];
  /** pendiente: espera al alumno. confirmado: lo eligio el. automatico:
   *  se saco el panel estandar porque nadie contesto antes de la extraccion. */
  state: 'pendiente' | 'confirmado' | 'automatico';
}

const INITIAL_VITALS: Vitals = {
  heartRate: 75,
  systolicBP: 120,
  diastolicBP: 80,
  meanArterialPressure: 93,
  cardiacOutput: 5.3,
  strokeVolume: 70,
  svr: 1295,
  baseSvr: 1295,
  cvp: 8,
  plethAmplitude: 1.0,
  spo2: 98,
  etco2: 38,
  respiratoryRate: 14,
  paO2: 97,
  paCO2: 40,
  meanAirwayPressure: 8, // Initial Pmean
  pplat: 15,
  ppico: 17.5,
  deltaP: 10,
  mechanicalPower: 12,
  urineOutput: 1.0,
  gcs: 15,
  pupilState: 'reactive',
  icp: 12,       // mmHg — normal ICP en adulto (Rangel-Castillo, Neurosurg Clin 2008)
  pH: 7.40,
  hco3: 24.0,
  lactate: 1.0,
  anionGap: 12,
  baseExcess: 0.0,
  deltaDelta: 0,
  weight: 70,
  temperature: 37.0,
  creatinine: 1.0,
  pfRatio: 462,          // paO2 97 / fio2 0.21 ≈ 462 (paciente sano, no cumple criterio ARDS)
  ardsActive: false,
  ardsSeverityLevel: 'NONE',
  kPlasma: 4.0,          // mEq/L (normal)
  glucoseMgdL: 99,       // mg/dL (normal UCI; Fase 5 lo driveará dinámicamente)
  magnesiumMgdL: 2.0,   // mg/dL (normal 1.7-2.4)
  gedi: 740,             // mL/m² (normal; CardiovascularEngine actualiza cada tick)
  evlwi: 5.0,           // mL/kg PBW (normal; CardiovascularEngine actualiza cada tick)
  plateletsK: 230,       // K/µL (normal)
  wbcK: 7.5,             // K/µL (normal)
  ancK: 4.5,             // K/µL (normal)
  fibrinogenMgDl: 320,   // mg/dL (normal)
  inr: 1.0,              // normal
  dDimerNgMl: 250,       // ng/mL FEU (normal)
  ldhUl: 180,            // U/L (normal)
  haptoglobinMgDl: 110,  // mg/dL (normal)
  schistocytes: 0,       // cruces en el frotis (ninguna)
  uricAcidMgDl: 4.8,     // mg/dL (normal)
  phosphateMgDl: 3.5,    // mg/dL (normal)
  reflexes: 2,           // normales
  astUl: 25,             // U/L (normal)
};

const BV_NORMAL = 5000;
const HTO_NORMAL = 0.45;
export const RBC_MASS_NORMAL = BV_NORMAL * HTO_NORMAL;

function sanitizeVitals(partial: Partial<Vitals>, current: Vitals): Partial<Vitals> {
  const out: Partial<Vitals> = {};
  for (const key in partial) {
    const k = key as keyof Vitals;
    const val = (partial as Record<string, unknown>)[k];
    if (typeof val === 'number') {
      (out as Record<string, unknown>)[k] = isFinite(val) ? val : current[k];
    } else if (val !== undefined) {
      (out as Record<string, unknown>)[k] = val;
    }
  }
  return out;
}

// Rangos físicos válidos para parámetros numéricos del ventilador
const VENT_RANGES: Partial<Record<keyof Ventilator, [number, number]>> = {
  fio2:             [0.21, 1.0],
  vt:               [200,  800],
  peep:             [0,    25],
  setRR:            [4,    40],
  pressureSupport:  [0,    40],
  flowRate:         [20,   80],
  ieRatio:          [0.2,  2.0],
  pControl:         [0,    40],
  iTime:            [0.3,  3.0],
  fio2Effective:    [0.21, 1.0],
  pPeak:            [0,    80],
  pPlateau:         [0,    60],
  pMean:            [0,    50],
  autoPEEP:         [0,    20],
  minuteVentilation:[0,    40],
  measuredCstat:    [0,    200],
  measuredAutoPeepInspPause:[0, 25],
};

function sanitizeVentilator(partial: Partial<Ventilator>): Partial<Ventilator> {
  const out: Partial<Ventilator> = {};
  if (partial.mode !== undefined) out.mode = partial.mode;
  if (partial.flowPattern !== undefined) out.flowPattern = partial.flowPattern;
  if (partial.isPaused !== undefined) out.isPaused = partial.isPaused;
  if (partial.pauseManeuver !== undefined) out.pauseManeuver = partial.pauseManeuver;

  for (const key of Object.keys(VENT_RANGES) as (keyof typeof VENT_RANGES)[]) {
    const val = (partial as Partial<Record<keyof Ventilator, number>>)[key];
    if (val !== undefined && isFinite(val)) {
      (out as Record<string, unknown>)[key] = val;
    }
  }
  return out;
}

// Ajustes de fabrica del ventilador. Antes vivian como objeto literal dentro
// del estado inicial, sin nombre, asi que no habia forma de volver a ellos:
// setVentilatorSettings() hace merge parcial, de modo que un caso nuevo
// heredaba FiO2, PEEP, modo y las ultimas presiones medidas del caso anterior.
// Mismo problema que la PANI que mostraba la tension del paciente anterior.
const INITIAL_VENTILATOR: Ventilator = {
  mode: 'VC-AC', o2Support: 'INVASIVE_ARM',
  fio2: 0.40, vt: 500, peep: 5, setRR: 14,
  pressureSupport: 10, flowRate: 40, ieRatio: 0.5, pControl: 15,
  iTime: 1.0, flowPattern: 'SQUARE',
  isPaused: false,
  pauseManeuver: 'NONE',
  fio2Effective: 0.40,
  pPeak: 0, pPlateau: 0, pMean: 0, autoPEEP: 0, minuteVentilation: 0,
  measuredCstat: 0, measuredAutoPeepInspPause: 0,
};

const INITIAL_RESP_DEVICE: RespiratoryDevice = {
  support: 'room_air',
  cannulaFlow: 2,
  venturiFiO2: 0.28,
  hfncFlow: 40,
  hfncFiO2: 0.60,
};

// ─── UI persistent state (acordeón) ─────────────────────────────────────────
const ACCORDION_DEFAULTS: Record<string, boolean> = {
  'drugs-vasopressors':    true,
  'drugs-inotropes':       false,
  'drugs-antiarrhythmics': false,
  'drugs-sedation':        false,
  'drugs-analgesia':       false,
  'drugs-bnm':             false,
  'clinical-neuro':        false,
  'infecto-lab':           false,
  'arm-quick':             true,
};

// ─── PatientProfile — sensibilidad individual del huésped (Fase ARDS 1.D) ─────
//
//  Referencia:  Goligher EC AJRCCM 2021 (elastancia individual);
//               Villar J CCM 2017 (fenotipo SDRA hiper/hipoinflam.)
//  PBW (Devine): M = 50 + 0.9×(h−152.4), F = 45.5 + 0.9×(h−152.4) — en kg
//
export interface PatientProfile {
  id: string;
  name: string;
  age: number;
  sex: 'M' | 'F';
  heightCm: number;
  weightKg: number;
  bmi: number;
  pbwKg: number;
  comorbidities: string[];
  /** Sensibilidad a injuria pulmonar. >1.0 = lábil (frágil). <1.0 = robusto. */
  hostSensitivity: number;
  /** Respuesta a soporte no invasivo. >1.0 = se estabiliza con HFNO. */
  noninvasiveResponsiveness: number;
  baseVitals: Partial<Vitals>;
}

// ─── Tipos de Factoría de Pacientes (Fase 1 PatientFactory) ──────────────────
//  Bruno Ann Intensive Care 2023 (CFS); Rockwood Lancet 1999 (CFS 1-9)

export type ComorbidityId =
  | 'hta' | 'stents_cor' | 'hf_pef' | 'hf_ref' | 'af_cronica'
  | 'val_aortica' | 'val_mitral'
  | 'epoc_gold1' | 'epoc_gold2' | 'epoc_gold3' | 'asma_persistente'
  | 'tabaquismo_activo' | 'tabaquismo_ex' | 'sahos'
  | 'dm1' | 'dm2_no_insulin' | 'dm2_insulin' | 'hipotiroidismo'
  | 'obesidad_g1' | 'obesidad_g2' | 'obesidad_g3'
  | 'erc_g1' | 'erc_g2' | 'erc_g3a' | 'erc_g3b' | 'erc_g4' | 'erc_g5'
  | 'dialisis_hd' | 'dialisis_pd'
  | 'cirrosis_a' | 'cirrosis_b' | 'cirrosis_c'
  | 'acv_secuela' | 'drogas_estimulantes' | 'drogas_depresores'
  | 'inmunosupresion_qt' | 'inmunosupresion_hiv' | 'inmunosupresion_trasplante'
  | 'qx_mayor_reciente' | 'qx_cardiaca_previa';

export type CFSScore = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface HomeMed {
  drug: string;
  dose: number;
  unit: string;
  freq: 'q24h' | 'q12h' | 'q8h' | 'q6h' | 'prn';
  indication?: string;
}

export type PreAdmissionContext =
  | 'er'           // Sala de emergencias / urgencias
  | 'or'           // Quirófano (post-operatorio inmediato)
  | 'ward'         // Sala general / piso
  | 'home'         // Domicilio
  | 'icu_other'    // Otra UCI / traslado interhospitalario
  | 'nursing_home'; // Hogar de ancianos

/** Perfil extendido generado por PatientFactory (superconjunto de PatientProfile) */
export interface GeneratedPatient extends PatientProfile {
  frailtyContinuous: number;   // 0..1 — índice continuo (Fronczek Crit Care 2021)
  cfsScore: CFSScore;          // 1–9 Rockwood Clinical Frailty Scale
  comorbidityIds: ComorbidityId[];
  homeMeds: HomeMed[];
  bsaMosteller: number;        // m² — BSA Mosteller √(kg×cm/3600)
  clinicalSummary: string;     // 2-3 líneas narrativas autogeneradas
  preAdmissionContext?: PreAdmissionContext;
  hospitalExposureDays?: number;  // 0 = comunidad
  preAdmissionNarrative?: string; // 2-4 frases autogeneradas
}

interface PatientState {
  vitals: Vitals;
  bloodVolume: number;
  profile: GeneratedPatient | null;
  // Campos de factoría (duplicados del profile para acceso directo)
  frailtyContinuous: number;
  cfsScore: number;
  comorbidityIds: ComorbidityId[];
  homeMeds: HomeMed[];

  // UI
  accordionExpanded: Record<string, boolean>;
  setAccordionExpanded: (id: string, expanded: boolean) => void;
  hemorrhageRate: number;
  /** Depresion del Glasgow que aportan otros dominios, por dominio.
   *
   *  NeuroEngine escribe el Glasgow en ABSOLUTO cada tick (lo redondea y lo
   *  mueve hacia su objetivo), de modo que un incremento aplicado por otro
   *  motor despues se borra al tick siguiente y no se repone nunca: la
   *  eclampsia convulsionaba con el Glasgow marcando 15 y la PTT entraba en
   *  coma sin que la pantalla lo mostrase. Ademas esos incrementos eran
   *  fraccionarios, y el Glasgow salia en pantalla como 12.000048611111112.
   *
   *  El canal correcto es este: cada dominio publica SU penalizacion, en
   *  puntos de Glasgow y en positivo, y NeuroEngine la resta junto a las que
   *  ya maneja (SpO2, sedacion, PIC). Asi el dueño de la variable sigue
   *  siendo uno solo, el valor en pantalla sigue siendo entero y la
   *  penalizacion no se pisa entre dominios. */
  gcsPenalties: Record<string, number>;
  /** Grados centigrados que otros dominios suman o restan a la temperatura,
   *  por dominio. Mismo motivo que gcsPenalties: la temperatura la escribe
   *  CardiovascularEngine en absoluto en cada tick, asi que un dominio que la
   *  toque por su cuenta se la pisa. Aca se publica el aporte y el motor
   *  cardiovascular lo suma a su objetivo. Con signo: la infeccion sube, un
   *  antipiretico baja. */
  tempOffsets: Record<string, number>;
  /** Avisos de pico febril, el mas nuevo al final. Se guardan todos, tambien
   *  los ignorados: lo que el alumno decidio ante cada pico es justamente lo
   *  que el instructor quiere mirar despues. */
  feverAlerts: FeverAlert[];
  /** Donde esta parado el destete. Lo lleva WeaningEngine. */
  weaning: WeaningState;
  redBloodCellMass: number;
  crystalloidAccumulated: number;
  prbcUnitsGiven: number;
  ffpUnitsGiven: number;
  /** Unidades acumuladas de plaquetas y crioprecipitado.
   *  Se contaban las de concentrado de glóbulos y las de plasma, pero no
   *  estas dos, de modo que ningún motor podía saber que se había transfundido
   *  plaquetas. HematologyEngine lee el incremento entre ticks: es lo que le
   *  permite subir el recuento cuando la transfusión está indicada — y empeorar
   *  la microtrombosis cuando está contraindicada. */
  plateletUnitsGiven: number;
  cryoUnitsGiven: number;
  // Hidratación de mantenimiento (Fase 5) — Hahn RG BJA 2018-2021 (volume kinetics)
  maintenanceFluidRate_mLh: number;          // mL/h; 0 = desactivada
  maintenanceFluidType: 'ringer_lactato' | 'sf_09' | 'dex5';
  maintenanceCumulative_mL: number;          // total administrado en la sesión
  instantResults: boolean;
  /** Modo docente (C6 commit 1, paso 1e) — escape hatch EXPLICITA, no
   *  default. 1.0 = tiempos reales; 0.5/0.25 = laboratorio acelerado.
   *  Cuando != 1.0 la UI debe mostrar un badge PERMANENTE, no ocultable. */
  labTurnaroundFactor: 1.0 | 0.5 | 0.25;
  isVentilatorConnected: boolean;
  ventilator: Ventilator;
  respiratoryDevice: RespiratoryDevice;
  labOrders: LabOrder[];
  /** Pedido del control diario en curso, o null si no hay ninguno abierto. */
  dailyLabRequest: DailyLabRequest | null;

  updateVitals: (partial: Partial<Vitals>) => void;
  /** Reset COMPLETO de vitals a INITIAL_VITALS (los 31 campos) — a diferencia
   *  de updateVitals(), que hace merge parcial y deja cualquier campo no
   *  mencionado con el valor del caso/corrida anterior (C1.7 commit 4). */
  resetVitals: () => void;
  // Aliases — Volemia
  administerBolus: (amount?: number) => void;
  applyBolus: (amount?: number) => void;
  startBleeding: (rate?: number) => void;
  stopBleeding: () => void;
  toggleBleeding: (rate?: number) => void;

  // Aliases — Ventilador
  setFiO2: (v: number) => void;
  setVt: (v: number) => void;
  setPeep: (v: number) => void;
  setRRVent: (v: number) => void;
  setVentMode: (v: VentilatorMode) => void;
  setPressureSupport: (v: number) => void;
  setVentilatorSettings: (partial: Partial<Ventilator>) => void;
  incrementFiO2: (d?: number) => void;
  decrementFiO2: (d?: number) => void;
  incrementPeep: (d?: number) => void;
  decrementPeep: (d?: number) => void;
  incrementVt: (d?: number) => void;
  decrementVt: (d?: number) => void;

  // Acciones Fase 2+
  toggleVentilatorPause: () => void;
  setVentilatorParam: (k: keyof Ventilator, v: number) => void;
  applyVentOutputs: (outputs: Pick<Ventilator, 'pPeak' | 'pPlateau' | 'pMean' | 'autoPEEP' | 'minuteVentilation' | 'fio2Effective'> & Partial<Pick<Ventilator, 'measuredCstat' | 'measuredAutoPeepInspPause'>>) => void;

  // Acciones Fase 3 — maniobras de pausa del operador
  triggerPauseManeuver: (type: VentilatorPauseState) => void;

  // Acciones Fase 4
  setO2Support: (support: O2Support) => void;

  // Soporte Respiratorio Escalonado
  setRespiratorySupport: (support: RespiratorySupport) => void;
  setRespiratoryDevice: (partial: Partial<RespiratoryDevice>) => void;

  // Core setters
  setBloodVolume: (v: number) => void;
  setHemorrhageRate: (v: number) => void;
  /** Publica la penalizacion de Glasgow de un dominio, en puntos y positiva. */
  setGcsPenalty: (source: string, points: number) => void;
  /** Publica el aporte de un dominio a la temperatura, en grados, con signo. */
  setTempOffset: (source: string, celsius: number) => void;
  /** Abre un aviso de pico febril. Lo llama ThermoEngine. */
  raiseFeverAlert: (alert: FeverAlert) => void;
  /** Cierra el aviso abierto con lo que eligio el alumno. */
  resolveFeverAlert: (id: string, action: FeverAlertAction, atSimS: number) => void;
  /** Cambia lo que haya cambiado del destete. Lo llama WeaningEngine. */
  patchWeaning: (patch: Partial<WeaningState>) => void;
  /** Vuelve el destete a cero: caso nuevo, o el alumno empieza de nuevo. */
  resetWeaning: () => void;
  setRedBloodCellMass: (m: number) => void;
  setCrystalloidAccumulated: (v: number) => void;
  setInstantResults: (v: boolean) => void;
  setLabTurnaroundFactor: (v: 1.0 | 0.5 | 0.25) => void;
  setVentilatorConnected: (v: boolean) => void;
  resetFluidTracking: () => void;
  administerFluid: (type: FluidType, volume: number) => void;
  /** Mantenimiento: aplica 30% de retención IV + acumula contador (CronosEngine tick) */
  addMaintenanceTick: (delta_mL: number) => void;
  setMaintenanceFluidRate: (rate: number) => void;
  setMaintenanceFluidType: (type: 'ringer_lactato' | 'sf_09' | 'dex5') => void;
  setVentilator: (partial: Partial<Ventilator>) => void;
  addLabOrder: (order: LabOrder) => void;
  fulfillLabOrder: (id: string, result: LabResult) => void;
  /** Recalcula readyAt de una orden pendiente — usado por la saturacion
   *  de urgentes (C6 commit 1): agregar/completar un urgente cambia el
   *  turnaround de TODOS los urgentes activos. */
  updateLabOrderReadyAt: (id: string, readyAt: number) => void;
  clearLabOrders: () => void;
  /** Abre el pedido del control diario. Lo llama LabEngine a medianoche. */
  openDailyLabRequest: (req: DailyLabRequest) => void;
  /** Agrega o saca un analito del pedido abierto, mientras siga pendiente. */
  toggleDailyLabType: (type: string) => void;
  /** Cierra el pedido abierto, diciendo como se resolvio. */
  closeDailyLabRequest: (state: 'confirmado' | 'automatico') => void;
  setProfile: (p: GeneratedPatient | null) => void;
  /** Throttled by CronosEngine to 10 Hz — triggers UI subscriptions. */
  publishVitals: () => void;
  vitalsRevision: number;

  // ── Procedures — dispositivos invasivos colocados ──────────────────────────
  procedures: ProceduresState;
  setProcedure: <K extends keyof ProceduresState>(key: K, value: ProceduresState[K]) => void;
  setNIBPInterval: (m: NIBPInterval) => void;
  setNIBPInflating: (v: boolean) => void;
  captureNIBPSample: (sample: NIBPSample) => void;
  resetProcedures: () => void;
  /** Ventilador y dispositivo de oxigeno a sus ajustes de fabrica. Hace falta
   *  porque setVentilatorSettings() y setRespiratorySupport() hacen merge
   *  parcial: sin esto, un caso sin preset de ventilador arranca con los
   *  ajustes y las presiones medidas del caso anterior. */
  resetVentilator: () => void;
}

export const usePatientStore = create<PatientState>((set) => ({
  vitalsRevision: 0,
  vitals: { ...INITIAL_VITALS },
  accordionExpanded: { ...ACCORDION_DEFAULTS },
  procedures: { ...INITIAL_PROCEDURES, nibp: { ...INITIAL_PROCEDURES.nibp } },
  setAccordionExpanded: (id, expanded) =>
    set(s => ({ accordionExpanded: { ...s.accordionExpanded, [id]: expanded } })),
  bloodVolume: BV_NORMAL,
  hemorrhageRate: 0,
  gcsPenalties: {},
  tempOffsets: {},
  feverAlerts: [],
  weaning: WEANING_INITIAL,
  redBloodCellMass: RBC_MASS_NORMAL,
  crystalloidAccumulated: 0,
  profile: null,
  frailtyContinuous: 0,
  cfsScore: 1,
  comorbidityIds: [],
  homeMeds: [],
  prbcUnitsGiven: 0,
  ffpUnitsGiven: 0,
  plateletUnitsGiven: 0,
  cryoUnitsGiven: 0,
  maintenanceFluidRate_mLh: 0,
  maintenanceFluidType: 'ringer_lactato',
  maintenanceCumulative_mL: 0,
  instantResults: false,
  labTurnaroundFactor: 1.0,
  isVentilatorConnected: false,
  ventilator: { ...INITIAL_VENTILATOR },
  respiratoryDevice: { ...INITIAL_RESP_DEVICE },
  labOrders: [],
  dailyLabRequest: null,

  updateVitals: (partial) =>
    set((s) => ({ vitals: { ...s.vitals, ...sanitizeVitals(partial, s.vitals) } })),

  resetVitals: () => set({ vitals: { ...INITIAL_VITALS } }),

  setBloodVolume: (v) => set({ bloodVolume: Math.max(0, v) }),
  setHemorrhageRate: (v) => set({ hemorrhageRate: Math.max(0, v) }),
  // Se omite la escritura cuando el valor no cambia de forma apreciable: el
  // CronosEngine corre a 240 ticks por segundo y un objeto nuevo por tick
  // dispara un re-render de todo suscriptor del slice.
  setGcsPenalty: (source, points) => set((s) => {
    const next = Math.max(0, isFinite(points) ? points : 0);
    const prev = s.gcsPenalties[source] ?? 0;
    if (Math.abs(next - prev) < 1e-6) return s;
    return { gcsPenalties: { ...s.gcsPenalties, [source]: next } };
  }),
  patchWeaning: (patch) => set((s) => ({ weaning: { ...s.weaning, ...patch } })),
  resetWeaning: () => set({ weaning: WEANING_INITIAL }),
  raiseFeverAlert: (alert) => set((s) => ({ feverAlerts: [...s.feverAlerts, alert] })),

  resolveFeverAlert: (id, action, atSimS) => set((s) => ({
    feverAlerts: s.feverAlerts.map(a => a.id === id && a.action === null
      ? { ...a, action, resolvedAtSimS: atSimS }
      : a),
  })),

  setTempOffset: (source, celsius) => set((s) => {
    const next = isFinite(celsius) ? celsius : 0;
    const prev = s.tempOffsets[source] ?? 0;
    if (Math.abs(next - prev) < 1e-4) return s;
    return { tempOffsets: { ...s.tempOffsets, [source]: next } };
  }),
  setRedBloodCellMass: (m) => set({ redBloodCellMass: Math.max(0, m) }),
  setCrystalloidAccumulated: (v) => set({ crystalloidAccumulated: Math.max(0, v) }),
  setInstantResults: (v) => set({ instantResults: v }),
  setLabTurnaroundFactor: (v) => set({ labTurnaroundFactor: v }),
  setVentilatorConnected: (v) => set({ isVentilatorConnected: v }),

  resetFluidTracking: () => set({
    redBloodCellMass: RBC_MASS_NORMAL,
    crystalloidAccumulated: 0,
    prbcUnitsGiven: 0,
    ffpUnitsGiven: 0,
    plateletUnitsGiven: 0,
    cryoUnitsGiven: 0,
    maintenanceCumulative_mL: 0,
  }),

  // 30% IV retention (Hahn RG BJA 2018-2021, volume kinetics cristaloides)
  addMaintenanceTick: (delta_mL) => set((s) => ({
    bloodVolume: Math.min(9000, s.bloodVolume + delta_mL * 0.30),
    crystalloidAccumulated: s.crystalloidAccumulated + delta_mL,
    maintenanceCumulative_mL: s.maintenanceCumulative_mL + delta_mL,
  })),
  setMaintenanceFluidRate: (rate) => set({ maintenanceFluidRate_mLh: Math.max(0, Math.min(500, rate)) }),
  setMaintenanceFluidType: (type) => set({ maintenanceFluidType: type }),

  administerFluid: (type, volume) => set((s) => {
    const props = FLUID_CATALOG[type];
    const newBV = Math.min(9000, s.bloodVolume + volume);
    const rbcAdded = volume * props.rbcFraction;
    const newRBC = Math.min(newBV * 0.90, s.redBloodCellMass + rbcAdded);
    const newCryst = props.isCrystalloid
      ? s.crystalloidAccumulated + volume
      : s.crystalloidAccumulated;
    const prbcDelta = type === 'prbc' ? Math.round(volume / 300) : 0;
    const ffpDelta = type === 'ffp' ? Math.round(volume / 250) : 0;
    // 1 pool de aféresis = 250 mL; 1 unidad de crioprecipitado = 50 mL.
    const pltDelta  = (type === 'platelets' && volume > 0) ? Math.max(1, Math.round(volume / 250)) : 0;
    const cryoDelta = (type === 'cryo'      && volume > 0) ? Math.max(1, Math.round(volume / 50))  : 0;
    return {
      bloodVolume: newBV,
      redBloodCellMass: newRBC,
      crystalloidAccumulated: newCryst,
      prbcUnitsGiven: s.prbcUnitsGiven + prbcDelta,
      ffpUnitsGiven: s.ffpUnitsGiven + ffpDelta,
      plateletUnitsGiven: s.plateletUnitsGiven + pltDelta,
      cryoUnitsGiven: s.cryoUnitsGiven + cryoDelta,
    };
  }),

  setVentilator: (partial) =>
    set((s) => ({ ventilator: { ...s.ventilator, ...sanitizeVentilator(partial) } })),

  addLabOrder: (order) => set((s) => ({ labOrders: [...s.labOrders, order] })),
  fulfillLabOrder: (id, result) => set((s) => ({ labOrders: s.labOrders.map((o) => o.id === id ? { ...o, result } : o) })),
  updateLabOrderReadyAt: (id, readyAt) => set((s) => ({ labOrders: s.labOrders.map((o) => o.id === id ? { ...o, readyAt } : o) })),
  clearLabOrders: () => set({ labOrders: [], dailyLabRequest: null }),

  openDailyLabRequest: (req) => set({ dailyLabRequest: req }),

  toggleDailyLabType: (type) => set((s) => {
    const req = s.dailyLabRequest;
    if (!req || req.state !== 'pendiente') return s;
    const selected = req.selected.includes(type)
      ? req.selected.filter((t) => t !== type)
      : [...req.selected, type];
    return { dailyLabRequest: { ...req, selected } };
  }),

  closeDailyLabRequest: (state) => set((s) => (
    s.dailyLabRequest ? { dailyLabRequest: { ...s.dailyLabRequest, state } } : s
  )),
  setProfile: (p) => set({
    profile: p,
    frailtyContinuous: p?.frailtyContinuous ?? 0,
    cfsScore: p?.cfsScore ?? 1,
    comorbidityIds: p?.comorbidityIds ?? [],
    homeMeds: p?.homeMeds ?? [],
  }),

  publishVitals: () => set((s) => ({ vitalsRevision: s.vitalsRevision + 1 })),

  // ── Procedures actions ────────────────────────────────────────────────────
  setProcedure: (key, value) => set((s) => {
    const updated = { ...s.procedures, [key]: value };
    // Regla: picMonitor false → icpDevice='none'. true → default 'parenchymal'.
    if (key === 'picMonitor') {
      if (!value) updated.icpDevice = 'none';
      else if (updated.icpDevice === 'none') updated.icpDevice = 'parenchymal';
    }
    return { procedures: updated };
  }),

  setNIBPInterval: (m) => set((s) => ({
    procedures: { ...s.procedures, nibp: { ...s.procedures.nibp, intervalMinutes: m } },
  })),

  setNIBPInflating: (v) => set((s) => ({
    procedures: { ...s.procedures, nibp: { ...s.procedures.nibp, isInflating: v } },
  })),

  captureNIBPSample: (sample) => set((s) => ({
    procedures: { ...s.procedures, nibp: { ...s.procedures.nibp, lastSample: sample, isInflating: false } },
  })),

  resetVentilator: () => set({
    ventilator: { ...INITIAL_VENTILATOR },
    respiratoryDevice: { ...INITIAL_RESP_DEVICE },
  }),

  resetProcedures: () => set({ procedures: { ...INITIAL_PROCEDURES, nibp: { ...INITIAL_PROCEDURES.nibp } } }),

  administerBolus: (ml = 500) =>
    set((s) => ({
      bloodVolume: Math.min(9000, s.bloodVolume + ml),
      crystalloidAccumulated: s.crystalloidAccumulated + ml,
    })),
  applyBolus: (ml = 500) =>
    set((s) => ({
      bloodVolume: Math.min(9000, s.bloodVolume + ml),
      crystalloidAccumulated: s.crystalloidAccumulated + ml,
    })),
  startBleeding: (rate = 50) => set({ hemorrhageRate: rate }),
  stopBleeding: () => set({ hemorrhageRate: 0 }),
  toggleBleeding: (rate = 50) =>
    set((s) => ({ hemorrhageRate: s.hemorrhageRate > 0 ? 0 : rate })),

  setFiO2: (v) => set((s) => ({ ventilator: { ...s.ventilator, fio2: Math.max(0.21, Math.min(1.0, v)) } })),
  setVt: (v) => set((s) => ({ ventilator: { ...s.ventilator, vt: Math.max(200, Math.min(800, v)) } })),
  setPeep: (v) => set((s) => ({ ventilator: { ...s.ventilator, peep: Math.max(0, Math.min(30, v)) } })),
  setRRVent: (v) => set((s) => ({ ventilator: { ...s.ventilator, setRR: Math.max(4, Math.min(40, v)) } })),
  setVentMode: (v) => set((s) => ({ ventilator: { ...s.ventilator, mode: v } })),
  setPressureSupport: (v) => set((s) => ({ ventilator: { ...s.ventilator, pressureSupport: Math.max(0, Math.min(40, v)) } })),
  setVentilatorSettings: (partial) =>
    set((s) => ({ ventilator: { ...s.ventilator, ...sanitizeVentilator(partial) } })),

  incrementFiO2: (d = 0.05) => set((s) => ({ ventilator: { ...s.ventilator, fio2: Math.min(1.0, s.ventilator.fio2 + d) } })),
  decrementFiO2: (d = 0.05) => set((s) => ({ ventilator: { ...s.ventilator, fio2: Math.max(0.21, s.ventilator.fio2 - d) } })),
  incrementPeep: (d = 1) => set((s) => ({ ventilator: { ...s.ventilator, peep: Math.min(30, s.ventilator.peep + d) } })),
  decrementPeep: (d = 1) => set((s) => ({ ventilator: { ...s.ventilator, peep: Math.max(0, s.ventilator.peep - d) } })),
  incrementVt: (d = 50) => set((s) => ({ ventilator: { ...s.ventilator, vt: Math.min(800, s.ventilator.vt + d) } })),
  decrementVt: (d = 50) => set((s) => ({ ventilator: { ...s.ventilator, vt: Math.max(200, s.ventilator.vt - d) } })),

  setRespiratorySupport: (support) => set((s) => {
    const isArm = support === 'arm';
    return {
      isVentilatorConnected: isArm,
      respiratoryDevice: { ...s.respiratoryDevice, support },
    };
  }),

  setRespiratoryDevice: (partial) => set((s) => ({
    respiratoryDevice: { ...s.respiratoryDevice, ...partial },
  })),

  toggleVentilatorPause: () =>
    set((s) => ({ ventilator: { ...s.ventilator, isPaused: !s.ventilator.isPaused } })),

  triggerPauseManeuver: (type) =>
    set((s) => ({ ventilator: { ...s.ventilator, pauseManeuver: type } })),

  setVentilatorParam: (k, v) => set((s) => {
    const range = VENT_RANGES[k];
    if (range === undefined) return {};
    const [lo, hi] = range;
    const clamped = Math.max(lo, Math.min(hi, v));
    return { ventilator: { ...s.ventilator, [k]: clamped } };
  }),

  applyVentOutputs: (outputs) =>
    set((s) => ({ ventilator: { ...s.ventilator, ...outputs } })),

  setO2Support: (support) => set((s) => {
    const isInvasive = support === 'INVASIVE_ARM';
    return {
      isVentilatorConnected: isInvasive,
      ventilator: { ...s.ventilator, o2Support: support },
    };
  }),
}));