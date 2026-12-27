// tests/integration/thermoEngine.spec.ts
//
// La temperatura que declaraba un escenario era una condicion inicial y nada
// mas: CardiovascularEngine la lleva a 37 en una escritura absoluta cada tick,
// asi que a los veinte minutos simulados la meningitis estaba afebril con la
// infeccion intacta, y la hipotermia terapeutica del post-paro se habia ido
// sola. De los 121 escenarios, 40 declaran fiebre y 6 hipotermia.
//
// Lo que se verifica aca es que cada etiologia se comporta como la enfermedad
// que la produce, que es lo que el alumno tiene que aprender a distinguir: la
// infecciosa pica y cede con el antibiotico correcto, la central es una meseta
// que no cede, la inflamatoria se va sola a las 48 h, la hipotermia se
// sostiene, y un caso declarado afebril no se vuelve febril porque el modelo
// calcule que deberia serlo.

import { describe, it, expect } from 'vitest';
import { usePatientStore }      from '../../src/store/usePatientStore';
import { usePathologyStore }    from '../../src/store/usePathologyStore';
import { useMicrobiologyStore } from '../../src/store/useMicrobiologyStore';
import { useTimeStore }         from '../../src/store/useTimeStore';
import { ThermoEngine }         from '../../src/core/ThermoEngine';
import { InfectoEngine }        from '../../src/core/InfectoEngine';
import { CardiovascularEngine } from '../../src/core/CardiovascularEngine';

const H = 3600;
/** El modelo es lineal en dt y funcion del reloj, asi que el paso grueso da lo
 *  mismo que el fino y la prueba tarda milisegundos en vez de minutos. */
const STEP = 60;

function aporte(): number {
  return usePatientStore.getState().tempOffsets['patologia'] ?? 0;
}

function run(seconds: number, onStep?: (s: number) => void) {
  const thermo  = ThermoEngine.getInstance();
  const infecto = InfectoEngine.getInstance();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += STEP) {
    useTimeStore.setState({ simulatedElapsed: s });
    infecto.update(STEP);
    thermo.update(STEP);
    onStep?.(s);
  }
}

/** Avanza tambien el motor cardiovascular: mide lo que marca el monitor, no lo
 *  que el dominio pretende. Esa distincion fue la que costo cara en la
 *  eclampsia, donde el Glasgow que escribia el dominio lo pisaba NeuroEngine. */
function runVisible(seconds: number) {
  const thermo  = ThermoEngine.getInstance();
  const infecto = InfectoEngine.getInstance();
  const cardio  = CardiovascularEngine.getInstance();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += STEP) {
    useTimeStore.setState({ simulatedElapsed: s });
    infecto.update(STEP);
    thermo.update(STEP);
    cardio.updateHemodynamics(STEP);
  }
}

/** Monta un caso: temperatura declarada por el escenario y patologias activas. */
function caso(tempDeclarada: number, activar: () => void) {
  usePathologyStore.getState().resetAllPathologies();
  usePatientStore.getState().resetVitals();
  usePatientStore.getState().setTempOffset('patologia', 0);
  usePatientStore.getState().setTempOffset('antipiretico', 0);
  useMicrobiologyStore.setState({ hiddenPathogenId: null, activeAntibiotics: [] });
  useTimeStore.setState({ simulatedElapsed: 0 });
  InfectoEngine.getInstance().reset();
  ThermoEngine.getInstance().reset();
  activar();
  usePatientStore.getState().updateVitals({ temperature: tempDeclarada });
}

/** Deja al antibiotico cubriendo de verdad: la cobertura exige PK/PD cumplido,
 *  que en la simulacion mantiene el motor farmacologico. Aca se fija a mano
 *  para medir la fiebre y no el PK de otro dominio. */
function cubrir(atb = 'ceftriaxone') {
  useMicrobiologyStore.getState().startAntibiotic(atb, useTimeStore.getState().simulatedElapsed);
  useMicrobiologyStore.setState((st) => ({
    activeAntibiotics: st.activeAntibiotics.map(a => a.antibioticId === atb
      ? { ...a, serumConcentration: 40, tAboveMIC: 0.9, auc24: 600 }
      : a),
  }));
}

const path = () => usePathologyStore.getState();

