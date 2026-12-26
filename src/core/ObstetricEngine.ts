// src/core/ObstetricEngine.ts
//
// Emergencias obstetricas: preeclampsia grave, eclampsia, hemorragia postparto
// por atonia y embolia de liquido amniotico.
//
// MOTIVO: el catalogo tenia tres escenarios obstetricos y ninguno podia
// declararse como lo que era. El HELLP y la hemorragia postparto se activaban
// como 'sepsis' —la hemorragia con severidad 0.20, para un shock hemorragico—
// y la eclampsia como 'neuroCritical' con subtipo nulo, de modo que las
// convulsiones no existian. Los cinco farmacos obstetricos llevaban tiempo en
// el catalogo y en la interfaz: la oxitocina, el misoprostol y la carbetocina
// con perfil farmacodinamico vacio, sin efecto ninguno. Y no habia ningun
// antihipertensivo intravenoso apto para el embarazo, asi que la preeclampsia
// grave no tenia con que tratarse la presion.
//
// LAS CUATRO LECCIONES QUE EL MOTOR TIENE QUE PODER ENSEÑAR
//
//   1. El sulfato de magnesio es ANTICONVULSIVANTE, no antihipertensivo. Es la
//      confusion mas repetida de la guardia. Aqui el magnesio suprime el riesgo
//      convulsivo de verdad y deja la presion practicamente donde estaba; para
//      bajarla hacen falta labetalol o hidralazina.
//
//   2. En la hemorragia postparto por atonia, lo que para el sangrado es
//      recuperar el TONO UTERINO. Se puede transfundir cuanto se quiera: si el
//      utero no se contrae, se repone lo que se sigue perdiendo. Es el mismo
//      principio que la CID —corregir la analitica no corrige el proceso— y
//      aqui se ve con el volumen.
//
//   3. La ergonovina esta CONTRAINDICADA en hipertension. En una preeclampsia
//      que sangra, el reflejo de seguir el bundle de hemorragia postparto es
//      una trampa: el farmaco funciona sobre el utero y le dispara la presion
//      a una paciente que ya convulsiona por tenerla alta.
//
//   4. El parto es el unico tratamiento definitivo de la preeclampsia. Todo lo
//      demas gana tiempo.
//
// Y una quinta, que es de seguridad: la toxicidad por magnesio se ve ANTES de
// matar. El simulador ya tenia el umbral de parada cardiaca por Mg > 12 mg/dL,
// pero nada entre medias; ahora los reflejos osteotendinosos se pierden hacia
// los 9 mg/dL y la respiracion se deprime hacia los 10, que es la señal que
// manda suspender la infusion y dar calcio.
//
// PROPIEDAD DE LAS VARIABLES
//   Escribe en ABSOLUTO solo lo suyo: los reflejos y el tono uterino (via la
//   tasa de hemorragia). Sobre la presion, el Glasgow y la frecuencia
//   respiratoria —que son de otros motores— lleva la cuenta de SU PROPIA
//   contribucion y aplica el incremento entre ticks, igual que
//   HematologyEngine, de modo que su efecto es idempotente.
//
// REFERENCIAS
//   ACOG Practice Bulletin 222, Obstet Gynecol 2020;135:e237-60 — gestational
//     hypertension and preeclampsia.
//   Altman D et al., Lancet 2002;359:1877-90 — MAGPIE: sulfato de magnesio.
//   Lucas MJ et al., NEJM 1995;333:201-5 — magnesio contra fenitoina.
//   Duley L et al., Cochrane 2010;CD000025 — magnesio en eclampsia.
//   Magee LA et al., NEJM 2015;372:407-17 — CHIPS: control de la presion.
//   WHO Recommendations on Prevention and Treatment of PPH, 2012/2017.
//   ACOG Practice Bulletin 183, Obstet Gynecol 2017;130:e168-86 — hemorragia
//     postparto.
//   WOMAN Trial, Lancet 2017;389:2105-16 — acido tranexamico en HPP.
//   Widmer M et al., NEJM 2018;379:743-52 — CHAMPION: carbetocina.
//   Pacheco LD et al., Am J Obstet Gynecol 2020;222:48-52 — embolia de liquido
//     amniotico.
//   Lu JF, Nightingale CH, Clin Pharmacokinet 2000;38:305-14 — farmacocinetica
//     del sulfato de magnesio y su toxicidad.

import { usePatientStore }      from '../store/usePatientStore';
import { usePathologyStore }    from '../store/usePathologyStore';
import { usePharmacologyStore, type DrugId } from '../store/usePharmacologyStore';
import { rand }                 from './rng';

