// ThermoEngine.ts
//
// Dueño de la temperatura que aporta la enfermedad: la fiebre y la hipotermia.
//
// ─── POR QUE EXISTE ──────────────────────────────────────────────────────────
//
// Hasta ahora la temperatura que declaraba un escenario era una condicion
// inicial y nada mas. La escriben en absoluto, cada tick, CardiovascularEngine
// (objetivo 37 C, constante de 5 min) y EndocrineEngine (objetivo 36,8 + el de
// la crisis, constante de 3 min, y corre despues, asi que gana). Nada mas la
// sostenia. Medido: la meningitis entra a 40,1 C y a los veinte minutos
// simulados esta en 37,0 con la meningitis y la sepsis intactas. De los 121
// escenarios, 40 declaran fiebre y 6 hipotermia; todas se perdian salvo las
// endocrinas, incluida la hipotermia terapeutica del post-paro.
//
// Sin fiebre sostenida no hay picos febriles, y sin picos no hay nada de que
// avisar, nada sobre lo que decidir y nada que un antipiretico pueda bajar.
//
// ─── COMO FUNCIONA ───────────────────────────────────────────────────────────
//
// Este motor NO escribe la temperatura: publica su aporte en tempOffsets y lo
// suma CardiovascularEngine, que es el dueño de la variable. Escribirla desde
// aca seria repetir el error que dejo a la eclampsia convulsionando con
// Glasgow 15, cuando ObstetricEngine escribia un valor que NeuroEngine pisaba
// en el mismo tick.
//
// Tres decisiones de diseño, cada una con su motivo:
//
//   1. Se ancla en lo que declara el escenario. El aporte arranca en
//      (temperatura declarada − 37) y de ahi evoluciona segun la etiologia.
//      Asi un infarto con sepsis declarado a 36,8 C no se vuelve febril porque
//      el modelo calcule que deberia serlo: hay seis casos con sepsis o
//      neumonia declarados afebriles, y el autor del escenario sabe por que.
//
//   2. La etiologia la decide la patologia, no el dominio infeccioso. Una
//      fiebre central de un TCE no cede con antibiotico y apenas responde al
//      paracetamol; una tormenta tiroidea cede con su tratamiento; un
//      politrauma hace febricula las primeras 48 h y se le pasa sola. Esa
//      diferencia es la que el alumno tiene que aprender a leer.
//
//   3. La hipotermia usa el mismo canal con signo negativo. No es un extra:
//      sin esto el post-paro en hipotermia terapeutica se calienta solo a 37 en
//      veinte minutos, y la muerte encefalica, que es poiquiloterma por
//      definicion, tambien.
//
// Lo que la temperatura mueve rio abajo, y que ahora empieza a responder:
// APACHE II (+1 desde 38,5 C, +3 desde 39, +4 desde 41, y simetrico en frio),
// el VCO2 de RespiratoryEngine (+30 % por grado, o sea mas EtCO2 y mas demanda
// ventilatoria), el calculo de PIC de NeuroEngine y los avisos de los paneles.

import { usePatientStore }      from '../store/usePatientStore';
import { usePathologyStore }    from '../store/usePathologyStore';
import { useTimeStore }         from '../store/useTimeStore';
import { InfectoEngine }        from './InfectoEngine';
import { usePharmacologyStore } from '../store/usePharmacologyStore';
import { rand }                 from './rng';

const H = 3600;

/** De donde sale la temperatura de este paciente. */
export type FeverEtiology =
  | 'infecciosa'       // sepsis, neumonia, neutropenia febril
  | 'central'          // TCE, HSA, ictus, status: termostato hipotalamico
  | 'hipermetabolica'  // tormenta tiroidea, gran quemado
  | 'inflamatoria'     // politrauma, postoperatorio: SIRS sin infeccion
  | 'hipotermia'       // mixedema, post-paro, muerte encefalica, trauma frio
  | 'ninguna';

export interface ThermoState {
  etiology:   FeverEtiology;
  /** Grados que este motor esta aportando ahora, con signo. */
  offsetC:    number;
  /** Aporte de la meseta, sin el pico. */
  plateauC:   number;
  /** Aporte del pico en curso. 0 si no hay. */
  peakC:      number;
  /** true mientras un pico esta subiendo o bajando. */
  inPeak:     boolean;
}

