// tests/integration/complications.spec.ts
//
// Lo que se verifica aca es que el caso pueda complicarse o no, y que lo que
// decide la diferencia sea lo que hace el alumno: los dias de dispositivo, la
// sedacion profunda, el sitio femoral, la proteccion gastrica. Y que una
// complicacion sorteada recorra su curso: incuba, da la cara, empeora sin
// tratamiento y cede con el tratamiento adecuado.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore }       from '../../src/store/usePatientStore';
import { usePathologyStore }     from '../../src/store/usePathologyStore';
import { usePharmacologyStore }  from '../../src/store/usePharmacologyStore';
import { useMicrobiologyStore }  from '../../src/store/useMicrobiologyStore';
import { useComplicationsStore } from '../../src/store/useComplicationsStore';
import { useTimeStore }          from '../../src/store/useTimeStore';
import { ComplicationsEngine }   from '../../src/core/ComplicationsEngine';
import { ThermoEngine }          from '../../src/core/ThermoEngine';
import { MicrobiologyEngine }    from '../../src/core/MicrobiologyEngine';
import { seedAll }               from '../../src/core/rng';
import type { ComplicationId, ActiveComplication } from '../../src/store/useComplicationsStore';

const H = 3600;
const DAY = 24 * H;
const STEP = 60;

const engine = () => ComplicationsEngine.getInstance();
const comp = () => useComplicationsStore.getState();
const activa = (id: ComplicationId) => comp().active.find(c => c.id === id);

function run(seconds: number, step = STEP) {
  const e = engine();
  const t = ThermoEngine.getInstance();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += step) {
    useTimeStore.setState({ simulatedElapsed: s + step });
    e.update(step);
    // La fiebre de la complicacion sale por ThermoEngine, que es quien publica
    // el aporte de temperatura que despues suma el cardiovascular.
    t.update(step);
  }
}

/** Un paciente de UCI estandar: intubado, con sonda vesical y sin complicacion
 *  todavia. El reloj arranca en cero porque los dias de dispositivo los cuenta
 *  el motor, no el reloj del caso. */
function pacienteEnUci() {
  usePathologyStore.getState().resetAllPathologies();
  usePatientStore.getState().resetVitals();
  usePharmacologyStore.getState().resetAll();
  useMicrobiologyStore.getState().resetMicrobiology();
  useTimeStore.setState({ simulatedElapsed: 0 });
  engine().reset();
  ThermoEngine.getInstance().reset();
  seedAll(20261227);
  const pat = usePatientStore.getState();
  pat.setVentilatorConnected(true);
  pat.setProcedure('urinaryCatheter', true);
  pat.setProcedure('centralLine', true);
  pat.updateVitals({ temperature: 36.9, spo2: 97, paO2: 110, glucoseMgdL: 120 });
  // Sin sorteo: estos casos miden el riesgo, no lo que sale sorteado.
  comp().setEnabled(false);
}

/** Pone una complicacion ya sorteada a punto de dar la cara. */
function inyectar(id: ComplicationId, pathogenId: string | null, severity = 0): ActiveComplication {
  const now = useTimeStore.getState().simulatedElapsed;
  const c: ActiveComplication = {
    id, startedAtS: now, manifestAtS: now, phase: 'incubando',
    severity, pathogenId, pathogenVisible: false, treatedAtS: null, acknowledged: false,
  };
  comp().addComplication(c);
  return c;
}

const riesgo = (id: ComplicationId) => comp().hazardPerDay[id];

/** Como run(), pero ademas madura los cultivos: lo necesitan las pruebas de
 *  la toxina de C. difficile. */
function runConMicro(seconds: number, step = STEP) {
  const e = engine();
  const t = ThermoEngine.getInstance();
  const m = MicrobiologyEngine.getInstance();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += step) {
    useTimeStore.setState({ simulatedElapsed: s + step });
    m.update(step);
    e.update(step);
    t.update(step);
  }
}

/** Deja al paciente con un antibiotico de amplio espectro andando, que es lo
 *  que hace correr el riesgo de la colitis. */
function conAntibiotico(id: string) {
  useMicrobiologyStore.getState().startAntibiotic(
    id, useTimeStore.getState().simulatedElapsed);
}

