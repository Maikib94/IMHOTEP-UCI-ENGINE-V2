// src/core/WeaningEngine.ts
//
//  DESTETE Y PRUEBA DE VENTILACION ESPONTANEA
//
//  Sacar a alguien del respirador es la decision que mas se practica en una
//  UCI y la que menos se puede improvisar. Son tres pasos, y el simulador los
//  separa a proposito porque separados es como se aprenden:
//
//    1. Valorar: ¿este paciente esta en condiciones de que lo probemos?
//    2. Probar: ventilacion espontanea por 30 minutos, mirando como la tolera.
//    3. Decidir: extubar, o volver al respirador y buscar por que no pudo.
//
//  Lo que el alumno hace es apretar "progresar destete", leer lo que aparece y
//  decidir. El motor no decide por el: calcula los numeros a partir de la
//  fisiologia que ya esta corriendo y los muestra. Si extuba a alguien que no
//  podia, el paciente se reintuba, y esa es la ensenanza.
//
//  ─── EL MODELO: CARGA CONTRA CAPACIDAD ─────────────────────────────────────
//
//  Toda falla de destete es lo mismo visto de distintos lados: la carga que
//  tiene que mover el paciente supera la fuerza que le queda para moverla. Por
//  eso aca no hay una tabla de "pasa o no pasa" sino un cociente entre las
//  dos, y de ese cociente salen todos los numeros que el alumno lee.
//
//  CAPACIDAD es la presion que el paciente puede generar, y se mide con la
//  presion inspiratoria maxima. Cae por tres caminos, los tres reales:
//
//    - El diafragma se atrofia en el respirador. Empieza a las horas y es
//      medible a los dias (Levine NEJM 2008: atrofia de fibras a las 18-69 h).
//      Modelado como perdida diaria sobre una basal de 80 cmH2O.
//    - La debilidad adquirida en UCI, que la sepsis multiplica.
//    - La sedacion y lo que quede de relajante, que es reversible y por eso
//      vale la pena mostrarlo aparte: ahi el alumno ve que el problema no es
//      el pulmon.
//
//  CARGA es lo que cuesta cada respiracion: la elastica (rigidez del pulmon),
//  la resistiva (via aerea) y la ventilatoria (cuanto aire necesita por
//  minuto). La fiebre entra aca, y no es un detalle: cada grado sube el
//  consumo de oxigeno y la produccion de CO2 alrededor de un 10-13%, o sea
//  que un paciente febril tiene que ventilar mas para el mismo pH. Un destete
//  que se intenta con 39 grados falla por una razon que se corrige.
//
//  De ese cociente salen el volumen corriente espontaneo, la frecuencia, y de
//  los dos el indice de respiracion rapida y superficial, que es el numero que
//  el alumno mira primero.
//
//  ─── POR QUE LA PRUEBA DURA Y NO SE RESUELVE DE UNA ─────────────────────────
//
//  Un paciente al limite arranca bien y se cansa. Esa es toda la gracia de
//  probar 30 minutos en vez de mirar un numero: la taquipnea progresiva, el
//  volumen que cae, la sudoracion, el tiraje. El motor lo modela con una
//  reserva que se vacia a una velocidad proporcional a cuanto excede la carga
//  a la capacidad. El que esta holgado no la gasta. El que esta al limite la
//  gasta despacio y falla a los 20 minutos, que es cuando falla en la vida
//  real.

import { usePatientStore } from '../store/usePatientStore';
import type { WeaningCriterion, SBTMetrics, SBTMode } from '../store/usePatientStore';
import { usePathologyStore } from '../store/usePathologyStore';
import { usePharmacologyStore } from '../store/usePharmacologyStore';
import { useTimeStore } from '../store/useTimeStore';

const H = 3600;

