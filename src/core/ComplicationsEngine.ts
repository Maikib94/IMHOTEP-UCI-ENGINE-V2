// src/core/ComplicationsEngine.ts
//
// Sortea y lleva adelante las complicaciones de la estadia en UCI.
//
// Cada complicacion corre un riesgo por dia de dispositivo. El riesgo se
// multiplica por lo que hace el alumno: la sedacion profunda, el sitio femoral,
// los dias de sonda, la falta de proteccion gastrica. Retirar el dispositivo lo
// lleva a cero. La mayoria de los casos no se complica: con las tasas de la
// literatura, una estadia de veinte dias bien llevada termina sin complicacion
// cerca del 80% de las veces.
//
// Secuencia de una complicacion:
//   1. Se sortea     — ocurre, el alumno todavia no lo sabe.
//   2. Incuba        — 4 a 18 h segun cual sea.
//   3. Da la cara    — fiebre, leucocitosis, deterioro o sangrado + aviso.
//   4. Progresa      — sin tratamiento adecuado la severidad sube.
//   5. Cede          — con tratamiento adecuado baja, y se resuelve.
//
// Lo que ve el alumno sale de los motores que ya existen: la fiebre de
// ThermoEngine, la leucocitosis de HematologyEngine (sube con la severidad de
// la sepsis), la hemodinamia de PathologyEngine, las secreciones de
// WeaningEngine y los cultivos de MicrobiologyEngine.
//
// Bibliografia de las tasas: ver useComplicationsStore.

import {
  useComplicationsStore,
  COMPLICATION_CATALOG,
  COMPLICATION_IDS,
  type ComplicationId,
  type ComplicationDevice,
  type ActiveComplication,
} from '../store/useComplicationsStore';
import { usePatientStore } from '../store/usePatientStore';
import { usePathologyStore } from '../store/usePathologyStore';
import { usePharmacologyStore } from '../store/usePharmacologyStore';
import { useMicrobiologyStore, PATHOGEN_CATALOG, ANTIBIOTIC_CATALOG } from '../store/useMicrobiologyStore';
import { useTimeStore } from '../store/useTimeStore';
import { ThermoEngine } from './ThermoEngine';
import { rand } from './rng';

const H = 3600;
const DAY = 24 * H;

// ─── Velocidad de la enfermedad ──────────────────────────────────────────────
/** Severidad que gana por dia sin tratamiento adecuado. */
const GROW_PER_DAY = 0.18;
/** Severidad que pierde por dia con tratamiento adecuado. */
const HEAL_PER_DAY = 0.30;
/** El control del foco (sacar el cateter, sacar la sonda) acelera la mejoria. */
const SOURCE_CONTROL_BOOST = 1.6;
/** Severidad con la que da la cara. */
const MANIFEST_SEVERITY_MIN = 0.22;
const MANIFEST_SEVERITY_SPAN = 0.16;
/** Por debajo de esto, se resolvio. */
const RESOLVED_SEVERITY = 0.03;

// ─── Lo que aporta cada complicacion a la fisiologia ─────────────────────────
/** Shunt extra de la consolidacion de una NAV, a severidad 1. */
const NAV_SHUNT_MAX = 0.22;
/** Severidad de sepsis que sostiene una infeccion nosocomial, a severidad 1. */
const SEPSIS_FLOOR_MAX = 0.55;
/** Sangrado en mL/min: una hemorragia digestiva que nadie trata. */
const BLEED_BASE_ML_MIN = 4;
const BLEED_SPAN_ML_MIN = 16;

// ─── Umbrales de los factores de riesgo ──────────────────────────────────────
const DEEP_SEDATION = 0.6;
const NMBA_PRESENT = 0.1;
const HYPERGLYCEMIA_MGDL = 180;
const NORAD_SHOCK = 0.1;
const LOW_PLATELETS_K = 50;
const HIGH_INR = 1.5;

/** Los antibioticos que mas disparan la colitis por C. difficile: cefalosporinas
 *  de tercera y cuarta, fluoroquinolonas y carbapenems.
 *  Ref: Brown KA, Antimicrob Agents Chemother 2013 (metaanalisis de riesgo por clase). */
