// tests/integration/airwayPressureSmoothing.spec.ts
//
// La presion de via aerea que CardiovascularEngine usa para el retorno venoso
// entra promediada en el tiempo (TAU_AIRWAY_S), no respiracion a respiracion.
// El ventilador publica la Pmean de la ULTIMA respiracion y, con disparos del
// paciente, alterna entre ~9 y ~23 cmH2O de una respiracion a la siguiente;
// leida cruda, cada cambio movia el volumen sistolico un 40 % y la PAM saltaba
// 45 mmHg entre dos segundos consecutivos.
//
// Tambien se cubre aqui el reset del ventilador al cargar un caso: sus ajustes
// se aplican por merge parcial, asi que sin reset un caso nuevo heredaba FiO2,
// PEEP, modo y las presiones medidas del caso anterior, que son justamente las
// que entran al retorno venoso.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore } from '../../src/store/usePatientStore';
import { CardiovascularEngine } from '../../src/core/CardiovascularEngine';
import { resetEngines } from '../helpers/dtBisectHarness';

const DT = 1 / 240;

/** Corre el motor cardiovascular `seconds` segundos simulados y devuelve la
 *  PAM maxima y minima vistas una vez por segundo. */
function runAndSample(seconds: number, perSecond?: (s: number) => void): number[] {
  const maps: number[] = [];
  for (let s = 0; s < seconds; s++) {
    perSecond?.(s);
    for (let i = 0; i < Math.round(1 / DT); i++) {
      CardiovascularEngine.getInstance().updateHemodynamics(DT);
    }
    maps.push(usePatientStore.getState().vitals.meanArterialPressure);
  }
  return maps;
}

function setBreath(pMean: number, pPlat: number): void {
  const pat = usePatientStore.getState();
  pat.applyVentOutputs({
    fio2Effective: 0.4, pPeak: pPlat + 4, pPlateau: pPlat,
    pMean, autoPEEP: 0, minuteVentilation: 7,
  });
  pat.updateVitals({ pplat: pPlat, meanAirwayPressure: pMean });
}

describe('Presion de via aerea promediada hacia el retorno venoso', () => {
  beforeEach(() => {
    resetEngines();
    usePatientStore.getState().setVentilatorConnected(true);
  });

  it('una Pmean que alterna entre respiraciones no hace saltar la PAM', () => {
    setBreath(11, 33);
    runAndSample(60);   // estabilizar

    // Alternancia respiracion a respiracion, como la que produce el disparo
    // del paciente: 4 s a 11 cmH2O, 4 s a 23, repetido.
    const maps = runAndSample(40, (s) => setBreath(s % 8 < 4 ? 11 : 23, s % 8 < 4 ? 33 : 38));

    let maxJump = 0;
    for (let i = 1; i < maps.length; i++) {
      maxJump = Math.max(maxJump, Math.abs(maps[i] - maps[i - 1]));
    }
    // Antes del promediado el salto de un segundo al siguiente pasaba de
    // 30 mmHg; el ruido de medicion de la FC (+/-1 lpm) deja un residuo chico.
    expect(maxJump).toBeLessThan(8);
  });

  it('un cambio sostenido de la presion media si llega al retorno venoso', () => {
    setBreath(8, 20);
    const base = runAndSample(90).at(-1)!;

    setBreath(26, 40);
    const after = runAndSample(90).at(-1)!;

    // Subir la presion media sostenida reduce el retorno venoso: la PAM baja.
    expect(after).toBeLessThan(base - 5);
  });

  it('resetVentilator devuelve los ajustes y las presiones medidas de fabrica', () => {
    const pat = usePatientStore.getState();
    pat.setVentilatorSettings({ mode: 'PCV', fio2: 1.0, peep: 14, vt: 380, setRR: 28 });
    setBreath(24, 36);

    usePatientStore.getState().resetVentilator();

    const vent = usePatientStore.getState().ventilator;
    expect(vent.fio2).toBe(0.40);
    expect(vent.peep).toBe(5);
    expect(vent.setRR).toBe(14);
    expect(vent.mode).toBe('VC-AC');
    expect(vent.pMean).toBe(0);
    expect(vent.pPlateau).toBe(0);
  });
});