// ─── Constantes del modelo ────────────────────────────────────────────────────

/** Grados sobre 37 que aporta una infeccion con severidad 1, cuando el
 *  escenario no declara una temperatura propia. */
const INFECTIOUS_MAX_C   = 2.5;
const PEAK_MIN_S         = 6 * H;
const PEAK_MAX_S         = 8 * H;
const PEAK_DURATION_S    = 90 * 60;
const PEAK_MIN_C         = 0.6;
const PEAK_MAX_C         = 1.0;
/** Constante de cesion de la fiebre infecciosa con cobertura adecuada: a las
 *  24 h queda el 14 %, a las 48 h el 2 %. */
const COVERAGE_TAU_S     = 12 * H;
/** La punta de ingreso baja hasta la meseta en un par de horas: un pico de
 *  llegada no se sostiene, pero tampoco se desvanece en veinte minutos. */
const ADMISSION_RELAX_TAU_S = 2 * H;

/** Umbral para decidir que el escenario declaro fiebre o hipotermia a
 *  proposito, y no que dejo la temperatura por defecto. */
const DECLARED_MARGIN_C  = 0.3;

// ─── Fiebre de una infeccion adquirida durante la internacion ────────────────
//   Una complicacion intrahospitalaria hace fiebre aunque el escenario haya
//   declarado al paciente afebril: la regla de "no inventar fiebre" vale para
//   lo declarado al ingreso, no para lo que pasa el dia 6.
//   Ref: Circiumaru B, Intensive Care Med 1999 (fiebre nueva en UCI: la mitad
//   es infecciosa); Niven DJ, Ann Intern Med 2015.
const NOSOCOMIAL_MAX_C      = 1.8;      // grados sobre 37 de la meseta a severidad 1
const NOSOCOMIAL_ONSET_TAU_S = 1.5 * H; // se instala en unas horas, no en minutos

/** Fiebre central: sube hasta su meseta con esta constante, y no cede sola. */
const CENTRAL_ONSET_TAU_S = 6 * H;
/** Fiebre inflamatoria del SIRS: dura las primeras 48 h y despues se va. */
const INFLAMMATORY_WINDOW_S = 48 * H;
const INFLAMMATORY_FADE_TAU_S = 12 * H;
/** Tope de la febricula inflamatoria, en grados sobre 37. */
const INFLAMMATORY_MAX_C = 1.2;
/** El gran quemado entra en hipermetabolismo en las primeras 48 h. */
const BURN_ONSET_TAU_S   = 24 * H;
/** Hipotermia que no se sostiene sola (trauma, post-paro sin enfriamiento
 *  activo): vuelve despacio hacia lo normal. La poiquilotermia del mixedema y
 *  de la muerte encefalica no vuelve. */
const HYPOTHERMIA_DRIFT_TAU_S = 18 * H;

/** Grados que aporta cada crisis endocrina con severidad 1. Portado tal cual
 *  de la tabla de EndocrineEngine, que hasta ahora escribia la temperatura en
 *  absoluto y por eso borraba el aporte de los demas dominios. */
const ENDOCRINE_TEMP_C: Record<string, number> = {
  tormenta_tiroidea:  3.6,
  coma_mixedematoso: -4.2,
  cetoacidosis:      -0.3,
  hiperosmolar:       0.4,
  crisis_suprarrenal: 1.2,
};

/** La crisis endocrina mueve la temperatura en minutos, no en horas: es la
 *  constante con la que venia funcionando EndocrineEngine. */
const ENDOCRINE_TAU_S = 180;

