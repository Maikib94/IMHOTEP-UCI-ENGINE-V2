// tests/integration/feverAlert.spec.ts
//
// La fiebre en una UCI no es un numero en la pantalla: es el momento en que
// alguien decide si saca cultivos, si la baja, si cambia el antibiotico o si
// no hace nada porque ya sabe de donde viene. Lo que se verifica aca es que el
// aviso llegue una vez por pico y no en cada tick, que las cuatro salidas
// hagan lo que dicen, y que el antipiretico baje la fiebre que le responde sin
// enfriar al que no la tiene.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore }      from '../../src/store/usePatientStore';
import { usePathologyStore }    from '../../src/store/usePathologyStore';
import { useMicrobiologyStore } from '../../src/store/useMicrobiologyStore';
import { usePharmacologyStore } from '../../src/store/usePharmacologyStore';
import { useTimeStore }         from '../../src/store/useTimeStore';
import { ThermoEngine }         from '../../src/core/ThermoEngine';
import { InfectoEngine }        from '../../src/core/InfectoEngine';
import { CardiovascularEngine } from '../../src/core/CardiovascularEngine';
import { PharmacologyEngine }   from '../../src/core/PharmacologyEngine';
import {
  ignorarPicoFebril, sacarCultivos, darAntipiretico, marcarRotacionAntibiotica,
} from '../../src/core/feverActions';

const H = 3600;
const STEP = 30;

const alerts = () => usePatientStore.getState().feverAlerts;
const abierta = () => alerts().find(a => a.action === null);
const temp = () => usePatientStore.getState().vitals.temperature;

/** Corre la cadena completa: la temperatura la escribe el cardiovascular, y el
 *  aviso mira esa temperatura, no el aporte interno del dominio. */
function run(seconds: number) {
  const thermo = ThermoEngine.getInstance();
  const infecto = InfectoEngine.getInstance();
  const cardio = CardiovascularEngine.getInstance();
  const pharma = PharmacologyEngine.getInstance();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += STEP) {
    useTimeStore.setState({ simulatedElapsed: s });
    infecto.update(STEP);
    thermo.update(STEP);
    pharma.update(STEP);
    cardio.updateHemodynamics(STEP);
  }
}

function caso(tempDeclarada: number, activar: () => void) {
  usePathologyStore.getState().resetAllPathologies();
  usePatientStore.getState().resetVitals();
  usePatientStore.setState({ feverAlerts: [], tempOffsets: {} });
  useMicrobiologyStore.setState({ hiddenPathogenId: null, activeAntibiotics: [], cultures: [] });
  usePharmacologyStore.getState().resetAll();
  useTimeStore.setState({ simulatedElapsed: 0 });
  InfectoEngine.getInstance().reset();
  ThermoEngine.getInstance().reset();
  PharmacologyEngine.getInstance().reset?.();
  activar();
  usePatientStore.getState().updateVitals({ temperature: tempDeclarada });
}

const path = () => usePathologyStore.getState();

describe('la alarma de fiebre', () => {
  beforeEach(() => {
    caso(39.5, () => path().activatePathology('sepsis', null, 1.0));
  });

  it('avisa una sola vez por pico, no en cada tick', () => {
    run(3 * H);
    expect(alerts().length).toBe(1);
    expect(alerts()[0].temperatureC).toBeGreaterThan(38.3);
    expect(alerts()[0].etiology).toBe('infecciosa');
  });

  it('el aviso dice de donde viene la fiebre', () => {
    caso(38.6, () => path().activatePathology('neuroCritical', 'status_epilepticus', 0.6));
    run(2 * H);
    expect(alerts()[0]?.etiology).toBe('central');
  });

  it('un paciente afebril no dispara nada', () => {
    caso(36.8, () => path().activatePathology('cardio', 'iam_stemi_anterior', 0.6));
    run(12 * H);
    expect(alerts()).toHaveLength(0);
  });

  it('ignorar deja constancia y cierra el aviso', () => {
    run(1 * H);
    const a = abierta()!;
    ignorarPicoFebril(a.id);
    expect(abierta()).toBeUndefined();
    expect(alerts()[0].action).toBe('ignorar');
    expect(alerts()[0].resolvedAtSimS).not.toBeNull();
  });

  it('cultivos saca dos hemocultivos y orina, y traqueal si esta intubado', () => {
    run(1 * H);
    const sitios = sacarCultivos(abierta()!.id);
    expect(sitios).toContain('blood_peripheral_1');
    expect(sitios).toContain('blood_peripheral_2');
    expect(sitios.some(s => s.startsWith('urine'))).toBe(true);
    expect(sitios).not.toContain('tracheal_secretion');
    expect(useMicrobiologyStore.getState().cultures.length).toBe(sitios.length);

    caso(39.5, () => path().activatePathology('sepsis', null, 1.0));
    usePatientStore.getState().setVentilatorConnected(true);
    run(1 * H);
    expect(sacarCultivos(abierta()!.id)).toContain('tracheal_secretion');
  });

  it('el antipiretico baja la fiebre infecciosa alrededor de un grado', () => {
    run(1 * H);
    const antes = temp();
    darAntipiretico(abierta()!.id);
    run(90 * 60);
    const despues = temp();
    expect(antes - despues).toBeGreaterThan(0.6);
    expect(alerts()[0].action).toBe('antipiretico');
  });

  it('el efecto del antipiretico aguanta varias horas y despues se va', () => {
    run(1 * H);
    const antes = temp();
    darAntipiretico(abierta()!.id);
    run(4 * H);
    const aLasCuatro = temp();
    run(8 * H);
    const aLasDoce = temp();
    expect(antes - aLasCuatro).toBeGreaterThan(0.4);
    expect(aLasDoce).toBeGreaterThan(aLasCuatro);
  });

  it('el antipiretico no enfria a quien no tiene fiebre', () => {
    caso(36.8, () => { /* sin patologia febril */ });
    run(30 * 60);
    const antes = temp();
    PharmacologyEngine.getInstance().queueSlowBolus('paracetamol_iv', 1000, 900, 'iv');
    run(3 * H);
    expect(temp()).toBeGreaterThan(antes - 0.2);
  });

  it('rotar antibiotico queda registrado para el instructor', () => {
    run(1 * H);
    marcarRotacionAntibiotica(abierta()!.id);
    expect(alerts()[0].action).toBe('rotar_atb');
  });

  it('despues de un pico resuelto puede venir otro', () => {
    run(1 * H);
    ignorarPicoFebril(abierta()!.id);
    run(20 * H);
    expect(alerts().length).toBeGreaterThan(1);
  });
});
