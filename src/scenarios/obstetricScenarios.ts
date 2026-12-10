// src/scenarios/obstetricScenarios.ts
//
// Escenarios obstétricos críticos.
//
// Los tres primeros existían y ninguno declaraba lo que era: el HELLP y la
// hemorragia postparto se activaban como 'sepsis' —la hemorragia con severidad
// 0.20, para un shock que pierde litro y medio— y la eclampsia como
// 'neuroCritical' con subtipo nulo, de modo que las convulsiones no existían.
// Los uterotónicos no hacían nada y el sulfato de magnesio tampoco.
//
// Los dos últimos son nuevos y cierran lo que el dominio enseña: una
// preeclampsia grave SIN HELLP, para que se vea que el magnesio no baja la
// presión aunque prevenga la convulsión, y una embolia de líquido amniótico,
// que es el cuadro opuesto — colapso, no hipertensión.
//
// Refs: ACOG 222 (2020); ACOG 183 (2017); MAGPIE Lancet 2002;
//       Lucas NEJM 1995; WOMAN Lancet 2017; CHAMPION NEJM 2018;
//       Pacheco AJOG 2020.
import type { ScenarioDefinition } from '../store/useScenarioStore';

export const obstetricScenarios: ScenarioDefinition[] = [
  {
    id: 'obs_hellp_severo',
    category: 'obstetricia',
    name: 'Síndrome HELLP severo (28 semanas)',
    description: 'Primigesta 28 sem, PAS 168/108, plaquetas 62k, AST 240, LDH 850. Dolor epigástrico, hiperreflexia 3+. Sin convulsiones aún.',
    baseSeverity: 0.80,
    tags: ['HELLP', 'obstetricia', 'preeclampsia', 'microangiopatía'],
    pathologyConfigs: [
      // El HELLP es los DOS dominios a la vez: la microangiopatía lleva el
      // cuadro hemático (la H, las EL y las LP del acrónimo) y el obstétrico
      // lleva la hipertensión, el riesgo convulsivo y el parto, que es lo
      // único que lo cura. Antes era 'sepsis' y no llevaba ninguno.
      { domain: 'obstetric',   subtype: 'preeclampsia_severa', baseSeverity: 0.80 },
      { domain: 'hematologic', subtype: 'hellp',               baseSeverity: 0.75 },
    ],
    initialVitals: {
      heartRate: 92, systolicBP: 168, diastolicBP: 108,
      meanArterialPressure: 128, respiratoryRate: 18,
      spo2: 96, temperature: 37.1,
      creatinine: 1.4, urineOutput: 0.6,
      // El acrónimo, ahora sí, en la analítica.
      plateletsK: 62, ldhUl: 850, astUl: 240, haptoglobinMgDl: 18, schistocytes: 1,
      fibrinogenMgDl: 310, inr: 1.1,   // intactos: un HELLP no es una CID
      reflexes: 3,                      // hiperreflexia — antesala de la convulsión
      magnesiumMgdL: 2.0,
    },
    clinicalNotes: 'SULFATO Mg: bolo 4-6 g IV en 20 min → infusión 2 g/h (previene eclampsia, MAGPIE NNT=91 en severa). NO ES ANTIHIPERTENSIVO: la presión no baja con él. Monitorizar reflejos osteotendinosos, FR ≥12/min y diuresis ≥25 mL/h; rango terapéutico 4-7 mg/dL. Si arreflexia (>9) o depresión respiratoria (>10): suspender y gluconato de calcio 1 g IV. ANTIHIPERTENSIVOS: labetalol 20-80 mg IV o hidralazina 5-10 mg IV. Meta PAS 140-155. CORTICOIDES: betametasona 12 mg IM × 2 si <34 sem. PARTO: es el único tratamiento definitivo; >34 sem → parto, <34 sem → temporizar máx 48h mientras madura el pulmón fetal. Plaquetas <50k → riesgo en cesárea; <20k → transfundir antes.',
    references: ['ACOG 222 Preeclampsia 2020', 'Sibai AJOG 2004', 'MAGPIE Lancet 2002'],
  },
  {
    id: 'obs_preeclampsia_severa',
    category: 'obstetricia',
    name: 'Preeclampsia grave sin HELLP — el magnesio no baja la presión',
    description: 'Secundigesta 33 sem, PAS 172/112, cefalea y fosfenos, proteinuria 3+. Plaquetas 185k, transaminasas normales. Ya recibió el bolo de sulfato de magnesio y sigue hipertensa.',
    baseSeverity: 0.72,
    tags: ['preeclampsia', 'obstetricia', 'labetalol', 'magnesio'],
    pathologyConfigs: [
      { domain: 'obstetric', subtype: 'preeclampsia_severa', baseSeverity: 0.72 },
    ],
    initialVitals: {
      heartRate: 88, systolicBP: 172, diastolicBP: 112,
      meanArterialPressure: 132, respiratoryRate: 17,
      spo2: 98, temperature: 36.9,
      gcs: 15, creatinine: 1.0, urineOutput: 0.8,
      // Hemostasia intacta: esto NO es un HELLP, y esa es la mitad del caso.
      plateletsK: 185, ldhUl: 210, astUl: 28,
      reflexes: 4,            // clonus
      magnesiumMgdL: 5.2,     // ya en rango terapéutico
    },
    clinicalNotes: 'EL PUNTO DEL CASO: la paciente ya tiene magnesio en rango terapéutico (5.2 mg/dL) y sigue con PAS 172. El sulfato de magnesio es ANTICONVULSIVANTE, no antihipertensivo — previene la eclampsia y no toca la presión. Para bajarla: labetalol 20 mg IV, repetir doblando c/10 min hasta 80 mg (techo 300 mg acumulado), o hidralazina 5-10 mg IV c/20 min (da taquicardia refleja). Meta PAS 140-155 / PAD 90-105; bajarla más compromete la perfusión placentaria (CHIPS NEJM 2015). Mantener el magnesio y seguir titulando por reflejos. Clonus 4+ indica irritabilidad cortical: el riesgo convulsivo es alto aunque el nivel sea correcto. Decisión de parto a las 34 semanas o antes si hay deterioro.',
    references: ['ACOG 222 Preeclampsia 2020', 'Magee NEJM 2015 (CHIPS)', 'MAGPIE Lancet 2002'],
  },
  {
    id: 'obs_eclampsia',
    category: 'obstetricia',
    name: 'Eclampsia — segunda convulsión en 30 min',
    description: 'Gestante 34 sem, segunda convulsión tónico-clónica. Post-ictal GCS 9, PAS 184/118, oliguria 15 mL/h.',
    baseSeverity: 0.88,
    tags: ['eclampsia', 'obstetricia', 'convulsiones', 'emergencia'],
    pathologyConfigs: [
      { domain: 'obstetric', subtype: 'eclampsia', baseSeverity: 0.88 },
    ],
    initialVitals: {
      heartRate: 108, systolicBP: 184, diastolicBP: 118,
      meanArterialPressure: 140, respiratoryRate: 22,
      spo2: 94, temperature: 37.4,
      gcs: 9, urineOutput: 0.15,
      reflexes: 4,
      magnesiumMgdL: 2.0,     // no ha recibido magnesio: por eso convulsiona
      plateletsK: 142, ldhUl: 320, astUl: 44,
    },
    clinicalNotes: 'VÍA AÉREA PRIMERO: decúbito lateral, oxígeno, preparar intubación si el GCS no remonta. SULFATO Mg: si no lo llevaba, 6 g IV en 15 min → 2 g/h; si ya lo llevaba, bolo adicional de 2 g. Es el anticonvulsivante de elección — NO fenitoína (Lucas NEJM 1995: inferior). ANTIHIPERTENSIVOS aparte: labetalol o hidralazina IV; el magnesio no baja la presión. CESÁREA tras estabilizar, NUNCA durante la convulsión. Vigilar edema agudo de pulmón por el balance hídrico. Titular el magnesio por reflejos y frecuencia respiratoria: la arreflexia precede a la parada.',
    references: ['Lucas NEJM 1995', 'MAGPIE Lancet 2002', 'ACOG 222'],
  },
  {
    id: 'obs_hpp_atonia',
    category: 'obstetricia',
    name: 'Hemorragia Postparto — Atonía Uterina',
    description: 'Multípara 4ª, post-parto vaginal 35 min, pérdida estimada >1500 mL, útero blando supra-umbilical. PAS 78/42, FC 138, llenado capilar >4s.',
    baseSeverity: 0.85,
    tags: ['HPP', 'obstetricia', 'shock_hemorrágico', 'atonía'],
    pathologyConfigs: [
      // El tono uterino gobierna el sangrado: ya no es una 'sepsis' de
      // severidad 0.20 para un shock que pierde litro y medio.
      { domain: 'obstetric', subtype: 'hpp_atonia', baseSeverity: 0.85 },
    ],
    initialVitals: {
      heartRate: 138, systolicBP: 78, diastolicBP: 42,
      meanArterialPressure: 54, respiratoryRate: 28,
      spo2: 94, temperature: 36.4,
      lactate: 3.2, creatinine: 1.1,
      plateletsK: 160, fibrinogenMgDl: 210, inr: 1.2,
    },
    initialBloodVolumeMl: 2800,
    clinicalNotes: 'LO QUE PARA EL SANGRADO ES EL TONO, no el volumen: se puede transfundir sin límite, que si el útero no se contrae se repone lo que se sigue perdiendo. BUNDLE SIMULTÁNEO: (1) Masaje uterino bimanual. (2) Oxitocina 10 U IV lento + 40 U en 1 L (40 U/h). (3) Ácido tranexámico 1 g IV en 10 min — iniciar antes de las 3 h, el beneficio cae con el tiempo (WOMAN Lancet 2017). (4) Ergonovina 0.2 mg IM — CONTRAINDICADA SI HIPERTENSIÓN. (5) Misoprostol 800 mcg rectal. (6) Carbetocina 100 mcg IV (CHAMPION NEJM 2018). (7) Balón de Bakri o suturas de B-Lynch. (8) Histerectomía si refractaria. REANIMACIÓN en paralelo: protocolo de transfusión masiva 1:1:1 (PROPPR 2015).',
    references: ['WHO 2017 PPH', 'ACOG 183 PPH', 'WOMAN Lancet 2017', 'CHAMPION NEJM 2018'],
  },
  {
    id: 'obs_embolia_liquido_amniotico',
    category: 'obstetricia',
    name: 'Embolia de líquido amniótico — colapso intraparto',
    description: 'Multípara 39 sem, colapso súbito durante el expulsivo: hipotensión, hipoxemia y convulsión, seguidas de sangrado en sábana. PAS 62/38, SpO2 82%, fibrinógeno 70.',
    baseSeverity: 0.92,
    tags: ['embolia líquido amniótico', 'obstetricia', 'CID', 'colapso'],
    pathologyConfigs: [
      // El cuadro OPUESTO al preeclámptico: colapso, no hipertensión. Y la
      // coagulopatía de consumo que lo sigue es una CID de verdad, no el
      // consumo con fibrinógeno intacto del HELLP.
      { domain: 'obstetric',   subtype: 'embolia_liquido_amniotico', baseSeverity: 0.92 },
      { domain: 'hematologic', subtype: 'cid',                       baseSeverity: 0.85 },
    ],
    initialVitals: {
      heartRate: 142, systolicBP: 62, diastolicBP: 38,
      meanArterialPressure: 46, respiratoryRate: 32,
      spo2: 82, temperature: 36.2,
      gcs: 10, lactate: 6.8, creatinine: 1.2,
      plateletsK: 48, fibrinogenMgDl: 70, inr: 2.6, dDimerNgMl: 24000,
      ldhUl: 480, astUl: 60,
    },
    initialBloodVolumeMl: 3600,
    clinicalNotes: 'DIAGNÓSTICO CLÍNICO Y DE EXCLUSIÓN: colapso súbito intraparto o inmediatamente posparto, con hipoxemia y coagulopatía desproporcionada al sangrado. No hay prueba confirmatoria. SOPORTE AGRESIVO E INMEDIATO: vía aérea y oxigenación, vasopresores precoces (noradrenalina), evitar sobrecarga de volumen — el ventrículo derecho está fallando. Ecocardiografía: dilatación del VD con desviación septal. Si hay parada: cesárea perimortem en 4-5 min. COAGULOPATÍA: es una CID verdadera, con fibrinógeno consumido — crioprecipitado o concentrado de fibrinógeno, plasma y plaquetas, protocolo de transfusión masiva. Ácido tranexámico. Considerar ECMO o soporte circulatorio en centros con experiencia. OJO: aquí la hipotensión es el cuadro, al revés que en la preeclampsia — no se trata la presión, se sostiene.',
    references: ['Pacheco AJOG 2020', 'Clark AJOG 2016', 'SMFM Consult Series 9'],
  },
];