describe('el riesgo de complicarse', () => {
  beforeEach(() => { pacienteEnUci(); });

  it('no corre sin el dispositivo que la causa', () => {
    usePatientStore.getState().setVentilatorConnected(false);
    run(5 * DAY, 600);
    expect(riesgo('nav')).toBe(0);
    expect(riesgo('hemorragia_digestiva')).toBe(0);
  });

  it('no corre antes de las 48 horas de dispositivo', () => {
    run(24 * H, 600);
    expect(riesgo('itu_sonda')).toBe(0);
    expect(riesgo('nav')).toBe(0);
  });

  it('corre con la tasa de la literatura cuando no hay ningún factor agregado', () => {
    run(3 * DAY, 600);
    // 4 por cada 1000 dias de sonda (Nicolle 2014)
    expect(riesgo('itu_sonda')).toBeCloseTo(0.004, 5);
    // 10 por cada 1000 dias de ARM (Papazian 2020)
    expect(riesgo('nav')).toBeCloseTo(0.010, 5);
  });

  it('sube con la sedación profunda y con el bloqueo neuromuscular', () => {
    run(3 * DAY, 600);
    const base = riesgo('nav');
    usePharmacologyStore.getState().updateSystemicEffects({
      ...usePharmacologyStore.getState().systemicEffects, sedation: 0.8,
    });
    run(600, 600);
    expect(riesgo('nav')).toBeCloseTo(base * 1.6, 5);
  });

  it('se duplica con el catéter femoral', () => {
    run(3 * DAY, 600);
    const yugular = riesgo('bacteriemia_cvc');
    usePatientStore.getState().setProcedure('centralSite', 'femoral');
    run(600, 600);
    expect(riesgo('bacteriemia_cvc')).toBeCloseTo(yugular * 2, 6);
  });

  it('cae a la cuarta parte con protección gástrica', () => {
    run(3 * DAY, 600);
    const sinProfilaxis = riesgo('hemorragia_digestiva');
    usePharmacologyStore.getState().addBolusHistory(
      'pantoprazole', 40, useTimeStore.getState().simulatedElapsed, 'iv');
    run(600, 600);
    expect(riesgo('hemorragia_digestiva')).toBeCloseTo(sinProfilaxis * 0.25, 6);
  });

  it('la colitis no corre riesgo sin antibióticos de amplio espectro', () => {
    run(6 * DAY, 600);
    expect(riesgo('colitis_cdiff')).toBe(0);
  });

  it('la colitis empieza a correr riesgo recién pasados los tres días de antibiótico', () => {
    conAntibiotico('pip_tazo');
    run(2 * DAY, 600);
    expect(riesgo('colitis_cdiff')).toBe(0);
    run(2 * DAY, 600);
    // 1.5 por cada 1000 dias de antibiotico de amplio espectro
    expect(riesgo('colitis_cdiff')).toBeCloseTo(0.0015, 6);
  });

  it('la colitis sube con las clases de mayor riesgo y con el inhibidor de bomba', () => {
    conAntibiotico('pip_tazo');
    run(4 * DAY, 600);
    const base = riesgo('colitis_cdiff');
    conAntibiotico('meropenem');
    run(600, 600);
    // clase de alto riesgo x1.6 y dos de amplio espectro a la vez x1.3
    expect(riesgo('colitis_cdiff')).toBeCloseTo(base * 1.6 * 1.3, 6);
    usePharmacologyStore.getState().addBolusHistory(
      'pantoprazole', 40, useTimeStore.getState().simulatedElapsed, 'iv');
    run(600, 600);
    expect(riesgo('colitis_cdiff')).toBeCloseTo(base * 1.6 * 1.3 * 1.4, 6);
  });

  it('vuelve a cero cuando se retira el dispositivo', () => {
    run(3 * DAY, 600);
    expect(riesgo('itu_sonda')).toBeGreaterThan(0);
    usePatientStore.getState().setProcedure('urinaryCatheter', false);
    run(600, 600);
    expect(riesgo('itu_sonda')).toBe(0);
  });
});

describe('el sorteo', () => {
  beforeEach(() => { pacienteEnUci(); });

  it('no sortea nada con el sorteo apagado, por larga que sea la estadía', () => {
    comp().setEnabled(false);
    run(20 * DAY, 600);
    expect(comp().active).toHaveLength(0);
  });

  it('deja que la mayoría de las estadías de veinte días terminen sin complicación', () => {
    let conComplicacion = 0;
    const corridas = 40;
    for (let i = 0; i < corridas; i++) {
      pacienteEnUci();
      comp().setEnabled(true);
      seedAll(1000 + i);
      run(20 * DAY, 900);
      if (comp().active.length > 0) conComplicacion++;
    }
    // Con las tasas de la literatura, una estadia larga bien llevada se
    // complica a veces y la mayoria de las veces no.
    expect(conComplicacion).toBeGreaterThan(0);
    expect(conComplicacion / corridas).toBeLessThan(0.6);
  });

  it('con el multiplicador alto del docente la complicación aparece en la clase', () => {
    comp().setEnabled(true);
    comp().setRateMultiplier(15);
    seedAll(77);
    run(6 * DAY, 600);
    expect(comp().active.length).toBeGreaterThan(0);
  });
});