// ─── Alarma de pico febril ───────────────────────────────────────────────────
//
// Lo que se avisa es el PICO, no el hecho de estar febril. Un paciente que
// lleva tres dias en 39 no genera un aviso nuevo cada rato: ya se sabe que
// esta febril. Lo que pide una decision es la subida.
//
// Por eso hay dos formas de disparar, segun la curva de la etiologia:
//
//   - La fiebre que pica (la infecciosa): avisa cuando arranca cada pico, y
//     se rearma cuando el pico se termina. Asi el aviso llega una vez por
//     pico, que es como lo vive una guardia.
//   - La fiebre que es una meseta (la central, la hipermetabolica): avisa al
//     cruzar el umbral y no vuelve a avisar hasta que la temperatura baja del
//     umbral de rearme. Sin esa histeresis, una fiebre que oscila medio grado
//     alrededor del umbral llenaria la pantalla.
//
// El umbral es el de la definicion habitual de fiebre en UCI.
const FEVER_ALERT_C   = 38.3;
const FEVER_REARM_C   = 38.0;
/** Subida sobre la meseta a partir de la cual se considera que hay un pico. */
const FEVER_PEAK_C    = 0.25;
/** Minimo entre avisos, para que dos picos encadenados no avisen dos veces. */
const FEVER_MIN_GAP_S = 2 * H;

/** Grados que quita un antipiretico con la concentracion saturada. */
const ANTIPYRETIC_EMAX_C = 1.1;
/** Concentracion normalizada a la que el antipiretico da la mitad de su
 *  efecto. Baja a proposito: el paracetamol sigue bajando la fiebre cuando ya
 *  le queda un tercio de la concentracion pico, que es lo que hace que una
 *  dosis dure de cuatro a seis horas y no dos. */
const ANTIPYRETIC_EC50 = 0.15;

/** Cuanto responde cada etiologia a un antipiretico. La fiebre central apenas
 *  responde, y conviene que el alumno lo vea: es el dato que la distingue. */
const ANTIPYRETIC_RESPONSE: Record<FeverEtiology, number> = {
  infecciosa:      1.0,
  inflamatoria:    1.0,
  hipermetabolica: 0.5,
  central:         0.3,
  hipotermia:      0,
  ninguna:         0,
};

// ─── Subtipos por etiologia ───────────────────────────────────────────────────

/** Neurocriticos que dan fiebre central. La meningitis no esta: su fiebre es
 *  infecciosa y le llega por el dominio de sepsis, que esos escenarios activan. */
const CENTRAL_SUBTYPES = new Set([
  'tbi', 'tce_grave', 'tce_moderado', 'tce_leve', 'tce_aislado',
  'sah', 'hsa', 'hsa_aneurysmal',
  'ich', 'ich_brainstem', 'acv_hemorragico',
  'stroke_mca', 'ischemic_stroke', 'acv_isquemico',
  'status_epilepticus', 'status_epileptico',
  'tumor_ic',
]);

/** Neurocriticos poiquilotermos: no regulan, asi que lo que declara el
 *  escenario se queda. */
const POIKILOTHERMIC_SUBTYPES = new Set([
  'brain_death', 'spinal_cord', 'anoxia', 'anoxic_injury',
]);

/** Hematologicos cuya propia enfermedad da fiebre. La PTT la tiene en la
 *  pentada clasica; la neutropenia febril es infecciosa y lleva sepsis. */
const HEMATO_FEVER_SUBTYPES = new Set(['ptt', 'lisis_tumoral']);

/** El status epileptico hace hiperpirexia por la actividad motora desde el
 *  primer minuto, no en horas como el resto de las fiebres centrales. */
const IMMEDIATE_CENTRAL_SUBTYPES = new Set(['status_epilepticus', 'status_epileptico']);

export class ThermoEngine {
  private static instance: ThermoEngine | null = null;

  /** Grados sobre 37 que declaro el escenario. Se toma en el primer tick. */
  private declaredExcessC = 0;
  private initialized = false;
  private etiology: FeverEtiology = 'ninguna';

  /** Segundos desde que arranco el caso, para las etiologias que dependen del
   *  momento (la central sube en horas, la inflamatoria dura 48 h). */
  private elapsedS = 0;
  /** Segundos con cobertura antibiotica adecuada. Solo cuenta para la
   *  etiologia infecciosa. */
  private coveredS = 0;

  private nextPeakAt = 0;
  private peakAmplitude = 0;
  private peakStartedAt: number | null = null;

