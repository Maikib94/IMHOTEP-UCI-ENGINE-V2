// tests/integration/dailyLabCycle.spec.ts
//
// El control diario es el latido de una UCI: la guardia pide a medianoche lo
// que quiere para la manana, la sangre se extrae de madrugada y el resultado
// esta antes del pase. Lo que se verifica aca es ese ciclo, y sobre todo que
// no deje al paciente sin control cuando el alumno no contesta — una pantalla
// sin resultados se leeria como una falla del simulador, no como una leccion.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore } from '../../src/store/usePatientStore';
import { useTimeStore }    from '../../src/store/useTimeStore';
import { LabEngine }       from '../../src/core/LabEngine';

const H = 3600;
const DAY = 86400;

/** Pone el reloj simulado en un instante y deja que el motor reaccione. */
function clockAt(simS: number) {
  useTimeStore.setState({ simulatedElapsed: simS });
  LabEngine.getInstance().update();
}

function req() { return usePatientStore.getState().dailyLabRequest; }
function orders() { return usePatientStore.getState().labOrders; }

describe('control diario de laboratorio', () => {
  beforeEach(() => {
    usePatientStore.getState().clearLabOrders();
    usePatientStore.setState({ instantResults: false, labTurnaroundFactor: 1.0 });
    useTimeStore.setState({ simulatedElapsed: 0 });
  });

  it('el primer dia no pide control: lo cubre la rutina de ingreso', () => {
    clockAt(0);
    expect(req()).toBeNull();
    clockAt(12 * H);
    expect(req()).toBeNull();
  });

  it('a medianoche del dia 2 llega el pedido, con el panel estandar marcado', () => {
    clockAt(DAY);
    const r = req();
    expect(r).not.toBeNull();
    expect(r!.day).toBe(2);
    expect(r!.state).toBe('pendiente');
    expect(r!.selected).toEqual([...LabEngine.DAILY_PANEL]);
    // Todavia no se extrajo nada.
    expect(orders()).toHaveLength(0);
  });

  it('lo que confirma el alumno vuelve junto a las 8, no segun el turnaround', () => {
    clockAt(DAY);
    const store = usePatientStore.getState();
    // Saca la coagulacion y agrega PCR.
    store.toggleDailyLabType('coag');
    store.toggleDailyLabType('crp');
    LabEngine.getInstance().confirmDailyLabRequest();

    expect(req()!.state).toBe('confirmado');
    const tipos = orders().map(o => o.type);
    expect(tipos).not.toContain('coag');
    expect(tipos).toContain('crp');
    expect(tipos).toContain('cbc');

    const ochoDeLaManana = DAY + 8 * H;
    orders().forEach(o => expect(o.readyAt).toBe(ochoDeLaManana));

    // A las 7 no hay nada; a las 8 estan todos.
    clockAt(DAY + 7 * H);
    expect(orders().every(o => o.result === null)).toBe(true);
    clockAt(ochoDeLaManana);
    expect(orders().every(o => o.result !== null)).toBe(true);
  });

  it('si nadie contesta, a las 6 se saca el panel estandar igual', () => {
    clockAt(DAY);
    // El alumno empieza a tildar y se olvida: deja solo el hemograma.
    const store = usePatientStore.getState();
    LabEngine.DAILY_PANEL.filter(t => t !== 'cbc').forEach(t => store.toggleDailyLabType(t));
    expect(req()!.selected).toEqual(['cbc']);

    clockAt(DAY + 6 * H);
    expect(req()!.state).toBe('automatico');
    // Sale el panel estandar completo, no lo que quedo a medio tildar.
    const tipos = orders().map(o => o.type).sort();
    expect(tipos).toEqual([...LabEngine.DAILY_PANEL].sort());
    orders().forEach(o => expect(o.readyAt).toBe(DAY + 8 * H));
  });

  it('cada dia trae su propio pedido', () => {
    clockAt(DAY);
    expect(req()!.day).toBe(2);
    clockAt(DAY + 6 * H);          // se saca solo
    clockAt(2 * DAY);              // medianoche del dia 3
    expect(req()!.day).toBe(3);
    expect(req()!.state).toBe('pendiente');
  });

  it('el pedido no se reabre dentro del mismo dia', () => {
    clockAt(DAY);
    LabEngine.getInstance().confirmDailyLabRequest();
    const cuantas = orders().length;
    clockAt(DAY + 1 * H);
    clockAt(DAY + 2 * H);
    expect(req()!.state).toBe('confirmado');
    expect(orders()).toHaveLength(cuantas);
  });

  it('abrir un caso nuevo no hereda el pedido ni los analisis del anterior', () => {
    clockAt(DAY);
    LabEngine.getInstance().confirmDailyLabRequest();
    expect(orders().length).toBeGreaterThan(0);

    usePatientStore.getState().clearLabOrders();
    expect(orders()).toHaveLength(0);
    expect(req()).toBeNull();
  });
});
