// tests/unit/nibpCaseReset.spec.ts
//
// La medida del manguito sobrevivia al cambio de caso: el monitor marcaba
// 120/80 (93) —las constantes por defecto, tomadas antes de cargar ningun
// caso— durante todo el caso siguiente, mientras la presion real iba por otro
// sitio. applyScenario reiniciaba las vitales pero no los procedimientos.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore } from '../../src/store/usePatientStore';

beforeEach(() => {
  usePatientStore.getState().resetProcedures();
});

describe('la PANI no cruza de un caso al siguiente', () => {
  it('reiniciar los procedimientos borra la ultima medida', () => {
    usePatientStore.getState().captureNIBPSample({
      systolicBP: 120, diastolicBP: 80, meanArterialPressure: 93,
      capturedAtSimS: 4210,
    });
    expect(usePatientStore.getState().procedures.nibp.lastSample).not.toBeNull();

    usePatientStore.getState().resetProcedures();
    expect(usePatientStore.getState().procedures.nibp.lastSample).toBeNull();
  });

  it('y tampoco deja puesta la via arterial ni el monitor de PIC del caso anterior', () => {
    usePatientStore.getState().setProcedure('arterialLine', true);
    usePatientStore.getState().setProcedure('picMonitor', true);

    usePatientStore.getState().resetProcedures();
    const p = usePatientStore.getState().procedures;
    expect(p.arterialLine).toBe(false);
    expect(p.picMonitor).toBe(false);
    // La sonda vesical es el estandar de la UCI y sigue puesta a proposito.
    expect(p.urinaryCatheter).toBe(true);
  });
});