  private plateauC = 0;
  private peakC = 0;
  /** Grados sobre 37 que aporta una infeccion adquirida durante la internacion.
   *  Lo escribe ComplicationsEngine y es independiente de lo declarado. */
  private nosocomialTargetC = 0;
  private nosocomialActive = false;
  /** true mientras la temperatura siga por encima del umbral de rearme: hasta
   *  que baje, el pico en curso es el mismo y no se vuelve a avisar. */
  private alertArmed = true;
  private lastAlertAtS = -Infinity;
  private alertCounter = 0;
  /** Cuanto queda de la fiebre infecciosa tras la cobertura antibiotica. El
   *  pico se escala con esto: una infeccion que cede deja de picar. */
  private coverageFactor = 1;

  private constructor() {}

  public static getInstance(): ThermoEngine {
    if (!ThermoEngine.instance) ThermoEngine.instance = new ThermoEngine();
    return ThermoEngine.instance;
  }

  public reset(): void {
    this.declaredExcessC = 0;
    this.initialized = false;
    this.etiology = 'ninguna';
    this.elapsedS = 0;
    this.coveredS = 0;
    this.nextPeakAt = 0;
    this.peakAmplitude = 0;
    this.peakStartedAt = null;
    this.plateauC = 0;
    this.peakC = 0;
    this.nosocomialTargetC = 0;
    this.nosocomialActive = false;
    this.coverageFactor = 1;
    this.alertArmed = true;
    this.lastAlertAtS = -Infinity;
    this.alertCounter = 0;
    usePatientStore.getState().setTempOffset('patologia', 0);
  }

  public update(dt: number): void {
    const pat  = usePatientStore.getState();
    const path = usePathologyStore.getState();

    // El ancla se toma una sola vez, antes de que nadie haya movido la
    // temperatura: es la intencion del autor del escenario.
    if (!this.initialized) {
      const t = isFinite(pat.vitals.temperature) ? pat.vitals.temperature : 37;
      this.declaredExcessC = t - 37;
      this.etiology = this._classify(path);
      // El paciente ya esta como lo declaro el escenario: la meseta arranca
      // ahi y de ahi evoluciona segun la etiologia. Arrancar en cero haria que
      // un caso declarado febril empezara afebril y se fuera calentando.
      this.plateauC = this.declaredExcessC;
      this.initialized = true;
    }

    this._lastDt = dt;
    this.elapsedS += dt;

    const { target, tau } = this._plateauTarget(path);

    // Una infeccion nueva suma su propia meseta a la que venia del ingreso, y
    // se instala mas rapido que lo que tarda en bajar una punta de ingreso.
    const objetivo = target + this.nosocomialTargetC;
    const tauEfectivo = this.nosocomialActive && this.nosocomialTargetC > 0
      ? Math.min(tau, NOSOCOMIAL_ONSET_TAU_S)
      : tau;

    // La meseta se mueve hacia su objetivo. La punta de ingreso baja despacio,
    // en un par de horas; una crisis endocrina se instala en minutos.
    const k = 1 - Math.exp(-dt / tauEfectivo);
    this.plateauC += (objetivo - this.plateauC) * k;

    this.peakC = this._updatePeak();

    const antipyretic = this._antipyreticRelief();
    const raw = this.plateauC + this.peakC;
    // Un antipiretico baja la fiebre; no enfria a quien no la tiene, ni le
    // saca grados a una hipotermia.
    const net = raw > 0 ? Math.max(0, raw - antipyretic) : raw;

    pat.setTempOffset('patologia', net);

    this._checkFeverAlert(pat);
  }

