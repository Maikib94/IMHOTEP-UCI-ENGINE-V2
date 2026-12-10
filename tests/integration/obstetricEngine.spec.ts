// tests/integration/obstetricEngine.spec.ts
//
// El dominio obstétrico existe porque sin él sus tres escenarios se declaraban
// 'sepsis' o 'neuroCritical' con subtipo nulo: el sulfato de magnesio no hacía
// nada, los uterotónicos tampoco, las convulsiones no existían y no había
// ningún antihipertensivo intravenoso apto para el embarazo. Lo que se
// verifica aquí son las cuatro lecciones que el dominio existe para enseñar, y
// la quinta, que es de seguridad: que la toxicidad por magnesio se vea antes
// de matar.

import { describe, it, expect, beforeEach } from 'vitest';
import { usePatientStore }      from '../../src/store/usePatientStore';
import { usePathologyStore }    from '../../src/store/usePathologyStore';
import { usePharmacologyStore } from '../../src/store/usePharmacologyStore';
import { ObstetricEngine, MG_THERAPEUTIC, MG_TOXICITY } from '../../src/core/ObstetricEngine';
import { ALL_SCENARIOS }        from '../../src/scenarios';
import { DRUG_CATALOG }        from '../../src/store/usePharmacologyStore';

/** Avanza el motor `seconds`; el paso fino se reserva a lo que mira minutos. */
function run(seconds: number, step = 1) {
  const eng = ObstetricEngine.getInstance();
  const n = Math.max(1, Math.round(seconds / step));
  for (let i = 0; i < n; i++) eng.update(step);
}

const H = 3600;
const vitals = () => usePatientStore.getState().vitals;
const obs    = () => usePathologyStore.getState().obstetric;

/** Deja a la paciente en un basal conocido y activa el cuadro pedido. */
function startCase(subtype: string, severity = 0.80, over: Record<string, number> = {}) {
  usePatientStore.getState().updateVitals({
    heartRate: 90, meanArterialPressure: 95, systolicBP: 125, diastolicBP: 82,
    respiratoryRate: 16, gcs: 15, reflexes: 2, magnesiumMgdL: 2.0,
    ...over,
  });
  usePatientStore.getState().setHemorrhageRate(0);
  usePathologyStore.getState().activatePathology('obstetric', subtype, severity);
}

beforeEach(() => {
  usePathologyStore.getState().deactivatePathology('obstetric');
  usePathologyStore.getState().deactivatePathology('hematologic');
  usePharmacologyStore.getState().resetAll();
  usePatientStore.getState().setHemorrhageRate(0);
  ObstetricEngine.getInstance().reset();
});

describe('Lección 1 — el sulfato de magnesio NO es antihipertensivo', () => {
  it('la preeclampsia sube la presión arterial media', () => {
    startCase('preeclampsia_severa', 0.80);
    run(30 * 60, 5);
    expect(vitals().meanArterialPressure).toBeGreaterThan(120);
  });

  it('el magnesio en rango terapéutico deja la presión donde estaba', () => {
    startCase('preeclampsia_severa', 0.80);
    run(30 * 60, 5);
    const mapSinMg = vitals().meanArterialPressure;

    // Magnesio dentro de la ventana: 4-7 mg/dL.
    usePatientStore.getState().updateVitals({ magnesiumMgdL: 5.5 });
    usePharmacologyStore.getState().setPlasmaConc('magnesium_sulfate_iv', 1.0);
    run(30 * 60, 5);

    // La presión apenas se mueve: el magnesio no es el fármaco para esto.
    expect(Math.abs(vitals().meanArterialPressure - mapSinMg)).toBeLessThan(6);
  });

  it('el labetalol sí la baja — y es la diferencia que el caso enseña', () => {
    startCase('preeclampsia_severa', 0.80);
    run(30 * 60, 5);
    const mapAntes = vitals().meanArterialPressure;

    usePharmacologyStore.getState().setPlasmaConc('labetalol_iv', 1.0);
    run(20 * 60, 5);

    expect(vitals().meanArterialPressure).toBeLessThan(mapAntes - 15);
  });

  it('el labetalol y la hidralazina difieren en la frecuencia: una la baja, la otra la sube', () => {
    // Taquicardia refleja de la hidralazina — es el criterio para elegir.
    expect(DRUG_CATALOG.labetalol_iv.pd.hrDirect).toBeLessThan(0);
    expect(DRUG_CATALOG.hydralazine_iv.pd.hrDirect).toBeGreaterThan(0);
    expect(DRUG_CATALOG.labetalol_iv.pd.mapDirect).toBeLessThan(0);
    expect(DRUG_CATALOG.hydralazine_iv.pd.mapDirect).toBeLessThan(0);
  });
});

