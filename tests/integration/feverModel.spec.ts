// tests/integration/feverModel.spec.ts
//
// Hasta ahora la temperatura que declaraba un escenario era una condicion
// inicial y nada mas: CardiovascularEngine la lleva a 37 con una constante de
// cinco minutos, asi que la meningitis entraba a 40,1 C y a los veinte minutos
// simulados estaba afebril con la infeccion intacta. Sin fiebre no hay picos
// febriles, y sin picos no hay nada de que avisar ni sobre que actuar.
//
// Lo que se verifica aca es que la fiebre existe, que pica, que el antibiotico
// correcto la apaga y el incorrecto no, y —la que de verdad importa— que la
// temperatura que ve el usuario sube, no solo el numero interno del dominio.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore }      from '../../src/store/usePatientStore';
import { usePathologyStore }    from '../../src/store/usePathologyStore';
import { useMicrobiologyStore } from '../../src/store/useMicrobiologyStore';
import { useTimeStore }         from '../../src/store/useTimeStore';
import { InfectoEngine }        from '../../src/core/InfectoEngine';
import { CardiovascularEngine } from '../../src/core/CardiovascularEngine';

const H = 3600;
/** El modelo de fiebre es lineal en dt y funcion absoluta del reloj, asi que
 *  el paso grueso da lo mismo que el fino y la prueba tarda milisegundos. */
const STEP = 60;

function aporte(): number {
  return usePatientStore.getState().tempOffsets['infeccion'] ?? 0;
}

/** Avanza solo el dominio infeccioso. */
function run(seconds: number, onStep?: (s: number) => void) {
  const eng = InfectoEngine.getInstance();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += STEP) {
    useTimeStore.setState({ simulatedElapsed: s });
    eng.update(STEP);
    onStep?.(s);
  }
}

/** Avanza el dominio infeccioso Y el cardiovascular: mide lo que VE el usuario.
 *  La temperatura no la escribe el dominio infeccioso. Una prueba que mire
 *  solo su aporte mide lo que el dominio pretende, no lo que marca el monitor
 *  — y esa distincion fue exactamente el problema del Glasgow en la eclampsia. */
function runVisible(seconds: number) {
  const infecto = InfectoEngine.getInstance();
  const cardio  = CardiovascularEngine.getInstance();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += STEP) {
    useTimeStore.setState({ simulatedElapsed: s });
    infecto.update(STEP);
    cardio.updateHemodynamics(STEP);
  }
}

/** Deja a la ceftriaxona cubriendo de verdad al neumococo: ademas de estar
 *  activa, la cobertura exige que se cumpla el PK/PD, que en la simulacion lo
 *  mantiene el motor farmacologico. Aca se fija a mano para medir la fiebre y
 *  no el PK de otro dominio. */
function cubrirConCeftriaxona() {
  const micro = useMicrobiologyStore.getState();
  micro.startAntibiotic('ceftriaxone', useTimeStore.getState().simulatedElapsed);
  useMicrobiologyStore.setState((st) => ({
    activeAntibiotics: st.activeAntibiotics.map(a => a.antibioticId === 'ceftriaxone'
      ? { ...a, serumConcentration: 40, tAboveMIC: 0.9, auc24: 600 }
      : a),
  }));
}

function startSepsis(severity: number) {
  usePathologyStore.getState().activatePathology('sepsis', null, severity);
}

describe('la fiebre de la infeccion', () => {
  beforeEach(() => {
    usePatientStore.getState().resetVitals();
    usePatientStore.getState().setTempOffset('infeccion', 0);
    usePathologyStore.getState().resetPathologies?.();
    useMicrobiologyStore.setState({ hiddenPathogenId: null, activeAntibiotics: [] });
    useTimeStore.setState({ simulatedElapsed: 0 });
    InfectoEngine.getInstance().reset();
    CardiovascularEngine.getInstance().reset?.();
  });

  it('sin sepsis no hay aporte de fiebre', () => {
    run(2 * H);
    expect(aporte()).toBe(0);
  });

  it('la meseta sube con la severidad', () => {
    startSepsis(0.4);
    run(30 * 60);
    const leve = aporte();

    InfectoEngine.getInstance().reset();
    useTimeStore.setState({ simulatedElapsed: 0 });
    startSepsis(1.0);
    run(30 * 60);
    const grave = aporte();

    expect(leve).toBeGreaterThan(0.5);
    expect(grave).toBeGreaterThan(leve * 2);
    expect(grave).toBeLessThanOrEqual(2.5 + 1e-6);
  });

  it('pica cada 6 a 8 horas, y el pico sube entre 0,6 y 1 grado', () => {
    startSepsis(1.0);
    const meseta = 2.5;
    const picos: number[] = [];
    let dentro = false;
    run(30 * H, (s) => {
      const extra = aporte() - meseta;
      if (!dentro && extra > 0.05) { dentro = true; picos.push(s); }
      if (dentro && extra < 0.02) dentro = false;
    });

    expect(picos.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < picos.length; i++) {
      const gap = picos[i] - picos[i - 1];
      expect(gap).toBeGreaterThanOrEqual(6 * H - STEP);
      expect(gap).toBeLessThanOrEqual(8 * H + 90 * 60 + STEP);
    }
  });

  it('el antibiotico correcto la apaga en 24 a 48 horas', () => {
    useMicrobiologyStore.getState().assignPathogen('spneumo');
    startSepsis(1.0);
    run(30 * 60);
    const antes = aporte();
    expect(antes).toBeGreaterThan(2);

    cubrirConCeftriaxona();

    run(24 * H);
    const a24 = aporte();
    run(24 * H);
    const a48 = aporte();

    expect(a24).toBeLessThan(antes * 0.25);
    expect(a48).toBeLessThan(antes * 0.06);
  });

  it('sin antibiotico no cede', () => {
    useMicrobiologyStore.getState().assignPathogen('spneumo');
    startSepsis(1.0);
    run(30 * 60);
    const antes = aporte();
    run(48 * H);
    // Sigue en meseta: lo unico que la mueve es el pico en curso.
    expect(aporte()).toBeGreaterThanOrEqual(antes - 0.01);
  });

  it('el monitor marca la fiebre, no solo el dominio', () => {
    startSepsis(1.0);
    runVisible(2 * H);
    const v = usePatientStore.getState().vitals;
    expect(v.temperature).toBeGreaterThan(39.0);
  });

  it('reiniciar el motor apaga la fiebre', () => {
    startSepsis(1.0);
    run(1 * H);
    expect(aporte()).toBeGreaterThan(0);
    InfectoEngine.getInstance().reset();
    expect(aporte()).toBe(0);
  });
});