  /** Avisa de un pico febril, una vez por pico. */
  private _checkFeverAlert(pat: ReturnType<typeof usePatientStore.getState>): void {
    const tempC = isFinite(pat.vitals.temperature) ? pat.vitals.temperature : 37;
    const now   = useTimeStore.getState().simulatedElapsed;

    // El pico termino, o la fiebre cedio: el proximo aviso vuelve a estar
    // disponible.
    if (tempC < FEVER_REARM_C || this.peakC < 0.05) this.alertArmed = true;

    if (!this.alertArmed) return;
    if (tempC < FEVER_ALERT_C) return;
    if (now - this.lastAlertAtS < FEVER_MIN_GAP_S) return;

    // El primer aviso es siempre el de estar febril: el alumno acaba de
    // recibir al paciente y tiene que enterarse. A partir de ahi, donde la
    // fiebre pica se avisa de cada pico, y donde es una meseta no se vuelve a
    // avisar hasta que ceda y vuelva a subir.
    const picaEstaFiebre = this.etiology === 'infecciosa';
    if (this.alertCounter > 0 && picaEstaFiebre && this.peakC < FEVER_PEAK_C) return;

    this.alertArmed   = false;
    this.lastAlertAtS = now;
    this.alertCounter += 1;

    pat.raiseFeverAlert({
      id:             'fever_' + this.alertCounter + '_' + Math.round(now),
      atSimS:         now,
      temperatureC:   parseFloat(tempC.toFixed(1)),
      etiology:       this.etiology,
      action:         null,
      resolvedAtSimS: null,
    });
  }

  /** Avisa de una infeccion que empieza durante la internacion. La llama
   *  ComplicationsEngine cuando una complicacion infecciosa da la cara.
   *  El paciente pasa a tener curva infecciosa aunque haya entrado afebril. */
  public onNewInfection(severity: number): void {
    const sev = Math.max(0, Math.min(1, isFinite(severity) ? severity : 0));
    this.nosocomialActive = true;
    this.nosocomialTargetC = NOSOCOMIAL_MAX_C * (0.45 + 0.55 * sev);
    // El germen es nuevo: la cobertura que venia no lo cubre, y la fiebre pica
    // con toda su amplitud hasta que el alumno acierte el antibiotico.
    this.coveredS = 0;
    this.coverageFactor = 1;
    if (this.etiology === 'ninguna' || this.etiology === 'inflamatoria') {
      this.etiology = 'infecciosa';
    }
    this.nextPeakAt = 0;
    this.peakStartedAt = null;
    this.alertArmed = true;
  }

  /** Sigue la severidad de esa infeccion mientras dura. Con 0 la fiebre cede. */
  public setNosocomialSeverity(severity: number): void {
    if (!this.nosocomialActive) return;
    const sev = Math.max(0, Math.min(1, isFinite(severity) ? severity : 0));
    this.nosocomialTargetC = sev <= 0 ? 0 : NOSOCOMIAL_MAX_C * (0.45 + 0.55 * sev);
    if (sev <= 0) this.nosocomialActive = false;
  }

  public getState(): ThermoState {
    return {
      etiology: this.etiology,
      offsetC:  usePatientStore.getState().tempOffsets['patologia'] ?? 0,
      plateauC: this.plateauC,
      peakC:    this.peakC,
      inPeak:   this.peakStartedAt !== null,
    };
  }

  // ── Clasificacion ──────────────────────────────────────────────────────────

  private _classify(path: ReturnType<typeof usePathologyStore.getState>): FeverEtiology {
    const neuroSub = path.neuroCritical?.isActive ? path.neuroCritical.subtype : null;
    const endoSub  = path.endocrine?.isActive     ? path.endocrine.subtype     : null;
    const hemaSub  = path.hematologic?.isActive   ? path.hematologic.subtype   : null;

    // La hipotermia declarada manda sobre todo lo demas: un post-paro enfriado
    // no tiene fiebre, por mucha sepsis que lleve encima.
    if (this.declaredExcessC <= -DECLARED_MARGIN_C) return 'hipotermia';
    if (endoSub === 'coma_mixedematoso')            return 'hipotermia';
    if (neuroSub && POIKILOTHERMIC_SUBTYPES.has(neuroSub) && this.declaredExcessC < DECLARED_MARGIN_C) {
      return 'hipotermia';
    }

    if (endoSub === 'tormenta_tiroidea') return 'hipermetabolica';
    if (path.burn?.isActive)             return 'hipermetabolica';

    const infectious = path.sepsis?.isActive || path.pneumonia?.isActive
      || (hemaSub !== null && hemaSub === 'neutropenia_febril');
    if (infectious) return 'infecciosa';

    if (neuroSub && CENTRAL_SUBTYPES.has(neuroSub)) return 'central';
    if (hemaSub && HEMATO_FEVER_SUBTYPES.has(hemaSub)) return 'inflamatoria';
    if (path.polytrauma?.isActive) return 'inflamatoria';
    if (endoSub) return 'inflamatoria';

    return 'ninguna';
  }