describe('Lección 2 — lo que para la hemorragia postparto es el tono uterino', () => {
  it('la atonía sangra de verdad', () => {
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    expect(usePatientStore.getState().hemorrhageRate).toBeGreaterThan(1.0);
    expect(obs().uterineTone).toBeLessThan(0.3);
  });

  it('la oxitocina recupera el tono y cierra el sangrado', () => {
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    const sangradoAntes = usePatientStore.getState().hemorrhageRate;

    usePharmacologyStore.getState().setPlasmaConc('oxytocin_iv', 1.0);
    run(20 * 60, 2);

    expect(obs().uterineTone).toBeGreaterThan(0.8);
    expect(usePatientStore.getState().hemorrhageRate).toBeLessThan(sangradoAntes * 0.25);
  });

  it('transfundir SIN uterotónicos no cierra el sangrado — el punto del caso', () => {
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    const sangradoAntes = usePatientStore.getState().hemorrhageRate;

    // Cuatro concentrados de glóbulos y dos de plasma, sin tocar el útero.
    usePatientStore.getState().administerFluid('prbc', 1200);
    usePatientStore.getState().administerFluid('ffp', 500);
    run(20 * 60, 2);

    // El volumen entra, y el grifo sigue abierto exactamente igual.
    expect(usePatientStore.getState().hemorrhageRate).toBeCloseTo(sangradoAntes, 1);
    expect(obs().uterineTone).toBeLessThan(0.3);
  });

  it('la carbetocina también sirve, y el misoprostol tarda más', () => {
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    usePharmacologyStore.getState().setPlasmaConc('carbetocin_iv', 1.0);
    run(20 * 60, 2);
    const conCarbetocina = obs().uterineTone;

    usePathologyStore.getState().deactivatePathology('obstetric');
    usePharmacologyStore.getState().resetAll();
    ObstetricEngine.getInstance().reset();
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    usePharmacologyStore.getState().setPlasmaConc('misoprostol_rectal', 1.0);
    run(20 * 60, 2);
    const conMisoprostol = obs().uterineTone;

    expect(conCarbetocina).toBeGreaterThan(conMisoprostol);
  });

  it('el ácido tranexámico reduce la pérdida sin contraer el útero', () => {
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    const sinTxa = usePatientStore.getState().hemorrhageRate;
    const tonoSinTxa = obs().uterineTone;

    usePharmacologyStore.getState().setPlasmaConc('tranexamic_acid_iv', 1.0);
    run(60, 1);

    expect(usePatientStore.getState().hemorrhageRate).toBeLessThan(sinTxa);
    // No es un uterotónico: el tono no se mueve por él.
    expect(obs().uterineTone).toBeCloseTo(tonoSinTxa, 1);
  });

  it('al resolverse el cuadro el motor retira SU tasa y no deja al paciente sangrando', () => {
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    expect(usePatientStore.getState().hemorrhageRate).toBeGreaterThan(0.5);

    usePathologyStore.getState().deactivatePathology('obstetric');
    run(60, 1);
    expect(usePatientStore.getState().hemorrhageRate).toBeCloseTo(0, 3);
  });
});

describe('Lección 3 — la ergonovina está contraindicada en hipertensión', () => {
  it('contrae el útero, igual que los demás', () => {
    startCase('hpp_atonia', 0.85);
    run(120, 1);
    usePharmacologyStore.getState().setPlasmaConc('methylergonovine_im', 1.0);
    run(20 * 60, 2);
    expect(obs().uterineTone).toBeGreaterThan(0.7);
  });

  it('pero su perfil es vasoconstrictor, que es lo que la contraindica', () => {
    // El motor no necesita saberlo: el alpha1 del fármaco ya sube la presión
    // a través del cardiovascular. Lo que se verifica es que ESE es su perfil,
    // porque de ahí sale la trampa del bundle en una preeclámptica.
    expect(DRUG_CATALOG.methylergonovine_im.pd.alpha1).toBeGreaterThan(0.5);
    expect(DRUG_CATALOG.oxytocin_iv.pd.alpha1).toBe(0);
    expect(DRUG_CATALOG.carbetocin_iv.pd.alpha1).toBe(0);
  });
});

