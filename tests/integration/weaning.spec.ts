// tests/integration/weaning.spec.ts
//
// Sacar a alguien del respirador se aprende equivocandose, asi que lo que se
// verifica aca es que el simulador deje equivocarse y que la equivocacion
// tenga consecuencia: que no deje probar a quien no esta en condiciones, que
// el que esta al limite se canse durante la prueba y no antes, y que extubar
// a quien no la paso termine en reintubacion.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore }      from '../../src/store/usePatientStore';
import { usePathologyStore }    from '../../src/store/usePathologyStore';
import { usePharmacologyStore } from '../../src/store/usePharmacologyStore';
import { useTimeStore }         from '../../src/store/useTimeStore';
import { WeaningEngine }        from '../../src/core/WeaningEngine';

const H = 3600;
const STEP = 30;

const w = () => usePatientStore.getState().weaning;
const engine = () => WeaningEngine.getInstance();

function run(seconds: number) {
  const e = engine();
  const from = useTimeStore.getState().simulatedElapsed;
  for (let s = from; s < from + seconds; s += STEP) {
    useTimeStore.setState({ simulatedElapsed: s });
    e.update(STEP);
  }
}

/** Un paciente intubado y en condiciones, que es el punto de partida de todo
 *  destete: oxigena bien, no necesita vasopresores y esta despierto. */
function pacienteListo() {
  usePathologyStore.getState().resetAllPathologies();
  usePatientStore.getState().resetVitals();
  usePharmacologyStore.getState().resetAll();
  useTimeStore.setState({ simulatedElapsed: 2 * 24 * H });
  engine().reset();
  const pat = usePatientStore.getState();
  pat.setVentilatorConnected(true);
  pat.updateVitals({
    paO2: 112, spo2: 97, pH: 7.38, meanArterialPressure: 78, gcs: 14,
    temperature: 37.2, spo2: 97, heartRate: 88, respiratoryRate: 18,
  });
  pat.setFiO2(0.40);
  pat.setPeep(5);
  pat.applyVentOutputs({
    pPeak: 22, pPlateau: 18, pMean: 10, autoPEEP: 0,
    minuteVentilation: 7, fio2Effective: 0.40, measuredCstat: 50,
  });
}

const criterio = (id: string) => w().criteria.find(c => c.id === id);