describe('de donde sale la fiebre de cada caso', () => {
  it('una meningitis sigue febril a la hora, no en 37', () => {
    caso(40.1, () => {
      path().activatePathology('neuroCritical', 'meningitis_bacteriana', 0.3);
      path().activatePathology('sepsis', null, 0.23);
    });
    run(1 * H);
    expect(ThermoEngine.getInstance().getState().etiology).toBe('infecciosa');
    expect(37 + aporte()).toBeGreaterThan(38.0);
  });

  it('la punta de ingreso baja hasta la meseta, no se desvanece', () => {
    caso(40.1, () => path().activatePathology('sepsis', null, 0.5));
    run(STEP);
    const alEmpezar = 37 + aporte();
    run(6 * H);
    const despues = 37 + aporte();
    expect(alEmpezar).toBeGreaterThan(39.5);
    expect(despues).toBeLessThan(alEmpezar);
    expect(despues).toBeGreaterThan(38.0);
  });

  it('la fiebre infecciosa pica; la central no', () => {
    caso(39.5, () => path().activatePathology('sepsis', null, 1.0));
    let maxInf = 0, minInf = 9;
    run(24 * H, () => { maxInf = Math.max(maxInf, aporte()); minInf = Math.min(minInf, aporte()); });
    expect(maxInf - minInf).toBeGreaterThan(0.4);

    caso(38.6, () => path().activatePathology('neuroCritical', 'status_epilepticus', 0.6));
    let maxCen = 0, minCen = 9;
    run(24 * H, (s) => {
      if (s < 2 * H) return;           // deja que llegue a su meseta
      maxCen = Math.max(maxCen, aporte()); minCen = Math.min(minCen, aporte());
    });
    expect(ThermoEngine.getInstance().getState().etiology).toBe('central');
    expect(maxCen - minCen).toBeLessThan(0.05);
  });

  it('la fiebre central se sostiene en lo que declara el caso', () => {
    // El escenario coloca al paciente en el momento de su enfermedad: una HSA
    // declarada a 38,1 ya esta en su fiebre central, y ahi se queda.
    caso(38.1, () => path().activatePathology('neuroCritical', 'sah', 0.5));
    run(5 * 60);
    const alRato = 37 + aporte();
    run(24 * H);
    const alDiaSiguiente = 37 + aporte();
    expect(alRato).toBeGreaterThan(37.9);
    expect(Math.abs(alDiaSiguiente - alRato)).toBeLessThan(0.1);
  });

  it('el antibiotico correcto apaga la infecciosa; la central no se entera', () => {
    caso(39.5, () => path().activatePathology('sepsis', null, 1.0));
    useMicrobiologyStore.getState().assignPathogen('spneumo');
    run(30 * 60);
    const antes = aporte();
    cubrir();
    run(48 * H);
    expect(aporte()).toBeLessThan(antes * 0.1);

    caso(38.6, () => path().activatePathology('neuroCritical', 'tce_grave', 0.6));
    useMicrobiologyStore.getState().assignPathogen('spneumo');
    run(6 * H);
    const central = aporte();
    cubrir();
    run(48 * H);
    expect(aporte()).toBeGreaterThan(central * 0.9);
  });

  it('la febricula del politrauma se va sola a las 48 horas', () => {
    caso(38.2, () => path().activatePathology('polytrauma', 'tce_torax_abdomen', 0.5));
    run(24 * H);
    const aDia1 = aporte();
    run(72 * H);
    const aDia4 = aporte();
    expect(ThermoEngine.getInstance().getState().etiology).toBe('inflamatoria');
    expect(aDia1).toBeGreaterThan(0.5);
    expect(aDia4).toBeLessThan(aDia1 * 0.2);
  });

  it('un caso con sepsis declarado afebril no se vuelve febril', () => {
    // Hay seis asi entre los 121 escenarios, dos de ellos infartos en shock.
    caso(36.8, () => {
      path().activatePathology('cardio', 'iam_stemi_anterior', 0.6);
      path().activatePathology('sepsis', null, 0.5);
    });
    run(24 * H);
    // No se le inventa fiebre: el aporte se queda en lo declarado y converge a
    // cero, nunca por encima.
    expect(aporte()).toBeLessThan(0.05);
    expect(37 + aporte()).toBeLessThan(37.1);
  });

  it('la hipotermia terapeutica del post-paro se sostiene', () => {
    caso(35.2, () => {
      path().activatePathology('neuroCritical', 'anoxia', 0.6);
      path().activatePathology('cardio', 'post_cardiac_arrest', 0.5);
    });
    run(6 * H);
    expect(ThermoEngine.getInstance().getState().etiology).toBe('hipotermia');
    expect(37 + aporte()).toBeLessThan(36.0);
  });

  it('el mixedema no se calienta solo', () => {
    caso(32.4, () => path().activatePathology('endocrine', 'coma_mixedematoso', 0.7));
    run(24 * H);
    expect(37 + aporte()).toBeLessThan(33.0);
  });

  it('la tormenta tiroidea llega a hipertermia', () => {
    caso(40.5, () => path().activatePathology('endocrine', 'tormenta_tiroidea', 0.9));
    run(2 * H);
    expect(ThermoEngine.getInstance().getState().etiology).toBe('hipermetabolica');
    expect(37 + aporte()).toBeGreaterThan(39.5);
  });

  it('el antipiretico baja la infecciosa y apenas toca la central', () => {
    caso(39.5, () => path().activatePathology('sepsis', null, 1.0));
    run(2 * H);
    const infSin = aporte();
    usePatientStore.getState().setTempOffset('antipiretico', -1.0);
    run(STEP);
    const infCon = aporte();

    caso(38.6, () => path().activatePathology('neuroCritical', 'tce_grave', 0.6));
    run(12 * H);
    const cenSin = aporte();
    usePatientStore.getState().setTempOffset('antipiretico', -1.0);
    run(STEP);
    const cenCon = aporte();

    expect(infSin - infCon).toBeGreaterThan(0.8);
    expect(cenSin - cenCon).toBeLessThan(0.4);
  });

  it('el monitor marca la fiebre, no solo el dominio', () => {
    caso(39.5, () => path().activatePathology('sepsis', null, 1.0));
    runVisible(2 * H);
    expect(usePatientStore.getState().vitals.temperature).toBeGreaterThan(38.5);
  });

  it('sin patologia que la explique no hay fiebre', () => {
    caso(36.8, () => { /* paciente sin nada activo */ });
    run(12 * H);
    expect(Math.abs(aporte())).toBeLessThan(0.05);
  });
});