// ─── Valoracion ──────────────────────────────────────────────────────────────
//
//  Los umbrales son los de la conferencia de consenso sobre destete (Boles
//  ERJ 2007) y los de la guia de liberacion de la ventilacion mecanica (Ouellette
//  CHEST 2017). Donde las fuentes dan un rango se tomo el permisivo, porque un
//  umbral estricto de mas ensena a no probar nunca.
const PF_MIN            = 150;   // PaO2/FiO2
/** Equivalente del anterior cuando no hay gasometria. */
const SF_MIN            = 190;   // SpO2/FiO2
const FIO2_MAX          = 0.50;
const PEEP_MAX          = 8;     // cmH2O
const PH_MIN            = 7.30;
const MAP_MIN           = 65;    // mmHg
const NORAD_MAX         = 0.10;  // mcg/kg/min: dosis baja, no es contraindicacion
const GCS_MIN           = 9;
const SEDATION_MAX      = 0.5;
const NMBA_MAX          = 0.10;
const TEMP_MAX          = 38.5;  // °C
/** Severidad del cuadro respiratorio por encima de la cual la causa no cedio. */
const CAUSE_MAX         = 0.40;

// ─── Capacidad ───────────────────────────────────────────────────────────────
/** Presion inspiratoria maxima de alguien sano, en cmH2O (se guarda positiva). */
const MIP_BASE          = 80;
/** El diafragma se atrofia rapido al principio y despues se estanca: no cae
 *  linealmente hasta cero. Se modela como una caida exponencial desde los 80
 *  hacia una meseta, con constante de tiempo en dias. */
const MIP_PLATEAU       = 35;
const MIP_TAU_DAYS      = 8;
/** Lo que agrega la debilidad adquirida con sepsis. */
const MIP_LOSS_SEPSIS   = 22;
/** Lo que resta la sedacion, que es lo unico reversible en el dia. */
const MIP_LOSS_SEDATION = 18;
const MIP_LOSS_NMBA     = 45;
const MIP_FLOOR         = 12;
/** Fraccion de la presion maxima que se sostiene respiracion tras respiracion.
 *  Nadie ventila al 100% de su fuerza: el umbral de fatiga esta alrededor del
 *  40% del maximo (Roussos J Appl Physiol 1977). */
const SUSTAINABLE_FRACTION = 0.35;

// ─── Carga ───────────────────────────────────────────────────────────────────
/** Ventilacion minuto que necesita un adulto sin carga extra, L/min. */
const VE_BASE_LPM       = 6.0;
/** Lo que sube el consumo por grado de fiebre: 12% por grado sobre 37. */
const VE_PER_DEGREE     = 0.12;
/** Cuanto sube la demanda la acidosis metabolica, por cada 0,01 de pH. */
const VE_PER_PH         = 0.35;

// ─── Prueba ──────────────────────────────────────────────────────────────────
/** Duracion de la prueba. 30 minutos alcanza y no cansa de mas (Esteban AJRCCM
 *  1999: 30 y 120 minutos dan la misma tasa de exito). */
const SBT_DURATION_S    = 30 * 60;
/** Indice de respiracion rapida y superficial que separa (Yang NEJM 1991). */
const RSBI_FAIL         = 105;
/** Presion de oclusion por encima de la cual el esfuerzo es excesivo. */
const P01_FAIL          = 6.0;
const RR_FAIL           = 35;
const SPO2_FAIL         = 88;
const HR_RISE_FAIL      = 0.20;  // 20% sobre la basal
/** Tiempo que tarda en agotarse la reserva de alguien justo en el limite. */
const RESERVE_TAU_S     = 25 * 60;

// ─── Extubacion ──────────────────────────────────────────────────────────────
/** Dias de tubo a partir de los cuales conviene mirar la fuga del balon,
 *  porque el edema de laringe empieza a pesar. */
const CUFF_LEAK_DAYS    = 6;
/** Fuerza de tos por debajo de la cual no limpia secreciones. */
const COUGH_MIN         = 0.35;

export interface WeaningAssessment {
  criteria: WeaningCriterion[];
  allMet: boolean;
}

export class WeaningEngine {
  private static instance: WeaningEngine;
  public static getInstance(): WeaningEngine {
    if (!WeaningEngine.instance) WeaningEngine.instance = new WeaningEngine();
    return WeaningEngine.instance;
  }

  /** Reserva que le queda al paciente para sostener la prueba, 1 a 0. */
  private reserve = 1;
  /** Frecuencia cardiaca al empezar la prueba, para medir cuanto subio. */
  private hrAtStart = 0;