describe('Lección 4 — el parto es el único tratamiento definitivo', () => {
  it('sin parto, la preeclampsia no cede', () => {
    startCase('preeclampsia_severa', 0.80);
    run(2 * H, 10);
    expect(vitals().meanArterialPressure).toBeGreaterThan(118);
  });

  it('tras el parto la presión cede, y en horas, no al instante', () => {
    startCase('preeclampsia_severa', 0.80);
    run(30 * 60, 5);
    const mapAntes = vitals().meanArterialPressure;

    usePathologyStore.getState().performDelivery();
    run(30 * 60, 5);
    const alaMediaHora = vitals().meanArterialPressure;
    run(8 * H, 20);
    const aLasOchoHoras = vitals().meanArterialPressure;

    // Todavía hipertensa a la media hora: la preeclampsia postparto existe.
    expect(alaMediaHora).toBeGreaterThan(mapAntes - 25);
    // Y resuelta a las ocho.
    expect(aLasOchoHoras).toBeLessThan(alaMediaHora - 15);
  });
});

describe('Lección 5 — la toxicidad por magnesio se ve ANTES de matar', () => {
  it('la preeclampsia cursa con hiperreflexia', () => {
    startCase('preeclampsia_severa', 0.85);
    run(10 * 60, 2);
    expect(vitals().reflexes).toBeGreaterThan(2.5);
  });

  it('en rango terapéutico los reflejos se normalizan', () => {
    startCase('preeclampsia_severa', 0.85, { magnesiumMgdL: 5.5 });
    run(10 * 60, 2);
    const r = vitals().reflexes;
    expect(r).toBeGreaterThan(1.0);
    expect(r).toBeLessThan(3.6);
  });

  it('por encima de 9 mg/dL se pierden los reflejos', () => {
    startCase('preeclampsia_severa', 0.85, { magnesiumMgdL: 9.5 });
    run(10 * 60, 2);
    expect(vitals().reflexes).toBeLessThan(1.2);
  });

  it('por encima de 10 se deprime la respiración', () => {
    startCase('preeclampsia_severa', 0.85, { magnesiumMgdL: 11.0, respiratoryRate: 16 });
    run(10 * 60, 2);
    expect(vitals().respiratoryRate).toBeLessThan(13);
  });

  it('el gluconato de calcio revierte el signo sin bajar el magnesio', () => {
    // Es un antagonista en la placa motora, no un quelante: devuelve los
    // reflejos y la ventilación, y el nivel sigue donde estaba. Si no se
    // suspende la infusión, vuelve.
    startCase('preeclampsia_severa', 0.85, { magnesiumMgdL: 11.0 });
    run(10 * 60, 2);
    const reflejosToxicos = vitals().reflexes;

    usePharmacologyStore.getState().setPlasmaConc('calcium_gluconate_iv', 1.0);
    run(10 * 60, 2);

    expect(vitals().reflexes).toBeGreaterThan(reflejosToxicos);
    expect(vitals().magnesiumMgdL).toBeCloseTo(11.0, 1);   // el nivel, intacto
  });

  it('los umbrales coinciden con los que cita la guía', () => {
    expect(MG_THERAPEUTIC).toEqual({ low: 4, high: 7 });
    expect(MG_TOXICITY.areflexia).toBe(9);
    expect(MG_TOXICITY.respiratory).toBe(10);
    expect(MG_TOXICITY.arrest).toBe(12);
  });
});