describe('el curso de una complicación', () => {
  beforeEach(() => { pacienteEnUci(); });

  it('incuba antes de dar la cara', () => {
    const now = useTimeStore.getState().simulatedElapsed;
    comp().addComplication({
      id: 'itu_sonda', startedAtS: now, manifestAtS: now + 8 * H, phase: 'incubando',
      severity: 0, pathogenId: 'ecoli_wild', pathogenVisible: false,
      treatedAtS: null, acknowledged: false,
    });
    run(4 * H);
    expect(activa('itu_sonda')?.phase).toBe('incubando');
    expect(comp().alert).toBeNull();
    run(6 * H);
    expect(activa('itu_sonda')?.phase).not.toBe('incubando');
  });

  it('al dar la cara avisa, hace fiebre y enciende la sepsis', () => {
    inyectar('itu_sonda', 'ecoli_wild');
    run(2 * H);
    expect(comp().alert?.id).toBe('itu_sonda');
    expect(usePathologyStore.getState().sepsis.isActive).toBe(true);
    expect(usePatientStore.getState().tempOffsets['patologia']).toBeGreaterThan(0.4);
  });

  it('empeora sola si nadie la trata', () => {
    inyectar('itu_sonda', 'ecoli_wild');
    run(2 * H);
    const alPrincipio = activa('itu_sonda')!.severity;
    run(2 * DAY);
    expect(activa('itu_sonda')!.severity).toBeGreaterThan(alPrincipio);
  });

  it('cede con un antibiótico que cubre al germen y se resuelve', () => {
    inyectar('bacteriemia_cvc', 'kpneumo_esbl');
    run(2 * H);
    const alPrincipio = activa('bacteriemia_cvc')!.severity;
    useMicrobiologyStore.getState().startAntibiotic(
      'meropenem', useTimeStore.getState().simulatedElapsed);
    run(12 * H);
    expect(activa('bacteriemia_cvc')!.severity).toBeLessThan(alPrincipio);
    run(3 * DAY);
    expect(activa('bacteriemia_cvc')!.phase).toBe('resuelta');
  });

  it('no cede con un antibiótico al que el germen es resistente', () => {
    inyectar('bacteriemia_cvc', 'kpneumo_esbl');
    run(2 * H);
    const alPrincipio = activa('bacteriemia_cvc')!.severity;
    // Ceftriaxona contra una BLEE: el error clasico.
    useMicrobiologyStore.getState().startAntibiotic(
      'ceftriaxone', useTimeStore.getState().simulatedElapsed);
    run(24 * H);
    expect(activa('bacteriemia_cvc')!.severity).toBeGreaterThan(alPrincipio);
  });

  it('la neumonía asociada al respirador empeora la oxigenación y la devuelve al resolverse', () => {
    inyectar('nav', 'kpneumo_esbl');
    run(6 * H);
    expect(usePathologyStore.getState().extraShuntFraction).toBeGreaterThan(0);
    expect(usePathologyStore.getState().pneumonia.isActive).toBe(true);

    useMicrobiologyStore.getState().startAntibiotic(
      'meropenem', useTimeStore.getState().simulatedElapsed);
    run(4 * DAY);
    expect(activa('nav')!.phase).toBe('resuelta');
    expect(usePathologyStore.getState().extraShuntFraction).toBe(0);
  });

  it('la hemorragia digestiva sangra hasta que se protege el estómago', () => {
    inyectar('hemorragia_digestiva', null);
    run(2 * H);
    expect(usePatientStore.getState().hemorrhageRate).toBeGreaterThan(0);

    // Como en un sangrado de verdad: bolo y despues infusion, no una sola dosis.
    usePharmacologyStore.getState().setInfusionRate('pantoprazole', 8);
    run(3 * DAY);
    expect(activa('hemorragia_digestiva')!.phase).toBe('resuelta');
    expect(usePatientStore.getState().hemorrhageRate).toBe(0);
  });

  it('retirar el catéter acelera la mejoría del foco', () => {
    const correr = (sacarCateter: boolean) => {
      pacienteEnUci();
      inyectar('bacteriemia_cvc', 'kpneumo_esbl');
      run(2 * H);
      useMicrobiologyStore.getState().startAntibiotic(
        'meropenem', useTimeStore.getState().simulatedElapsed);
      if (sacarCateter) usePatientStore.getState().setProcedure('centralLine', false);
      run(12 * H);
      return activa('bacteriemia_cvc')!.severity;
    };
    const conCateter = correr(false);
    const sinCateter = correr(true);
    expect(sinCateter).toBeLessThan(conCateter);
  });

  it('el germen de la complicación es el que van a mostrar los cultivos si no había otro', () => {
    inyectar('itu_sonda', 'ecoli_wild');
    run(2 * H);
    expect(useMicrobiologyStore.getState().hiddenPathogenId).toBe('ecoli_wild');
    expect(activa('itu_sonda')!.pathogenVisible).toBe(true);
  });

  it('la colitis no le inventa un germen al caso ni se lo pisa', () => {
    inyectar('colitis_cdiff', 'cdifficile');
    runConMicro(6 * H);
    expect(activa('colitis_cdiff')!.phase).not.toBe('incubando');
    expect(usePathologyStore.getState().sepsis.isActive).toBe(true);
    // La sepsis de la colitis no le asigna germen al caso: su diagnostico es la
    // toxina, y un germen en el slot apareceria en los cultivos como el foco.
    expect(useMicrobiologyStore.getState().hiddenPathogenId).toBeNull();
    expect(activa('colitis_cdiff')!.pathogenVisible).toBe(false);
  });

  it('la toxina en materia fecal sale positiva solo si hay colitis', () => {
    // Sin colitis: negativa.
    useMicrobiologyStore.getState().orderCulture(
      'stool_cdiff', useTimeStore.getState().simulatedElapsed);
    runConMicro(5 * H);
    const sinColitis = useMicrobiologyStore.getState().cultures
      .find(c => c.siteType === 'stool_cdiff');
    expect(sinColitis?.result?.isPositive).toBe(false);

    // Con colitis: positiva y con el germen nombrado.
    inyectar('colitis_cdiff', 'cdifficile');
    runConMicro(2 * H);
    useMicrobiologyStore.getState().orderCulture(
      'stool_cdiff', useTimeStore.getState().simulatedElapsed);
    runConMicro(5 * H);
    const conColitis = [...useMicrobiologyStore.getState().cultures]
      .reverse().find(c => c.siteType === 'stool_cdiff');
    expect(conColitis?.result?.isPositive).toBe(true);
    expect(conColitis?.result?.pathogenId).toBe('cdifficile');
  });

  it('la colitis cede con vancomicina oral y no con la intravenosa', () => {
    const correr = (atb: string) => {
      pacienteEnUci();
      inyectar('colitis_cdiff', 'cdifficile');
      run(2 * H);
      const alPrincipio = activa('colitis_cdiff')!.severity;
      useMicrobiologyStore.getState().startAntibiotic(
        atb, useTimeStore.getState().simulatedElapsed);
      run(24 * H);
      return activa('colitis_cdiff')!.severity - alPrincipio;
    };
    // La vancomicina intravenosa no llega a la luz del colon: sigue empeorando.
    expect(correr('vancomycin')).toBeGreaterThan(0);
    // La oral es la primera linea: cede.
    expect(correr('vancomycin_oral')).toBeLessThan(0);
  });

  it('la colitis hace menos fiebre que una infección del mismo tamaño', () => {
    inyectar('colitis_cdiff', 'cdifficile');
    run(8 * H);
    const sevColitis = activa('colitis_cdiff')!.severity;
    const fiebreColitis = usePatientStore.getState().tempOffsets['patologia'];

    pacienteEnUci();
    inyectar('itu_sonda', 'ecoli_wild');
    run(8 * H);
    const sevItu = activa('itu_sonda')!.severity;
    const fiebreItu = usePatientStore.getState().tempOffsets['patologia'];

    expect(fiebreColitis).toBeGreaterThan(0);
    expect(fiebreColitis / sevColitis).toBeLessThan(fiebreItu / sevItu);
  });

  it('suspender el antibiótico acelera la mejoría de la colitis', () => {
    const correr = (suspender: boolean) => {
      pacienteEnUci();
      conAntibiotico('meropenem');
      inyectar('colitis_cdiff', 'cdifficile');
      run(2 * H);
      useMicrobiologyStore.getState().startAntibiotic(
        'vancomycin_oral', useTimeStore.getState().simulatedElapsed);
      if (suspender) useMicrobiologyStore.getState().stopAntibiotic('meropenem');
      run(12 * H);
      return activa('colitis_cdiff')!.severity;
    };
    const siguiendo = correr(false);
    const suspendido = correr(true);
    expect(suspendido).toBeLessThan(siguiendo);
  });

  it('no le pisa el germen al que ya traía el caso desde el ingreso', () => {
    useMicrobiologyStore.getState().assignPathogen('spneumo');
    inyectar('nav', 'paeru_mdr');
    run(2 * H);
    expect(useMicrobiologyStore.getState().hiddenPathogenId).toBe('spneumo');
    expect(activa('nav')!.pathogenVisible).toBe(false);
  });
});