  // ── Meseta por etiologia ───────────────────────────────────────────────────

  private _plateauTarget(
    path: ReturnType<typeof usePathologyStore.getState>,
  ): { target: number; tau: number } {
    const declared = this.declaredExcessC;
    const endoC    = this._endocrineTarget(path);

    switch (this.etiology) {
      case 'infecciosa': {
        // Sin fiebre declarada el escenario dice que este paciente no esta
        // febril: no se la inventamos. Hay seis casos con sepsis o neumonia
        // declarados afebriles, dos de ellos infartos en shock.
        if (declared < DECLARED_MARGIN_C) return { target: 0, tau: ADMISSION_RELAX_TAU_S };

        const sev = Math.max(
          path.sepsis?.isActive    ? path.sepsis.severity    : 0,
          path.pneumonia?.isActive ? path.pneumonia.severity : 0,
        );
        const modelled = INFECTIOUS_MAX_C * Math.max(0, Math.min(1, sev));
        // La meseta es la del modelo, pero nunca por encima de lo declarado:
        // la punta de ingreso baja hasta ahi, no sube.
        const base = Math.min(declared, Math.max(modelled, declared * 0.5));

        this._accrueCoverage();
        this.coverageFactor = Math.exp(-this.coveredS / COVERAGE_TAU_S);
        return { target: base * this.coverageFactor, tau: ADMISSION_RELAX_TAU_S };
      }

      case 'central': {
        if (declared < DECLARED_MARGIN_C) return { target: 0, tau: ADMISSION_RELAX_TAU_S };
        const sub = path.neuroCritical?.subtype ?? '';
        // El escenario coloca al paciente en el momento de su enfermedad: una
        // HSA declarada a 38,1 ya esta en su fiebre central, y ahi se queda.
        // El status, ademas, la hace desde el primer minuto por la actividad
        // motora, asi que ni siquiera tiene subida.
        const tau = IMMEDIATE_CENTRAL_SUBTYPES.has(sub) ? 1 : CENTRAL_ONSET_TAU_S;
        return { target: declared, tau };
      }

      case 'hipermetabolica': {
        if (path.burn?.isActive && path.endocrine?.subtype !== 'tormenta_tiroidea') {
          // El gran quemado entra en hipermetabolismo en las primeras 48 h.
          return { target: Math.max(declared, 1.0), tau: BURN_ONSET_TAU_S };
        }
        return { target: Math.max(declared, endoC), tau: ENDOCRINE_TAU_S };
      }

      case 'inflamatoria': {
        const base = declared >= DECLARED_MARGIN_C
          ? Math.min(declared, INFLAMMATORY_MAX_C)
          : 0;
        const conEndocrino = Math.max(base, endoC);
        if (this.elapsedS <= INFLAMMATORY_WINDOW_S) {
          return { target: conEndocrino, tau: endoC !== 0 ? ENDOCRINE_TAU_S : ADMISSION_RELAX_TAU_S };
        }
        // La febricula del SIRS se va sola; lo endocrino no, mientras la
        // crisis siga activa.
        const fade = base * Math.exp(-(this.elapsedS - INFLAMMATORY_WINDOW_S) / INFLAMMATORY_FADE_TAU_S);
        return { target: Math.max(fade, endoC), tau: ADMISSION_RELAX_TAU_S };
      }

      case 'hipotermia': {
        const sub = path.neuroCritical?.subtype ?? '';
        const mixedema = path.endocrine?.subtype === 'coma_mixedematoso';
        if (mixedema) return { target: Math.min(declared, endoC), tau: ENDOCRINE_TAU_S };

        // El poiquilotermo no vuelve solo; el resto sube despacio.
        const poikilo = POIKILOTHERMIC_SUBTYPES.has(sub);
        if (poikilo) return { target: declared, tau: ADMISSION_RELAX_TAU_S };
        return {
          target: declared * Math.exp(-this.elapsedS / HYPOTHERMIA_DRIFT_TAU_S),
          tau: ADMISSION_RELAX_TAU_S,
        };
      }

      default:
        return { target: 0, tau: ADMISSION_RELAX_TAU_S };
    }
  }