const CDIFF_HIGH_RISK_ATB = new Set([
  'ceftriaxone', 'cefotaxime', 'cefepime', 'ceftazidime',
  'levofloxacin', 'ciprofloxacin',
  'meropenem', 'imipenem', 'ertapenem', 'meropenem_vaborbactam', 'imipenem_relebactam',
]);
/** Edad desde la que el riesgo de colitis se multiplica. */
const CDIFF_OLD_AGE = 65;

export class ComplicationsEngine {
  private static instance: ComplicationsEngine | null = null;

  /** Segundos acumulados con cada dispositivo puesto. El riesgo corre por dia
   *  de dispositivo, no por dia de internacion: sacar la sonda el dia 3 se
   *  nota. */
  private deviceSeconds: Record<ComplicationDevice, number> = {
    ventilador: 0, cvc: 0, sonda_vesical: 0, antibioticos: 0,
  };

  /** Complicaciones que encendieron la sepsis ellas mismas: al resolverse la
   *  apagan, porque el paciente no venia septico. */
  private ownedSepsis = new Set<ComplicationId>();

  private constructor() {}

  public static getInstance(): ComplicationsEngine {
    if (!ComplicationsEngine.instance) ComplicationsEngine.instance = new ComplicationsEngine();
    return ComplicationsEngine.instance;
  }

  public reset(): void {
    this.deviceSeconds = { ventilador: 0, cvc: 0, sonda_vesical: 0, antibioticos: 0 };
    this.ownedSepsis.clear();
    usePathologyStore.getState().setExtraShuntFraction(0);
    useComplicationsStore.getState().resetComplications();
  }