  public reset(): void {
    this.reserve = 1;
    this.hrAtStart = 0;
    usePatientStore.getState().resetWeaning();
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  CAPACIDAD Y CARGA
  // ───────────────────────────────────────────────────────────────────────────

  /** Dias que lleva en el respirador. El tiempo simulado del caso alcanza:
   *  un paciente que entra intubado entro intubado. */
  private ventDays(): number {
    return useTimeStore.getState().simulatedElapsed / (24 * H);
  }

  /** Presion inspiratoria maxima actual, positiva, en cmH2O. */
  public currentMip(): number {
    const path = usePathologyStore.getState();
    const pharm = usePharmacologyStore.getState().systemicEffects;
    let mip = MIP_PLATEAU + (MIP_BASE - MIP_PLATEAU) * Math.exp(-this.ventDays() / MIP_TAU_DAYS);
    if (path.sepsis.isActive) mip -= MIP_LOSS_SEPSIS * path.sepsis.severity;
    mip -= MIP_LOSS_SEDATION * Math.min(1.5, pharm.sedation);
    mip -= MIP_LOSS_NMBA * Math.min(1, pharm.nmba);
    return Math.max(MIP_FLOOR, mip);
  }

  /** Ventilacion minuto que el paciente necesita ahora, L/min. */
  public ventilatoryDemand(): number {
    const { vitals } = usePatientStore.getState();
    let ve = VE_BASE_LPM;
    // Fiebre: cada grado sube el consumo y con el la produccion de CO2.
    const feverC = Math.max(0, vitals.temperature - 37);
    ve *= 1 + VE_PER_DEGREE * feverC;
    // Acidosis metabolica: hay que lavar mas CO2 para sostener el pH.
    const acidosis = Math.max(0, 7.40 - vitals.pH);
    ve *= 1 + VE_PER_PH * (acidosis * 100) / 10;
    // Espacio muerto del cuadro de base.
    const path = usePathologyStore.getState();
    if (path.ards.isActive) ve *= 1 + 0.35 * path.ards.severity;
    if (path.pneumonia.isActive) ve *= 1 + 0.20 * path.pneumonia.severity;
    return ve;
  }

  /** Cuanto excede la carga a lo que el paciente puede sostener.
   *  Menor que 1 es holgado, mayor que 1 es insostenible. */
  public loadCapacityRatio(): number {
    const sustainable = this.currentMip() * SUSTAINABLE_FRACTION;
    // Presion que cuesta cada respiracion con la mecanica de ahora.
    const { vitals, ventilator } = usePatientStore.getState();
    const crs = Math.max(10, ventilator.measuredCstat || 50);
    const vtTarget = (this.ventilatoryDemand() * 1000) / Math.max(10, vitals.respiratoryRate || 20);
    const elastic = vtTarget / crs;
    const resistive = ventilator.peep > 0 ? 2 : 1.5;
    return (elastic + resistive) / Math.max(1, sustainable);
  }

  /** Fuerza de la tos, 0 a 1. Sin tos no se limpia, y sin limpiar se reintuba. */
  public coughStrength(): number {
    const { vitals } = usePatientStore.getState();
    const pharm = usePharmacologyStore.getState().systemicEffects;
    const byMip = Math.min(1, this.currentMip() / 50);
    const byConsciousness = Math.min(1, Math.max(0, (vitals.gcs - 6) / 6));
    const bySedation = Math.max(0, 1 - pharm.sedation);
    return byMip * byConsciousness * bySedation;
  }

  /** Carga de secreciones, 0 a 1. */
  public secretionBurden(): number {
    const path = usePathologyStore.getState();
    let b = 0.1 + 0.03 * this.ventDays();
    if (path.pneumonia.isActive) b += 0.5 * path.pneumonia.severity;
    if (path.copd.isActive) b += 0.3 * path.copd.severity;
    return Math.min(1, b);
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  PASO 1: VALORAR
  // ───────────────────────────────────────────────────────────────────────────

  public assess(): WeaningAssessment {
    const { vitals, ventilator } = usePatientStore.getState();
    const path = usePathologyStore.getState();
    const pharm = usePharmacologyStore.getState();
    const norad = pharm.infusionRates['noradrenaline'] ?? 0;
    const eff = pharm.systemicEffects;

    const ox = this.oxygenation();
    const causeSeverity = Math.max(
      path.ards.isActive ? path.ards.severity : 0,
      path.pneumonia.isActive ? path.pneumonia.severity : 0,
    );

    const c: WeaningCriterion[] = [
      { id: 'oxigenacion', label: 'Oxigenación',
        value: ox.label, met: ox.met },
      { id: 'soporte', label: 'FiO₂ y PEEP',
        value: `FiO₂ ${(ventilator.fio2 * 100).toFixed(0)}% · PEEP ${ventilator.peep}`,
        met: ventilator.fio2 <= FIO2_MAX + 1e-6 && ventilator.peep <= PEEP_MAX },
      { id: 'hemodinamia', label: 'Hemodinamia',
        value: norad > 0
          ? `PAM ${vitals.meanArterialPressure.toFixed(0)} con noradrenalina ${norad.toFixed(2)}`
          : `PAM ${vitals.meanArterialPressure.toFixed(0)} sin vasopresores`,
        met: vitals.meanArterialPressure >= MAP_MIN && norad <= NORAD_MAX },
      { id: 'consciencia', label: 'Despierto y colaborador',
        value: `Glasgow ${vitals.gcs}`,
        met: vitals.gcs >= GCS_MIN && eff.sedation <= SEDATION_MAX },
      { id: 'relajante', label: 'Sin relajante residual',
        value: eff.nmba > NMBA_MAX ? 'Bloqueo neuromuscular presente' : 'Sin bloqueo',
        met: eff.nmba <= NMBA_MAX },
      { id: 'acidobase', label: 'Ácido-base',
        value: `pH ${vitals.pH.toFixed(2)}`, met: vitals.pH >= PH_MIN },
      { id: 'temperatura', label: 'Temperatura',
        value: `${vitals.temperature.toFixed(1)} °C`, met: vitals.temperature < TEMP_MAX },
      { id: 'tos', label: 'Tos y secreciones',
        value: this.coughStrength() < COUGH_MIN
          ? 'Tos débil'
          : this.secretionBurden() > 0.6 ? 'Tos útil, secreciones abundantes' : 'Tos útil',
        met: this.coughStrength() >= COUGH_MIN },
      { id: 'causa', label: 'Causa en resolución',
        value: causeSeverity > CAUSE_MAX
          ? `Cuadro pulmonar activo (${(causeSeverity * 100).toFixed(0)}%)`
          : 'Cediendo',
        met: causeSeverity <= CAUSE_MAX },
    ];

    return { criteria: c, allMet: c.every(x => x.met) };
  }

  /** Como esta oxigenando, para la valoracion.
   *
   *  No se usa `vitals.pfRatio` porque ese campo pertenece al diagnostico de
   *  SDRA y vale 0 en todo paciente sin lesion pulmonar: un Guillain-Barre
   *  intubado y oxigenando bien daba "0 mmHg" y no dejaba probar. Aca se
   *  calcula con la FiO2 que el paciente esta recibiendo de verdad.
   *
   *  Cuando no hay gasometria util se cae al cociente de saturacion sobre
   *  FiO2, que es lo que se hace al lado de la cama y lo que admite la
   *  definicion global de SDRA (Matthay AJRCCM 2024). La equivalencia que se
   *  usa es la habitual: una saturacion sobre FiO2 de 190 anda por un
   *  PaO2/FiO2 de 150. */
  public oxygenation(): { met: boolean; label: string } {
    const { vitals, ventilator } = usePatientStore.getState();
    const fio2 = Math.max(0.21, ventilator.fio2Effective || ventilator.fio2 || 0.21);
    if (vitals.paO2 > 20) {
      const pf = vitals.paO2 / fio2;
      return { met: pf >= PF_MIN, label: `PaO₂/FiO₂ ${pf.toFixed(0)}` };
    }
    const sf = vitals.spo2 / fio2;
    return { met: sf >= SF_MIN, label: `SpO₂/FiO₂ ${sf.toFixed(0)}` };
  }

  /** Lo que el alumno aprieta: valora y deja el resultado en pantalla. */
  public progressWeaning(): WeaningAssessment {
    const pat = usePatientStore.getState();
    const a = this.assess();
    pat.patchWeaning({
      criteria: a.criteria,
      phase: a.allMet ? 'sin_iniciar' : 'no_apto',
      failureReason: null,
    });
    return a;
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  PASO 2: PROBAR
  // ───────────────────────────────────────────────────────────────────────────

  public startSBT(mode: SBTMode): boolean {
    const pat = usePatientStore.getState();
    if (!pat.isVentilatorConnected) return false;
    const a = this.assess();
    if (!a.allMet) {
      pat.patchWeaning({ criteria: a.criteria, phase: 'no_apto' });
      return false;
    }
    this.reserve = 1;
    this.hrAtStart = pat.vitals.heartRate;
    pat.patchWeaning({
      phase: 'prueba_en_curso',
      criteria: a.criteria,
      sbtMode: mode,
      sbtStartedAtS: useTimeStore.getState().simulatedElapsed,
      sbtElapsedS: 0,
      metrics: this.computeMetrics(),
      failureReason: null,
      ventDaysAtStart: this.ventDays(),
    });
    return true;
  }

  /** Los numeros que el alumno lee. Salen del cociente carga/capacidad y de la
   *  reserva que va quedando, no de una tabla. */
  private computeMetrics(): SBTMetrics {
    const { vitals, ventilator } = usePatientStore.getState();
    const ratio = this.loadCapacityRatio();
    const mip = this.currentMip();
    const crs = Math.max(10, ventilator.measuredCstat || 50);

    // Cuanto volumen puede mover el paciente respiracion tras respiracion: la
    // presion que sostiene por la distensibilidad que tiene. La reserva ya
    // gastada se descuenta de la presion, que es lo que se cansa.
    const pmus = mip * SUSTAINABLE_FRACTION * (0.5 + 0.5 * this.reserve);
    const capacityMl = pmus * crs;
    // Nadie respira tranquilo a volumen maximo: 8 mL/kg es el techo comodo.
    const comfortableMl = 8 * Math.max(40, vitals.weight || 70);
    const needLpm = this.ventilatoryDemand();
    // Con lo que puede mover, a frecuencia comoda, ¿le alcanza?
    const wantedMl = (needLpm * 1000) / 16;
    const vtMl = Math.max(100, Math.min(capacityMl, comfortableMl, Math.max(wantedMl, 150)));
    // La frecuencia es la que hace falta para ventilar lo que necesita con el
    // volumen que logra: el que mueve poco respira rapido, que es justamente
    // lo que mide el indice.
    const rr = Math.max(10, Math.min(60, (needLpm * 1000) / vtMl));

    const rsbi = rr / (vtMl / 1000);
    const p01 = Math.min(15, 1.2 + 4.5 * Math.max(0, ratio - 0.5));
    const hrRise = 1 + 0.25 * Math.max(0, ratio - 0.8) + 0.15 * (1 - this.reserve);

    return {
      rsbi,
      spontaneousRR: rr,
      vtMl,
      p01,
      mip: -mip,
      spo2: Math.max(70, vitals.spo2 - 4 * Math.max(0, ratio - 1) - 3 * (1 - this.reserve)),
      heartRate: Math.min(180, (this.hrAtStart || vitals.heartRate) * hrRise),
      diaphoresis: this.reserve < 0.6 && ratio > 0.9,
      accessoryMuscles: p01 > 4.5 || rsbi > 80,
    };
  }

  /** Llamado por CronosEngine en cada tick. Solo hace algo durante la prueba. */
  public update(dt: number): void {
    const pat = usePatientStore.getState();
    const w = pat.weaning;
    if (w.phase !== 'prueba_en_curso') return;

    // El paciente al limite se cansa; el holgado no gasta reserva.
    const ratio = this.loadCapacityRatio();
    const drain = Math.max(0, ratio - 0.75) / RESERVE_TAU_S;
    this.reserve = Math.max(0, this.reserve - drain * dt);

    const elapsed = w.sbtElapsedS + dt;
    const m = this.computeMetrics();

    const reason = this.failureReason(m);
    if (reason) {
      pat.patchWeaning({
        phase: 'prueba_fallida', sbtElapsedS: elapsed, metrics: m, failureReason: reason,
      });
      return;
    }
    if (elapsed >= SBT_DURATION_S) {
      pat.patchWeaning({ phase: 'prueba_superada', sbtElapsedS: elapsed, metrics: m });
      return;
    }
    pat.patchWeaning({ sbtElapsedS: elapsed, metrics: m });
  }

  /** Por que se corta la prueba, en las palabras en que se dice al lado de la
   *  cama. Null mientras la tolera. */
  private failureReason(m: SBTMetrics): string | null {
    if (m.rsbi > RSBI_FAIL)
      return `Respiración rápida y superficial (índice ${m.rsbi.toFixed(0)})`;
    if (m.spontaneousRR > RR_FAIL)
      return `Taquipnea sostenida (${m.spontaneousRR.toFixed(0)} por minuto)`;
    if (m.spo2 < SPO2_FAIL)
      return `Desaturación (${m.spo2.toFixed(0)}%)`;
    if (m.p01 > P01_FAIL)
      return `Esfuerzo inspiratorio excesivo (P0.1 de ${m.p01.toFixed(1)})`;
    if (this.hrAtStart > 0 && m.heartRate > this.hrAtStart * (1 + HR_RISE_FAIL))
      return `La frecuencia cardíaca subió de ${this.hrAtStart.toFixed(0)} a ${m.heartRate.toFixed(0)}`;
    return null;
  }

  /** El alumno corta la prueba y vuelve al respirador. */
  public stopSBT(): void {
    const pat = usePatientStore.getState();
    if (pat.weaning.phase !== 'prueba_en_curso') return;
    pat.patchWeaning({
      phase: 'prueba_fallida',
      failureReason: 'Prueba suspendida por indicación médica',
    });
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  PASO 3: DECIDIR
  // ───────────────────────────────────────────────────────────────────────────

  /** Extuba. Devuelve si el paciente se sostuvo. Se puede extubar sin haber
   *  pasado la prueba, porque se puede en la vida real: lo que no se puede es
   *  que salga bien. */
  public extubate(): { ok: boolean; reason: string | null } {
    const pat = usePatientStore.getState();
    const w = pat.weaning;

    const cough = this.coughStrength();
    const secretions = this.secretionBurden();
    const ratio = this.loadCapacityRatio();

    let reason: string | null = null;
    if (w.phase === 'prueba_fallida' || w.phase === 'no_apto') {
      reason = 'Extubado sin haber tolerado la prueba';
    } else if (cough < COUGH_MIN) {
      reason = 'Tos insuficiente para manejar secreciones';
    } else if (cough < 0.5 && secretions > 0.6) {
      reason = 'Secreciones abundantes con tos débil';
    } else if (this.ventDays() >= CUFF_LEAK_DAYS && Math.random() < 0.20) {
      reason = 'Estridor por edema laríngeo';
    } else if (ratio > 1.0) {
      reason = 'La carga respiratoria superó lo que el paciente podía sostener';
    }

    pat.setVentilatorConnected(false);
    if (reason) {
      pat.patchWeaning({ phase: 'reintubado', failureReason: reason });
      // Vuelve al respirador: lo que se practica despues es buscar por que.
      pat.setVentilatorConnected(true);
      return { ok: false, reason };
    }
    pat.patchWeaning({ phase: 'extubado', failureReason: null });
    return { ok: true, reason: null };
  }

  /** El alumno vuelve a empezar: otra valoracion, otra prueba. */
  public restart(): void {
    this.reserve = 1;
    this.hrAtStart = 0;
    usePatientStore.getState().patchWeaning({
      phase: 'sin_iniciar', sbtStartedAtS: null, sbtElapsedS: 0,
      sbtMode: null, metrics: null, failureReason: null,
    });
  }
}