/** Ventana terapeutica del sulfato de magnesio, mg/dL (ACOG 222). */
export const MG_THERAPEUTIC = { low: 4, high: 7 } as const;
/** Umbrales de toxicidad (Lu 2000; ACOG 222). */
export const MG_TOXICITY = {
  /** Perdida de reflejos osteotendinosos. */
  areflexia: 9,
  /** Depresion respiratoria. */
  respiratory: 10,
  /** Parada cardiaca — ya modelada como umbral letal. */
  arrest: 12,
} as const;

/** Sangrado maximo de una atonia completa, mL/s. ~1.5 L en 10 min. */
const ATONY_MAX_BLEED_ML_S = 2.5;

/** Constantes de tiempo, en segundos. */
const TAU = {
  /** Recuperacion del tono uterino con uterotonicos. */
  tone: 240,
  /** Convergencia de la presion de la preeclampsia. */
  pressure: 300,
  /** Reflejos: responden rapido al magnesio. */
  reflexes: 120,
  /** Resolucion postparto de la preeclampsia. */
  postpartum: 6 * 3600,
} as const;

export class ObstetricEngine {
  private static inst: ObstetricEngine | null = null;
  public static getInstance(): ObstetricEngine {
    if (!ObstetricEngine.inst) ObstetricEngine.inst = new ObstetricEngine();
    return ObstetricEngine.inst;
  }

  /** Contribucion propia ya aplicada a variables de OTROS motores. */
  //   La presion NO se escribe directamente: CardiovascularEngine recalcula la
  //   PAM desde el gasto por las resistencias en CADA tick, de modo que un
  //   incremento aplicado despues se borra al siguiente y no se repone nunca.
  //   La preeclampsia es un estado de resistencias altas, asi que lo que este
  //   motor mueve es baseSvr, que es lo que aquel lee. Lo mismo vale para la
  //   frecuencia respiratoria, que RespiratoryEngine deriva del ciclo
  //   ventilatorio: la depresion por magnesio va por el indice de depresion
  //   respiratoria que ya alimentan los farmacos.
  //
  //   El Glasgow es el mismo caso, y durante un tiempo este motor lo trato
  //   como la excepcion: le aplicaba el incremento creyendo que NeuroEngine
  //   solo lo escribia en una rama concreta. Lo escribe en TODAS, en absoluto
  //   y redondeado, al final de cada tick. El resultado era que la paciente
  //   convulsionaba —el contador subia— con el Glasgow marcando 15 en
  //   pantalla, y que entre convulsion y convulsion el estado postictal no se
  //   veia nunca. Ahora la depresion postictal se publica como penalizacion
  //   en el canal que NeuroEngine lee junto a las suyas.
  private appliedSvr = 0;
  /** Tasa de hemorragia que este motor impuso por ultima vez. */
  private lastBleedRate = 0;

  public reset(): void {
    this.appliedSvr = 0;
    this.lastBleedRate = 0;
    usePatientStore.getState().setGcsPenalty('obstetric', 0);
  }