  /** Grados que aporta la crisis endocrina activa, con signo. */
  private _endocrineTarget(path: ReturnType<typeof usePathologyStore.getState>): number {
    const endo = path.endocrine;
    if (!endo?.isActive || !endo.subtype) return 0;
    const perUnit = ENDOCRINE_TEMP_C[endo.subtype];
    if (perUnit === undefined) return 0;
    return perUnit * Math.max(0, Math.min(1, endo.severity));
  }

  private _accrueCoverage(): void {
    const covered = InfectoEngine.getInstance().isCoverageAdequate();
    // El contador se acumula fuera, en update(); aca solo se decide el signo.
    this.coveredS = covered
      ? this.coveredS + this._lastDt
      : Math.max(0, this.coveredS - this._lastDt);
  }

  /** dt del tick en curso, para que _accrueCoverage() no lo reciba por toda la
   *  cadena de llamadas. */
  private _lastDt = 0;

  // ── Picos ──────────────────────────────────────────────────────────────────

  private _updatePeak(): number {
    // Solo pica la fiebre infecciosa. La central es una meseta sostenida, y
    // esa diferencia en la curva es justamente lo que la delata.
    if (this.etiology !== 'infecciosa' || this.plateauC <= 0.05) {
      this.peakStartedAt = null;
      return 0;
    }

    const now = useTimeStore.getState().simulatedElapsed;
    if (this.nextPeakAt === 0) this.nextPeakAt = now + this._drawInterval();

    if (this.peakStartedAt === null && now >= this.nextPeakAt) {
      this.peakStartedAt = now;
      this.peakAmplitude = PEAK_MIN_C + rand('misc') * (PEAK_MAX_C - PEAK_MIN_C);
      this.nextPeakAt    = now + this._drawInterval();
    }

    if (this.peakStartedAt === null) return 0;

    const elapsed = now - this.peakStartedAt;
    if (elapsed >= PEAK_DURATION_S || elapsed < 0) {
      this.peakStartedAt = null;
      return 0;
    }
    // Coseno elevado: un termometro no salta.
    const frac = elapsed / PEAK_DURATION_S;
    return this.peakAmplitude * 0.5 * (1 - Math.cos(2 * Math.PI * frac)) * this.coverageFactor;
  }

  private _drawInterval(): number {
    return PEAK_MIN_S + rand('misc') * (PEAK_MAX_S - PEAK_MIN_S);
  }

  // ── Antipireticos ──────────────────────────────────────────────────────────

  /** Grados que el antipiretico le saca a ESTA fiebre.
   *
   *  Sale de la concentracion de paracetamol por una curva que satura, no de
   *  una resta lineal: a dosis plena baja alrededor de un grado y el efecto
   *  aguanta de cuatro a seis horas, en vez de irse con la concentracion.
   *  Despues se pondera por la etiologia, porque una fiebre central apenas le
   *  responde y esa es justamente la pista que la delata.
   *
   *  Tambien se respeta lo que otro dominio publique en
   *  tempOffsets['antipiretico'], para no cerrarle la puerta a otro
   *  antipiretico mas adelante. */
  private _antipyreticRelief(): number {
    const cp = usePharmacologyStore.getState().plasmaConcentrations['paracetamol_iv'] ?? 0;
    const porFarmaco = cp > 0
      ? ANTIPYRETIC_EMAX_C * cp / (cp + ANTIPYRETIC_EC50)
      : 0;

    const publicado = usePatientStore.getState().tempOffsets['antipiretico'] ?? 0;
    const porCanal = publicado < 0 ? Math.abs(publicado) : 0;

    return (porFarmaco + porCanal) * ANTIPYRETIC_RESPONSE[this.etiology];
  }
}