describe('Eclampsia — las convulsiones existen y el magnesio las suprime', () => {
  it('sin magnesio, la eclampsia vuelve a convulsionar', () => {
    startCase('eclampsia', 0.88);
    const antes = obs().seizureCount;
    run(3 * H, 5);
    expect(obs().seizureCount).toBeGreaterThan(antes);
  });

  it('con magnesio en rango, el riesgo convulsivo se desploma', () => {
    startCase('eclampsia', 0.88);
    run(30 * 60, 5);
    const riesgoSinMg = obs().seizureRisk;

    usePatientStore.getState().updateVitals({ magnesiumMgdL: 5.5 });
    run(30 * 60, 5);

    expect(obs().seizureRisk).toBeLessThan(riesgoSinMg * 0.4);
  });

  it('por debajo de 4 mg/dL el magnesio no protege — por eso se mide', () => {
    startCase('eclampsia', 0.88, { magnesiumMgdL: 2.8 });
    run(30 * 60, 5);
    const riesgoInfraterapeutico = obs().seizureRisk;

    usePathologyStore.getState().deactivatePathology('obstetric');
    ObstetricEngine.getInstance().reset();
    startCase('eclampsia', 0.88, { magnesiumMgdL: 6.0 });
    run(30 * 60, 5);

    expect(obs().seizureRisk).toBeLessThan(riesgoInfraterapeutico * 0.6);
  });

  it('la convulsión deja estado postictal: el Glasgow cae y se recupera', () => {
    // Con magnesio en rango, porque sin él vuelve a convulsionar y el Glasgow
    // no llega a recuperarse — que es, de hecho, el cuadro clínico.
    startCase('eclampsia', 0.88, { magnesiumMgdL: 5.5 });
    run(30, 1);
    const gcsPostictal = vitals().gcs;
    expect(gcsPostictal).toBeLessThan(13);

    run(15 * 60, 2);
    expect(vitals().gcs).toBeGreaterThan(gcsPostictal + 3);
  });
});

describe('Embolia de líquido amniótico — el cuadro opuesto', () => {
  it('colapsa la presión en vez de subirla', () => {
    startCase('embolia_liquido_amniotico', 0.92);
    run(20 * 60, 5);
    expect(vitals().meanArterialPressure).toBeLessThan(75);
  });

  it('no es una preeclampsia: no hay hiperreflexia', () => {
    startCase('embolia_liquido_amniotico', 0.92);
    run(20 * 60, 5);
    expect(vitals().reflexes).toBeLessThan(2.6);
  });
});

describe('Sin cuadro activo', () => {
  it('el motor no deja residuo en la presión, el Glasgow ni la respiración', () => {
    startCase('preeclampsia_severa', 0.85);
    run(30 * 60, 5);
    expect(vitals().meanArterialPressure).toBeGreaterThan(120);

    usePathologyStore.getState().deactivatePathology('obstetric');
    run(10 * 60, 2);
    expect(vitals().meanArterialPressure).toBeLessThan(100);
    expect(vitals().gcs).toBeGreaterThan(14.5);
    expect(vitals().respiratoryRate).toBeGreaterThan(14);
  });
});

describe('Los escenarios ya no se disfrazan', () => {
  it('todos los obstétricos declaran su propio dominio', () => {
    const obstetricos = ALL_SCENARIOS.filter(s => s.category === 'obstetricia');
    expect(obstetricos.length).toBeGreaterThanOrEqual(5);
    for (const s of obstetricos) {
      const dominios = s.pathologyConfigs.map(p => p.domain);
      expect(dominios, s.id).toContain('obstetric');
    }
  });

  it('ninguno sigue declarándose sepsis', () => {
    const obstetricos = ALL_SCENARIOS.filter(s => s.category === 'obstetricia');
    for (const s of obstetricos) {
      expect(s.pathologyConfigs.map(p => p.domain), s.id).not.toContain('sepsis');
    }
  });

  it('el HELLP reparte cuadro entre obstetricia y hematología', () => {
    // Es una microangiopatía del embarazo: la sangre la lleva el dominio
    // hematológico y la gestación el obstétrico.
    const s = ALL_SCENARIOS.find(x => x.id === 'obs_hellp_severo');
    expect(s).toBeDefined();
    const dominios = s!.pathologyConfigs.map(p => p.domain);
    expect(dominios).toContain('obstetric');
    expect(dominios).toContain('hematologic');
    const hema = s!.pathologyConfigs.find(p => p.domain === 'hematologic');
    expect(hema?.subtype).toBe('hellp');
  });

  it('la embolia de líquido amniótico trae una CID de verdad', () => {
    const s = ALL_SCENARIOS.find(x => x.id === 'obs_embolia_liquido_amniotico');
    expect(s).toBeDefined();
    const hema = s!.pathologyConfigs.find(p => p.domain === 'hematologic');
    expect(hema?.subtype).toBe('cid');
    // Con fibrinógeno consumido, que es lo que la separa del HELLP.
    expect(s!.initialVitals.fibrinogenMgDl).toBeLessThan(150);
  });

  it('el HELLP, en cambio, conserva el fibrinógeno', () => {
    const s = ALL_SCENARIOS.find(x => x.id === 'obs_hellp_severo');
    expect(s!.initialVitals.fibrinogenMgDl).toBeGreaterThan(250);
  });
});