describe('el destete', () => {
  beforeEach(() => { pacienteListo(); });

  it('deja probar a un paciente en condiciones', () => {
    const a = engine().progressWeaning();
    expect(a.allMet).toBe(true);
    expect(w().phase).toBe('sin_iniciar');
    expect(engine().startSBT('presion_soporte')).toBe(true);
    expect(w().phase).toBe('prueba_en_curso');
  });

  it('no deja probar con fiebre, y dice que la temperatura es lo que falta', () => {
    usePatientStore.getState().updateVitals({ temperature: 39.2 });
    expect(engine().progressWeaning().allMet).toBe(false);
    expect(w().phase).toBe('no_apto');
    expect(criterio('temperatura')?.met).toBe(false);
    expect(criterio('temperatura')?.value).toContain('39.2');
    expect(engine().startSBT('presion_soporte')).toBe(false);
  });

  it('no deja probar con oxigenación mala ni con vasopresores altos', () => {
    usePatientStore.getState().updateVitals({ paO2: 52 });  // P/F de 130
    engine().progressWeaning();
    expect(criterio('oxigenacion')?.met).toBe(false);
    expect(criterio('oxigenacion')?.value).toContain('PaO₂/FiO₂');

    pacienteListo();
    usePharmacologyStore.getState().setInfusionRate('noradrenaline', 0.45);
    engine().progressWeaning();
    expect(criterio('hemodinamia')?.met).toBe(false);
  });

  it('sin gasometría usa la saturación sobre FiO₂, no un campo del SDRA', () => {
    // Un paciente sin lesión pulmonar tiene pfRatio en 0 porque ese campo es
    // del diagnóstico de SDRA. Antes eso trababa el destete de cualquiera.
    usePatientStore.getState().updateVitals({ paO2: 0, pfRatio: 0, spo2: 97 });
    engine().progressWeaning();
    expect(criterio('oxigenacion')?.met).toBe(true);
    expect(criterio('oxigenacion')?.value).toContain('SpO₂/FiO₂');
  });

  it('no deja probar sedado ni con relajante', () => {
    usePharmacologyStore.getState().setInfusionRate('propofol', 3);
    usePharmacologyStore.setState(s => ({
      systemicEffects: { ...s.systemicEffects, sedation: 1.2 },
    }));
    engine().progressWeaning();
    expect(criterio('consciencia')?.met).toBe(false);

    pacienteListo();
    usePharmacologyStore.setState(s => ({
      systemicEffects: { ...s.systemicEffects, nmba: 0.8 },
    }));
    engine().progressWeaning();
    expect(criterio('relajante')?.met).toBe(false);
    expect(criterio('relajante')?.value).toContain('Bloqueo');
  });

  it('un paciente holgado tolera los 30 minutos', () => {
    engine().startSBT('presion_soporte');
    run(31 * 60);
    expect(w().phase).toBe('prueba_superada');
    expect(w().metrics!.rsbi).toBeLessThan(105);
  });

  it('muestra los números que el alumno tiene que leer', () => {
    engine().startSBT('tubo_en_t');
    run(5 * 60);
    const m = w().metrics!;
    expect(m.rsbi).toBeGreaterThan(0);
    expect(m.vtMl).toBeGreaterThan(100);
    expect(m.spontaneousRR).toBeGreaterThan(5);
    expect(m.mip).toBeLessThan(0);          // se muestra negativa, como se mide
    expect(m.p01).toBeGreaterThan(0);
    expect(w().sbtMode).toBe('tubo_en_t');
  });

  it('el que lleva dos semanas de respirador tiene menos fuerza', () => {
    const fuerzaDia2 = engine().currentMip();
    useTimeStore.setState({ simulatedElapsed: 14 * 24 * H });
    const fuerzaDia14 = engine().currentMip();
    expect(fuerzaDia14).toBeLessThan(fuerzaDia2 - 20);
  });

  it('la fiebre sube la demanda ventilatoria', () => {
    const sinFiebre = engine().ventilatoryDemand();
    usePatientStore.getState().updateVitals({ temperature: 39.5 });
    expect(engine().ventilatoryDemand()).toBeGreaterThan(sinFiebre * 1.2);
  });

  it('el que está al límite falla durante la prueba, no al empezarla', () => {
    // Pulmon rigido y dos semanas de respirador: entra en condiciones pero no
    // tiene con que sostener media hora.
    useTimeStore.setState({ simulatedElapsed: 16 * 24 * H });
    usePatientStore.getState().applyVentOutputs({
      pPeak: 30, pPlateau: 26, pMean: 14, autoPEEP: 0,
      minuteVentilation: 9, fio2Effective: 0.40, measuredCstat: 22,
    });
    expect(engine().startSBT('presion_soporte')).toBe(true);
    run(2 * 60);
    expect(w().phase).toBe('prueba_en_curso');   // arranca tolerando
    run(30 * 60);
    expect(w().phase).toBe('prueba_fallida');
    expect(w().failureReason).toBeTruthy();
  });

  it('suspender la prueba queda registrado como indicación médica', () => {
    engine().startSBT('presion_soporte');
    run(4 * 60);
    engine().stopSBT();
    expect(w().phase).toBe('prueba_fallida');
    expect(w().failureReason).toContain('suspendida');
  });

  it('extubar a quien tolera la prueba sale bien', () => {
    engine().startSBT('presion_soporte');
    run(31 * 60);
    const r = engine().extubate();
    expect(r.ok).toBe(true);
    expect(w().phase).toBe('extubado');
    expect(usePatientStore.getState().isVentilatorConnected).toBe(false);
  });

  it('extubar a quien no la pasó termina en reintubación', () => {
    engine().progressWeaning();
    usePatientStore.getState().patchWeaning({ phase: 'prueba_fallida' });
    const r = engine().extubate();
    expect(r.ok).toBe(false);
    expect(w().phase).toBe('reintubado');
    expect(w().failureReason).toContain('tolerado');
    expect(usePatientStore.getState().isVentilatorConnected).toBe(true);
  });

  it('sin tos no se extuba, aunque haya pasado la prueba', () => {
    engine().startSBT('presion_soporte');
    run(31 * 60);
    usePatientStore.getState().updateVitals({ gcs: 7 });
    const r = engine().extubate();
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('secreciones');
  });

  it('empezar de nuevo deja la pantalla lista para otra valoración', () => {
    engine().startSBT('presion_soporte');
    run(31 * 60);
    engine().restart();
    expect(w().phase).toBe('sin_iniciar');
    expect(w().metrics).toBeNull();
    expect(w().sbtElapsedS).toBe(0);
  });

  it('un caso nuevo borra el destete del anterior', () => {
    engine().startSBT('presion_soporte');
    run(10 * 60);
    engine().reset();
    expect(w().phase).toBe('sin_iniciar');
    expect(w().criteria).toHaveLength(0);
  });
});