  public update(dtSeconds: number): void {
    if (dtSeconds <= 0 || !isFinite(dtSeconds)) return;

    const path  = usePathologyStore.getState();
    const obs   = path.obstetric;
    const pat   = usePatientStore.getState();
    const pharm = usePharmacologyStore.getState();
    const v     = pat.vitals;

    const active = obs.isActive && obs.severity > 0;

    // ── Farmacos ───────────────────────────────────────────────────────────
    const cp = pharm.plasmaConcentrations;
    const dose = (id: DrugId) => Math.min(1.5, cp[id] ?? 0);

    const magnesium   = dose('magnesium_sulfate_iv');
    const oxytocin    = dose('oxytocin_iv');
    const carbetocin  = dose('carbetocin_iv');
    const misoprostol = dose('misoprostol_rectal');
    const ergonovine  = dose('methylergonovine_im');
    const calcium     = dose('calcium_gluconate_iv');
    const txa         = dose('tranexamic_acid_iv');

    const mgLevel = v.magnesiumMgdL ?? 2.0;

    // ── Toxicidad por magnesio: graduada y VISIBLE ─────────────────────────
    //
    //   Los reflejos son el signo que se explora a pie de cama justamente
    //   porque se pierden ANTES que la respiracion. Hiperreflexia y clonus
    //   anuncian la convulsion por arriba; la arreflexia anuncia la parada por
    //   abajo. Entre los dos esta la ventana terapeutica, y ese es el
    //   ejercicio: titular dentro de ella mirando a la paciente, no al nivel.
    //
    //   El gluconato de calcio antagoniza el bloqueo neuromuscular sin bajar
    //   el magnesio: revierte el signo, no la causa. Por eso aqui devuelve los
    //   reflejos y la ventilacion, pero el nivel sigue donde estaba — si no se
    //   suspende la infusion, vuelve.
    const antidote = Math.min(0.85, calcium * 0.85);
    // Los reflejos se pierden ANTES que la respiracion: la rampa llega a su
    // tope en la arreflexia (9 mg/dL), no en la parada (12). Esa separacion es
    // el margen que el signo le da al clinico.
    const mgBlock  = clamp(0, 1,
      (mgLevel - MG_THERAPEUTIC.high) / (MG_TOXICITY.areflexia + 0.5 - MG_THERAPEUTIC.high),
    ) * (1 - antidote);

    // Hiperreflexia: es de la preeclampsia y la eclampsia. La embolia de
    // liquido amniotico es el cuadro opuesto y no la tiene.
    const hyperreflexic = active
      && (obs.subtype === 'preeclampsia_severa' || obs.subtype === 'eclampsia');
    const preeclampticHyper = hyperreflexic ? obs.severity * 1.3 : 0;
    // El bloqueo neuromuscular domina sobre la irritabilidad cortical: una
    // paciente con 9.5 mg/dL esta arreflexica aunque sea preeclamptica.
    const tReflexes = clamp(0, 4, (2 + preeclampticHyper) * (1 - mgBlock));

    // ── Estado obstetrico ──────────────────────────────────────────────────
    let tone        = obs.uterineTone;
    let seizureRisk = obs.seizureRisk;
    let seizureCount= obs.seizureCount;
    let sinceSeizure= obs.timeSinceSeizureS + dtSeconds;
    let sinceDelivery = obs.delivered ? obs.timeSinceDeliveryS + dtSeconds : 0;

    // Contribuciones a variables ajenas, recalculadas cada tick desde cero.
    let wantSvr = 0;
    /** Puntos de Glasgow que este dominio resta, en positivo. */
    let gcsPenalty = 0;
    let bleedRate = 0;

    if (active && obs.subtype === 'hpp_atonia') {
      // ── Tono uterino ─────────────────────────────────────────────────────
      //   Los uterotonicos contraen el utero y, al contraerlo, comprimen los
      //   vasos del lecho placentario. Eso —y no el volumen que entra por la
      //   via— es lo que cierra el grifo.
      //   Los pesos son la fraccion del hueco que cada farmaco cierra a dosis
      //   plena. Son altos a proposito: la oxitocina resuelve la mayoria de
      //   las atonias, y la leccion del caso no es que los uterotonicos sean
      //   debiles sino que hay que darlos — el volumen solo no basta.
      const uterotonic = Math.min(1,
          oxytocin    * 0.85    // primera linea
        + carbetocin  * 0.90    // dosis unica, efecto sostenido (CHAMPION)
        + misoprostol * 0.55    // mas lento, util sin cadena de frio
        + ergonovine  * 0.80,   // potente — y contraindicado si hay hipertension
      );
      // El uterotonico cierra el hueco que deja la atonia: a dosis plena el
      // utero se contrae, que es justamente lo que se persigue.
      const atonicTone = 1 - obs.severity;
      const toneTarget = clamp(0.05, 1, atonicTone + uterotonic * (1 - atonicTone));
      tone += (toneTarget - tone) * k(dtSeconds, TAU.tone);

      // El sangrado es el complemento del tono. El acido tranexamico no
      // contrae el utero: reduce la perdida frenando la fibrinolisis, y su
      // beneficio cae con las horas (WOMAN 2017).
      const txaHelp = Math.min(0.30, txa * 0.30);
      bleedRate = Math.max(0, (1 - tone)) * ATONY_MAX_BLEED_ML_S * (1 - txaHelp);

    } else if (active) {
      // ── Preeclampsia, eclampsia y embolia ────────────────────────────────
      //
      //   La hipertension es el motor del cuadro. El parto la resuelve, pero
      //   en horas, no al instante: la preeclampsia postparto existe y mata.
      const postpartum = obs.delivered
        ? clamp(0, 1, sinceDelivery / TAU.postpartum) : 0;
      const sev = obs.severity * (1 - postpartum * 0.9);

      if (obs.subtype === 'embolia_liquido_amniotico') {
        // Colapso cardiovascular, no hipertension: es el cuadro opuesto, y se
        // expresa como vasoplejia — resistencias por los suelos.
        wantSvr = -620 * sev;
        gcsPenalty = 5 * sev;
      } else {
        //   El magnesio NO esta en esta cuenta, y esa ausencia es la leccion:
        //   baja el riesgo convulsivo, no la presion. El labetalol y la
        //   hidralazina si, y ademas actuan por su perfil hemodinamico sobre
        //   el cardiovascular, de modo que el efecto total es algo mayor que
        //   el que se ve aqui.
        const labetalol  = dose('labetalol_iv');
        const hydralazine= dose('hydralazine_iv');
        const antiHTA = Math.min(0.85, labetalol * 0.62 + hydralazine * 0.55);
        wantSvr = 760 * sev * (1 - antiHTA);

        // ── Riesgo convulsivo ────────────────────────────────────────────
        //   Sube con la presion y con la severidad; el magnesio lo suprime
        //   DENTRO de su ventana. Por debajo de 4 mg/dL no protege, que es
        //   la razon de medir el nivel y no confiar en la dosis.
        const mgProtection = clamp(0, 1, (mgLevel - 2) / (MG_THERAPEUTIC.low - 2)) * 0.88;
        const mapNow = v.meanArterialPressure ?? 90;
        const pressureDrive = clamp(0, 1, (mapNow - 105) / 45);
        const target = clamp(0, 1, (sev * 0.6 + pressureDrive * 0.4) * (1 - mgProtection));
        seizureRisk += (target - seizureRisk) * k(dtSeconds, 180);

        // Una convulsion es un EVENTO, no un estado. Se sortea contra el
        // riesgo por segundo simulado, con un periodo refractario: las
        // convulsiones eclampticas se repiten en minutos, no en segundos.
        const refractory = sinceSeizure < 180;
        if (!refractory && seizureRisk > 0.05) {
          const perSecond = seizureRisk * 0.0025;
          if (rand('obstetric') < perSecond * dtSeconds) {
            seizureCount += 1;
            sinceSeizure = 0;
          }
        }

        // ── Estado postictal ─────────────────────────────────────────────
        //   El Glasgow cae con la convulsion y se recupera en unos minutos.
        //   Es lo que hace que la eclampsia se vea, y no solo se cuente.
        if (sinceSeizure < 600) {
          const recovery = sinceSeizure / 600;
          gcsPenalty = 7 * (1 - recovery);
        }
      }
    }

    // Sin cuadro activo, todo se resuelve.
    if (!active) {
      tone += (1 - tone) * k(dtSeconds, TAU.tone);
      seizureRisk += (0 - seizureRisk) * k(dtSeconds, 300);
    }

    // ── Escritura ──────────────────────────────────────────────────────────
    //
    //   La tasa de hemorragia se impone solo mientras este motor la gobierna.
    //   Al dejar de hacerlo retira EXACTAMENTE lo que puso, para no pisar al
    //   shock hemorragico si el escenario lo activo por su cuenta.
    if (bleedRate !== this.lastBleedRate) {
      const otros = Math.max(0, (pat.hemorrhageRate ?? 0) - this.lastBleedRate);
      usePatientStore.getState().setHemorrhageRate(otros + bleedRate);
      this.lastBleedRate = bleedRate;
    }

    const nextReflexes = approach(v.reflexes ?? 2, tReflexes, dtSeconds, TAU.reflexes);

    // Incremento respecto a lo ya aportado: idempotente, y no borra lo que el
    // motor dueño de cada variable acaba de calcular.
    const dSvr = wantSvr - this.appliedSvr;
    this.appliedSvr = wantSvr;

    // El Glasgow va por el canal de penalizaciones, no como incremento: lo
    // escribe NeuroEngine, en absoluto y redondeado, al final de cada tick.
    usePatientStore.getState().setGcsPenalty('obstetric', clamp(0, 12, gcsPenalty));

    usePatientStore.getState().updateVitals({
      reflexes: clamp(0, 4, nextReflexes),
      // La presion sale sola del gasto por estas resistencias.
      baseSvr:  clamp(300, 3200, (v.baseSvr ?? 1295) + dSvr),
    });

    const next = {
      uterineTone: clamp(0, 1, tone),
      seizureRisk: clamp(0, 1, seizureRisk),
      seizureCount,
      timeSinceSeizureS: sinceSeizure,
      timeSinceDeliveryS: sinceDelivery,
    };
    const changed =
         Math.abs(next.uterineTone - obs.uterineTone) > 1e-6
      || Math.abs(next.seizureRisk - obs.seizureRisk) > 1e-6
      || next.seizureCount !== obs.seizureCount
      || Math.abs(next.timeSinceSeizureS - obs.timeSinceSeizureS) > 1e-6
      || Math.abs(next.timeSinceDeliveryS - obs.timeSinceDeliveryS) > 1e-6;
    if (changed) usePathologyStore.getState().patchObstetric(next);
  }
}

function k(dtSeconds: number, tauS: number): number {
  return 1 - Math.exp(-dtSeconds / Math.max(1, tauS));
}

function approach(current: number, target: number, dtSeconds: number, tauS: number): number {
  return current + (target - current) * k(dtSeconds, tauS);
}

function clamp(lo: number, hi: number, x: number): number {
  if (!isFinite(x)) return lo;
  return Math.max(lo, Math.min(hi, x));
}

export default ObstetricEngine;