  public update(dt: number): void {
    if (dt <= 0 || !isFinite(dt)) return;

    const store = useComplicationsStore.getState();
    const now = useTimeStore.getState().simulatedElapsed;

    this._accumulateDeviceTime(dt);

    const hazards = this._hazards();
    store.setHazards(hazards);

    if (store.enabled) this._roll(hazards, dt, now);

    this._progress(dt, now);
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  DISPOSITIVOS
  // ───────────────────────────────────────────────────────────────────────────

  private _deviceActive(device: ComplicationDevice): boolean {
    const pat = usePatientStore.getState();
    switch (device) {
      case 'ventilador':    return pat.isVentilatorConnected;
      case 'cvc':           return pat.procedures.centralLine || pat.procedures.piccCatheter;
      case 'sonda_vesical': return pat.procedures.urinaryCatheter;
      // La colitis no la causa un dispositivo sino la exposicion: lo que corre
      // mientras haya un antibiotico de amplio espectro andando.
      case 'antibioticos':  return this._broadSpectrumCount() > 0;
    }
  }

  private _accumulateDeviceTime(dt: number): void {
    for (const d of ['ventilador', 'cvc', 'sonda_vesical', 'antibioticos'] as ComplicationDevice[]) {
      if (this._deviceActive(d)) this.deviceSeconds[d] += dt;
    }
  }

  /** Dias acumulados con ese dispositivo. Expuesto para el panel docente. */
  public deviceDays(device: ComplicationDevice): number {
    return this.deviceSeconds[device] / DAY;
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  RIESGO
  // ───────────────────────────────────────────────────────────────────────────

  /** Riesgo diario vigente de cada complicacion, ya multiplicado por los
   *  factores del paciente y por el multiplicador del docente. 0 si el
   *  dispositivo no esta puesto, si todavia no cumplio las horas minimas o si
   *  la complicacion ya ocurrio. */
  private _hazards(): Record<ComplicationId, number> {
    const store = useComplicationsStore.getState();
    const out = {} as Record<ComplicationId, number>;

    for (const id of COMPLICATION_IDS) {
      const spec = COMPLICATION_CATALOG[id];
      const yaOcurrio = store.active.some(a => a.id === id);
      const horas = this.deviceSeconds[spec.device] / H;

      if (yaOcurrio || !this._deviceActive(spec.device) || horas < spec.minDeviceHours) {
        out[id] = 0;
        continue;
      }
      out[id] = spec.hazardPerDay * this._riskMultiplier(id) * store.rateMultiplier;
    }
    return out;
  }

  /** Lo que multiplica el riesgo de base. Todo lo que hay aca lo decide el
   *  alumno: por eso es la parte didactica del modelo. */
  private _riskMultiplier(id: ComplicationId): number {
    const pat = usePatientStore.getState();
    const path = usePathologyStore.getState();
    const pharm = usePharmacologyStore.getState();
    const efectos = pharm.systemicEffects;
    const v = pat.vitals;
    let m = 1;

    switch (id) {
      case 'nav': {
        // Dias de ARM: el riesgo diario es mayor en la primera semana larga.
        if (this.deviceDays('ventilador') > 5) m *= 1.4;
        // Sedacion profunda: menos tos, mas aspiracion (Shehabi AJRCCM 2012).
        if (efectos.sedation > DEEP_SEDATION) m *= 1.6;
        // Bloqueo neuromuscular: abole la tos por completo (Papazian 2010).
        if (efectos.nmba > NMBA_PRESENT) m *= 1.5;
        if (path.ards.hasLungInjury) m *= 1.3;
        break;
      }
      case 'bacteriemia_cvc': {
        // Femoral: mas colonizacion que yugular o subclavia (Parienti NEJM 2015).
        if (pat.procedures.centralLine && pat.procedures.centralSite === 'femoral') m *= 2.0;
        if (this.deviceDays('cvc') > 7) m *= 1.5;
        if (pat.procedures.crrt) m *= 1.5;
        if (v.glucoseMgdL > HYPERGLYCEMIA_MGDL) m *= 1.3;
        break;
      }
      case 'itu_sonda': {
        if (this.deviceDays('sonda_vesical') > 7) m *= 1.6;
        if (v.glucoseMgdL > HYPERGLYCEMIA_MGDL) m *= 1.3;
        break;
      }
      case 'colitis_cdiff': {
        // Las clases de mayor riesgo pesan mas que el numero de dias.
        const activos = useMicrobiologyStore.getState().activeAntibiotics;
        if (activos.some(a => CDIFF_HIGH_RISK_ATB.has(a.antibioticId))) m *= 1.6;
        // Dos o mas de amplio espectro a la vez barren mas microbiota.
        if (this._broadSpectrumCount() >= 2) m *= 1.3;
        // El inhibidor de bomba sube el riesgo, al reves que en la hemorragia:
        // menos acido gastrico, mas esporas que llegan vivas al colon.
        if (this._gastricProtection()) m *= 1.4;
        if ((pat.profile?.age ?? 0) >= CDIFF_OLD_AGE) m *= 1.5;
        break;
      }
      case 'hemorragia_digestiva': {
        // Proteccion gastrica: la profilaxis baja el riesgo a la cuarta parte
        // (Krag NEJM 2018, SUP-ICU).
        if (this._gastricProtection()) m *= 0.25;
        // Coagulopatia: factor independiente (Cook NEJM 1994).
        if (v.plateletsK < LOW_PLATELETS_K || v.inr > HIGH_INR) m *= 2.5;
        if ((pharm.infusionRates['noradrenaline'] ?? 0) > NORAD_SHOCK) m *= 1.5;
        break;
      }
    }
    return m;
  }

  /** Cuantos antibioticos de amplio espectro hay andando ahora mismo. */
  private _broadSpectrumCount(): number {
    const activos = useMicrobiologyStore.getState().activeAntibiotics;
    return activos.filter(a => ANTIBIOTIC_CATALOG[a.antibioticId]?.spectrum === 'broad').length;
  }

  /** Hay proteccion gastrica en curso: una dosis de pantoprazol en las ultimas
   *  24 h o una infusion andando. Se mira la dosis y no la concentracion
   *  plasmatica porque el inhibidor de bomba bloquea la bomba y el efecto dura
   *  mucho mas que el farmaco en sangre (t 1/2 90 min, efecto 24 h). */
  private _gastricProtection(): boolean {
    const pharm = usePharmacologyStore.getState();
    if ((pharm.infusionRates['pantoprazole'] ?? 0) > 0) return true;
    const ahora = useTimeStore.getState().simulatedElapsed;
    return pharm.bolusHistory.some(
      b => b.drug === 'pantoprazole' && ahora - b.atSimS <= DAY);
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  SORTEO
  // ───────────────────────────────────────────────────────────────────────────

  private _roll(hazards: Record<ComplicationId, number>, dt: number, now: number): void {
    const store = useComplicationsStore.getState();

    for (const id of COMPLICATION_IDS) {
      const hazard = hazards[id];
      if (hazard <= 0) continue;

      const p = hazard * (dt / DAY);
      if (rand('complications') >= p) continue;

      const spec = COMPLICATION_CATALOG[id];
      const [hMin, hMax] = spec.incubationHours;
      const incubacion = (hMin + rand('complications') * (hMax - hMin)) * H;
      const germen = spec.pathogens.length > 0
        ? spec.pathogens[Math.floor(rand('complications') * spec.pathogens.length)]
        : null;

      const nueva: ActiveComplication = {
        id,
        startedAtS: now,
        manifestAtS: now + incubacion,
        phase: 'incubando',
        severity: 0,
        pathogenId: germen,
        pathogenVisible: false,
        treatedAtS: null,
        acknowledged: false,
      };
      store.addComplication(nueva);
      store.logEvent(id, now, 'Se instala, todavía sin expresión clínica');
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  CURSO
  // ───────────────────────────────────────────────────────────────────────────

  private _progress(dt: number, now: number): void {
    const store = useComplicationsStore.getState();
    if (store.active.length === 0) {
      usePathologyStore.getState().setExtraShuntFraction(0);
      return;
    }

    let shuntTotal = 0;

    for (const c of store.active) {
      if (c.phase === 'resuelta') continue;

      if (c.phase === 'incubando') {
        if (now < c.manifestAtS) continue;
        this._manifest(c, now);
        continue;
      }

      const tratada = this._isTreated(c);
      const control = this._sourceControlled(c);
      const ritmo = tratada
        ? -HEAL_PER_DAY * (control ? SOURCE_CONTROL_BOOST : 1)
        : GROW_PER_DAY;
      const sev = Math.max(0, Math.min(1, c.severity + ritmo * (dt / DAY)));

      if (tratada && c.treatedAtS === null) {
        store.patchComplication(c.id, { treatedAtS: now, phase: 'tratada' });
        store.logEvent(c.id, now, 'El tratamiento ya es adecuado y empieza a ceder');
      } else if (!tratada && c.phase === 'tratada') {
        store.patchComplication(c.id, { phase: 'manifiesta', treatedAtS: null });
        store.logEvent(c.id, now, 'Se quedó sin tratamiento adecuado y vuelve a avanzar');
      }

      if (sev <= RESOLVED_SEVERITY) {
        store.patchComplication(c.id, { severity: 0, phase: 'resuelta' });
        store.logEvent(c.id, now, 'Resuelta');
        this._releaseSepsis(c.id);
        if (c.id === 'hemorragia_digestiva') usePatientStore.getState().stopBleeding();
        if (store.alert?.id === c.id) store.clearAlert();
        continue;
      }

      store.patchComplication(c.id, { severity: sev });
      shuntTotal += this._applyEffects(c.id, sev);
    }

    usePathologyStore.getState().setExtraShuntFraction(shuntTotal);
  }

  private _manifest(c: ActiveComplication, now: number): void {
    const store = useComplicationsStore.getState();
    const spec = COMPLICATION_CATALOG[c.id];
    const sev = MANIFEST_SEVERITY_MIN + rand('complications') * MANIFEST_SEVERITY_SPAN;

    let visible = false;

    if (spec.infecciosa) {
      const micro = useMicrobiologyStore.getState();
      // El slot de germen es uno solo. Si esta libre, el germen de la
      // complicacion es el que van a mostrar los cultivos; si ya habia uno del
      // ingreso, la complicacion es una sobreinfeccion y los cultivos siguen
      // mostrando aquel.
      if (spec.occupiesCultureSlot && !micro.hiddenPathogenId && c.pathogenId) {
        micro.assignPathogen(c.pathogenId);
        visible = true;
      }

      const path = usePathologyStore.getState();
      if (!path.sepsis.isActive) {
        path.activateSepsis(0.12);
        this.ownedSepsis.add(c.id);
      }
      if (c.id === 'nav' && !path.pneumonia.isActive) {
        path.activatePathology('pneumonia', 'bacteriana', sev);
      }
      ThermoEngine.getInstance().onNewInfection(sev * spec.feverFactor);
    }

    if (c.id === 'hemorragia_digestiva') {
      usePatientStore.getState().startBleeding(BLEED_BASE_ML_MIN + BLEED_SPAN_ML_MIN * sev);
    }

    store.patchComplication(c.id, { phase: 'manifiesta', severity: sev, pathogenVisible: visible });
    store.raiseAlert(c.id, now);
    store.logEvent(c.id, now, 'Da la cara');
  }

  /** Lo que la complicacion le hace al paciente mientras dura. Devuelve el
   *  shunt que aporta, para que el llamador lo sume. */
  private _applyEffects(id: ComplicationId, sev: number): number {
    const spec = COMPLICATION_CATALOG[id];
    const path = usePathologyStore.getState();

    if (spec.infecciosa) {
      // La sepsis no baja de lo que sostiene la infeccion. PathologyEngine la
      // sigue moviendo con su propia progresion; esto es un piso, no un valor.
      const piso = SEPSIS_FLOOR_MAX * sev;
      if (path.sepsis.isActive && path.sepsis.severity < piso) {
        path.setSepsisSeverity(piso);
      }
      ThermoEngine.getInstance().setNosocomialSeverity(sev * spec.feverFactor);
    }

    if (id === 'nav') {
      if (path.pneumonia.isActive) {
        path.activatePathology('pneumonia', 'bacteriana', Math.max(path.pneumonia.severity, sev));
      }
      return NAV_SHUNT_MAX * sev;
    }

    if (id === 'hemorragia_digestiva') {
      const pat = usePatientStore.getState();
      const objetivo = BLEED_BASE_ML_MIN + BLEED_SPAN_ML_MIN * sev;
      if (Math.abs(pat.hemorrhageRate - objetivo) > 0.5) pat.startBleeding(objetivo);
    }

    return 0;
  }

  /** Si la complicacion ya no es la que enciende la sepsis, la apaga. */
  private _releaseSepsis(id: ComplicationId): void {
    if (!this.ownedSepsis.has(id)) return;
    this.ownedSepsis.delete(id);
    const otras = useComplicationsStore.getState().active
      .some(a => a.id !== id && a.phase !== 'resuelta' && COMPLICATION_CATALOG[a.id].infecciosa);
    if (!otras) {
      usePathologyStore.getState().deactivateSepsis();
      ThermoEngine.getInstance().setNosocomialSeverity(0);
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  //  TRATAMIENTO
  // ───────────────────────────────────────────────────────────────────────────

  /** Hay tratamiento adecuado para esta complicacion. */
  private _isTreated(c: ActiveComplication): boolean {
    if (c.id === 'hemorragia_digestiva') return this._gastricProtection();
    return this._coveredByAntibiotic(c.pathogenId);
  }

  /** Alguno de los antibioticos en curso es sensible para ese germen. */
  private _coveredByAntibiotic(pathogenId: string | null): boolean {
    if (!pathogenId) return false;
    const germen = PATHOGEN_CATALOG[pathogenId];
    if (!germen) return false;
    const activos = useMicrobiologyStore.getState().activeAntibiotics;
    return activos.some(a => germen.sensitivities[a.antibioticId]?.sensitivity === 'S');
  }

  /** Se controlo el foco: se retiro el dispositivo que la causo. */
  private _sourceControlled(c: ActiveComplication): boolean {
    const spec = COMPLICATION_CATALOG[c.id];
    if (spec.device === 'ventilador') return false; // el tubo no se saca por esto
    // Sacar el cateter o la sonda es control del foco. En la colitis, lo
    // equivalente es suspender el antibiotico que la desencadeno.
    return !this._deviceActive(spec.device);
  }
}
